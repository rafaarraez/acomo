import type { Rates } from "./exchange";

/**
 * La referencia P2P se ancla al valor de ~100 USD en bolívares (no a un monto
 * fijo en Bs), para que represente el mismo tamaño de operación aunque el
 * bolívar se devalúe. Se calcula con la tasa BCV en tiempo real.
 */
export const REF_USD = 100;
/** Respaldo si el BCV no responde (≈ 100 USD a una tasa razonable). */
const FALLBACK_REF_VES = 80_000;

const DOLARAPI = "https://ve.dolarapi.com/v1";
const BINANCE_P2P =
  "https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search";

// Refresco: BCV cambia 1 vez al día; P2P se mueve durante el día.
const BCV_REVALIDATE = 60 * 30; // 30 min
const P2P_REVALIDATE = 60 * 2; //  2 min

interface DolarApiEntry {
  moneda: string;
  fuente: string;
  promedio: number | null;
  compra: number | null;
  venta: number | null;
  fechaActualizacion: string | null;
}

async function fetchDolarApi(
  path: string,
  revalidate: number,
): Promise<DolarApiEntry> {
  const res = await fetch(`${DOLARAPI}/${path}`, {
    headers: { Accept: "application/json" },
    next: { revalidate },
  });
  if (!res.ok) throw new Error(`dolarapi ${path} -> ${res.status}`);
  return (await res.json()) as DolarApiEntry;
}

interface P2PAdv {
  adv: {
    price: string;
    minSingleTransAmount: string;
    maxSingleTransAmount: string;
    isTradable?: boolean;
  };
}

/**
 * Binance devuelve los anuncios ordenados del mejor al peor para quien opera
 * (mayor precio de venta / menor de compra), ya filtrados por el monto. Nos
 * quedamos con el primero que se pueda tomar: la "mejor venta" / "mejor
 * compra", el mismo precio que ves arriba del todo al abrir Binance con ese
 * monto.
 */
function bestPrice(ads: P2PAdv[]): number {
  for (const { adv } of ads) {
    const price = Number(adv.price);
    if (adv.isTradable !== false && isFinite(price) && price > 0) return price;
  }
  return 0;
}

// Binance bloquea clientes sin fingerprint de navegador (responde 403 con HTML).
// Estos headers imitan al frontend oficial de Binance P2P; `clienttype: web`
// es el que marca la diferencia.
const BINANCE_HEADERS = {
  "content-type": "application/json",
  accept: "*/*",
  clienttype: "web",
  origin: "https://p2p.binance.com",
  referer: "https://p2p.binance.com/en/trade/all-payments/USDT?fiat=VES",
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "sec-ch-ua": '"Chromium";v="125", "Not.A/Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-origin",
};

/**
 * Una consulta al libro P2P de USDT.
 *  - tradeType "SELL": tú vendes USDT (lo que te pagan).
 *  - tradeType "BUY":  tú compras USDT (lo que te cuesta).
 * `transAmount` (en la moneda `fiat`) deja solo los anuncios que aceptan ese
 * monto: así no se cuelan los de rangos de millones, que sesgan la tasa.
 */
interface P2PQuery {
  tradeType: "SELL" | "BUY";
  fiat: "VES" | "USD";
  transAmount: number;
  /** Métodos de pago (identificadores de Binance, ej. "Zinli"). Vacío = todos. */
  payTypes?: string[];
}

