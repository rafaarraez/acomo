/**
 * Control segmentado: una pastilla con las opciones dentro; la elegida va
 * rellena con el color del texto. Sirve para la moneda, vendo/compro
 * y las pestañas de la guía de instalación.
 */
export default function Segmented<T extends string>({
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
              options.length > 4
                ? "px-1 text-[12px] sm:px-2 sm:text-[13px]"
                : "px-2 text-[13px]"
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
