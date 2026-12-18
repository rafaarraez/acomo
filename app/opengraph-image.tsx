import { ImageResponse } from "next/og";
import { BRAND_GREEN, BRAND_INK, GLYPH_PATH } from "@/components/logo";

export const alt = "¿A cómo? · BCV y USDT en tiempo real";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Imagen que ven WhatsApp / redes al pegar el link. Mismo estilo que la app:
// fondo plano, la marca verde y texto en blanco y gris.
export default function OpengraphImage() {
  const chip = {
    display: "flex",
    padding: "14px 26px",
    borderRadius: "999px",
    background: "#161616",
    border: "1px solid rgba(255,255,255,0.08)",
    color: "#ededed",
    fontSize: "30px",
  } as const;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "88px",
          background: "#0a0a0a",
          color: "#ededed",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "36px" }}>
          <svg width="148" height="148" viewBox="0 0 32 32">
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
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{ fontSize: "96px", letterSpacing: "-3px", lineHeight: 1 }}
            >
              ¿A Cómo?
            </div>
            <div
              style={{ fontSize: "36px", color: "#8f8f8f", marginTop: "16px" }}
            >
              El cambio de hoy, en un toque
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: "16px", marginTop: "72px" }}>
          <div style={chip}>Dólar BCV</div>
          <div style={chip}>Euro BCV</div>
          <div style={chip}>USDT · Binance P2P</div>
        </div>

        <div
          style={{
            display: "flex",
            marginTop: "40px",
            fontSize: "34px",
            color: BRAND_GREEN,
          }}
        >
          Calcula cuánto ahorras pagando en USDT
        </div>
      </div>
    ),
    { ...size },
  );
}
