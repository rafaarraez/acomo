// Cómo se explica un cálculo: la cuenta de cada conversión, de dónde sale cada
// tasa (y de cuándo es), y el resumen que se copia o se comparte. Puro: sirve
// en cliente y servidor.

import {
  CURRENCY_META,
  convert,
  fmtCur,
  fmtPct,
  fmtRate,
  fmtWithSymbol,
  rateOf,
  type Currency,
  type Direction,
  type Rates,
  type Savings,
} from "@/lib/exchange";

const TZ = "America/Caracas";

/** "18 de diciembre" (hora de Caracas). */
export function fmtDay(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-VE", {
      day: "numeric",
      month: "long",
      timeZone: TZ,
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

/** "12:26 p. m." (hora de Caracas), sin que se parta entre dos líneas. */
export function fmtTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-VE", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: TZ,
    })
      .format(new Date(iso))
      .replace(/\s/g, "\u00a0");
  } catch {
    return "—";
  }
}

const nf = (min: number, max: number) =>
  new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  });
const rateNf = nf(2, 4);
const intNf = nf(0, 0);

/**
 * La tasa con hasta 4 decimales. En una cuenta hace falta más precisión que
 * en pantalla: 100 × 940,77 da 94.077,00, pero con la tasa real (940,7704)
 * da los 94.077,04 que muestra la app.
 */
export function fmtRateExact(n: number): string {
  if (!isFinite(n) || n === 0) return "—";
  return rateNf.format(n);
}

/** El monto como se escribió: "$100" y no "$100,00"; "$12,50" sí. */
function fmtTyped(n: number, cur: Currency): string {
  if (!Number.isInteger(n)) return fmtWithSymbol(n, cur);
  const s = intNf.format(n);
  return cur === "VES" ? `${s} Bs` : `${CURRENCY_META[cur].symbol}${s}`;
}

/* -------------------------------------------------------------------------- */

export interface RateSource {
  /** "Dólar BCV", "USDT", "Mi tasa". */
  name: string;
  /** Bs por 1 unidad. */
  rate: number;
  /** De dónde y de cuándo: "tasa del 18 de diciembre". */
  note: string;
}

/**
 * De dónde sale la tasa de una moneda y de cuándo es. La del BCV es por día
 * (no tiene hora que valga); la del USDT es en vivo, así que lleva la hora en
 * que se consultó Binance. Bs no tiene tasa: devuelve null.
 */
export function rateSource(
  cur: Currency,
  rates: Rates,
  dir: Direction,
): RateSource | null {
  const rate = rateOf(cur, rates, dir);
  const bcv = `tasa del ${fmtDay(rates.bcvUpdatedAt ?? rates.fetchedAt)}`;
  const at = `${fmtDay(rates.fetchedAt)} a las ${fmtTime(rates.fetchedAt)}`;
  switch (cur) {
    case "VES":
      return null;
    case "USD":
      return { name: "Dólar BCV", rate, note: bcv };
    case "EUR":
      return { name: "Euro BCV", rate, note: bcv };
    case "USDT":
      return {
        name: "USDT",
        rate,
        note:
          rates.usdtSource === "binance"
            ? `Binance P2P, ${dir === "sell" ? "venta" : "compra"}, ${at}`
            : rates.usdtSource === "paralelo"
              ? `aprox. del paralelo, ${at}`
              : "no disponible",
      };
    case "CUSTOM":
      return { name: "Mi tasa", rate, note: "tasa personalizada" };
  }
}

/** "Dólar BCV: 940,7704 Bs (tasa del 18 de diciembre)". */
export function sourceLine(s: RateSource, exact = true): string {
  return `${s.name}: ${exact ? fmtRateExact(s.rate) : fmtRate(s.rate)} Bs (${s.note})`;
}

/* -------------------------------------------------------------------------- */

/** "$89,60" a secas se lee como dólar BCV: a "Mi tasa" se le aclara. */
function withContext(display: string, cur: Currency): string {
  return cur === "CUSTOM" ? `${display} (mi tasa)` : display;
}

export interface ConversionLine {
  cur: Currency;
  /** "Bolívares", "Euro BCV"… */
  label: string;
  value: number;
  /** "94.077,04 Bs", "€93,44". */
  display: string;
  /** La cuenta sin el resultado: "$100 × 940,7704 ÷ 1.006,7843". */
  formula: string;
  /** Lo que se copia: la cuenta completa y de dónde sale cada tasa. */
  copyText: string;
}

/**
 * Una conversión con su cuenta. Todo pasa por bolívares: se multiplica por la
 * tasa de origen y se divide por la de destino (Bs no tiene tasa, se omite).
 */
