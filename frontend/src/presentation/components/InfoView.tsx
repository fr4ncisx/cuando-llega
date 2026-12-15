"use client";

import { Code2, Flag } from "lucide-react";
import * as m from "motion/react-m";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { APP_VERSION } from "@/domain/client-support";
import { buildDevelopersOrigin } from "@/domain/developers-url";
import type { ConsentStatus } from "@/domain/telemetry";

interface InfoViewProps {
  consent: ConsentStatus;
  onConsentChange: (choice: "accepted" | "rejected") => void;
  deviceTelemetryEnabled: boolean;
  onDeviceTelemetryChange: (enabled: boolean) => void;
  offlineCacheEnabled: boolean;
  onOfflineCacheChange: (enabled: boolean) => void;
  rememberAlertsEnabled: boolean;
  onRememberAlertsChange: (enabled: boolean) => void;
}

function PrivacySwitchRow({
  title,
  description,
  checked,
  disabled = false,
  onToggle,
}: Readonly<{
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}>) {
  const labelId = useId();

  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <div className="flex flex-col gap-1">
        <span id={labelId} className="text-sm font-semibold text-[var(--cl-text)]">
          {title}
        </span>
        <span className="text-xs leading-relaxed text-[var(--cl-muted)]">{description}</span>
      </div>

      <m.button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        whileTap={disabled ? undefined : { scale: 0.94 }}
        onClick={onToggle}
        className={`inline-flex min-h-[44px] min-w-[52px] shrink-0 items-center justify-center rounded-lg px-1 ${
          disabled ? "cursor-not-allowed opacity-55" : ""
        }`}
      >
        <span
          className={`relative inline-flex h-7 w-12 items-center rounded-full p-1 ${
            checked ? "bg-[var(--cl-accent)]" : "border border-[var(--cl-border)] bg-[var(--cl-bg)]"
          }`}
        >
          <m.span
            layout
            transition={{ type: "spring", stiffness: 520, damping: 32 }}
            className={`h-5 w-5 rounded-full ${
              checked
                ? "translate-x-5 bg-[var(--cl-accent-fg)]"
                : "translate-x-0 bg-[var(--cl-muted)]"
            }`}
          />
        </span>
      </m.button>
    </div>
  );
}

