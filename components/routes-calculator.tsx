"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { parseAmount, parseDecimal, sanitizeAmount } from "@/lib/amount";
import { fmtCur, fmtPct, fmtRate, fmtVes } from "@/lib/exchange";
import type { RouteRates } from "@/lib/rates";
import {
  breakEven,
  facebankAchFee,
  remitlyRoute,
  zinliRoute,
  type RemitlyPayIn,
  type RouteInputs,
  type RouteResult,
  type Unit,
} from "@/lib/routes";
import ThemeToggle from "@/components/theme-toggle";

// v2: la v1 guardaba comisiones provisionales que ya se verificaron.
const STORAGE_KEY = "dac:rutas:v2";

// Comisiones oficiales (verificadas el 30-oct-2026; fuentes al pie de la
// página). Son fijas a propósito: las pone cada empresa, no el usuario. Si
// cambian, se actualizan aquí.
const ZINLI_TOPUP_PCT = 3.75; // Zinli, recarga con tarjeta
const P2P_FEE_USDT = 0.08; // Binance P2P, por orden al taker
const FALLBACK_REMITLY_FEE = 1.99; // si la API de Remitly no responde

/** Lo único que depende del usuario. */
const DEFAULTS = {
  usd: "100",
  facebankPct: "3", // estimado: no está en el tarifario
  remitlyCardRate: "951,43", // Remitly no publica la tasa con tarjeta
  facebankCardPct: "0", // Remitly es de EE. UU.: se espera 0
};

/** Si la ruta Zinli gana por menos de esto (%), no vale los pasos extra. */
const WORTH_IT_PCT = 1;

