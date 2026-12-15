"use client";

import { Play } from "lucide-react";
import * as m from "motion/react-m";
import { useMemo, useState } from "react";
import spec from "./openapi.public.json";

export type DocsTab = "quickstart" | "endpoints" | "rules";
export type RulesSubSection = "all" | "gps" | "abuse" | "best-practices";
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
    detail: "Enviá tu clave en cada solicitud GET hacia /api/v1/*.",
  },
  {
    name: "Authorization",
    badge: "Estándar Bearer",
    example: "Authorization: Bearer cl_dev_9f4b2c...",
    detail: "Alternativa compatible con librerías HTTP y clientes SDK.",
  },
] as const;

const GPS_LIFECYCLE_ITEMS = [
  {
    title: "live_gps",
    detail: "Posición y velocidad en vivo reportadas por el colectivo en los últimos 90 segundos.",
  },
  {
    title: "schedule_fallback",
    detail: "Si pasaron más de 90 segundos sin señal GPS, devolvemos el horario programado sin coordenadas.",
  },
  {
    title: "feedMode",
    detail: "Informa si el corredor responde en vivo, mixto o solo por grilla mediante los valores live, mixed o schedule_only.",
  },
  {
    title: "trafficLevel y demoras",
    detail: "Informa el estado del tránsito como normal, moderate o heavy junto a delayMinutes e isDelayed.",
  },
] as const;

const ABUSE_SIGNALS = [
  {
    signal: "burst_flood",
    rule: "20 o más consultas en 5 segundos con la misma clave.",
    effect: "Aplica una pausa automática de 5 minutos en el primer aviso y suspende la cuenta ante reincidencia.",
  },
  {
    signal: "multi_origin_sharing",
    rule: "4 o más IPs o clientes distintos en 2 minutos usando la misma clave.",
    effect: "Protege contra claves filtradas o compartidas en frontend público.",
  },
  {
    signal: "rate_limit_repeat_429",
    rule: "15 rechazos HTTP 429 o superar 60 req/min en dos ventanas seguidas.",
    effect: "Escala automáticamente de pausa temporal a suspensión.",
  },
  {
    signal: "brute_force_invalid_keys",
    rule: "10 intentos seguidos con claves inválidas o revocadas en 5 minutos.",
    effect: "Pausa de 5 minutos y bloqueo temporal de IP por 24 horas.",
  },
] as const;

