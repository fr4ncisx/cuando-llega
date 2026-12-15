"use client";

import { AlertTriangle, Home, RefreshCw } from "lucide-react";
import Link from "next/link";

export default function RouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--cl-border)]/60 bg-[var(--cl-surface)] text-[var(--cl-accent)]">
        <AlertTriangle aria-hidden="true" className="h-7 w-7" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-2xl font-bold">Algo salió mal</h1>
        <p className="max-w-[280px] text-xs leading-relaxed text-[var(--cl-muted)]">
          No pudimos mostrar esta pantalla en este momento. Probá recargar en unos segundos.
        </p>
      </div>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-bold text-[var(--cl-accent-fg)]"
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          <span>Reintentar</span>
        </button>
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] px-4 text-sm font-semibold text-[var(--cl-text)]"
        >
          <Home aria-hidden="true" className="h-4 w-4" />
          <span>Inicio</span>
        </Link>
      </div>
    </main>
  );
}