export default function RoutesCalculator({ initial }: { initial: RouteRates }) {
  const [live, setLive] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [usd, setUsd] = useState(DEFAULTS.usd);
  const [facebankPct, setFacebankPct] = useState(DEFAULTS.facebankPct);
  const [payIn, setPayIn] = useState<RemitlyPayIn>("card");
  const [cardRate, setCardRate] = useState(DEFAULTS.remitlyCardRate);
  const [facebankCardPct, setFacebankCardPct] = useState(
    DEFAULTS.facebankCardPct,
  );
  const [firstSend, setFirstSend] = useState(false);
  // Solo se usan si la tasa en vivo no llegó (Binance o Remitly caídos).
  const [zinliPriceManual, setZinliPriceManual] = useState("");
  const [usdtVesManual, setUsdtVesManual] = useState("");
  const [bankRateManual, setBankRateManual] = useState("");

  const amountUsd = parseAmount(usd);

  // Las tasas de Binance dependen del monto: se vuelven a pedir al cambiarlo.
  const fetchLive = useCallback(async (forUsd: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/rutas?usd=${forUsd || 100}`, {
        cache: "no-store",
      });
      if (res.ok) setLive((await res.json()) as RouteRates);
    } catch {
      /* conservamos las últimas tasas conocidas */
    } finally {
      setLoading(false);
    }
  }, []);

  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const id = setTimeout(() => fetchLive(amountUsd), 600);
    return () => clearTimeout(id);
  }, [amountUsd, fetchLive]);

  // Recordar los datos del usuario (no las tasas en vivo, que se ponen viejas).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (!s) return;
      if (typeof s.usd === "string") setUsd(s.usd);
      if (typeof s.facebankPct === "string") setFacebankPct(s.facebankPct);
      if (s.payIn === "card" || s.payIn === "bank") setPayIn(s.payIn);
      if (typeof s.cardRate === "string") setCardRate(s.cardRate);
      if (typeof s.facebankCardPct === "string")
        setFacebankCardPct(s.facebankCardPct);
      if (typeof s.firstSend === "boolean") setFirstSend(s.firstSend);
    } catch {
      /* sin localStorage o dato corrupto: valores por defecto */
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const firstSave = useRef(true);
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          usd,
          facebankPct,
          payIn,
          cardRate,
          facebankCardPct,
          firstSend,
        }),
      );
    } catch {
      /* sin persistencia: todo sigue funcionando */
    }
  }, [usd, facebankPct, payIn, cardRate, facebankCardPct, firstSend]);

  const liveBankRate = live.remitly?.bankRate ?? 0;
  const remitlyFee = firstSend
    ? 0
    : (live.remitly?.feeUsd ?? FALLBACK_REMITLY_FEE);

  const inputs: RouteInputs = {
    usd: amountUsd,
    facebankIntlPct: parseDecimal(facebankPct),
    zinliTopupPct: ZINLI_TOPUP_PCT,
    zinliUsdtPrice: live.zinliUsdtPrice || parseDecimal(zinliPriceManual),
    usdtVes: live.usdtVes || parseAmount(usdtVesManual),
    p2pFeeUsdt: P2P_FEE_USDT,
    remitlyPayIn: payIn,
    remitlyRate:
      payIn === "card"
        ? parseAmount(cardRate)
        : liveBankRate || parseAmount(bankRateManual),
    remitlyFeeUsd: remitlyFee,
    facebankCardPct: parseDecimal(facebankCardPct),
  };
  // Cuentas baratas: se rehacen en cada render sin memo.
  const zinli = zinliRoute(inputs);
  const remitly = remitlyRoute(inputs);
  const be = breakEven(zinli, remitly);
  const ready =
    amountUsd > 0 &&
    inputs.zinliUsdtPrice > 0 &&
    inputs.usdtVes > 0 &&
    inputs.remitlyRate > 0;

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-6 sm:pt-10">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/"
            className="text-sm text-muted transition hover:text-foreground"
          >
            ← ¿A Cómo?
          </Link>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            ¿Cómo te conviene cambiar?
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            De Facebank a bolívares: lo que te llega de verdad por cada dólar,
            ya con comisiones.
          </p>
        </div>
        <ThemeToggle />
      </header>

      {live.errors.length > 0 && (
        <div className="mt-4 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
          ⚠️ {live.errors.join(", ")}. Puedes escribir esa tasa a mano en
          “Datos que usa la cuenta”.
        </div>
      )}

      {/* Monto */}
      <section className="mt-5 rounded-2xl border border-border bg-surface p-5 shadow-sm">
        <label htmlFor="usd" className="text-xs text-muted">
          ¿Cuánto sale de Facebank?
        </label>
        <div className="mt-1 flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-3 focus-within:border-indigo-500">
          <span className="text-lg font-semibold text-muted">$</span>
          <input
            id="usd"
            value={usd}
            onChange={(e) => setUsd(sanitizeAmount(e.target.value))}
            inputMode="decimal"
            placeholder="0"
            className="tnum w-full bg-transparent text-2xl font-bold outline-none placeholder:text-muted/50"
          />
          {loading && (
            <span className="shrink-0 text-xs text-muted">Actualizando…</span>
          )}
        </div>
      </section>

      {ready ? (
        <>
          <Verdict zinli={zinli} remitly={remitly} />

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <RouteCard
              title="Zinli → Binance"
              path="Facebank → Zinli → Binance P2P"
              moves={3}
              result={zinli}
              best={zinli.ves > remitly.ves}
              bcvUsd={live.bcvUsd}
            />
            <RouteCard
              title="Remitly"
              path={`Facebank → Remitly (${payIn === "card" ? "tarjeta" : "cuenta"})`}
              moves={1}
              result={remitly}
              best={remitly.ves >= zinli.ves}
              bcvUsd={live.bcvUsd}
            />
          </div>

          <section className="mt-4 rounded-2xl border border-border bg-surface p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-muted">
              ¿Cuándo cambia la cosa?
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed">
              <li>
                <b>Zinli → Binance</b> gana si el USDT se vende a más de{" "}
                <b className="tnum">{fmtRate(be.usdtVesToBeatRemitly)} Bs</b>{" "}
                <span className="tnum text-muted">
                  (hoy {fmtRate(inputs.usdtVes)})
                </span>
                .
              </li>
              <li>
                <b>Remitly</b> gana mientras su tasa sea mayor a{" "}
                <b className="tnum">{fmtRate(be.remitlyRateToBeatZinli)} Bs</b>{" "}
                <span className="tnum text-muted">
                  (hoy {fmtRate(inputs.remitlyRate)})
                </span>
                .
              </li>
            </ul>
          </section>
        </>
      ) : (
        <p className="mt-4 text-sm text-muted">
          {amountUsd > 0
            ? "Falta alguna tasa: complétala en “Datos que usa la cuenta”."
            : "Escribe un monto para comparar."}
        </p>
      )}

      {/* Lo único editable: lo que depende de ti. */}
      <section className="mt-4 rounded-2xl border border-border bg-surface p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-muted">Tus datos</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Lo único que depende de ti. Se guarda en este teléfono.
        </p>

        <div className="mt-4 grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Field
            label="Cargo internacional de Facebank"
            unit="%"
            value={facebankPct}
            onChange={setFacebankPct}
            hint="No está en el tarifario; clientes reportan ~3 % al pagar fuera de EE. UU. Revisa tu estado de cuenta."
          />
        </div>

        <p className="mt-5 text-xs text-muted">¿Cómo le pagas a Remitly?</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {(["card", "bank"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPayIn(m)}
              className={`rounded-xl border px-3 py-2 text-left transition ${
                payIn === m
                  ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50"
                  : "border-border bg-background hover:border-indigo-300"
              }`}
            >
              <span className="block text-sm font-semibold">
                {m === "card" ? "Con la tarjeta" : "Con la cuenta"}
              </span>
              <span className="block text-[11px] text-muted">
                {m === "card"
                  ? "De Facebank"
                  : "Si Remitly te deja vincularla"}
              </span>
            </button>
          ))}
        </div>

        {payIn === "card" && (
          <div className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">
            <Field
              label="Tasa de Remitly con tarjeta"
              unit="Bs por $"
              value={cardRate}
              onChange={setCardRate}
              hint="Remitly no la publica: cópiala de la app antes de decidir."
            />
            <Field
              label="Cargo de Facebank al pagar Remitly"
              unit="%"
              value={facebankCardPct}
              onChange={setFacebankCardPct}
              hint="Remitly es de EE. UU.: no debería cobrar el cargo internacional."
            />
          </div>
        )}

        <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={firstSend}
            onChange={(e) => setFirstSend(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
          />
          <span>
            Es mi primer envío con Remitly
            <span className="block text-[11px] text-muted">
              El primero no cobra la tarifa de envío.
            </span>
          </span>
        </label>
      </section>

      {/* Lo fijo: comisiones oficiales y tasas en vivo, solo para mirar. Si una
          tasa en vivo no llegó, ahí sí se puede escribir a mano. */}
      <section className="mt-4 rounded-2xl border border-border bg-surface p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-muted">
          Datos que usa la cuenta
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Vienen de cada empresa o en vivo de Binance y Remitly: no hace falta
          tocarlos.
        </p>
        <dl className="mt-2 divide-y divide-border">
          <Fact
            label="Comisión de Zinli por recargar"
            hint="Con tarjeta; se descuenta de lo que recargas"
            value={`${fmtNumber(ZINLI_TOPUP_PCT, 2)} %`}
            tag="official"
          />
          {live.zinliUsdtPrice ? (
            <Fact
              label="Precio del USDT pagando con Zinli"
              hint="Mejor anuncio de Binance P2P"
              value={`${fmtNumber(live.zinliUsdtPrice, 3)} USD`}
              tag="live"
            />
          ) : (
            <ManualFact
              label="Precio del USDT pagando con Zinli"
              unit="USD"
              value={zinliPriceManual}
              onChange={setZinliPriceManual}
            />
          )}
          {live.usdtVes ? (
            <Fact
              label="Venta de USDT por bolívares"
              hint="Mejor venta de Binance P2P para tu monto"
              value={`${fmtRate(live.usdtVes)} Bs`}
              tag="live"
            />
          ) : (
            <ManualFact
              label="Venta de USDT por bolívares"
              unit="Bs"
              value={usdtVesManual}
              onChange={setUsdtVesManual}
            />
          )}
          <Fact
            label="Comisión de Binance por orden"
            hint="La ruta hace dos: comprar y vender"
            value={`${fmtNumber(P2P_FEE_USDT, 2)} USDT`}
            tag="official"
          />
          {liveBankRate ? (
            <Fact
              label="Tasa de Remitly con cuenta"
              hint={
                payIn === "card"
                  ? "Referencia: con tarjeta suele ser ~1 % menos"
                  : "La que se usa al pagar con la cuenta"
              }
              value={`${fmtRate(liveBankRate)} Bs`}
              tag="live"
            />
          ) : (
            payIn === "bank" && (
              <ManualFact
                label="Tasa de Remitly con cuenta"
                unit="Bs"
                value={bankRateManual}
                onChange={setBankRateManual}
              />
            )
          )}
          <Fact
            label="Tarifa de Remitly por envío"
            hint={firstSend ? "Primer envío: no la cobra" : undefined}
            value={fmtFee(remitlyFee)}
            tag="official"
          />
          {payIn === "bank" && (
            <Fact
              label="ACH débito de Facebank"
              hint="$0 hasta $500 · $5 hasta $999 · $8 hasta $1.999,99 · $30 desde $2.000"
              value={fmtFee(facebankAchFee(amountUsd))}
              tag="official"
            />
          )}
        </dl>
      </section>

      <Tips
        live={live}
        inputs={inputs}
        cardRate={parseAmount(cardRate)}
        zinliCostPct={zinli.costPct}
      />

      <p className="mt-8 text-center text-xs leading-relaxed text-muted">
        Valores referenciales: las comisiones y tasas cambian. Verifica siempre
        antes de operar. 🙌
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function Verdict({
  zinli,
  remitly,
}: {
  zinli: RouteResult;
  remitly: RouteResult;
}) {
  const zinliWins = zinli.ves > remitly.ves;
  const [win, lose] = zinliWins ? [zinli, remitly] : [remitly, zinli];
  const diff = win.ves - lose.ves;
  const diffPct = lose.ves > 0 ? (diff / lose.ves) * 100 : 0;
  // Ganar por poquito no paga dos pasos extra (y el riesgo de cada P2P).
  const notWorthIt = zinliWins && diffPct < WORTH_IT_PCT;
  const name = zinliWins ? "Zinli → Binance" : "Remitly";

  return (
    <section className="mt-4 rounded-2xl border border-emerald-300/50 bg-gradient-to-br from-emerald-50 to-surface p-5 shadow-sm dark:border-emerald-500/20 dark:from-emerald-950/40 dark:to-surface">
      <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
        Hoy te conviene
      </p>
      <p className="mt-1 text-2xl font-extrabold tracking-tight text-emerald-700 dark:text-emerald-300">
        {notWorthIt ? "Remitly (por simple)" : name}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-foreground/80">
        {notWorthIt ? (
          <>
            Zinli → Binance te deja solo{" "}
            <b className="tnum">{fmtVes(diff)} Bs</b> más (
            <span className="tnum">{fmtPct(diffPct)}</span>): con Remitly haces
            un paso en vez de tres y casi no pierdes.
          </>
        ) : (
          <>
            Te llegan <b className="tnum">{fmtVes(diff)} Bs</b> más (
            <span className="tnum">+{fmtPct(diffPct)}</span>) que con{" "}
            {zinliWins ? "Remitly" : "Zinli → Binance"}.
          </>
        )}
      </p>
    </section>
  );
}

function RouteCard({
  title,
  path,
  moves,
  result,
  best,
  bcvUsd,
}: {
  title: string;
  path: string;
  moves: number;
  result: RouteResult;
  best: boolean;
  bcvUsd: number;
}) {
  const overBcv = bcvUsd ? (result.effectiveRate / bcvUsd - 1) * 100 : 0;
  return (
    <section
      className={`flex flex-col rounded-2xl border bg-surface p-5 shadow-sm ${
        best ? "border-emerald-400/70" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-xs text-muted">
            {path} · {moves} {moves === 1 ? "paso" : "pasos"}
          </p>
        </div>
        {best && (
          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
            🏆 Mejor
          </span>
        )}
      </div>

      <p className="mt-3 flex flex-wrap items-baseline gap-x-1">
        <span className="tnum text-3xl font-extrabold tracking-tight">
          {fmtVes(result.ves)}
        </span>
        <span className="text-sm font-semibold text-muted">Bs</span>
      </p>
      <p className="tnum text-sm text-muted">
        <b className="text-foreground">{fmtRate(result.effectiveRate)}</b> Bs
        por cada $
        {overBcv !== 0 && (
          <>
            {" "}
            · {overBcv > 0 ? "+" : "−"}
            {fmtPct(Math.abs(overBcv))} vs BCV
          </>
        )}
      </p>

      <ol className="mt-4 space-y-2.5 border-t border-border pt-4">
        {result.steps.map((s, i) => (
          <li key={i} className="flex items-start justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p>{s.label}</p>
              {s.detail && (
                <p className="tnum text-[11px] leading-snug text-muted">
                  {s.detail}
                </p>
              )}
            </div>
            <div className="shrink-0 text-right">
              <p className="tnum font-semibold">{fmtAmount(s.amount, s.unit)}</p>
              {s.costUsd !== undefined && s.costUsd > 0.005 && (
                <p className="tnum text-[11px] text-rose-600 dark:text-rose-400">
                  −${fmtCur(s.costUsd, "USD")}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>

      <p className="tnum mt-auto border-t border-border pt-3 text-xs text-muted">
        {result.costUsd > 0.005 ? (
          <>
            Se va en comisiones:{" "}
            <b className="text-rose-600 dark:text-rose-400">
              ${fmtCur(result.costUsd, "USD")} ({fmtPct(result.costPct)})
            </b>
          </>
        ) : (
          "Sin comisiones: todo se convierte."
        )}
      </p>
    </section>
  );
}

function fmtAmount(n: number, unit: Unit): string {
  if (unit === "VES") return `${fmtVes(n)} Bs`;
  if (unit === "USDT") return `₮${fmtCur(n, "USDT")}`;
  return `$${fmtCur(n, "USD")}`;
}

/* -------------------------------------------------------------------------- */

type TagKind = "live" | "official" | "estimate";

const TAGS: Record<TagKind, { text: string; className: string }> = {
  live: {
    text: "● en vivo",
    className: "text-emerald-600 dark:text-emerald-400",
  },
  official: { text: "oficial", className: "text-indigo-600 dark:text-indigo-400" },
  estimate: { text: "estimado", className: "text-amber-700 dark:text-amber-400" },
};

function Tag({ kind }: { kind: TagKind }) {
  const t = TAGS[kind];
  return <span className={`font-medium ${t.className}`}>{t.text}</span>;
}

function Field({
  label,
  unit,
  value,
  onChange,
  hint,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (s: string) => void;
  hint: string;
}) {
  return (
    <label className="block min-w-0">
      <span className="flex items-center justify-between gap-2 text-xs text-muted">
        <span className="truncate">{label}</span>
        <span className="shrink-0">
          <Tag kind="estimate" />
        </span>
      </span>
      <span className="mt-1 flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 focus-within:border-indigo-500">
        <input
          value={value}
          onChange={(e) => onChange(sanitizeAmount(e.target.value))}
          inputMode="decimal"
          className="tnum w-full min-w-0 bg-transparent text-base font-semibold outline-none"
        />
        <span className="shrink-0 text-xs text-muted">{unit}</span>
      </span>
      <span className="mt-1 block text-[11px] leading-snug text-muted">
        {hint}
      </span>
    </label>
  );
}

/** Un dato fijo (oficial o en vivo): se muestra, no se edita. */
function Fact({
  label,
  hint,
  value,
  tag,
}: {
  label: string;
  hint?: string;
  value: string;
  tag: TagKind;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <dt className="min-w-0 text-sm">
        {label}
        {hint && (
          <span className="block text-[11px] leading-snug text-muted">
            {hint}
          </span>
        )}
      </dt>
      <dd className="shrink-0 text-right">
        <span className="tnum block text-sm font-semibold">{value}</span>
        <span className="block text-[11px]">
          <Tag kind={tag} />
        </span>
      </dd>
    </div>
  );
}

/** Una tasa en vivo que no llegó: solo entonces se escribe a mano. */
function ManualFact({
  label,
  unit,
  value,
  onChange,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (s: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="min-w-0 text-sm">
        {label}
        <span className="block text-[11px] leading-snug text-amber-700 dark:text-amber-400">
          No llegó en vivo: escríbela
        </span>
      </dt>
      <dd className="flex w-32 shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/70 bg-background px-2.5 py-1.5 focus-within:border-amber-500">
        <input
          value={value}
          onChange={(e) => onChange(sanitizeAmount(e.target.value))}
          inputMode="decimal"
          aria-label={label}
          className="tnum w-full min-w-0 bg-transparent text-sm font-semibold outline-none"
        />
        <span className="shrink-0 text-[11px] text-muted">{unit}</span>
      </dd>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

/** Consejos con los números de hoy y de dónde sale cada dato. */
function Tips({
  live,
  inputs,
  cardRate,
  zinliCostPct,
}: {
  live: RouteRates;
  inputs: RouteInputs;
  cardRate: number;
  zinliCostPct: number;
}) {
  const r = live.remitly;
  const topUpLoss =
    (1 - (1 - inputs.zinliTopupPct / 100) / (1 + inputs.facebankIntlPct / 100)) *
    100;
  const bankGain = r && cardRate ? (r.bankRate / cardRate - 1) * 100 : 0;

  return (
    <section className="mt-4 rounded-2xl border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-sm font-semibold text-muted">Para sacarle más</h2>
      <ul className="mt-3 space-y-3 text-sm leading-relaxed">
        <li>
          💸 En Zinli → Binance, lo que más pesa son las recargas: entre Facebank
          y Zinli se va un{" "}
          <b className="tnum">{fmtPct(topUpLoss)}</b> antes de tocar Binance. La
          prima del USDT y las comisiones de Binance suman poco (en total la ruta
          pierde <span className="tnum">{fmtPct(zinliCostPct)}</span>).
        </li>
        {r && inputs.remitlyPayIn === "card" && bankGain > 0.1 && (
          <li>
            🏦 Si Remitly te deja pagar con la cuenta de Facebank en vez de la
            tarjeta, la tasa mejora: hoy{" "}
            <b className="tnum">{fmtRate(r.bankRate)}</b> contra tus{" "}
            <span className="tnum">{fmtRate(cardRate)}</span> (
            <span className="tnum">+{fmtPct(bankGain)}</span>). El ACH de
            Facebank es gratis hasta $500.
          </li>
        )}
        {r && r.promoRate > 0 && (
          <li>
            🎁 ¿Nunca has usado Remitly? Los clientes nuevos tienen el primer
            envío sin tarifa y{" "}
            <b className="tnum">{fmtRate(r.promoRate)} Bs/$</b> en sus primeros{" "}
            <span className="tnum">${fmtCur(r.promoCapUsd, "USD")}</span>.
          </li>
        )}
        <li>
          🎯 La “mejor venta” de Binance a veces es un solo anuncio con
          condiciones (un banco específico, límites estrechos). Si no puedes
          tomarlo, Zinli → Binance te dará algo menos de lo que ves aquí.
        </li>
        <li>
          🏛️ Remitly deposita en bolívares a cuentas de unos 20 bancos (Banesco,
          Mercantil, Provincial, BNC, Bancamiga…), pero no a Banco de Venezuela.
        </li>
        <li>
          🗓️ Zinli cobra además $0,99 al mes por su tarjeta: no entra en la
          cuenta, pero súmalo si la mantienes solo para esto.
        </li>
      </ul>

      <details className="mt-4 text-xs text-muted">
        <summary className="cursor-pointer select-none font-medium hover:text-foreground">
          De dónde salen los números (verificado el 30-oct-2026)
        </summary>
        <ul className="mt-2 space-y-1.5 leading-relaxed">
          <Source href="https://www.zinli.com/preguntas-frecuentes">
            Zinli: 3,75 % por recarga con tarjeta y $0,99/mes por la tarjeta
          </Source>
          <Source href="https://www.binance.com/en/support/announcement/detail/70c92ace9acb45529cd4541195248c91">
            Binance P2P: 0,06–0,08 USDT por orden al taker (incluye USD y VES)
          </Source>
          <Source href="https://www.remitly.com/us/es/currency-converter/usd-to-ves-rate">
            Remitly: $1,99 por envío; la tasa mostrada es pagando con cuenta
          </Source>
          <Source href="https://www.remitly.com/us/es/money-transfer/send-money-to-venezuela">
            Remitly: bancos venezolanos donde deposita
          </Source>
          <Source href="https://facebank.pr/Tarifario_ES.pdf">
            Facebank: tarifario (ACH débito); no lista cargo internacional
          </Source>
          <Source href="https://ca.trustpilot.com/review/www.facebank.pr">
            Facebank: clientes reportan ~3 % al usar la tarjeta fuera de EE. UU.
          </Source>
        </ul>
      </details>
    </section>
  );
}

function Source({ href, children }: { href: string; children: ReactNode }) {
  return (
    <li>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="underline-offset-2 hover:text-foreground hover:underline"
      >
        {children} ↗
      </a>
    </li>
  );
}

/** Una tarifa en USD; 0 se lee mejor como "Gratis". */
function fmtFee(usd: number): string {
  return usd > 0 ? `${fmtNumber(usd, 2)} USD` : "Gratis";
}

function fmtNumber(n: number, decimals: number): string {
  if (!n) return "";
  return new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}
