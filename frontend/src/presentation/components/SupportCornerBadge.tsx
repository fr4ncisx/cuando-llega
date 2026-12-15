"use client";

import { useEffect, useState } from "react";
import {
  APP_VERSION,
  ensureClientSupportHash,
  readStoredClientHash,
} from "@/domain/client-support";

interface SupportCornerBadgeProps {
  variant?: "corner" | "card";
}

export function SupportCornerBadge({ variant = "corner" }: SupportCornerBadgeProps) {
  const [clientHash, setClientHash] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const local = readStoredClientHash();
    if (local) {
      setClientHash(local);
    }
    void ensureClientSupportHash().then((resolved) => {
      if (active && resolved) {
        setClientHash(resolved);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  if (variant === "card") {
    return (
      <section
        aria-label="Identificador técnico del dispositivo"
        className="flex flex-col gap-2 rounded-2xl border border-[var(--cl-border)]/45 bg-[var(--cl-surface)] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-[var(--cl-text)]">Identificador técnico</h4>
          <span className="font-mono text-[11px] font-semibold text-[var(--cl-muted)]">
            {APP_VERSION}
          </span>
        </div>
        <code className="break-all rounded-xl border border-[var(--cl-border)]/45 bg-[var(--cl-bg)] px-3 py-2 font-mono text-[11px] leading-snug text-[var(--cl-muted)]">
          {clientHash ?? "Generando identificador..."}
        </code>
      </section>
    );
  }

  return (
    <span
      title={clientHash ? `${APP_VERSION} ${clientHash}` : APP_VERSION}
      className="shrink-0 font-mono text-[10px] font-medium text-[var(--cl-muted)]"
    >
      {APP_VERSION}
    </span>
  );
}
