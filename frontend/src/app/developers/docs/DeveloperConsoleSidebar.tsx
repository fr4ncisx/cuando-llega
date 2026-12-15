"use client";

import { Check, Copy } from "lucide-react";
import * as m from "motion/react-m";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PUBLIC_ENDPOINTS } from "./DeveloperDocsSections";
import { buildSnippet, type SnippetLang } from "./openapi-model";
import { TryItPanel } from "./TryItPanel";

const SNIPPET_LANGS: ReadonlyArray<readonly [SnippetLang, string]> = [
  ["curl", "curl"],
  ["javascript", "JavaScript"],
  ["python", "Python"],
];

export function DeveloperConsoleSidebar({
  activeEndpointSlug,
  onSelectEndpoint,
  apiKey,
  onApiKeyChange,
  origin,
  showAccountHint = false,
}: Readonly<{
  activeEndpointSlug: string;
  onSelectEndpoint: (slug: string) => void;
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  origin: string;
  showAccountHint?: boolean;
}>) {
  const [lang, setLang] = useState<SnippetLang>("curl");
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);

  const activeEndpoint = useMemo(
    () => PUBLIC_ENDPOINTS.find((e) => e.slug === activeEndpointSlug) ?? PUBLIC_ENDPOINTS[0]!,
    [activeEndpointSlug],
  );
  const keyForSnippet = apiKey.startsWith("cl_dev_") ? apiKey : "cl_dev_tu_api_key";
  const snippet = buildSnippet(lang, origin, activeEndpoint.path, query, keyForSnippet);

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <aside
      aria-label="Probar solicitud API"
      className="flex flex-col gap-4 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-5 lg:sticky lg:top-6"
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--cl-text)]">Probar solicitud</h2>
          <span className="rounded-md bg-[var(--cl-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--cl-muted)]">
            GET {activeEndpoint.path}
          </span>
        </div>
        <div role="tablist" aria-label="Endpoint para probar" className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--cl-bg)] p-1">
          {PUBLIC_ENDPOINTS.map((ep) => {
            const selected = ep.slug === activeEndpoint.slug;
            return (
              <button
                key={ep.slug}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setQuery("");
                  onSelectEndpoint(ep.slug);
                }}
                className={`min-h-[44px] rounded-lg px-2 text-xs font-bold capitalize transition-transform duration-150 active:scale-[0.98] ${
                  selected
                    ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)] shadow-xs"
                    : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                }`}
              >
                {ep.slug}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="docs-api-key" className="text-xs font-semibold text-[var(--cl-text)]">
          API Key en memoria
        </label>
        <input
          id="docs-api-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="cl_dev_..."
          value={apiKey}
          onChange={(e) => onApiKeyChange(e.target.value.trim())}
          className="min-h-[44px] rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)] px-3 font-mono text-sm text-[var(--cl-text)] placeholder:text-[var(--cl-muted)]"
        />
        <p className="text-[11px] text-[var(--cl-muted)]">
          No se guarda ni se envía fuera de tus pruebas.
        </p>
        {showAccountHint && !apiKey.startsWith("cl_dev_") ? (
          <p className="text-[11px] text-[var(--cl-muted)]">
            ¿Todavía no tenés clave?{" "}
            <Link href="/" className="font-semibold text-[var(--cl-text)] underline underline-offset-4">
              Ingresá o creá tu cuenta
            </Link>
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div role="tablist" aria-label="Lenguaje del ejemplo" className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--cl-bg)] p-1">
          {SNIPPET_LANGS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={lang === value}
              onClick={() => setLang(value)}
              className={`min-h-[44px] rounded-lg px-2 text-xs font-bold transition-all duration-200 ease-out ${
                lang === value
                  ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)] shadow-xs"
                  : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <m.pre
          key={`${lang}-${activeEndpoint.slug}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18 }}
          tabIndex={0}
          aria-label={`Ejemplo ${lang}`}
          className="max-h-40 overflow-auto rounded-lg border border-[var(--cl-border)]/50 bg-[var(--cl-bg)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--cl-text)]"
        >
          <code>{snippet}</code>
        </m.pre>
        <button
          type="button"
          onClick={() => void handleCopySnippet()}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--cl-border)]/70 bg-[var(--cl-bg)] px-3 text-xs font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
        >
          {copied ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : <Copy aria-hidden="true" className="h-3.5 w-3.5" />}
          <span>{copied ? "Código copiado" : "Copiar código"}</span>
        </button>
      </div>

      <TryItPanel
        key={activeEndpoint.path}
        path={activeEndpoint.path}
        parameters={activeEndpoint.operation.parameters}
        apiKey={apiKey}
        onQueryChange={setQuery}
      />
    </aside>
  );
}
