// Rutas para convertir los dólares de Facebank en bolívares — cálculo puro,
// seguro para cliente y servidor. La pregunta que responde: por cada dólar
// que SALE de Facebank, ¿cuántos bolívares te LLEGAN, ya con comisiones?
//
// Comisiones verificadas el 30-oct-2026 (fuentes en la página /rutas):
//  - Zinli: 3,75 % por recargar con tarjeta, descontado de lo recargado.
//  - Binance P2P: el taker paga un fijo de 0,06–0,08 USDT por orden.
//  - Remitly: $1,99 por envío; la tasa con cuenta bancaria es mejor que con
//    tarjeta.
//  - Facebank: ACH débito según tarifario; el cargo internacional de la
//    tarjeta (~3 %) NO está en el tarifario: sale de reportes de clientes.

export type RemitlyPayIn = "card" | "bank";

export interface RouteInputs {
  /** Dólares que salen de tu cuenta de Facebank. */
  usd: number;
  /** Cargo de Facebank por usar la tarjeta fuera de EE. UU. (Zinli es de Panamá), en %. */
  facebankIntlPct: number;
  /** Comisión de Zinli por recargar con tarjeta, en %. Se descuenta de lo recargado. */
  zinliTopupPct: number;
  /** USD que cuesta 1 USDT en Binance P2P pagando con Zinli (ej. 1,012). */
  zinliUsdtPrice: number;
  /** Bs que te pagan por 1 USDT en Binance P2P (mejor venta para el monto). */
  usdtVes: number;
  /** Comisión fija de Binance P2P por orden, en USDT (la ruta hace dos). */
  p2pFeeUsdt: number;
  /** Con qué pagas Remitly: la tasa cambia según el método. */
  remitlyPayIn: RemitlyPayIn;
  /** Bs por USD que te da Remitly con ese método de pago. */
  remitlyRate: number;
  /** Tarifa fija de Remitly por envío, en USD. */
  remitlyFeeUsd: number;
  /** Cargo de Facebank al pagar Remitly con la tarjeta, en % (Remitly es de EE. UU.: se espera 0). */
  facebankCardPct: number;
}

export type Unit = "USD" | "USDT" | "VES";

export interface Step {
  label: string;
  /** Detalle chico bajo la etiqueta (la tasa o el % aplicado). */
  detail?: string;
  /** Lo que tienes después de este paso. */
  amount: number;
  unit: Unit;
  /** Lo que se fue en este paso, en USD (solo los pasos que cobran). */
  costUsd?: number;
}

export interface RouteResult {
  /** Bolívares que te llegan. */
  ves: number;
  /** Bs que te llegan por cada USD que salió de Facebank. */
  effectiveRate: number;
  /** Lo que finalmente se convierte a Bs (USDT vendidos o USD enviados). */
  converted: number;
  /** USD que se quedan en comisiones y primas antes de convertir. */
  costUsd: number;
  /** costUsd sobre lo que salió de Facebank, en %. */
  costPct: number;
  steps: Step[];
}

const pct = (n: number) => n / 100;

/** ACH débito en cuenta personal, según el tarifario de Facebank (rev. 07/2026). */
export function facebankAchFee(usd: number): number {
  if (usd <= 500) return 0;
  if (usd < 1000) return 5;
  if (usd < 2000) return 8;
  return 30;
}

function result(usd: number, ves: number, converted: number, steps: Step[]): RouteResult {
  const costUsd = Math.max(0, usd - converted);
  return {
    ves,
    effectiveRate: usd > 0 ? ves / usd : 0,
    converted,
    costUsd,
    costPct: usd > 0 ? (costUsd / usd) * 100 : 0,
    steps,
  };
}

/**
 * Facebank → Zinli → Binance P2P → Bs.
 * Facebank cobra su cargo internacional sobre lo que pasa por la tarjeta, y
 * Zinli descuenta su comisión de lo que recargas. Luego dos órdenes P2P:
 * comprar USDT con el saldo de Zinli y venderlos por bolívares.
 */
