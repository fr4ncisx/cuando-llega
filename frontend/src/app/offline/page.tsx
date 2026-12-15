import { RefreshCw, WifiOff } from "lucide-react";
import Link from "next/link";

export default function OfflinePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--cl-border)]/60 bg-[var(--cl-surface)] text-[var(--cl-accent)]">
        <WifiOff aria-hidden="true" className="h-7 w-7" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-2xl font-bold">Sin conexión a internet</h1>
        <p className="max-w-[280px] text-xs leading-relaxed text-[var(--cl-muted)]">
          Revisá tu señal de datos o Wi-Fi y volvé a cargar para ver las próximas salidas.
        </p>
      </div>
      <Link
        href="/"
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--cl-accent)] px-5 text-sm font-bold text-[var(--cl-accent-fg)]"
      >
        <RefreshCw aria-hidden="true" className="h-4 w-4" />
        <span>Volver a intentar</span>
      </Link>
    </main>
  );
}
