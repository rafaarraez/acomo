"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { LogoMark } from "@/components/logo";
import Segmented from "@/components/segmented";

/**
 * Enseña a instalar la PWA. Tres piezas:
 *  - Un aviso flotante (solo en teléfonos, si no está instalada y no lo
 *    cerraron hace poco). En Android/Chrome instala directo con el diálogo
 *    nativo; en iPhone, donde no se puede instalar desde la página, abre la guía.
 *  - La guía paso a paso (iPhone / Android) en una hoja inferior.
 *  - Un enlace "Instalar la app" para abrir la guía cuando quieras.
 * Dentro de la app ya instalada no se muestra nada.
 */

type Platform = "ios" | "android" | "other";
type Tab = "ios" | "android";

/** Chrome/Edge/Samsung: el evento para instalar con el diálogo nativo. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// --- Estado del navegador, fuera de React -----------------------------------
// `beforeinstallprompt` puede dispararse antes de que este componente se monte,
// así que se escucha apenas carga el módulo y React lo lee con
// useSyncExternalStore.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Sin el mini-aviso propio de Chrome: lo ofrecemos nosotros.
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    emit();
  });
}

const STANDALONE = "(display-mode: standalone)";

function subscribe(cb: () => void) {
  listeners.add(cb);
  const mq = window.matchMedia(STANDALONE);
  mq.addEventListener("change", cb);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener("change", cb);
  };
}

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS se presenta como Mac: lo delata la pantalla táctil.
  if (
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  )
    return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

/** "plataforma:instalada" como texto, para que el snapshot sea estable. */
function envSnapshot(): string {
  const standalone =
    window.matchMedia(STANDALONE).matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return `${detectPlatform()}:${standalone ? 1 : 0}`;
}

/** En el servidor (y al hidratar) no sabemos nada: no se pinta. */
const noEnv = () => null;

// --- "No me lo muestres más" (por 30 días) ----------------------------------
const DISMISS_KEY = "dac:install-dismissed";
const DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return at > 0 && Date.now() - at < DISMISS_MS;
  } catch {
    return false;
  }
}

function rememberDismiss() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    /* sin persistencia: volverá a salir la próxima vez */
  }
}

/* -------------------------------------------------------------------------- */

export default function InstallGuide({
  className = "",
}: {
  className?: string;
}) {
  const env = useSyncExternalStore(subscribe, envSnapshot, noEnv);
  const installEvent = useSyncExternalStore(
    subscribe,
    () => deferredPrompt,
    noEnv,
  );
  const [open, setOpen] = useState(false);
  const [banner, setBanner] = useState(false);

  const [platform, standalone] = (env ?? "other:1").split(":") as [
    Platform,
    string,
  ];
  const installed = standalone === "1";
  const phone = platform !== "other";

  // El aviso espera un momento: primero que se vean las tasas.
  useEffect(() => {
    if (!env || installed || !phone) return;
    const id = setTimeout(() => {
      if (!recentlyDismissed()) setBanner(true);
    }, 2500);
    return () => clearTimeout(id);
  }, [env, installed, phone]);

  if (!env || installed) return null;

  function openGuide() {
    setOpen(true);
    setBanner(false);
    rememberDismiss();
  }

  function closeBanner() {
    setBanner(false);
    rememberDismiss();
  }

  async function install() {
    const p = deferredPrompt;
    if (!p) return openGuide();
    await p.prompt();
    const { outcome } = await p.userChoice;
    // Cada evento sirve una sola vez.
    deferredPrompt = null;
    emit();
    if (outcome === "accepted") {
      setBanner(false);
      setOpen(false);
    } else {
      rememberDismiss();
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openGuide}
        className={`inline-flex h-9 items-center gap-2 rounded-full bg-card px-3.5 text-[13px] font-medium text-foreground shadow-sm ring-1 ring-[var(--card-border)] transition hover:opacity-80 ${className}`}
      >
        <PhoneIcon className="h-4 w-4" />
        Instalar la app
      </button>

      {banner && (
        <aside
          aria-label="Instalar la app"
          className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-md animate-[rise_0.35s_ease-out] motion-reduce:animate-none"
        >
          <div className="flex items-center gap-3 rounded-[1.25rem] bg-card p-3 pr-2 ring-1 ring-[var(--card-border)] shadow-[0_16px_40px_-12px_rgb(0_0_0/0.45)]">
            <LogoMark className="h-10 w-10 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-medium leading-tight">
                Instala ¿A Cómo?
              </p>
              <p className="mt-0.5 text-[12px] leading-tight text-muted">
                Ábrela en un toque, incluso sin señal.
              </p>
            </div>
            <button
              type="button"
              onClick={installEvent ? install : openGuide}
              className="h-9 shrink-0 rounded-full bg-foreground px-4 text-[13px] font-medium text-background transition hover:opacity-85"
            >
              {installEvent ? "Instalar" : "Ver cómo"}
            </button>
            <button
              type="button"
              onClick={closeBanner}
              aria-label="Cerrar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        </aside>
      )}

      <GuideSheet
        open={open}
        onClose={() => setOpen(false)}
        // En computador, Android primero: es lo que usa la mayoría en Venezuela.
        initialTab={platform === "ios" ? "ios" : "android"}
        canInstall={!!installEvent}
        onInstall={install}
      />
    </>
  );
}

