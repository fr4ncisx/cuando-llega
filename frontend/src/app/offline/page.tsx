"use client";

import { RefreshCw, WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="cl-hero-surface inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--cl-accent)]/40 text-[var(--cl-accent)]">
        <WifiOff aria-hidden="true" className="h-7 w-7" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-2xl font-bold">Sin conexión a internet</h1>
        <p className="max-w-[340px] text-sm leading-relaxed text-[var(--cl-muted)]">
          Revisá tu señal de datos o Wi-Fi y volvé a cargar para ver las próximas salidas.
        </p>
      </div>
      <a
        href="/"
        onClick={(event) => {
          event.preventDefault();
          if (typeof window !== "undefined") {
            if (window.navigator.onLine) {
              window.location.assign("/");
            } else {
              window.location.reload();
            }
          }
        }}
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--cl-accent)] px-5 text-sm font-bold text-[var(--cl-accent-fg)]"
      >
        <RefreshCw aria-hidden="true" className="h-4 w-4" />
        <span>Volver a intentar</span>
      </a>
    </main>
  );
}