export function zinliRoute(i: RouteInputs): RouteResult {
  const charged = i.usd / (1 + pct(i.facebankIntlPct)); // lo que se recarga con la tarjeta
  const loaded = charged * (1 - pct(i.zinliTopupPct)); // lo que queda en Zinli
  const bought =
    i.zinliUsdtPrice > 0 ? Math.max(0, loaded / i.zinliUsdtPrice - i.p2pFeeUsdt) : 0;
  const sold = Math.max(0, bought - i.p2pFeeUsdt);
  const ves = sold * i.usdtVes;
  const fee = fmt(i.p2pFeeUsdt);
  return result(i.usd, ves, sold, [
    { label: "Sale de Facebank", amount: i.usd, unit: "USD" },
    {
      label: "Cargo internacional de Facebank",
      detail: `${fmt(i.facebankIntlPct)} % de lo que pasa por la tarjeta`,
      amount: charged,
      unit: "USD",
      costUsd: i.usd - charged,
    },
    {
      label: "Zinli descuenta su comisión",
      detail: `${fmt(i.zinliTopupPct)} % por recargar con tarjeta`,
      amount: loaded,
      unit: "USD",
      costUsd: charged - loaded,
    },
    {
      label: "Compras USDT en Binance",
      detail: `a ${fmt(i.zinliUsdtPrice, 3)} USD c/u + ${fee} USDT de comisión`,
      amount: bought,
      unit: "USDT",
      costUsd: loaded - bought,
    },
    {
      label: "Vendes USDT por bolívares",
      detail: `a ${fmt(i.usdtVes)} Bs c/u + ${fee} USDT de comisión`,
      amount: ves,
      unit: "VES",
      costUsd: bought - sold,
    },
  ]);
}

/**
 * Facebank → Remitly → Bs. Remitly cobra su tarifa encima de lo que envías,
 * así que de lo que sale de Facebank se descuentan la tarifa y lo que cobre
 * Facebank por el pago (cargo de la tarjeta o el ACH, según el método).
 */
export function remitlyRoute(i: RouteInputs): RouteResult {
  const steps: Step[] = [{ label: "Sale de Facebank", amount: i.usd, unit: "USD" }];
  let available = i.usd;

  if (i.remitlyPayIn === "card" && i.facebankCardPct > 0) {
    const charged = i.usd / (1 + pct(i.facebankCardPct));
    steps.push({
      label: "Cargo de Facebank por la tarjeta",
      detail: `${fmt(i.facebankCardPct)} %`,
      amount: charged,
      unit: "USD",
      costUsd: available - charged,
    });
    available = charged;
  }
  if (i.remitlyPayIn === "bank") {
    const ach = facebankAchFee(i.usd);
    if (ach > 0) {
      steps.push({
        label: "ACH débito de Facebank",
        detail: `${fmt(ach)} USD según el tarifario para ese monto`,
        amount: available - ach,
        unit: "USD",
        costUsd: ach,
      });
      available -= ach;
    }
  }

  const sent = Math.max(0, available - i.remitlyFeeUsd);
  if (i.remitlyFeeUsd > 0) {
    steps.push({
      label: "Tarifa de Remitly",
      detail: `${fmt(i.remitlyFeeUsd)} USD por envío`,
      amount: sent,
      unit: "USD",
      costUsd: available - sent,
    });
  }
  const ves = sent * i.remitlyRate;
  steps.push({
    label: "Remitly te paga en bolívares",
    detail: `a ${fmt(i.remitlyRate)} Bs por USD (${
      i.remitlyPayIn === "card" ? "pagando con tarjeta" : "pagando con cuenta"
    })`,
    amount: ves,
    unit: "VES",
  });
  return result(i.usd, ves, sent, steps);
}

/**
 * Puntos de quiebre para el monto actual: hasta dónde tendría que moverse
 * cada tasa para que la otra ruta empate.
 */
export function breakEven(zinli: RouteResult, remitly: RouteResult) {
  return {
    /** Venta de USDT (Bs) a partir de la cual Zinli → Binance gana. */
    usdtVesToBeatRemitly: zinli.converted > 0 ? remitly.ves / zinli.converted : 0,
    /** Tasa de Remitly (Bs/USD) a partir de la cual Remitly gana. */
    remitlyRateToBeatZinli: remitly.converted > 0 ? zinli.ves / remitly.converted : 0,
  };
}

function fmt(n: number, decimals = 2): string {
  return new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}
