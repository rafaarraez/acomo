"use client";

import { useEffect, useRef, useState } from "react";
import Sheet from "@/components/sheet";
import { renderShareImage } from "@/lib/share-image";
import { shareText, type Summary } from "@/lib/summary";

/**
 * "Compartir cálculo": abre una hoja con la imagen del cálculo lista para
 * mandar (WhatsApp, Instagram…) y, además, el mismo cálculo como texto.
 *
 * La imagen se genera al abrir la hoja y no al tocar "Compartir imagen":
 * iOS solo deja llamar a navigator.share() justo después de un toque, y si
 * en medio se espera a que se dibuje la imagen, lo rechaza.
 */
export default function ShareSheet({ summary }: { summary: Summary }) {
  const [open, setOpen] = useState(false);
  // Lo que se comparte es una foto del momento en que se abrió la hoja: si
  // las tasas se refrescan mientras está abierta, imagen y texto no cambian.
  const [snap, setSnap] = useState<Summary | null>(null);
  const [image, setImage] = useState<{ url: string; file: File } | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // Si se abre dos veces seguidas, solo vale la imagen de la última vez.
  const run = useRef(0);

  // Libera la imagen anterior cuando se reemplaza o al desmontar.
  useEffect(() => {
    return () => {
      if (image) URL.revokeObjectURL(image.url);
    };
  }, [image]);

  async function openSheet() {
    setSnap(summary);
    setImage(null);
    setFailed(false);
    setNote(null);
    setOpen(true);
    const id = ++run.current;
    try {
      const blob = await renderShareImage(summary, window.location.host);
      if (id !== run.current) return;
      const file = new File([blob], "a-como.png", { type: "image/png" });
      setImage({ url: URL.createObjectURL(blob), file });
    } catch {
      if (id === run.current) setFailed(true); // sin imagen queda el texto
    }
  }

  function flash(msg: string) {
    setNote(msg);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), 2200);
  }

  const text = snap ? shareText(snap) : "";
  const canShareFiles =
    !!image &&
    typeof navigator !== "undefined" &&
    !!navigator.canShare?.({ files: [image.file] });

  async function shareImage() {
    if (!image) return;
    if (canShareFiles) {
      try {
        await navigator.share({ files: [image.file], title: "¿A Cómo?" });
      } catch {
        /* el usuario canceló */
      }
      return;
    }
    // Sin menú de compartir archivos (p. ej. Chrome en Linux): se descarga.
    const a = document.createElement("a");
    a.href = image.url;
    a.download = image.file.name;
    a.click();
    flash("Imagen descargada");
  }

  async function sendText() {
    const url = window.location.origin;
    if (navigator.share) {
      try {
        await navigator.share({ title: "¿A Cómo?", text, url });
      } catch {
        /* el usuario canceló */
      }
      return;
    }
    // Sin menú nativo: WhatsApp Web con el texto listo.
    window.open(
      `https://wa.me/?text=${encodeURIComponent(`${text}\n\n${url}`)}`,
      "_blank",
      "noopener,noreferrer",
    );
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(
        `${text}\n\n${window.location.origin}`,
      );
      flash("Texto copiado");
    } catch {
      flash("No se pudo copiar");
    }
  }

  return (
    <>
      <button
        onClick={openSheet}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground px-5 text-[15px] font-medium text-background shadow-[0_8px_20px_-8px_rgb(0_0_0/0.4)] transition hover:opacity-90 active:scale-[0.99]"
      >
        <ShareIcon className="h-4 w-4" />
        Compartir cálculo
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Compartir cálculo"
        subtitle="Como imagen o como texto."
      >
        <div className="mt-5 flex justify-center rounded-2xl bg-surface p-3">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- es un blob local, no pasa por next/image
            <img
              src={image.url}
              alt="Vista previa de la imagen del cálculo"
              className="max-h-[42dvh] w-auto rounded-xl shadow-lg"
            />
          ) : failed ? (
            <p className="px-4 py-10 text-center text-[13px] text-muted">
              No se pudo crear la imagen. Puedes compartirlo como texto.
            </p>
          ) : (
            <div
              role="status"
              aria-label="Creando la imagen"
              className="aspect-[4/5] max-h-[42dvh] w-56 animate-pulse rounded-xl bg-border motion-reduce:animate-none"
            />
          )}
        </div>

        <button
          type="button"
          onClick={shareImage}
          disabled={!image}
          className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90 disabled:opacity-40"
        >
          {canShareFiles || !image ? (
            <>
              <ShareIcon className="h-4 w-4" />
              Compartir imagen
            </>
          ) : (
            <>
              <DownloadIcon className="h-4 w-4" />
              Descargar imagen
            </>
          )}
        </button>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={sendText}
            className="h-11 rounded-full bg-surface text-[14px] font-medium transition hover:bg-border"
          >
            Enviar texto
          </button>
          <button
            type="button"
            onClick={copyText}
            className="h-11 rounded-full bg-surface text-[14px] font-medium transition hover:bg-border"
          >
            Copiar texto
          </button>
        </div>

        <p
          aria-live="polite"
          className="mt-3 h-4 text-center text-[12px] text-positive"
        >
          {note}
        </p>
      </Sheet>
    </>
  );
}

function ShareIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
      <path d="M16 6l-4-4-4 4" />
      <path d="M12 2v14" />
    </svg>
  );
}

function DownloadIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 4v11" />
      <path d="M7.5 10.5 12 15l4.5-4.5" />
      <path d="M5 19.5h14" />
    </svg>
  );
}
