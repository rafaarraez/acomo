import { NextResponse } from "next/server";
import { getRouteRates } from "@/lib/rates";

export async function GET(request: Request) {
  const usd = Number(new URL(request.url).searchParams.get("usd"));
  const rates = await getRouteRates(Number.isFinite(usd) && usd > 0 ? usd : 100);
  return NextResponse.json(rates, {
    headers: { "Cache-Control": "no-store" },
  });
}
