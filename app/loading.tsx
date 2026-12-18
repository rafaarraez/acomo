// Esqueleto que se transmite de inmediato mientras `page.tsx` espera por
// getRates() (BCV + Binance). Sin esto el primer byte no sale hasta que
// responden las dos fuentes, y en iOS eso son varios segundos en blanco.
//
// Va calcado del layout real de components/dashboard.tsx para que al llegar
// los datos no salte nada de sitio. Es un Server Component: no manda JS.

import { LogoMark } from "@/components/logo";

/** Bloque gris de relleno. */
function Bar({ className }: { className: string }) {
  return <div className={`rounded-md bg-surface ${className}`} />;
}

/** Tarjeta de una tasa: etiqueta, cifra y nota. */
function RateCard() {
  return (
    <div className="card p-4">
      <Bar className="h-3.5 w-20" />
      <Bar className="mt-3 h-6 w-28 sm:h-7 lg:h-6 xl:h-7" />
      <Bar className="mt-2 h-3 w-24" />
    </div>
  );
}

export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="mx-auto w-full max-w-xl flex-1 px-4 pb-16 pt-5 sm:px-6 sm:pt-10 lg:max-w-6xl lg:pt-12"
    >
      <span className="sr-only">Cargando las tasas…</span>

      {/* Cabecera: el logo y el título son estáticos, se pintan de verdad. */}
      <header className="flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
          <LogoMark className="h-8 w-8 shrink-0" />
          ¿A Cómo?
        </h1>
        <div className="flex shrink-0 animate-pulse items-center gap-1 motion-reduce:animate-none">
          <Bar className="h-9 w-32 rounded-full bg-card" />
          <Bar className="h-9 w-9 rounded-full bg-card" />
        </div>
      </header>

      <div className="animate-pulse motion-reduce:animate-none">
        {/* Tasas: 2×2 + "Mi tasa" a lo ancho; en escritorio, una fila. */}
        <section className="mt-6 grid grid-cols-2 gap-3 lg:mt-8 lg:grid-cols-5 lg:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <RateCard key={i} />
          ))}
          <div className="card col-span-2 flex items-center justify-between gap-4 p-4 lg:col-span-1 lg:flex-col lg:items-start">
            <div>
              <Bar className="h-3.5 w-16" />
              <Bar className="mt-2 h-3 w-48 max-w-full lg:w-32" />
            </div>
            <Bar className="h-8 w-24 rounded-full" />
          </div>
        </section>

        <div className="mt-3 grid gap-3 lg:mt-4 lg:grid-cols-2 lg:items-start lg:gap-4">
          {/* Convertidor */}
          <section className="card p-5 sm:p-6">
            <h2 className="text-[15px] font-medium">Convertir</h2>
            <Bar className="mt-4 h-11 w-full rounded-full" />
            <Bar className="mt-6 h-3.5 w-32" />
            <div className="mt-2 border-b border-border pb-3">
              <Bar className="h-10 w-48 sm:h-12" />
            </div>
            <div className="-mb-2 mt-2 divide-y divide-border">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center justify-between py-3.5">
                  <Bar className="h-4 w-20" />
                  <Bar className="h-6 w-28" />
                </div>
              ))}
            </div>
          </section>

          <div className="flex flex-col gap-3 lg:gap-4">
            {/* USDT vs. BCV */}
            <section className="card p-5 sm:p-6">
              <h2 className="text-[15px] font-medium">USDT vs. dólar BCV</h2>
              <Bar className="mt-4 h-11 w-full rounded-full" />
              <Bar className="mt-6 h-3.5 w-16" />
              <Bar className="mt-2 h-12 w-40" />
              <Bar className="mt-3 h-4 w-60 max-w-full" />
            </section>
            {/* Botón de compartir */}
            <Bar className="h-12 w-full rounded-full bg-card" />
          </div>
        </div>
      </div>
    </div>
  );
}
