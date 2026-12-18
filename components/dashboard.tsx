"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CURRENCIES,
  RESULT_ORDER,
  CURRENCY_META,
  computeSavings,
  convert,
  fmtCur,
  fmtPct,
  fmtRate,
  fmtVes,
  toVes,
  usdtRateFor,
  type Currency,
  type Direction,
  type Rates,
  type Savings,
} from "@/lib/exchange";
import { parseAmount, sanitizeAmount } from "@/lib/amount";
import AnimatedNumber from "@/components/animated-number";
import ShareButton from "@/components/share-button";
import ThemeToggle from "@/components/theme-toggle";
import { LogoMark } from "@/components/logo";

const STORAGE_KEY = "dac:input";

/** Pistas de moneda dentro de un texto pegado. USDT va primero porque "usdt"
 *  contiene "usd". */
const CURRENCY_HINTS: { re: RegExp; cur: Currency }[] = [
  { re: /usdt|tether|₮/i, cur: "USDT" },
  { re: /€|\beur\b|euros?\b/i, cur: "EUR" },
  { re: /\$|\busd\b|d[óo]lar/i, cur: "USD" },
  { re: /\bbs\.?s?\b|\bves\b|bol[íi]var/i, cur: "VES" },
];

/**
 * Lo que se pega rara vez viene limpio: "$400", "Bs. 500,60", "600 USDT".
 * Saca el primer número del texto y, si el texto lo dice, también la moneda.
 */
function parsePasted(
  text: string,
): { amount: string; cur: Currency | null } | null {
  const amount = (text.match(/\d[\d.,]*/)?.[0] ?? "").replace(/[.,]+$/, "");
  if (!amount) return null;
  return { amount, cur: CURRENCY_HINTS.find((h) => h.re.test(text))?.cur ?? null };
}

function fmtCaracasTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-VE", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "short",
      timeZone: "America/Caracas",
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

