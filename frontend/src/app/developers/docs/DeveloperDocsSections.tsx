"use client";

import { Play } from "lucide-react";
import { useMemo, useState } from "react";
import spec from "./openapi.public.json";

export type DocsTab = "quickstart" | "endpoints" | "rules";
import {
  exampleValue,
  flattenSchema,
  listEndpoints,
  resolveResponse,
  type EndpointView,
  type OpenApiDocument,
} from "./openapi-model";

const doc = spec as unknown as OpenApiDocument;
export const PUBLIC_ENDPOINTS = listEndpoints(doc);

const CARD = "rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-5";
const INNER_CARD = "rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)] p-3.5";
const CODE_BOX =
  "max-h-72 overflow-auto rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)] p-3 font-mono text-xs leading-relaxed text-[var(--cl-text)]";

const AUTH_HEADERS = [
  {
    name: "X-API-Key",
    badge: "Recomendado",
    example: "X-API-Key: cl_dev_9f4b2c...",
    detail: "Envía tu clave secreta en cada request GET hacia /api/v1/*.",
  },
  {
    name: "Authorization",
    badge: "Alternativa",
    example: "Authorization: Bearer cl_dev_9f4b2c...",
    detail: "Formato estándar Bearer equivalente para clientes HTTP y SDKs.",
  },
] as const;

const GPS_LIFECYCLE_ITEMS = [
  {
    title: "live_gps",
    detail: "Coordenadas y velocidad reales reportadas por la unidad dentro de los últimos 90 segundos.",
  },
  {
    title: "schedule_fallback",
    detail: "Si confidenceSecondsAgo supera 90s o falta señal GPS, el ETA degrada a grilla programada y omite lat/lng.",
  },
  {
    title: "feedMode",
    detail: "Indica si el corredor opera en modo live, mixed (unidades GPS + programadas) o schedule_only.",
  },
  {
    title: "trafficLevel y demoras",
    detail: "Evalúa normal, moderate o heavy en corredor e incluye delayMinutes e isDelayed respecto a scheduledTime.",
  },
] as const;

const ABUSE_SIGNALS = [
  {
    signal: "burst_flood",
    rule: "20 o más solicitudes en 5 segundos con la misma API key.",
    effect: "Strike 1 (pausa 5 min) y Strike 2 al reincidir.",
  },
  {
    signal: "multi_origin_sharing",
    rule: "4 o más IPs o User-Agents distintos en 2 minutos sobre una misma clave.",
    effect: "Detecta claves compartidas o scraping distribuido.",
  },
  {
    signal: "rate_limit_repeat_429",
    rule: "15 rechazos 429 o 2 ventanas consecutivas superando 60 req/min en 10 minutos.",
    effect: "Escala automáticamente a Strike 1 / Strike 2.",
  },
  {
    signal: "brute_force_invalid_keys",
    rule: "10 intentos con API keys inválidas o revocadas en 5 minutos desde una IP.",
    effect: "Cooldown 5 min y bloqueo IP 24h + huella persistente al repetir.",
  },
] as const;

const BEST_PRACTICES = [
  {
    title: "Intervalo de consulta sugerido",
    detail: "Consultá cada 30s a 60s como máximo y recalculá la cuenta regresiva localmente contra estimatedArrivalTime.",
  },
  {
    title: "Manejo de 429 y Retry-After",
    detail: "Respetá siempre el header Retry-After con backoff exponencial; insistir sin pausa dispara el detector de abuso.",
  },
  {
    title: "Seguridad de credenciales",
    detail: "Consumí /api/v1/* desde tu backend o servicio privado; nunca incrustes cl_dev_* en código cliente público.",
  },
] as const;

type EndpointResponseTab = "example" | "schema" | "errors";

