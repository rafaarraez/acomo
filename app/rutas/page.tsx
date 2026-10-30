import type { Metadata } from "next";
import RoutesCalculator from "@/components/routes-calculator";
import { getRouteRates } from "@/lib/rates";

// Las tasas de Binance se mueven todo el día: render en cada solicitud.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "¿Cómo te conviene cambiar? · ¿A Cómo?",
  description:
    "Facebank → Zinli → Binance o Facebank → Remitly: cuántos bolívares te llegan de verdad, ya con comisiones.",
};

export default async function RutasPage() {
  const initial = await getRouteRates(100);
  return <RoutesCalculator initial={initial} />;
}
