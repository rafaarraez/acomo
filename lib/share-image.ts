// Dibuja el cálculo como imagen (PNG) para compartir. Se hace en el navegador
// con <canvas>: funciona sin señal y las cifras son exactamente las de la
// pantalla. Siempre en el tema oscuro, como la marca. Solo cliente.

import { BRAND_GREEN, BRAND_INK, GLYPH_PATH } from "@/components/logo";
import { fmtRate } from "@/lib/exchange";
import { sourceLine, type Summary } from "@/lib/summary";

const W = 1080;
const PAD = 72;
const CARD_PAD = 56;
const C = {
  bg: "#0a0a0a",
  card: "#161616",
  line: "#272727",
  fg: "#ededed",
  muted: "#8f8f8f",
};

type Ctx = CanvasRenderingContext2D & { letterSpacing?: string };

export async function renderShareImage(
  s: Summary,
  site: string,
): Promise<Blob> {
  // La fuente de la página (Geist) tiene que estar cargada para dibujar con ella.
  await document.fonts?.ready;
  const family =
    getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";

  // Se dibuja en un lienzo alto y al final se recorta a lo usado.
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = 2800;
  const ctx = canvas.getContext("2d") as Ctx | null;
  if (!ctx) throw new Error("canvas no disponible");

  const font = (weight: number, size: number) => {
    ctx.font = `${weight} ${size}px ${family}`;
  };
  const track = (px: number) => {
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`;
  };
  /** Achica la letra hasta que el texto quepa en `maxW`. */
  const fit = (weight: number, size: number, text: string, maxW: number) => {
    let px = size;
    font(weight, px);
    while (ctx.measureText(text).width > maxW && px > 24) {
      px -= 2;
      font(weight, px);
    }
    return px;
  };
  /** Parte un texto en líneas de hasta `maxW` (con la fuente ya puesta). */
  const wrap = (text: string, maxW: number) => {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxW) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines;
  };
  const card = (y: number, h: number) => {
    ctx.fillStyle = C.card;
    roundRect(ctx, PAD, y, W - 2 * PAD, h, 44);
    ctx.fill();
  };

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.textBaseline = "middle";
  let y = PAD;

  // Cabecera: marca, nombre y cuándo son las tasas.
  const mark = 84;
  drawMark(ctx, PAD, y, mark);
  font(600, 44);
  track(-1);
  ctx.fillStyle = C.fg;
  ctx.fillText("¿A Cómo?", PAD + mark + 24, y + mark / 2);
  track(0);
  font(400, 28);
  ctx.fillStyle = C.muted;
  ctx.textAlign = "right";
  ctx.fillText(s.stamp, W - PAD, y + mark / 2);
  ctx.textAlign = "left";
  y += mark + 44;

  const inner = W - 2 * PAD - 2 * CARD_PAD;
  const x = PAD + CARD_PAD;

  // El monto y sus conversiones.
  if (s.hasAmount) {
    const rowH = 100;
    const h = CARD_PAD + 36 + 20 + 116 + 40 + s.lines.length * rowH + 20;
    card(y, h);
    let cy = y + CARD_PAD;

    font(400, 32);
    ctx.fillStyle = C.muted;
    ctx.fillText(s.amountLabel, x, cy + 18);
    cy += 36 + 20;

    fit(500, 116, s.amountDisplay, inner);
    track(-3);
    ctx.fillStyle = C.fg;
    ctx.fillText(s.amountDisplay, x, cy + 58);
    track(0);
    cy += 116 + 40;

    for (const l of s.lines) {
      ctx.fillStyle = C.line;
      ctx.fillRect(x, cy, inner, 2);
      const mid = cy + rowH / 2;
      font(400, 34);
      ctx.fillStyle = C.muted;
      ctx.fillText(l.label, x, mid);
      const labelW = ctx.measureText(l.label).width;
      fit(500, 52, l.display, inner - labelW - 40);
      track(-1);
      ctx.fillStyle = C.fg;
      ctx.textAlign = "right";
      ctx.fillText(l.display, x + inner, mid);
      ctx.textAlign = "left";
      track(0);
      cy += rowH;
    }
    y += h + 24;
  } else if (s.sources.length) {
    // Sin monto: las tasas del día, en grande.
    const rowH = 112;
    const h = CARD_PAD + 36 + 12 + s.sources.length * rowH + 8;
    card(y, h);
    let cy = y + CARD_PAD;
    font(400, 32);
    ctx.fillStyle = C.muted;
    ctx.fillText("Tasas de hoy", x, cy + 18);
    cy += 36 + 12;
    s.sources.forEach((src, i) => {
      if (i > 0) {
        ctx.fillStyle = C.line;
        ctx.fillRect(x, cy, inner, 2);
      }
      const mid = cy + rowH / 2;
      font(400, 36);
      ctx.fillStyle = C.muted;
      ctx.fillText(src.name, x, mid);
      font(500, 60);
      track(-2);
      ctx.fillStyle = C.fg;
      ctx.textAlign = "right";
      ctx.fillText(`${fmtRate(src.rate)} Bs`, x + inner, mid);
      ctx.textAlign = "left";
      track(0);
      cy += rowH;
    });
    y += h + 24;
  }

  // USDT vs. dólar BCV en una frase.
  if (s.savings) {
    const sp = 48;
    font(400, 30);
    const detail = wrap(s.savings.detail, W - 2 * PAD - 2 * sp);
    const h = sp + 34 + 16 + 100 + 24 + detail.length * 42 + sp - 8;
    card(y, h);
    let cy = y + sp;
    font(400, 32);
    ctx.fillStyle = C.muted;
    ctx.fillText(s.savings.headline, PAD + sp, cy + 17);
    cy += 34 + 16;
    font(500, 100);
    track(-3);
    ctx.fillStyle = s.savings.good ? BRAND_GREEN : C.fg;
    ctx.fillText(s.savings.value, PAD + sp, cy + 50);
    track(0);
    cy += 100 + 24;
    font(400, 30);
    ctx.fillStyle = C.muted;
    for (const line of detail) {
      ctx.fillText(line, PAD + sp, cy + 15);
      cy += 42;
    }
    y += h + 24;
  }

  // De dónde salen las tasas y de cuándo son.
  y += 16;
  font(400, 28);
  ctx.fillStyle = C.muted;
  for (const src of s.sources) {
    for (const line of wrap(`• ${sourceLine(src, false)}`, W - 2 * PAD)) {
      ctx.fillText(line, PAD, y + 14);
      y += 42;
    }
  }

  // Pie: dónde verlo y la advertencia de siempre.
  y += 28;
  ctx.fillStyle = C.line;
  ctx.fillRect(PAD, y, W - 2 * PAD, 2);
  y += 40;
  font(500, 28);
  ctx.fillStyle = C.fg;
  ctx.fillText(site, PAD, y + 14);
  font(400, 26);
  ctx.fillStyle = C.muted;
  ctx.textAlign = "right";
  ctx.fillText("Valores referenciales", W - PAD, y + 14);
  ctx.textAlign = "left";
  y += 28 + PAD;

  const out = document.createElement("canvas");
  out.width = W;
  out.height = Math.ceil(y);
  out.getContext("2d")?.drawImage(canvas, 0, 0);
  return new Promise((resolve, reject) =>
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("no se pudo crear la imagen"))),
      "image/png",
    ),
  );
}

/** La marca (mismo dibujo que components/logo.tsx). */
function drawMark(ctx: Ctx, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 32, size / 32);
  ctx.fillStyle = BRAND_GREEN;
  roundRect(ctx, 0, 0, 32, 32, 9);
  ctx.fill();
  ctx.translate(16, 16);
  ctx.rotate(Math.PI);
  ctx.translate(-16, -16);
  ctx.strokeStyle = BRAND_INK;
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D(GLYPH_PATH));
  ctx.fillStyle = BRAND_INK;
  ctx.beginPath();
  ctx.arc(16, 24, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** roundRect con respaldo para navegadores que no lo traen. */
function roundRect(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