const BEST_PRACTICES = [
  {
    title: "Consultá cada 30 a 60 segundos",
    detail: "Calculá el contador regresivo localmente usando estimatedArrivalTime sin sobrecargar la API.",
  },
  {
    title: "Respetá el header Retry-After",
    detail: "Si recibís HTTP 429, esperá los segundos indicados antes de reintentar.",
  },
  {
    title: "Mantené tu clave en el servidor",
    detail: "Llamá a /api/v1/* desde tu backend o servicio privado, nunca desde código público del navegador.",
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
    <m.article
      id={endpoint.slug}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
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
                        <span>{param.schema.enum ? param.schema.enum.join(", ") : param.schema.type ?? "string"}</span>
                        {param.schema.default === undefined ? null : (
                          <span className="mt-0.5 block font-sans text-[10px] text-[var(--cl-muted)]">
                            Por defecto: {String(param.schema.default)}
                          </span>
                        )}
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
                  { id: "example", label: "Ejemplo 200 OK", count: null },
                  { id: "schema", label: "Campos", count: fields.length },
                  { id: "errors", label: "Errores", count: errorResponses.length },
                ] as const
              ).map(({ id: tabId, label, count }) => {
                const active = responseTab === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setResponseTab(tabId)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all duration-200 ease-out ${
                      active
                        ? "bg-[var(--cl-surface)] text-[var(--cl-text)] shadow-xs"
                        : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                    }`}
                  >
                    <span>{label}</span>
                    {count !== null ? (
                      <span className="rounded bg-[var(--cl-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--cl-text)]">
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {responseTab === "example" ? (
            <m.pre
              key="resp-example"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18 }}
              tabIndex={0}
              aria-label={`Ejemplo JSON de ${endpoint.path}`}
              className={CODE_BOX}
            >
              <code>{example}</code>
            </m.pre>
          ) : null}

          {responseTab === "schema" ? (
            <m.ul
              key="resp-schema"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18 }}
              className="flex max-h-80 flex-col divide-y divide-[var(--cl-border)]/40 overflow-y-auto rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)]"
            >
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
            </m.ul>
          ) : null}

          {responseTab === "errors" ? (
            <m.ul
              key="resp-errors"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col divide-y divide-[var(--cl-border)]/40 rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)]"
            >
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
            </m.ul>
          ) : null}
        </div>
      </div>
    </m.article>
  );
}

export function DeveloperDocsSections({
  activeEndpointSlug,
  onSelectEndpoint,
  rateLimitPerMin,
  activeTab: controlledTab,
  onTabChange,
  activeRuleSection = "all",
  onRuleSectionChange,
  showConsoleAction = false,
}: Readonly<{
  activeEndpointSlug: string;
  onSelectEndpoint: (slug: string) => void;
  rateLimitPerMin: number;
  activeTab?: DocsTab;
  onTabChange?: (tab: DocsTab) => void;
  activeRuleSection?: RulesSubSection;
  onRuleSectionChange?: (section: RulesSubSection) => void;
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
            ["quickstart", "Cómo empezar"],
            ["endpoints", "Endpoints"],
            ["rules", "Tiempos y cuotas"],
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
              className={`min-h-[40px] rounded-xl px-3 text-xs font-bold transition-all duration-200 ease-out ${
                selected
                  ? "bg-[var(--cl-accent)] text-[var(--cl-accent-fg)] shadow-xs"
                  : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {currentTab === "quickstart" ? (
        <m.section
          key="tab-quickstart"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          id="auth"
          aria-labelledby="auth-guide-heading"
          className={`${CARD} scroll-mt-6 flex flex-col gap-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="auth-guide-heading" className="text-base font-bold text-[var(--cl-text)]">
              Autenticación con API Key
            </h2>
            <span className="rounded-full border border-[var(--cl-border)]/60 bg-[var(--cl-bg)] px-3 py-1 text-xs font-semibold text-[var(--cl-muted)]">
              {rateLimitPerMin} req/min por clave
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--cl-muted)]">
            Todos los endpoints son de solo lectura vía GET, admiten CORS abierto y no usan cookies. Enviá tu clave en uno de
            estos headers:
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
        </m.section>
      ) : null}

      {currentTab === "endpoints" && selectedEndpoint ? (
        <m.section
          key="tab-endpoints"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          aria-label="Referencia de Endpoints"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-2">
            {PUBLIC_ENDPOINTS.map((ep) => {
              const selected = ep.slug === selectedEndpoint.slug;
              return (
                <button
                  key={ep.slug}
                  type="button"
                  onClick={() => onSelectEndpoint(ep.slug)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 font-mono text-xs transition-all duration-200 ease-out ${
                    selected
                      ? "bg-[var(--cl-accent)] font-bold text-[var(--cl-accent-fg)] shadow-xs"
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
        </m.section>
      ) : null}

      {currentTab === "rules" ? (
        <m.div
          key={`tab-rules-${activeRuleSection}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col gap-4"
        >
          {onRuleSectionChange ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] p-1.5">
              {(
                [
                  ["all", "Todo"],
                  ["gps", "Tiempos y GPS"],
                  ["abuse", "Cuotas y límites"],
                  ["best-practices", "Recomendaciones"],
                ] as const
              ).map(([secId, label]) => {
                const selected = activeRuleSection === secId;
                return (
                  <button
                    key={secId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onRuleSectionChange(secId)}
                    className={`min-h-[36px] rounded-xl px-3 text-xs font-semibold transition-colors ${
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
          ) : null}

          {activeRuleSection === "all" || activeRuleSection === "gps" ? (
            <section aria-labelledby="gps-guide-heading" className={`${CARD} flex flex-col gap-3`}>
              <h2 id="gps-guide-heading" className="text-base font-bold text-[var(--cl-text)]">
                Cómo calculamos los tiempos y el GPS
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
          ) : null}

          {activeRuleSection === "all" || activeRuleSection === "abuse" ? (
            <section aria-labelledby="abuse-guide-heading" className={`${CARD} flex flex-col gap-3`}>
              <h2 id="abuse-guide-heading" className="text-base font-bold text-[var(--cl-text)]">
                Cuota gratuita y protección automática
              </h2>
              <p className="text-xs leading-relaxed text-[var(--cl-muted)]">
                El límite gratuito es de {rateLimitPerMin} solicitudes por minuto. Si detectamos abuso sostenido, aplicamos primero una pausa de 5 minutos con código HTTP 429 y, ante reincidencia, suspendemos la clave con HTTP 403.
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
          ) : null}

          {activeRuleSection === "all" || activeRuleSection === "best-practices" ? (
            <section
              aria-labelledby="best-practices-heading"
              className={`${CARD} flex flex-col gap-3`}
            >
              <h2 id="best-practices-heading" className="text-base font-bold text-[var(--cl-text)]">
                Recomendaciones de integración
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
          ) : null}
        </m.div>
      ) : null}
    </div>
  );
}
