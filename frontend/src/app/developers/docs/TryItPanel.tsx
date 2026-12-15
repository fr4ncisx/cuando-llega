"use client";

import { Play } from "lucide-react";
import { useRef, useState } from "react";
import { buildDeveloperSecurityHeaders } from "@/domain/device-fingerprint";
import { buildQueryString, statusTone, type OpenApiParameter } from "./openapi-model";

const MIN_INTERVAL_MS = 1000;
const MAX_BODY_CHARS = 20000;
const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)] px-3 text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)]";

interface TryResult {
  status: number;
  headers: Array<[string, string]>;
  body: string;
  elapsedMs: number;
}

const SHOWN_HEADERS = ["x-ratelimit-limit", "x-ratelimit-remaining", "retry-after", "content-type"];

const TONE_CLASS = {
  ok: "text-[var(--cl-live)]",
  warn: "text-[var(--cl-accent)]",
  error: "text-[var(--cl-danger)]",
} as const;

export interface TryItPanelProps {
  readonly path: string;
  readonly parameters: readonly OpenApiParameter[];
  readonly apiKey: string;
  readonly onQueryChange: (query: string) => void;
}

export function TryItPanel({ path, parameters, apiKey, onQueryChange }: TryItPanelProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<TryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastRunRef = useRef(0);

  const updateValue = (name: string, value: string) => {
    const next = { ...values, [name]: value };
    setValues(next);
    onQueryChange(buildQueryString(next));
  };

  const run = async () => {
    setError(null);
    if (!apiKey.startsWith("cl_dev_")) {
      setError("Pegá tu clave API con prefijo cl_dev_ en el campo superior para probar.");
      return;
    }
    const now = Date.now();
    if (now - lastRunRef.current < MIN_INTERVAL_MS) {
      setError("Esperá un segundo entre pruebas para no consumir tu cuota.");
      return;
    }
    lastRunRef.current = now;
    setRunning(true);
    const startedAt = performance.now();
    try {
      const securityHeaders = await buildDeveloperSecurityHeaders();
      const res = await fetch(`${path}${buildQueryString(values)}`, {
        headers: { "X-API-Key": apiKey, ...securityHeaders },
        cache: "no-store",
      });
      const text = await res.text();
      let body = text;
      try {
        body = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        body = text;
      }
      const headers = SHOWN_HEADERS.flatMap((name): Array<[string, string]> => {
        const value = res.headers.get(name);
        return value ? [[name, value]] : [];
      });
      setResult({
        status: res.status,
        headers,
        body: body.length > MAX_BODY_CHARS ? `${body.slice(0, MAX_BODY_CHARS)}\n...` : body,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
    } catch {
      setResult(null);
      setError("No se pudo completar la solicitud. Revisá tu conexión.");
    } finally {
      setRunning(false);
    }
  };

  const tone = result ? statusTone(String(result.status)) : "ok";
  const toneClass = TONE_CLASS[tone];

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)] p-3">
      {parameters.length > 0 ? (
        <div className="flex flex-col gap-2.5">
          {parameters.map((param) => {
            const id = `try-${path.replaceAll("/", "-")}-${param.name}`;
            const options = param.schema.enum;
            return (
              <div key={param.name} className="flex flex-col gap-1">
                <label htmlFor={id} className="text-xs font-semibold text-[var(--cl-text)]">
                  {param.name}
                </label>
                {options ? (
                  <select
                    id={id}
                    value={values[param.name] ?? ""}
                    onChange={(e) => updateValue(param.name, e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Por defecto</option>
                    {options.map((opt) => (
                      <option key={String(opt)} value={String(opt)}>
                        {String(opt)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    type="text"
                    value={values[param.name] ?? ""}
                    placeholder={String(param.schema.default ?? "")}
                    onChange={(e) => updateValue(param.name, e.target.value)}
                    className={INPUT_CLASS}
                  />
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => void run()}
        disabled={running}
        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[var(--cl-accent)] px-4 text-sm font-bold text-[var(--cl-accent-fg)] disabled:opacity-60"
      >
        <Play aria-hidden="true" className="h-4 w-4" />
        <span>{running ? "Enviando..." : "Enviar prueba"}</span>
      </button>
      <p className="text-[11px] text-[var(--cl-muted)]">
        Consume 1 solicitud de tu cuota (máximo 1 prueba por segundo).
      </p>

      {error ? (
        <p role="alert" className="rounded-lg border border-[var(--cl-danger)] px-3 py-2 text-xs text-[var(--cl-text)]">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="flex min-w-0 flex-col gap-2" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-xs font-bold">
            <span className={toneClass}>HTTP {result.status}</span>
            <span className="font-mono text-[11px] font-medium text-[var(--cl-muted)]">{result.elapsedMs} ms</span>
          </div>
          {result.headers.length > 0 ? (
            <ul className="flex flex-col gap-0.5 font-mono text-[11px] text-[var(--cl-muted)]">
              {result.headers.map(([name, value]) => (
                <li key={name}>
                  <span className="font-semibold text-[var(--cl-text)]">{name}</span> {value}
                </li>
              ))}
            </ul>
          ) : null}
          <pre
            tabIndex={0}
            aria-label="Respuesta del servidor"
            className="max-h-64 overflow-auto rounded-lg border border-[var(--cl-border)]/50 bg-[var(--cl-surface)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--cl-text)]"
          >
            <code>{result.body}</code>
          </pre>
        </div>
      ) : null}
    </div>
  );
}