export default function Dashboard({ initialRates }: { initialRates: Rates }) {
  const [serverRates, setRates] = useState<Rates>(initialRates);
  const [loading, setLoading] = useState(false);
  const [amount, setAmount] = useState("100");
  const [pickedCur, setFromCur] = useState<Currency>("USD");
  const [direction, setDirection] = useState<Direction>("sell");
  // "Mi tasa": lo que el usuario escribió, tal cual (se parsea igual que un monto).
  const [custom, setCustom] = useState("");

  const customRate = parseAmount(custom);
  // Las tasas del servidor más la del usuario, para que el convertidor la trate
  // como una moneda más.
  const rates = useMemo(
    () => ({ ...serverRates, customRate }),
    [serverRates, customRate],
  );
  // Si quitas tu tasa estando en "Mi tasa", el convertidor vuelve al dólar.
  const fromCur: Currency =
    pickedCur === "CUSTOM" && !customRate ? "USD" : pickedCur;

  const numeric = parseAmount(amount);
  // Todo el USDT de la página va a la tasa de la operación elegida (venta o
  // compra): si arriba escribes ₮180, abajo tienen que salir ₮180.
  const ves = useMemo(
    () => toVes(numeric, fromCur, rates, direction),
    [numeric, fromCur, rates, direction],
  );

  // La tasa USDT se busca para el tamaño real de TU operación: la referencia
  // que se envía a Binance es el monto que estás cambiando, en bolívares.
  // El intervalo y el listener de visibilidad no deben recrearse en cada tecla,
  // así que leen el monto vigente por ref en vez de tenerlo como dependencia.
  const currentRef = useRef(0);
  useEffect(() => {
    currentRef.current = Math.round(ves) || 0;
  }, [ves]);

  const fetchRates = useCallback(async (refVes: number) => {
    setLoading(true);
    try {
      const url = refVes > 0 ? `/api/rates?ref=${refVes}` : "/api/rates";
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) setRates((await res.json()) as Rates);
    } catch {
      /* silencioso: conservamos las últimas tasas conocidas */
    } finally {
      setLoading(false);
    }
  }, []);

  // Al escribir un monto o cambiar de moneda, recalcula la tasa USDT para ese
  // rango (con debounce para no golpear Binance en cada tecla).
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const r = currentRef.current;
    const id = setTimeout(() => fetchRates(r), 600);
    return () => clearTimeout(id);
  }, [numeric, fromCur, fetchRates]);

  // Auto-refresco cada 90s, pero SOLO con la pestaña visible: si la dejas
  // abierta en segundo plano no consume nada (ni arriesga rate-limit). Al
  // volver a la pestaña, actualiza de una.
  useEffect(() => {
    let id: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (id) clearInterval(id);
      id = undefined;
    };
    const start = () => {
      stop();
      id = setInterval(() => fetchRates(currentRef.current), 90_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchRates(currentRef.current);
        start();
      } else {
        stop();
      }
    };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchRates]);

  // Recordar el último cálculo: cargar al abrir…
  // Va en un efecto (y no en el initializer de useState) porque el servidor no
  // tiene localStorage: leerlo durante el render rompería la hidratación.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (typeof s.amount === "string") setAmount(s.amount);
      if (CURRENCIES.includes(s.fromCur)) setFromCur(s.fromCur);
      if (s.direction === "sell" || s.direction === "buy")
        setDirection(s.direction);
      if (typeof s.custom === "string") setCustom(s.custom);
    } catch {
      /* localStorage no disponible o dato corrupto: usamos los valores por defecto */
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // …y guardar cuando cambia (saltando el primer render para no pisar lo cargado).
  const firstSave = useRef(true);
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ amount, fromCur: pickedCur, direction, custom }),
      );
    } catch {
      /* sin persistencia: la app sigue funcionando igual */
    }
  }, [amount, pickedCur, direction, custom]);

  const usdtRate = usdtRateFor(direction, rates);
  const savings = useMemo(
    () => computeSavings(ves, rates.bcvUsd, usdtRate),
    [ves, rates.bcvUsd, usdtRate],
  );
  // "Mi tasa" solo aparece en el convertidor cuando el usuario puso una.
  const currencies = CURRENCIES.filter((c) => c !== "CUSTOM" || customRate > 0);
  const targets = RESULT_ORDER.filter(
    (c) => c !== fromCur && currencies.includes(c),
  );

  const shareText = useMemo(
    () => buildShareText(rates, numeric, fromCur, savings, direction),
    [rates, numeric, fromCur, savings, direction],
  );

  return (
    <div className="mx-auto w-full max-w-xl flex-1 px-4 pb-16 pt-5 sm:px-6 sm:pt-10 lg:max-w-6xl lg:pt-12">
      <Header
        rates={rates}
        loading={loading}
        onRefresh={() => fetchRates(currentRef.current)}
      />

      {rates.errors.length > 0 && (
        <p className="mt-5 flex items-start gap-2 text-[13px] leading-relaxed text-amber-600 dark:text-amber-400">
          <span
            aria-hidden
            className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-current"
          />
          No se pudo actualizar: {rates.errors.join(", ")}. Mostrando el último
          valor disponible.
        </p>
      )}

      <RatesGrid
        rates={rates}
        direction={direction}
        custom={custom}
        setCustom={setCustom}
      />

      {/* En móvil todo va en una columna; en escritorio, el convertidor a la
          izquierda y el ahorro (con el botón de compartir) a la derecha. */}
      <div className="mt-3 grid gap-3 lg:mt-4 lg:grid-cols-2 lg:items-start lg:gap-4">
        <Converter
          amount={amount}
          setAmount={setAmount}
          fromCur={fromCur}
          setFromCur={setFromCur}
          numeric={numeric}
          rates={rates}
          currencies={currencies}
          targets={targets}
          direction={direction}
        />
        <div className="flex flex-col gap-3 lg:gap-4">
          <SavingsCard
            numeric={numeric}
            savings={savings}
            rates={rates}
            direction={direction}
            setDirection={setDirection}
          />
          <ShareButton text={shareText} />
        </div>
      </div>

      <Footer />
    </div>
  );
}