async function fetchP2POnce(q: P2PQuery): Promise<P2PResult> {
  const res = await fetch(BINANCE_P2P, {
    method: "POST",
    headers: BINANCE_HEADERS,
    body: JSON.stringify({
      asset: "USDT",
      fiat: q.fiat,
      tradeType: q.tradeType,
      page: 1,
      rows: 20,
      transAmount: String(q.transAmount),
      payTypes: q.payTypes ?? [],
      publisherType: null,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`binance ${q.tradeType} ${q.fiat} -> ${res.status}`);
  const json = (await res.json()) as { data?: P2PAdv[] };
  const ads = json.data ?? [];
  return { price: bestPrice(ads), count: ads.length };
}

/** Binance es intermitente (403 esporádicos): reintenta una vez. */
async function fetchP2P(q: P2PQuery) {
  try {
    return await fetchP2POnce(q);
  } catch {
    return await fetchP2POnce(q);
  }
}

// --- Caché en memoria del P2P, por lado y "tier" de monto -------------------
// El precio del USDT casi no cambia entre montos cercanos (~0,2% de 2k a 500k
// Bs), así que agrupamos los montos en pocos rangos y cacheamos por rango. Así
// no le pegamos a Binance en cada tecla / cada 90s / cada pestaña, y montos
// parecidos siempre tienen su tasa. (Caché por proceso: en despliegues con
// varias instancias cada una tiene la suya, igual acota las llamadas.)
/** Mejor precio del lado consultado y cuántos anuncios había para el monto. */
type P2PResult = { price: number; count: number };
const P2P_TTL_MS = 60_000; // 60s
const p2pCache = new Map<string, { at: number; data: P2PResult }>();

// Rangos por equivalente en USD; `repUsd` es el monto representativo que se
// consulta para todo el rango.
const P2P_TIERS = [
  { maxUsd: 300, repUsd: 100, key: "s" },
  { maxUsd: 3000, repUsd: 1000, key: "m" },
  { maxUsd: Infinity, repUsd: 10000, key: "l" },
] as const;

function tierForUsd(usd: number) {
  return P2P_TIERS.find((t) => usd <= t.maxUsd) ?? P2P_TIERS[2];
}

async function fetchP2PCached(
  key: string,
  q: P2PQuery,
): Promise<P2PResult> {
  const now = Date.now();
  const hit = p2pCache.get(key);
  if (hit && now - hit.at < P2P_TTL_MS) return hit.data;

  const data = await fetchP2P(q);
  if (data.price > 0) {
    p2pCache.set(key, { at: now, data });
    return data;
  }
  // Binance falló: servimos la última tasa buena que teníamos, si existe.
  return hit ? hit.data : data;
}

/**
 * Reúne todas las tasas. Nunca lanza: si una fuente falla, deja su valor en 0
 * y reporta el error en `errors` para que la UI avise sin romperse.
 */
export async function getRates(refOverride?: number): Promise<Rates> {
  // 1) BCV primero: lo necesitamos para anclar la referencia del P2P a ~100 USD.
  const [usd, eur] = await Promise.allSettled([
    fetchDolarApi("dolares/oficial", BCV_REVALIDATE),
    fetchDolarApi("euros/oficial", BCV_REVALIDATE),
  ]);

  const errors: string[] = [];

  const bcvUsd =
    usd.status === "fulfilled" ? usd.value?.promedio ?? 0 : 0;
  if (usd.status === "rejected" || !bcvUsd) errors.push("BCV USD");

  const bcvEur =
    eur.status === "fulfilled" ? eur.value?.promedio ?? 0 : 0;
  if (eur.status === "rejected" || !bcvEur) errors.push("BCV EUR");

  // Referencia P2P: el monto que el usuario está cambiando (en Bs) si lo pasó;
  // si no, el valor de ~100 USD (escala con la devaluación).
  const ref =
    refOverride && refOverride > 0
      ? Math.round(refOverride)
      : bcvUsd > 0
        ? Math.round(REF_USD * bcvUsd)
        : FALLBACK_REF_VES;

  // Agrupamos el monto en un "tier" y consultamos su monto representativo, para
  // que la caché acierte entre montos parecidos.
  const usdEquiv = bcvUsd > 0 ? ref / bcvUsd : REF_USD;
  const tier = tierForUsd(usdEquiv);
  const bucketRef = bcvUsd > 0 ? Math.round(tier.repUsd * bcvUsd) : ref;

  // 2) P2P (cacheado por tier) para ese rango.
  const [sell, buy] = await Promise.allSettled([
    fetchP2PCached(`VES:SELL:${tier.key}`, {
      tradeType: "SELL",
      fiat: "VES",
      transAmount: bucketRef,
    }),
    fetchP2PCached(`VES:BUY:${tier.key}`, {
      tradeType: "BUY",
      fiat: "VES",
      transAmount: bucketRef,
    }),
  ]);

  let usdtSell = sell.status === "fulfilled" ? sell.value.price : 0;
  let usdtBuy = buy.status === "fulfilled" ? buy.value.price : 0;
  const usdtSampleSize =
    (sell.status === "fulfilled" ? sell.value.count : 0) +
    (buy.status === "fulfilled" ? buy.value.count : 0);
  let usdtSource: Rates["usdtSource"] = "binance";

  // Punto medio entre mejor venta y mejor compra (si falta una, la que haya).
  // Solo de respaldo: los cálculos usan el lado de la operación.
  const sides = [usdtSell, usdtBuy].filter((v) => v > 0);
  let usdtAvg = sides.length
    ? sides.reduce((a, b) => a + b, 0) / sides.length
    : 0;

  // Fallback: si Binance no respondió (403 / caído), usamos el promedio del
  // mercado paralelo de dolarapi como aproximación, claramente etiquetada.
  if (!usdtAvg) {
    try {
      const paralelo = await fetchDolarApi("dolares/paralelo", P2P_REVALIDATE);
      const p = paralelo?.promedio ?? 0;
      if (p > 0) {
        usdtSell = usdtBuy = usdtAvg = p;
        usdtSource = "paralelo";
        errors.push("Binance no disponible (usando paralelo)");
      } else {
        usdtSource = "none";
        errors.push("USDT no disponible");
      }
    } catch {
      usdtSource = "none";
      errors.push("USDT no disponible");
    }
  }

  const bcvUpdatedAt =
    (usd.status === "fulfilled" && usd.value?.fechaActualizacion) ||
    (eur.status === "fulfilled" && eur.value?.fechaActualizacion) ||
    null;

  return {
    bcvUsd,
    bcvEur,
    usdtSell,
    usdtBuy,
    usdtAvg,
    refVes: bucketRef,
    usdtSampleSize,
    usdtSource,
    bcvUpdatedAt,
    fetchedAt: new Date().toISOString(),
    errors,
  };
}

/**
 * Cuánto cuesta 1 USDT (en USD) comprándolo en Binance P2P y pagando con saldo
 * de Zinli: el mejor anuncio para el monto. Suele estar algo por encima de
 * 1,00 — esa prima es lo que "cobra" este paso de la ruta Zinli → Binance.
 * Devuelve 0 si Binance no responde.
 */
export async function getZinliUsdtPrice(usd: number): Promise<number> {
  const tier = tierForUsd(usd);
  try {
    const { price } = await fetchP2PCached(`USD:ZINLI:BUY:${tier.key}`, {
      tradeType: "BUY",
      fiat: "USD",
      transAmount: tier.repUsd,
      payTypes: ["Zinli"],
    });
    return price;
  } catch {
    return 0;
  }
}

// --- Remitly (USD → VES) -----------------------------------------------------
// La calculadora pública de Remitly devuelve la tasa cuando se paga con cuenta
// bancaria (con tarjeta es más baja y no la publica). La tasa no depende del
// monto y la API corta con "NOT_ALLOWED" si se le pide seguido, así que se
// consulta una vez y se guarda 10 min, sirviendo la última buena si falla.
const REMITLY_ESTIMATE =
  "https://api.remitly.io/v3/calculator/estimate?conduit=USA%3AUSD-VEN%3AVES&anchor=SEND&amount=100&purpose=OTHER&customer_segment=UNRECOGNIZED&strict_promo=false";
const REMITLY_TTL_MS = 10 * 60_000;

export interface RemitlyQuote {
  /** Bs por USD pagando con cuenta bancaria. */
  bankRate: number;
  /** Tasa promocional para clientes nuevos (primeros USD de `promoCapUsd`). */
  promoRate: number;
  promoCapUsd: number;
  /** Tarifa fija por envío, en USD. */
  feeUsd: number;
}

let remitlyCache: { at: number; data: RemitlyQuote } | null = null;

async function fetchRemitlyOnce(): Promise<RemitlyQuote> {
  const res = await fetch(REMITLY_ESTIMATE, {
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`remitly -> ${res.status}`);
  const json = (await res.json()) as {
    estimate?: {
      exchange_rate?: {
        base_rate?: string;
        promotional_exchange_rate?: string | null;
        capped_promotional_exchange_rate_amount?: string | null;
      };
      fee?: { total_fee_amount?: string };
    };
  };
  const bankRate = Number(json.estimate?.exchange_rate?.base_rate);
  if (!(bankRate > 0)) throw new Error("remitly: respuesta sin tasa");
  return {
    bankRate,
    promoRate: Number(json.estimate?.exchange_rate?.promotional_exchange_rate) || 0,
    promoCapUsd:
      Number(json.estimate?.exchange_rate?.capped_promotional_exchange_rate_amount) || 0,
    feeUsd: Number(json.estimate?.fee?.total_fee_amount) || 0,
  };
}

export async function getRemitlyQuote(): Promise<RemitlyQuote | null> {
  const now = Date.now();
  if (remitlyCache && now - remitlyCache.at < REMITLY_TTL_MS) return remitlyCache.data;
  try {
    let data: RemitlyQuote;
    try {
      data = await fetchRemitlyOnce();
    } catch {
      await new Promise((r) => setTimeout(r, 400));
      data = await fetchRemitlyOnce();
    }
    remitlyCache = { at: now, data };
    return data;
  } catch {
    return remitlyCache?.data ?? null;
  }
}

/** Lo que la página de rutas necesita en vivo. */
export interface RouteRates {
  bcvUsd: number;
  /** Bs por USDT al vender en Binance P2P (mejor venta para el monto). */
  usdtVes: number;
  /** USD por USDT al comprar en Binance P2P pagando con Zinli. */
  zinliUsdtPrice: number;
  /** Cotización de Remitly (null si no respondió). */
  remitly: RemitlyQuote | null;
  fetchedAt: string;
  errors: string[];
}

/**
 * Tasas en vivo para comparar rutas con `usd` dólares. Nunca lanza: lo que
 * falle queda en 0 y se avisa en `errors` (la página deja escribirlo a mano).
 */
export async function getRouteRates(usd: number): Promise<RouteRates> {
  const [base, zinliUsdtPrice, remitly] = await Promise.all([
    getRates(),
    getZinliUsdtPrice(usd),
    getRemitlyQuote(),
  ]);
  // getRates() sin monto consulta el rango de ~100 USD; si el monto es de
  // otro rango, se vuelve a pedir con su equivalente en Bs (sale de caché).
  const rates =
    base.bcvUsd > 0 && tierForUsd(usd).key !== tierForUsd(REF_USD).key
      ? await getRates(usd * base.bcvUsd)
      : base;
  const errors = rates.errors.filter((e) => !e.startsWith("BCV EUR"));
  if (!zinliUsdtPrice) errors.push("Binance P2P con Zinli no disponible");
  return {
    bcvUsd: rates.bcvUsd,
    usdtVes: rates.usdtSource === "binance" ? rates.usdtSell : 0,
    zinliUsdtPrice,
    remitly,
    fetchedAt: rates.fetchedAt,
    errors,
  };
}
