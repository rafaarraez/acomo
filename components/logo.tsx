/**
 * Marca de ¿A Cómo?: un "¿" negro sobre un cuadrado verde. Es el mismo dibujo
 * que app/icon.svg y los PNG de íconos y splash: si cambias uno, cambia todos.
 *
 * El "¿" es un "?" geométrico (gancho de radio 4,5 + punto) girado 180°.
 */
export const BRAND_GREEN = "#4ade80";
export const BRAND_INK = "#0a0a0a";

export const GLYPH_PATH =
  "M11.5 11.5a4.5 4.5 0 1 1 7 3.74c-1.5 1-2.5 2-2.5 3.76v.5";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={className}>
      <rect width="32" height="32" rx="9" fill={BRAND_GREEN} />
      <g transform="rotate(180 16 16)">
        <path
          d={GLYPH_PATH}
          fill="none"
          stroke={BRAND_INK}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="24" r="2.1" fill={BRAND_INK} />
      </g>
    </svg>
  );
}
