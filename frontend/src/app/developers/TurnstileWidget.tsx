"use client";

import { RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

interface TurnstileAPI {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "auto" | "light" | "dark";
      language?: string;
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileAPI;
  }
}

const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function ensureTurnstileScript(): Promise<TurnstileAPI> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile requires browser runtime"));
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-cl-turnstile="true"]');
    const onReady = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        reject(new Error("Turnstile global unavailable"));
      }
    };
    const onFail = () => reject(new Error("Failed to load Cloudflare Turnstile"));
    if (existing) {
      existing.addEventListener("load", onReady, { once: true });
      existing.addEventListener("error", onFail, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.dataset.clTurnstile = "true";
    script.addEventListener("load", onReady, { once: true });
    script.addEventListener("error", onFail, { once: true });
    document.head.appendChild(script);
  });
}

export interface TurnstileWidgetProps {
  readonly siteKey: string;
  readonly resetCounter: number;
  readonly onTokenChange: (token: string) => void;
}

export function TurnstileWidget({ siteKey, resetCounter, onTokenChange }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "verified" | "error">("loading");
  const [reloadNonce, setReloadNonce] = useState(0);

  const renderWidget = useCallback(async () => {
    if (!siteKey) return;
    setStatus("loading");
    onTokenChange("");
    try {
      const api = await ensureTurnstileScript();
      const target = containerRef.current;
      if (!target) return;
      if (widgetIdRef.current) {
        api.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
      widgetIdRef.current = api.render(target, {
        sitekey: siteKey,
        theme: "auto",
        language: "es",
        callback: (token: string) => {
          setStatus("verified");
          onTokenChange(token);
        },
        "expired-callback": () => {
          setStatus("ready");
          onTokenChange("");
        },
        "error-callback": () => {
          setStatus("error");
          onTokenChange("");
        },
      });
      setStatus("ready");
    } catch {
      setStatus("error");
      onTokenChange("");
    }
  }, [siteKey, onTokenChange]);

  useEffect(() => {
    if (!siteKey) return;
    void renderWidget();
    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, reloadNonce, renderWidget]);

  useEffect(() => {
    if (!siteKey || resetCounter === 0) return;
    if (widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
      setStatus("ready");
      onTokenChange("");
    }
  }, [siteKey, resetCounter, onTokenChange]);

  if (!siteKey) {
    return null;
  }

  let statusLabel = "Verificación Cloudflare Turnstile";
  if (status === "verified") {
    statusLabel = "Cloudflare Turnstile verificado";
  } else if (status === "error") {
    statusLabel = "Error al cargar Cloudflare Turnstile";
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-(--cl-border)/60 bg-(--cl-bg) p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-(--cl-text)">
          <ShieldCheck
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 ${status === "verified" ? "text-(--cl-live)" : "text-(--cl-muted)"}`}
          />
          <span>{statusLabel}</span>
        </div>
        {status === "error" ? (
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-(--cl-border) px-2.5 text-[11px] font-semibold text-(--cl-text)"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            <span>Reintentar</span>
          </button>
        ) : null}
      </div>
      <div ref={containerRef} className="min-h-16" />
    </div>
  );
}