function EndpointDocCard({
  endpoint,
  isSelected,
  showConsoleAction,
  onSelectForConsole,
}: Readonly<{
  endpoint: EndpointView;
  isSelected: boolean;
  showConsoleAction: boolean;
  onSelectForConsole: (slug: string) => void;
}>) {
  const [responseTab, setResponseTab] = useState<EndpointResponseTab>("example");
  const okSchema = endpoint.operation.responses["200"]?.content?.["application/json"]?.schema;
  const fields = useMemo(() => (okSchema ? flattenSchema(doc, okSchema) : []), [okSchema]);
  const example = useMemo(
    () => (okSchema ? JSON.stringify(exampleValue(doc, okSchema), null, 2) : ""),
    [okSchema],
  );
  const errorResponses = Object.entries(endpoint.operation.responses).filter(([code]) => code !== "200");

  return (
    <article
      id={endpoint.slug}
      className="scroll-mt-6 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cl-border)]/50 px-5 py-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="rounded-md bg-[var(--cl-accent)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--cl-accent-fg)]">
            GET
          </span>
          <div className="min-w-0">
            <code className="block truncate font-mono text-sm font-bold text-[var(--cl-text)]">{endpoint.path}</code>
            <p className="truncate text-xs text-[var(--cl-muted)]">{endpoint.operation.summary}</p>
          </div>
        </div>

        {showConsoleAction && !isSelected ? (
          <button
            type="button"
            onClick={() => onSelectForConsole(endpoint.slug)}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)] px-3 text-xs font-semibold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
          >
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Probar en consola</span>
          </button>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-5 p-5">
        <p className="text-xs leading-relaxed text-[var(--cl-muted)]">{endpoint.operation.description}</p>

        <div className="flex flex-col gap-2">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--cl-muted)]">
            Parámetros Query
          </h4>
          {endpoint.operation.parameters.length === 0 ? (
            <p className="rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)] px-3.5 py-2.5 text-xs text-[var(--cl-muted)]">
              Este endpoint no requiere parámetros de consulta.
            </p>
          ) : (
            <div
              tabIndex={0}
              aria-label={`Parámetros de ${endpoint.path}`}
              className="overflow-x-auto rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)]"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--cl-border)]/45 text-[11px] uppercase tracking-wide text-[var(--cl-muted)]">
                    <th className="px-3.5 py-2.5 font-semibold">Parámetro</th>
                    <th className="px-3.5 py-2.5 font-semibold">Valores</th>
                    <th className="px-3.5 py-2.5 font-semibold">Descripción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--cl-border)]/35">
                  {endpoint.operation.parameters.map((param) => (
                    <tr key={param.name} className="align-top">
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <code className="font-mono font-bold text-[var(--cl-text)]">{param.name}</code>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              param.required
                                ? "bg-[var(--cl-accent)]/15 text-[var(--cl-accent)]"
                                : "bg-[var(--cl-surface)] text-[var(--cl-muted)]"
                            }`}
                          >
                            {param.required ? "obligatorio" : "opcional"}
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-[var(--cl-muted)]">
                        {param.schema.enum ? param.schema.enum.join(", ") : param.schema.type ?? "string"}
                        {param.schema.default === undefined ? "" : ` (def: ${String(param.schema.default)})`}
                      </td>
                      <td className="min-w-[200px] px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--cl-muted)]">
                        {param.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--cl-muted)]">Respuesta</h4>
            <div role="tablist" aria-label="Detalle de respuesta" className="inline-flex gap-1 rounded-xl bg-[var(--cl-bg)] p-1">
              {(
                [
                  ["example", "Ejemplo 200 OK"],
                  ["schema", `Campos (${fields.length})`],
                  ["errors", `Errores (${errorResponses.length})`],
                ] as const
              ).map(([tabId, label]) => {
                const active = responseTab === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setResponseTab(tabId)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      active
                        ? "bg-[var(--cl-surface)] text-[var(--cl-text)] shadow-xs"
                        : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {responseTab === "example" ? (
            <pre tabIndex={0} aria-label={`Ejemplo JSON de ${endpoint.path}`} className={CODE_BOX}>
              <code>{example}</code>
            </pre>
          ) : null}

          {responseTab === "schema" ? (
            <ul className="flex max-h-80 flex-col divide-y divide-[var(--cl-border)]/40 overflow-y-auto rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)]">
              {fields.map((field, idx) => (
                <li
                  key={`${field.name}-${idx}`}
                  style={{ paddingLeft: `${14 + field.depth * 16}px` }}
                  className="flex flex-col gap-0.5 py-2 pr-4 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="font-mono font-bold text-[var(--cl-text)]">{field.name}</code>
                    <span className="font-mono text-[11px] text-[var(--cl-muted)]">{field.type}</span>
                    {field.nullable ? (
                      <span className="rounded bg-[var(--cl-surface)] px-1.5 py-0.5 text-[10px] text-[var(--cl-muted)]">
                        nullable
                      </span>
                    ) : null}
                    {field.required ? (
                      <span className="rounded bg-[var(--cl-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--cl-accent)]">
                        requerido
                      </span>
                    ) : null}
                  </div>
                  {field.description ? <p className="text-[11px] text-[var(--cl-muted)]">{field.description}</p> : null}
                  {field.enumValues ? (
                    <p className="font-mono text-[11px] text-[var(--cl-muted)]">
                      Valores: {field.enumValues.join(", ")}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          {responseTab === "errors" ? (
            <ul className="flex flex-col divide-y divide-[var(--cl-border)]/40 rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)]">
              {errorResponses.map(([code, raw]) => {
                const resolved = resolveResponse(doc, raw);
                const headers = Object.keys(resolved.headers ?? {});
                return (
                  <li key={code} className="flex flex-col gap-0.5 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <code className="font-mono font-bold text-[var(--cl-text)]">{code}</code>
                      <span className="text-[var(--cl-muted)]">{resolved.description}</span>
                    </div>
                    {headers.length > 0 ? (
                      <p className="font-mono text-[11px] text-[var(--cl-muted)]">Headers: {headers.join(", ")}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function DeveloperDocsSections({
  activeEndpointSlug,
  onSelectEndpoint,
  rateLimitPerMin,
  activeTab: controlledTab,
  onTabChange,
  showConsoleAction = false,
}: Readonly<{
  activeEndpointSlug: string;
  onSelectEndpoint: (slug: string) => void;
  rateLimitPerMin: number;
  activeTab?: DocsTab;
  onTabChange?: (tab: DocsTab) => void;
  showConsoleAction?: boolean;
}>) {
  const [internalTab, setInternalTab] = useState<DocsTab>("quickstart");
  const currentTab = controlledTab ?? internalTab;
  const setTab = (tab: DocsTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const selectedEndpoint =
    PUBLIC_ENDPOINTS.find((ep) => ep.slug === activeEndpointSlug) ?? PUBLIC_ENDPOINTS[0];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        role="tablist"
        aria-label="Secciones de documentación API"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-1.5"
      >
        {(
          [
            ["quickstart", "Inicio rápido"],
            ["endpoints", "Endpoints"],
            ["rules", "Reglas y límites"],
          ] as const
        ).map(([tabId, label]) => {
          const selected = currentTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(tabId)}
              className={`min-h-[40px] rounded-xl px-3 text-xs font-bold transition-colors ${
                selected
                  ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)]"
                  : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {currentTab === "quickstart" ? (
        <section id="auth" aria-labelledby="auth-guide-heading" className={`${CARD} scroll-mt-6 flex flex-col gap-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="auth-guide-heading" className="text-base font-bold text-[var(--cl-text)]">
              Autenticación y Headers
            </h2>
            <span className="rounded-full border border-[var(--cl-border)]/60 bg-[var(--cl-bg)] px-3 py-1 text-xs font-semibold text-[var(--cl-muted)]">
              {rateLimitPerMin} req/min por clave
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--cl-muted)]">
            Todos los endpoints públicos aceptan solicitudes GET/OPTIONS con CORS abierto (*) sin cookies. Incluí tu API
            key en cualquiera de los dos headers siguientes:
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {AUTH_HEADERS.map((item) => (
              <div key={item.name} className={INNER_CARD}>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-xs font-bold text-[var(--cl-text)]">{item.name}</code>
                  <span className="rounded bg-[var(--cl-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cl-accent)]">
                    {item.badge}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--cl-muted)]">{item.detail}</p>
                <code className="mt-2 block break-all font-mono text-[11px] text-[var(--cl-text)]">{item.example}</code>
              </div>
            ))}
          </div>
          <div className={INNER_CARD}>
            <p className="text-xs font-bold text-[var(--cl-text)]">Ejemplo rápido cURL</p>
            <pre tabIndex={0} aria-label="Ejemplo rápido cURL" className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-[var(--cl-text)]">
              {`curl -s "https://tu-dominio.example/api/v1/arrivals?origin=santa_fe&limit=6" \\\n  -H "X-API-Key: cl_dev_tu_api_key"`}
            </pre>
          </div>
        </section>
      ) : null}

      {currentTab === "endpoints" && selectedEndpoint ? (
        <section aria-label="Referencia de Endpoints" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-2">
            {PUBLIC_ENDPOINTS.map((ep) => {
              const selected = ep.slug === selectedEndpoint.slug;
              return (
                <button
                  key={ep.slug}
                  type="button"
                  onClick={() => onSelectEndpoint(ep.slug)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 font-mono text-xs transition-colors ${
                    selected
                      ? "bg-[var(--cl-accent)] font-bold text-[var(--cl-accent-fg)]"
                      : "text-[var(--cl-text)] hover:bg-[var(--cl-bg)]"
                  }`}
                >
                  <span className="text-[10px] font-bold">GET</span>
                  <span>{ep.path}</span>
                </button>
              );
            })}
          </div>
          <EndpointDocCard
            key={selectedEndpoint.slug}
            endpoint={selectedEndpoint}
            isSelected={selectedEndpoint.slug === activeEndpointSlug}
            showConsoleAction={showConsoleAction}
            onSelectForConsole={onSelectEndpoint}
          />
        </section>
      ) : null}

      {currentTab === "rules" ? (
        <div className="flex flex-col gap-4">
          <section id="gps" aria-labelledby="gps-guide-heading" className={`${CARD} scroll-mt-6 flex flex-col gap-3`}>
            <h2 id="gps-guide-heading" className="text-base font-bold text-[var(--cl-text)]">
              Ciclo GPS, Precisión y Fallback
            </h2>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {GPS_LIFECYCLE_ITEMS.map((item) => (
                <div key={item.title} className={INNER_CARD}>
                  <code className="font-mono text-xs font-bold text-[var(--cl-text)]">{item.title}</code>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--cl-muted)]">{item.detail}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="abuse" aria-labelledby="abuse-guide-heading" className={`${CARD} scroll-mt-6 flex flex-col gap-3`}>
            <h2 id="abuse-guide-heading" className="text-base font-bold text-[var(--cl-text)]">
              Límites y Detección Automática de Abuso
            </h2>
            <p className="text-xs leading-relaxed text-[var(--cl-muted)]">
              El gateway evalúa tráfico en tiempo real con un esquema progresivo de 2 strikes: Strike 1 aplica un cooldown
              temporal de 5 minutos (HTTP 429) y Strike 2 suspende la cuenta, revoca las claves, bloquea la IP por 24 horas
              y persiste la huella del dispositivo (HTTP 403).
            </p>
            <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {ABUSE_SIGNALS.map((item) => (
                <li key={item.signal} className={INNER_CARD}>
                  <code className="font-mono text-xs font-bold text-[var(--cl-text)]">{item.signal}</code>
                  <p className="mt-1 text-[11px] text-[var(--cl-text)]">{item.rule}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--cl-muted)]">{item.effect}</p>
                </li>
              ))}
            </ul>
          </section>

          <section
            id="best-practices"
            aria-labelledby="best-practices-heading"
            className={`${CARD} scroll-mt-6 flex flex-col gap-3`}
          >
            <h2 id="best-practices-heading" className="text-base font-bold text-[var(--cl-text)]">
              Buenas Prácticas de Integración
            </h2>
            <ul className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {BEST_PRACTICES.map((item) => (
                <li key={item.title} className={INNER_CARD}>
                  <p className="text-xs font-bold text-[var(--cl-text)]">{item.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--cl-muted)]">{item.detail}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
    </div>
  );
}