/** Arma el texto que se comparte por WhatsApp / menú nativo. */
function buildShareText(
  rates: Rates,
  numeric: number,
  fromCur: Currency,
  savings: Savings,
  direction: Direction,
): string {
  const m = CURRENCY_META[fromCur];
  const lines: string[] = [
    "👀 ¿A Cómo? — el cambio de hoy",
    `BCV: Bs ${fmtRate(rates.bcvUsd)} · USDT: vende ${fmtRate(
      rates.usdtSell,
    )} / compra ${fmtRate(rates.usdtBuy)}`,
  ];
  if (numeric > 0) {
    const left =
      fromCur === "VES"
        ? `Bs ${fmtVes(numeric)}`
        : fromCur === "CUSTOM"
          ? `$${fmtCur(numeric, fromCur)} a ${fmtRate(rates.customRate ?? 0)} Bs/$`
          : `${m.symbol}${fmtCur(numeric, fromCur)} ${m.short}`;
    lines.push("", `${left} = Bs ${fmtVes(savings.ves)}`);
    if (direction === "sell" && savings.diff > 0) {
      lines.push(
        `👉 Vendiendo USDT: ₮${fmtCur(savings.usdt, "USDT")} en vez de $${fmtCur(
          savings.usd,
          "USD",
        )} en divisas — ahorras ${fmtPct(savings.savingPct)}`,
      );
    }
  }
  return lines.join("\n");
}

/* -------------------------------------------------------------------------- */
/* Piezas comunes                                                             */
/* -------------------------------------------------------------------------- */

/** Etiqueta chica de una cifra. */
const LABEL = "text-[13px] text-muted";
/** Título de una tarjeta grande. */
const TITLE = "text-[15px] font-medium";
/** Cifra principal de una tasa. En escritorio van cinco por fila: se achica. */
const FIGURE =
  "tnum text-[24px] font-medium leading-none tracking-tight sm:text-[28px] lg:text-[24px] xl:text-[28px]";

/**
 * Control segmentado: una pastilla con las opciones dentro; la elegida va
 * rellena con el color del texto. Sirve para la moneda y para vendo/compro.
 */