export function conversionLine(
  amount: number,
  from: Currency,
  to: Currency,
  rates: Rates,
  dir: Direction,
): ConversionLine {
  const value = convert(amount, from, to, rates, dir);
  const parts = [fmtTyped(amount, from)];
  if (from !== "VES") parts.push(`× ${fmtRateExact(rateOf(from, rates, dir))}`);
  if (to !== "VES") parts.push(`÷ ${fmtRateExact(rateOf(to, rates, dir))}`);
  const formula = parts.join(" ");
  const display = fmtWithSymbol(value, to);
  const sources = [from, to]
    .map((c) => rateSource(c, rates, dir))
    .filter((s): s is RateSource => s !== null)
    .map((s) => sourceLine(s));
  return {
    cur: to,
    label: CURRENCY_META[to].label,
    value,
    display,
    formula,
    copyText: [`${formula} = ${withContext(display, to)}`, ...sources].join(
      "\n",
    ),
  };
}

/* -------------------------------------------------------------------------- */

export interface Summary {
  /** Cuándo se consultaron las tasas: "18 de diciembre · 12:26 p. m.". */
  stamp: string;
  /** Hay monto escrito (si no, solo se comparten las tasas). */
  hasAmount: boolean;
  from: Currency;
  /** "Dólar BCV", "Bolívares", "Dólares a mi tasa". */
  amountLabel: string;
  amountDisplay: string;
  lines: ConversionLine[];
  /** El panel USDT vs. BCV en una frase (null si no hay monto o tasas). */
  savings: {
    headline: string;
    value: string;
    detail: string;
    /** Es ahorro (se pinta en verde) o es lo que cuesta de más. */
    good: boolean;
  } | null;
  /** Las tasas en juego y de cuándo es cada una. */
  sources: RateSource[];
}

export function buildSummary({
  amount,
  from,
  targets,
  rates,
  direction,
  savings,
}: {
  amount: number;
  from: Currency;
  targets: Currency[];
  rates: Rates;
  direction: Direction;
  savings: Savings;
}): Summary {
  const hasAmount = amount > 0;

  let sav: Summary["savings"] = null;
  if (hasAmount && savings.bcvRate && savings.usdtRate) {
    if (direction === "sell") {
      const saves = savings.diff >= 0;
      sav = {
        headline: saves
          ? "Vendiendo USDT ahorras"
          : "Vendiendo USDT pagas de más",
        value: fmtPct(Math.abs(savings.savingPct)),
        detail: `₮${fmtCur(savings.usdt, "USDT")} en vez de $${fmtCur(savings.usd, "USD")} en divisas`,
        good: saves,
      };
    } else {
      sav = {
        headline: "Comprando USDT pagas sobre el dólar BCV",
        value: `${savings.gapPct >= 0 ? "+" : "−"}${fmtPct(Math.abs(savings.gapPct))}`,
        detail: `${fmtRate(savings.usdtRate)} Bs por USDT vs ${fmtRate(savings.bcvRate)} Bs del BCV`,
        good: false,
      };
    }
  }

  // Sin monto se comparten las tasas del día; con monto, las que se usaron.
  const curs = hasAmount
    ? [from, ...targets].filter(
        (c, i, all) => c !== "VES" && all.indexOf(c) === i,
      )
    : (["USD", "EUR", "USDT"] as Currency[]);
  const sources = curs
    .map((c) => rateSource(c, rates, direction))
    .filter((s): s is RateSource => s !== null);

  return {
    stamp: `${fmtDay(rates.fetchedAt)} · ${fmtTime(rates.fetchedAt)}`,
    hasAmount,
    from,
    amountLabel:
      from === "CUSTOM" ? "Dólares a mi tasa" : CURRENCY_META[from].label,
    amountDisplay: fmtWithSymbol(amount, from),
    lines: targets.map((to) =>
      conversionLine(amount, from, to, rates, direction),
    ),
    savings: sav,
    sources,
  };
}

/**
 * El texto para WhatsApp (o lo que elija el menú de compartir). Usa el
 * formato de WhatsApp: *negrita*.
 */
export function shareText(s: Summary): string {
  const out = [`*¿A Cómo?* · ${s.stamp}`];
  if (s.hasAmount && s.lines.length) {
    const [main, ...rest] = s.lines;
    out.push(
      "",
      `*${withContext(s.amountDisplay, s.from)} = ${withContext(main.display, main.cur)}*`,
    );
    if (rest.length)
      out.push(
        `También: ${rest.map((l) => withContext(l.display, l.cur)).join(" · ")}`,
      );
  }
  if (s.savings) {
    out.push(
      "",
      `${s.savings.headline} *${s.savings.value}*: ${s.savings.detail}.`,
    );
  }
  if (s.sources.length) {
    out.push(
      "",
      "Tasas:",
      ...s.sources.map((r) => `• ${sourceLine(r, false)}`),
    );
  }
  return out.join("\n");
}