/* -------------------------------------------------------------------------- */

function GuideSheet({
  open,
  onClose,
  initialTab,
  canInstall,
  onInstall,
}: {
  open: boolean;
  onClose: () => void;
  initialTab: Tab;
  canInstall: boolean;
  onInstall: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>(initialTab);

  // <dialog> nativo: atrapa el foco, cierra con Esc y oscurece el fondo.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      // Tocar fuera de la hoja (el fondo oscuro) la cierra.
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby="install-title"
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-[1.75rem] border-0 bg-card p-0 text-foreground backdrop:bg-black/50 open:animate-[rise_0.3s_ease-out] motion-reduce:open:animate-none sm:m-auto sm:max-w-md sm:rounded-[1.75rem]"
    >
      <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-6 sm:pt-6">
        <div
          aria-hidden
          className="mx-auto mb-4 h-1 w-10 rounded-full bg-border sm:hidden"
        />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <LogoMark className="h-11 w-11 shrink-0" />
            <div>
              <h2
                id="install-title"
                className="text-[17px] font-semibold tracking-tight"
              >
                Instala ¿A Cómo?
              </h2>
              <p className="text-[13px] text-muted">
                En tu pantalla de inicio, como cualquier app.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="-mr-1.5 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface hover:text-foreground"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <ul className="mt-5 grid grid-cols-3 gap-2 text-center text-[12px] leading-tight text-muted">
          <Perk icon={<BoltIcon className="h-4 w-4" />}>Abre en un toque</Perk>
          <Perk icon={<ExpandIcon className="h-4 w-4" />}>
            Pantalla completa
          </Perk>
          <Perk icon={<OfflineIcon className="h-4 w-4" />}>
            Funciona sin señal
          </Perk>
        </ul>

        {canInstall && (
          <div className="mt-5">
            <button
              type="button"
              onClick={onInstall}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90"
            >
              <DownloadIcon className="h-4 w-4" />
              Instalar ahora
            </button>
            <p className="mt-2 text-center text-[12px] text-muted">
              Tu navegador la instala directo. O hazlo a mano:
            </p>
          </div>
        )}

        <Segmented
          className="mt-5"
          label="Tu teléfono"
          value={tab}
          onChange={setTab}
          options={[
            { value: "ios", label: "iPhone" },
            { value: "android", label: "Android" },
          ]}
        />

        <ol className="mt-5 space-y-4">
          {(tab === "ios" ? IOS_STEPS : ANDROID_STEPS).map((s, i) => (
            <li key={`${tab}-${i}`} className="flex gap-3">
              <span className="tnum flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-[13px] font-medium">
                {i + 1}
              </span>
              <div className="min-w-0 pt-1">
                <p className="text-[14px] leading-snug">{s.title}</p>
                {s.hint && (
                  <p className="mt-1 text-[12px] leading-relaxed text-muted">
                    {s.hint}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 h-11 w-full rounded-full bg-surface text-[14px] font-medium transition hover:bg-border"
        >
          Entendido
        </button>
      </div>
    </dialog>
  );
}

function Perk({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-col items-center gap-1.5 rounded-xl bg-surface px-2 py-3">
      <span className="text-foreground">{icon}</span>
      {children}
    </li>
  );
}

/* -------------------------------------------------------------------------- */
/* Pasos                                                                      */
/* -------------------------------------------------------------------------- */

/** Un nombre de botón o de opción tal como sale en el teléfono. */
function K({ children }: { children: ReactNode }) {
  return <span className="font-medium">{children}</span>;
}

/** Ícono dentro del texto de un paso, a la altura de la letra. */
function Inline({ children }: { children: ReactNode }) {
  return (
    <span className="mx-0.5 inline-flex h-5 w-5 translate-y-[3px] items-center justify-center rounded-md bg-surface align-baseline">
      {children}
    </span>
  );
}

type Step = { title: ReactNode; hint?: ReactNode };

// Textos de iOS en español latino ("Agregar a inicio"). En iOS 26 el botón de
// Compartir pasó al menú ••• y apareció "Abrir como app web" (activado por
// defecto: si se apaga, queda como marcador de Safari).
const IOS_STEPS: Step[] = [
  {
    title: (
      <>
        Ábrela en <K>Safari</K>.
      </>
    ),
    hint: "Si llegaste desde Instagram, X o WhatsApp, busca en su menú la opción “Abrir en Safari”.",
  },
  {
    title: (
      <>
        Toca <K>Compartir</K>{" "}
        <Inline>
          <ShareIcon className="h-3.5 w-3.5" />
        </Inline>
      </>
    ),
    hint: "En iOS 26 está dentro del botón ••• junto a la barra de direcciones.",
  },
  {
    title: (
      <>
        Baja y elige <K>Agregar a inicio</K>{" "}
        <Inline>
          <PlusSquareIcon className="h-3.5 w-3.5" />
        </Inline>
      </>
    ),
  },
  {
    title: (
      <>
        Deja activado <K>Abrir como app web</K> y toca <K>Agregar</K>.
      </>
    ),
    hint: "Si no ves esa opción (iOS 18 o anterior), solo toca Agregar.",
  },
];

const ANDROID_STEPS: Step[] = [
  {
    title: (
      <>
        Ábrela en <K>Chrome</K>.
      </>
    ),
    hint: "Si llegaste desde Instagram, X o WhatsApp, toca ⋮ y elige “Abrir en el navegador”.",
  },
  {
    title: (
      <>
        Toca el menú{" "}
        <Inline>
          <DotsIcon className="h-3.5 w-3.5" />
        </Inline>{" "}
        arriba a la derecha.
      </>
    ),
  },
  {
    title: (
      <>
        Elige <K>Instalar app</K> o <K>Agregar a la pantalla principal</K>.
      </>
    ),
  },
  {
    title: (
      <>
        Confirma con <K>Instalar</K>.
      </>
    ),
    hint: "Queda en tu pantalla de inicio y en el cajón de apps.",
  },
];

/* -------------------------------------------------------------------------- */
/* Íconos                                                                     */
/* -------------------------------------------------------------------------- */

function Svg({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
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
      {children}
    </svg>
  );
}

function PhoneIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect x="6" y="2.5" width="12" height="19" rx="3" />
      <path d="M11 18.5h2" />
    </Svg>
  );
}

function XIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

/** El de iOS: cuadrado abierto con una flecha hacia arriba. */
function ShareIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M12 3v12" />
      <path d="M8 7l4-4 4 4" />
      <path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5v7A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H16" />
    </Svg>
  );
}

function PlusSquareIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </Svg>
  );
}

/** El menú ⋮ de Chrome en Android. */
function DotsIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  );
}

function DownloadIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M12 4v11" />
      <path d="M7.5 10.5 12 15l4.5-4.5" />
      <path d="M5 19.5h14" />
    </Svg>
  );
}

function BoltIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M13 2.5 5 13.5h6l-1 8 8-11h-6l1-8Z" />
    </Svg>
  );
}

function ExpandIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
    </Svg>
  );
}

function OfflineIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M2 8.5a15 15 0 0 1 5-2.9M10.5 5a15 15 0 0 1 11.5 3.5" />
      <path d="M5 12a10 10 0 0 1 3.4-2M15 10a10 10 0 0 1 4 2" />
      <path d="M8.5 15.5a5 5 0 0 1 7 0" />
      <path d="M12 19.5h.01" />
      <path d="M3 3l18 18" />
    </Svg>
  );
}