export function InfoView({
  consent,
  onConsentChange,
  deviceTelemetryEnabled,
  onDeviceTelemetryChange,
  offlineCacheEnabled,
  onOfflineCacheChange,
  rememberAlertsEnabled,
  onRememberAlertsChange,
}: Readonly<InfoViewProps>) {
  const privacyHeadingId = useId();
  const supportHeadingId = useId();
  const developersHeadingId = useId();
  const isAccepted = consent === "accepted";
  const [developersHref, setDevelopersHref] = useState(() =>
    buildDevelopersOrigin(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  );

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin) {
      setDevelopersHref(buildDevelopersOrigin(window.location.origin));
    }
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pb-4 pr-0.5 pt-1">
      <div className="cl-header-band flex shrink-0 items-start justify-between gap-3 rounded-2xl border border-[var(--cl-accent)]/25 px-4 py-3.5">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-base font-bold tracking-tight text-[var(--cl-text)]">
            Acerca de la aplicación
          </h2>
          <p className="text-[13px] leading-relaxed text-[var(--cl-muted)]">
            Privacidad, soporte y herramientas para desarrolladores.
          </p>
        </div>
        <span className="shrink-0 rounded-md border border-[var(--cl-accent)]/40 bg-[var(--cl-accent)]/12 px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--cl-accent)]">
          {APP_VERSION}
        </span>
      </div>

      <section aria-labelledby={privacyHeadingId} className="flex flex-col gap-2">
        <h3
          id={privacyHeadingId}
          className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--cl-muted)]"
        >
          Privacidad
        </h3>

        <dl className="flex flex-col gap-3 rounded-2xl border border-[var(--cl-border)]/45 bg-[var(--cl-surface)] p-4">
          <div className="flex flex-col gap-1">
            <dt className="text-sm font-semibold text-[var(--cl-text)]">En este dispositivo</dt>
            <dd className="text-[13px] leading-relaxed text-[var(--cl-muted)]">
              Guardamos el tema claro u oscuro y, si lo dejás activo abajo, las últimas salidas por 5 minutos y los avisos que ya leíste.
            </dd>
          </div>
          <div className="flex flex-col gap-1 border-t border-[var(--cl-border)]/25 pt-3">
            <dt className="text-sm font-semibold text-[var(--cl-text)]">Sin nombre ni ubicación</dt>
            <dd className="text-[13px] leading-relaxed text-[var(--cl-muted)]">
              No pedimos cuenta, teléfono ni ubicación GPS. El mapa se descarga solo al abrir Mapa y el código técnico de soporte se adjunta únicamente si enviás un reporte.
            </dd>
          </div>
        </dl>

        <div className="divide-y divide-[var(--cl-border)]/25 rounded-2xl border border-[var(--cl-border)]/45 bg-[var(--cl-surface)]">
          <PrivacySwitchRow
            title="Registrar consultas de forma anónima"
            description="Si lo activás, anotamos terminal, filtros aplicados, tema y horario de consulta para medir demanda; los datos se borran a los 90 días."
            checked={isAccepted}
            onToggle={() => onConsentChange(isAccepted ? "rejected" : "accepted")}
          />
          <PrivacySwitchRow
            title="Incluir datos técnicos de dispositivo"
            description={
              isAccepted
                ? "Adjunta navegador, sistema operativo y rango de pantalla a esas métricas anónimas. Si lo apagás, se omiten."
                : "Requiere activar el registro anónimo arriba."
            }
            checked={isAccepted && deviceTelemetryEnabled}
            disabled={!isAccepted}
            onToggle={() => onDeviceTelemetryChange(!deviceTelemetryEnabled)}
          />
          <PrivacySwitchRow
            title="Guardar últimos horarios sin conexión"
            description="Mantiene las salidas en caché por 5 minutos para mostrarlas si te quedás sin señal."
            checked={offlineCacheEnabled}
            onToggle={() => onOfflineCacheChange(!offlineCacheEnabled)}
          />
          <PrivacySwitchRow
            title="Recordar avisos leídos"
            description="Guarda localmente qué alertas del corredor ya marcaste como leídas."
            checked={rememberAlertsEnabled}
            onToggle={() => onRememberAlertsChange(!rememberAlertsEnabled)}
          />
        </div>
      </section>

      <section aria-labelledby={supportHeadingId} className="flex flex-col gap-2">
        <h3
          id={supportHeadingId}
          className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--cl-muted)]"
        >
          Soporte
        </h3>

        <Link
          href="/report"
          className="cl-hero-surface flex min-h-[52px] items-center justify-between gap-3 rounded-2xl border border-[var(--cl-accent)]/35 px-4 py-3.5 text-left transition-colors hover:border-[var(--cl-accent)]"
        >
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold text-[var(--cl-text)]">Reportar una falla</span>
            <span className="text-xs leading-relaxed text-[var(--cl-muted)]">
              La versión y el diagnóstico técnico se adjuntan automáticamente al enviar
            </span>
          </div>
          <Flag aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--cl-accent)]" />
        </Link>
      </section>

      <section aria-labelledby={developersHeadingId} className="flex flex-col gap-2">
        <h3
          id={developersHeadingId}
          className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--cl-muted)]"
        >
          Desarrolladores
        </h3>

        <a
          href={`${developersHref}/?from=%2Finfo`}
          className="cl-hero-surface flex min-h-[52px] items-center justify-between gap-3 rounded-2xl border border-[var(--cl-accent)]/35 px-4 py-3.5 text-left transition-colors hover:border-[var(--cl-accent)]"
        >
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold text-[var(--cl-text)]">Portal API para desarrolladores</span>
            <span className="text-xs leading-relaxed text-[var(--cl-muted)]">
              Subdominio exclusivo desktop con API keys y documentación OpenAPI
            </span>
          </div>
          <Code2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--cl-accent)]" />
        </a>
      </section>
    </div>
  );
}
