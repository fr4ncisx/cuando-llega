"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "var(--cl-bg, #000000)",
          color: "var(--cl-text, #F8FAFC)",
          fontFamily: "system-ui, sans-serif",
          padding: "1.5rem",
        }}
      >
        <main style={{ maxWidth: "320px", textAlign: "center" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "52px",
              height: "52px",
              borderRadius: "16px",
              border: "1px solid var(--cl-border, #64748B)",
              marginBottom: "1rem",
              color: "var(--cl-accent, #FBBF24)",
            }}
          >
            <AlertTriangle aria-hidden="true" size={26} />
          </div>
          <h1 style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 0.5rem" }}>
            Tuvimos un problema inesperado
          </h1>
          <p style={{ fontSize: "0.875rem", color: "var(--cl-muted, #94A3B8)", margin: "0 0 1.25rem" }}>
            Volvé a intentarlo para seguir viendo los horarios entre Santa Fe y Paraná.
          </p>
          <button
            type="button"
            onClick={() => {
              reset();
              if (typeof window !== "undefined") {
                window.location.assign("/");
              }
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              minHeight: "48px",
              padding: "0 1.25rem",
              borderRadius: "12px",
              border: "none",
              cursor: "pointer",
              fontWeight: 700,
              fontSize: "0.875rem",
              backgroundColor: "var(--cl-accent, #FBBF24)",
              color: "var(--cl-accent-fg, #000000)",
            }}
          >
            <RefreshCw aria-hidden="true" size={16} />
            <span>Recargar aplicación</span>
          </button>
        </main>
      </body>
    </html>
  );
}
