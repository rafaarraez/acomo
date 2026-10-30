// Parseo de montos escritos a mano — compartido por las páginas.

/** Deja solo dígitos y separadores: el resto no pinta nada en un monto. */
export function sanitizeAmount(s: string): string {
  return s.replace(/[^\d.,]/g, "");
}

/**
 * Parseo estilo Venezuela (punto = miles, coma = decimal) pero tolerante al
 * punto como decimal: el teclado numérico de los teléfonos no trae coma.
 * Manda el último separador, salvo que venga seguido de 3 dígitos —ahí es
 * de miles—. Así "10.50" es 10,5 y "1.000" sigue siendo mil.
 */
export function parseAmount(s: string): number {
  const t = sanitizeAmount(s);
  if (!t) return 0;
  const last = Math.max(t.lastIndexOf(","), t.lastIndexOf("."));
  const decimals = last === -1 ? 0 : t.length - last - 1;
  const isDecimal = last !== -1 && decimals > 0 && decimals < 3;
  const int = (isDecimal ? t.slice(0, last) : t).replace(/[.,]/g, "");
  const frac = isDecimal ? t.slice(last + 1) : "";
  const n = Number(frac ? `${int || "0"}.${frac}` : int);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * Para cifras que siempre llevan decimales cortos o largos (ej. 1,012 USD por
 * USDT o 3,5 %): el último separador es SIEMPRE el decimal. parseAmount leería
 * "1,012" como mil doce.
 */
export function parseDecimal(s: string): number {
  const t = sanitizeAmount(s);
  if (!t) return 0;
  const last = Math.max(t.lastIndexOf(","), t.lastIndexOf("."));
  const int = (last === -1 ? t : t.slice(0, last)).replace(/[.,]/g, "");
  const frac = last === -1 ? "" : t.slice(last + 1);
  const n = Number(frac ? `${int || "0"}.${frac}` : int);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}
