// Esqueleto de /rutas mientras llegan las tasas de Binance. Sin él se vería el
// esqueleto del dashboard (app/loading.tsx envuelve también esta ruta).

function Bar({ className }: { className: string }) {
  return <div className={`rounded bg-border ${className}`} />;
}

function Card({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-2xl border border-border bg-surface p-5 shadow-sm ${className}`}
    />
  );
}

export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="mx-auto w-full max-w-2xl flex-1 animate-pulse px-4 pb-16 pt-6 motion-reduce:animate-none sm:pt-10"
    >
      <span className="sr-only">Cargando las tasas…</span>
      <Bar className="h-4 w-20" />
      <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
        ¿Cómo te conviene cambiar?
      </h1>
      <Bar className="mt-2 h-4 w-72 max-w-full" />
      <Card className="mt-5 h-[106px]" />
      <Card className="mt-4 h-[118px]" />
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Card className="h-80" />
        <Card className="h-80" />
      </div>
    </div>
  );
}