function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex gap-1 rounded-full bg-surface p-1 ${className}`}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`h-9 min-w-0 flex-1 truncate rounded-full font-medium transition ${
              // Con 5 opciones ("Mi tasa" incluida) no cabe todo a 13px en móvil.
              options.length > 4 ? "px-1 text-[12px] sm:px-2 sm:text-[13px]" : "px-2 text-[13px]"
            } ${
              active
                ? "bg-foreground text-background shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** "+14,05 % vs BCV": cuánto se separa una tasa de la oficial. */
function vsBcv(rate: number, bcv: number): string | null {
  if (!rate || !bcv) return null;
  const pct = (rate / bcv - 1) * 100;
  return `${pct >= 0 ? "+" : "−"}${fmtPct(Math.abs(pct))} vs BCV`;
}

/* -------------------------------------------------------------------------- */

function Header({
  rates,
  loading,
  onRefresh,
}: {
  rates: Rates;
  loading: boolean;
  onRefresh: () => void;
}) {
  return (
    <header className="flex items-center justify-between gap-3">
      <h1 className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
        <LogoMark className="h-8 w-8 shrink-0" />
        ¿A Cómo?
      </h1>
      <div className="flex shrink-0 items-center gap-1">
        {/* La hora de la última actualización es también el botón para
            refrescar: un solo control en vez de un texto y un botón. */}
        <button
          onClick={onRefresh}
          disabled={loading}
          title="Actualizar tasas"
          className="inline-flex h-9 items-center gap-2 rounded-full px-3 text-[13px] text-muted transition hover:bg-card hover:text-foreground disabled:opacity-60"
        >
          <svg
            aria-hidden
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
          <span className="sr-only">Actualizar tasas. Última actualización:</span>
          <span className="tnum" suppressHydrationWarning>
            {fmtCaracasTime(rates.fetchedAt)}
          </span>
        </button>
        <ThemeToggle />
      </div>
    </header>
  );
}

/* -------------------------------------------------------------------------- */

function RatesGrid({
  rates,
  direction,
  custom,
  setCustom,
}: {
  rates: Rates;
  direction: Direction;
  custom: string;
  setCustom: (s: string) => void;
}) {
  const binance = rates.usdtSource === "binance";
  return (
    // Móvil: 2×2 y "Mi tasa" a lo ancho. Escritorio: todas en una fila.
    <section
      aria-label="Tasas de hoy"
      className={`mt-6 grid grid-cols-2 gap-3 lg:mt-8 lg:gap-4 ${
        binance ? "lg:grid-cols-5" : "lg:grid-cols-4"
      }`}
    >
      <Rate label="Dólar BCV" value={rates.bcvUsd} note="Tasa oficial" />
      <Rate label="Euro BCV" value={rates.bcvEur} note="Tasa oficial" />
      {binance ? (
        <>
          {/* El punto marca el lado que usa el resto de la página. */}
          <Rate
            label="USDT venta"
            value={rates.usdtSell}
            note={vsBcv(rates.usdtSell, rates.bcvUsd)}
            active={direction === "sell"}
          />
          <Rate
            label="USDT compra"
            value={rates.usdtBuy}
            note={vsBcv(rates.usdtBuy, rates.bcvUsd)}
            active={direction === "buy"}
          />
        </>
      ) : (
        <Rate
          label="USDT"
          value={rates.usdtAvg}
          note={
            rates.usdtSource === "paralelo"
              ? "Aprox. mercado paralelo"
              : "No disponible"
          }
        />
      )}
      <CustomRateCard
        raw={custom}
        value={rates.customRate ?? 0}
        bcvUsd={rates.bcvUsd}
        usdtRate={usdtRateFor(direction, rates)}
        onSave={setCustom}
      />
    </section>
  );
}

function Rate({
  label,
  value,
  note,
  active,
}: {
  label: string;
  value: number;
  note?: string | null;
  active?: boolean;
}) {
  return (
    <div className="card min-w-0 p-4">
      <p
        className={`flex items-center gap-1.5 text-[13px] ${
          active ? "text-foreground" : "text-muted"
        }`}
      >
        {label}
        {active && (
          <>
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-positive" />
            <span className="sr-only">(en uso)</span>
          </>
        )}
      </p>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-1">
        <span className={FIGURE}>
          <AnimatedNumber value={value} format={fmtRate} />
        </span>
        <span className="text-[13px] text-muted">Bs</span>
      </p>
      {note && <p className="tnum mt-2 text-[12px] text-muted">{note}</p>}
    </div>
  );
}

/**
 * "Mi tasa": la tasa que te ofrece alguien en particular (el vecino, la
 * tienda…). Se escribe aquí y queda disponible como moneda en el convertidor.
 */
function CustomRateCard({
  raw,
  value,
  bcvUsd,
  usdtRate,
  onSave,
}: {
  raw: string;
  value: number;
  bcvUsd: number;
  /** La del USDT que usa el resto de la página (venta o compra). */
  usdtRate: number;
  onSave: (s: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  function edit() {
    setDraft(raw);
    setEditing(true);
  }
  function save(next: string) {
    onSave(parseAmount(next) > 0 ? next : "");
    setEditing(false);
  }

  const set = value > 0;
  // ¿Te conviene? Tu tasa frente al USDT, que es lo que conseguirías en Binance.
  const usdtPct = set && usdtRate ? (value / usdtRate - 1) * 100 : 0;
  const vsUsdt = !usdtRate
    ? null
    : Math.abs(usdtPct) < 0.05
      ? "igual que el USDT"
      : `${fmtPct(Math.abs(usdtPct))} ${usdtPct < 0 ? "por debajo" : "por encima"} del USDT`;
  const note = [vsBcv(value, bcvUsd), vsUsdt].filter(Boolean).join(" · ");

  return (
    <div className="card col-span-2 min-w-0 p-4 lg:col-span-1">
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(draft);
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="custom-rate" className={LABEL}>
              Mi tasa
            </label>
            {set && (
              <button
                type="button"
                onClick={() => save("")}
                className="text-[12px] text-muted transition hover:text-red-500"
              >
                Quitar
              </button>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2 rounded-xl bg-surface px-3 py-2">
            <input
              id="custom-rate"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(sanitizeAmount(e.target.value))}
              inputMode="decimal"
              placeholder="Ej. 950"
              className="tnum w-full min-w-0 bg-transparent text-lg font-medium outline-none placeholder:text-muted/60"
            />
            <span className="shrink-0 text-[12px] text-muted">Bs por $</span>
          </div>
          <div className="mt-3 flex items-center gap-3 text-[13px]">
            <button
              type="submit"
              className="h-8 rounded-full bg-foreground px-3.5 font-medium text-background transition hover:opacity-85"
            >
              Guardar
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-muted transition hover:text-foreground"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : set ? (
        <button
          type="button"
          onClick={edit}
          title="Cambiar mi tasa"
          className="group block w-full text-left"
        >
          <span className="flex items-center justify-between gap-2">
            <span className={LABEL}>Mi tasa</span>
            <span className="text-[12px] text-muted transition group-hover:text-foreground">
              Editar
            </span>
          </span>
          <span className="mt-3 flex flex-wrap items-baseline gap-x-1">
            <span className={FIGURE}>
              <AnimatedNumber value={value} format={fmtRate} />
            </span>
            <span className="text-[13px] text-muted">Bs</span>
          </span>
          {note && (
            <span className="tnum mt-2 block text-[12px] text-muted">
              {note}
            </span>
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={edit}
          className="group flex h-full w-full items-center justify-between gap-4 text-left lg:flex-col lg:items-start"
        >
          <span className="min-w-0">
            <span className="block text-[13px]">Mi tasa</span>
            <span className="mt-1 block text-[12px] leading-relaxed text-muted">
              ¿Te cambian a otra tasa? Guárdala y convierte con ella.
            </span>
          </span>
          <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-surface pl-2.5 pr-3 text-[13px] font-medium transition group-hover:bg-border">
            <svg
              aria-hidden
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            Agregar
          </span>
        </button>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function Converter({
  amount,
  setAmount,
  fromCur,
  setFromCur,
  numeric,
  rates,
  currencies,
  targets,
  direction,
}: {
  amount: string;
  setAmount: (s: string) => void;
  fromCur: Currency;
  setFromCur: (c: Currency) => void;
  numeric: number;
  rates: Rates;
  currencies: Currency[];
  targets: Currency[];
  direction: Direction;
}) {
  const meta = CURRENCY_META[fromCur];
  const [copied, setCopied] = useState<Currency | null>(null);
  const [pasteHint, setPasteHint] = useState<string | null>(null);

  function applyPasted(text: string): boolean {
    const parsed = parsePasted(text);
    if (!parsed) return false;
    setAmount(parsed.amount);
    if (parsed.cur) setFromCur(parsed.cur);
    return true;
  }

  function hint(msg: string) {
    setPasteHint(msg);
    setTimeout(() => setPasteHint(null), 2200);
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (!applyPasted(text)) hint("No hay ningún monto en el portapapeles");
    } catch {
      /* Firefox y los contextos no seguros no dejan leer el portapapeles */
      hint("Tu navegador no deja leer el portapapeles: pega con Ctrl+V");
    }
  }

  async function copyValue(c: Currency, val: number) {
    const digits = fmtCur(val, c); // lo que se ve, sin símbolo
    try {
      await navigator.clipboard.writeText(digits);
      setCopied(c);
      setTimeout(() => setCopied(null), 1300);
    } catch {
      /* clipboard no disponible (contexto no seguro): no hacemos nada */
    }
  }

  return (
    <section aria-labelledby="converter-title" className="card p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="converter-title" className={TITLE}>
          Convertir
        </h2>
        <span className="tnum text-[12px] text-muted">
          USDT a {fmtRate(usdtRateFor(direction, rates))} (
          {direction === "sell" ? "venta" : "compra"})
        </span>
      </div>

      <Segmented
        className="mt-4"
        label="Moneda del monto"
        value={fromCur}
        onChange={setFromCur}
        options={currencies.map((c) => ({
          value: c,
          label: CURRENCY_META[c].short,
        }))}
      />

      {/* Monto: grande y sin caja, solo una línea debajo. */}
      <div className="mt-6">
        <label htmlFor="amount" className={LABEL}>
          {fromCur === "CUSTOM"
            ? `Dólares a tu tasa (${fmtRate(rates.customRate ?? 0)} Bs)`
            : `Monto en ${meta.label}`}
        </label>
        <div className="mt-2 flex items-center gap-3 border-b border-border pb-3 transition-colors focus-within:border-foreground">
          <span className="text-3xl font-medium tracking-tight text-muted sm:text-4xl">
            {meta.symbol}
          </span>
          <input
            id="amount"
            value={amount}
            onChange={(e) => setAmount(sanitizeAmount(e.target.value))}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              // Si ya viene limpio dejamos el pegado normal (inserta donde está
              // el cursor); solo tomamos el control si hay que sanearlo.
              if (text.trim() === sanitizeAmount(text.trim())) return;
              if (applyPasted(text)) e.preventDefault();
            }}
            inputMode="decimal"
            placeholder="0"
            className="tnum w-full min-w-0 bg-transparent text-4xl font-medium tracking-tight outline-none placeholder:text-muted/40 sm:text-5xl"
          />
          <button
            type="button"
            onClick={pasteFromClipboard}
            title="Pegar un monto del portapapeles"
            className="h-8 shrink-0 rounded-full bg-surface px-3 text-[13px] text-muted transition hover:text-foreground"
          >
            Pegar
          </button>
        </div>
        {pasteHint && (
          <p className="mt-2 text-[12px] text-muted">{pasteHint}</p>
        )}
      </div>

      {/* Resultados en las otras monedas: una lista, toca para copiar. */}
      <ul className="-mb-2 mt-2 divide-y divide-border">
        {targets.map((c) => {
          const m = CURRENCY_META[c];
          const val = convert(numeric, fromCur, c, rates, direction);
          const isCopied = copied === c;
          return (
            <li key={c}>
              <button
                onClick={() => copyValue(c, val)}
                title="Toca para copiar"
                className="group flex w-full items-center justify-between gap-4 py-3.5 text-left"
              >
                <span className="flex min-w-0 items-center gap-2 text-[14px] text-muted">
                  <span className="truncate">{m.label}</span>
                  <span
                    aria-live="polite"
                    className={`text-[12px] ${
                      isCopied
                        ? "text-positive"
                        : "hidden text-muted/70 group-hover:inline"
                    }`}
                  >
                    {isCopied ? "Copiado" : "Copiar"}
                  </span>
                </span>
                <span className="tnum whitespace-nowrap text-xl font-medium tracking-tight">
                  {c === "VES" ? "" : m.symbol}
                  {fmtCur(val, c)}
                  {c === "VES" ? " Bs" : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function SavingsCard({
  numeric,
  savings,
  rates,
  direction,
  setDirection,
}: {
  numeric: number;
  savings: Savings;
  rates: Rates;
  direction: Direction;
  setDirection: (d: Direction) => void;
}) {
  const empty = numeric <= 0 || !savings.bcvRate || !savings.usdtRate;
  const sell = direction === "sell";
  // La fuente ya sale en las tasas de arriba: aquí solo si es el paralelo.
  const source = rates.usdtSource === "paralelo" ? " · ≈ paralelo" : "";
  const usd = `$${fmtCur(savings.usd, "USD")}`;
  const saves = savings.diff >= 0;

  // Las dos puntas de la operación: al vender entregas USDT y recibes Bs; al
  // comprar, al revés. El monto que escribiste arriba sale tal cual en una.
  const usdtSide = (
    <Trade
      label={sell ? "Vendes" : "Recibes"}
      amount={`₮${fmtCur(savings.usdt, "USDT")}`}
      sub={`a ${fmtRate(savings.usdtRate)} Bs c/u${source}`}
    />
  );
  const vesSide = (
    <Trade
      label={sell ? "Recibes" : "Pagas"}
      amount={`${fmtVes(savings.ves)} Bs`}
      sub={`= ${usd} a tasa BCV`}
    />
  );

  return (
    <section aria-labelledby="savings-title" className="card p-5 sm:p-6">
      <h2 id="savings-title" className={TITLE}>
        USDT vs. dólar BCV
      </h2>

      <Segmented
        className="mt-4"
        label="Operación con USDT"
        value={direction}
        onChange={setDirection}
        options={[
          { value: "sell", label: "Vendo USDT" },
          { value: "buy", label: "Compro USDT" },
        ]}
      />

      {empty ? (
        <p className="mt-6 text-[14px] text-muted">
          Escribe un monto para ver el cálculo.
        </p>
      ) : (
        <>
          <div className="mt-6">
            <p className={LABEL}>
              {sell
                ? saves
                  ? "Ahorras"
                  : "Pagas de más"
                : "USDT sobre el dólar BCV"}
            </p>
            <p
              className={`tnum mt-2 text-5xl font-medium leading-none tracking-tight ${
                sell && saves ? "text-positive" : ""
              }`}
            >
              {sell
                ? fmtPct(Math.abs(savings.savingPct))
                : `${savings.gapPct >= 0 ? "+" : "−"}${fmtPct(Math.abs(savings.gapPct))}`}
            </p>
            <p className="tnum mt-3 text-[14px] text-muted">
              <span className="text-foreground">
                {sell
                  ? `₮${fmtCur(Math.abs(savings.diff), "USDT")}`
                  : `${fmtRate(savings.usdtRate)} Bs`}
              </span>{" "}
              {sell
                ? `${saves ? "menos" : "más"} que pagar ${usd} en divisas`
                : `vs ${fmtRate(savings.bcvRate)} Bs del BCV`}
            </p>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 border-t border-border pt-4">
            {sell ? usdtSide : vesSide}
            {sell ? vesSide : usdtSide}
          </dl>

          <p className="mt-4 border-t border-border pt-4 text-[13px] leading-relaxed text-muted">
            {sell ? (
              <>
                Cada USDT que vendes rinde como{" "}
                <span className="tnum text-foreground">
                  ${fmtCur(savings.premium, "USD")}
                </span>{" "}
                a tasa BCV: por eso te alcanza con menos que pagando en divisas.
              </>
            ) : (
              <>
                Cada USDT que compras te cuesta lo que{" "}
                <span className="tnum text-foreground">
                  ${fmtCur(savings.premium, "USD")}
                </span>{" "}
                a tasa BCV.
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}

function Trade({
  label,
  amount,
  sub,
}: {
  label: string;
  amount: string;
  sub: string;
}) {
  return (
    <div className="min-w-0">
      <dt className={LABEL}>{label}</dt>
      <dd className="tnum mt-2 text-xl font-medium leading-none tracking-tight">
        {amount}
      </dd>
      <dd className="tnum mt-1.5 text-[12px] text-muted">{sub}</dd>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function Footer() {
  return (
    <footer className="mt-10 space-y-1 text-[12px] leading-relaxed text-muted lg:mt-14 lg:flex lg:justify-between lg:space-y-0">
      <p>
        Tasas BCV vía{" "}
        <a
          href="https://ve.dolarapi.com"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-foreground"
        >
          dolarapi.com
        </a>
        . USDT vía Binance P2P, el mejor anuncio para tu monto.
      </p>
      <p>Valores referenciales. Verifica siempre antes de operar.</p>
    </footer>
  );
}
