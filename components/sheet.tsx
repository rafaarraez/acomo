"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Hoja inferior (en escritorio, ventana centrada) sobre un <dialog> nativo:
 * atrapa el foco, cierra con Esc y oscurece el fondo. Tocar fuera la cierra.
 * La usan la guía de instalación y la de compartir.
 */
export default function Sheet({
  open,
  onClose,
  icon,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // El foco va a la hoja y no a su primer botón (la X), para que no
      // aparezca resaltada al abrir. Tab sigue llegando a todo.
      d.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby={titleId}
      tabIndex={-1}
      className="m-0 outline-none mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-[1.75rem] border-0 bg-card p-0 text-foreground backdrop:bg-black/50 open:animate-[rise_0.3s_ease-out] motion-reduce:open:animate-none sm:m-auto sm:max-w-md sm:rounded-[1.75rem]"
    >
      <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-6 sm:pt-6">
        <div
          aria-hidden
          className="mx-auto mb-4 h-1 w-10 rounded-full bg-border sm:hidden"
        />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {icon}
            <div>
              <h2
                id={titleId}
                className="text-[17px] font-semibold tracking-tight"
              >
                {title}
              </h2>
              {subtitle && <p className="text-[13px] text-muted">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="-mr-1.5 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground"
          >
            <svg
              aria-hidden
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {children}
      </div>
    </dialog>
  );
}
