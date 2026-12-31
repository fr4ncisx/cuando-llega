"use client";

import { AlertTriangle, CheckCheck, CheckCircle2, Clock, Construction, MapPin, Navigation, Wrench } from "lucide-react";
import * as m from "motion/react-m";
import { useMemo } from "react";
import {
  formatAlertCategoryLabel,
  formatCordobaTime,
  type CorridorAlert,
} from "@/domain/arrivals";

interface CorridorAlertsViewProps {
  alerts: readonly CorridorAlert[];
  readAlertIds: readonly string[];
  delayedCount: number;
  onMarkAllRead: () => void;
  onInspectOnMap: (alert: CorridorAlert) => void;
}

function severityLabel(severity: CorridorAlert["severity"]): string {
  switch (severity) {
    case "severe":
      return "Demora importante";
    case "moderate":
      return "Precaución";
    default:
      return "Aviso";
  }
}

function resolveAlertIcon(category: CorridorAlert["category"]) {
  if (category === "roadwork") return Construction;
  if (category === "breakdown") return Wrench;
  return AlertTriangle;
}

function resolveAlertCardBorderClass(isUnread: boolean, isSevere: boolean): string {
  if (!isUnread) return "border-[var(--cl-border)]/45";
  if (isSevere) return "border-[var(--cl-danger)]";
  return "border-[var(--cl-border)]";
}

export function CorridorAlertsView({
  alerts,
  readAlertIds,
  delayedCount,
  onMarkAllRead,
  onInspectOnMap,
}: Readonly<CorridorAlertsViewProps>) {
  const sortedAlerts = useMemo(() => {
    return [...alerts].sort((a, b) => {
      const timeDiff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
      if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
        return timeDiff;
      }
      return a.id.localeCompare(b.id);
    });
  }, [alerts]);
  const readSet = new Set(readAlertIds);
  const unreadCount = sortedAlerts.filter((a) => !readSet.has(a.id)).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
      <div className="flex min-h-[44px] shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-xs font-semibold text-[var(--cl-muted)]">Novedades de tránsito</h2>
          {alerts.length > 0 && delayedCount > 0 ? (
            <span className="font-tabular rounded-md border border-[var(--cl-border)]/35 bg-[var(--cl-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--cl-fallback)]">
              {delayedCount} demoradas
            </span>
          ) : null}
        </div>

        {alerts.length > 0 ? (
          <m.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={unreadCount === 0}
            onClick={onMarkAllRead}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${
              unreadCount > 0
                ? "text-[var(--cl-accent)] hover:bg-[var(--cl-surface)]"
                : "text-[var(--cl-muted)] opacity-65"
            }`}
          >
            <CheckCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>Marcar todo como leído</span>
          </m.button>
        ) : null}
      </div>

      {alerts.length === 0 ? (
        <m.section
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.2 }}
          className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--cl-border)]/35 bg-[var(--cl-surface)] p-6 text-center"
        >
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--cl-live)]/12 text-[var(--cl-live)]">
            <CheckCircle2 aria-hidden="true" className="h-7 w-7" />
          </span>
          <h3 className="font-display text-base font-bold text-[var(--cl-text)]">
            Corredor despejado
          </h3>
          <p className="max-w-[270px] text-xs leading-relaxed text-[var(--cl-muted)]">
            No hay accidentes ni cortes reportados sobre RN 168 ni en el Túnel Subfluvial.
          </p>
        </m.section>
      ) : (
        <ul aria-label="Avisos viales del corredor" className="flex flex-col gap-3 pb-4">
          {sortedAlerts.map((alert, idx) => {
            const isSevere = alert.severity === "severe";
            const isUnread = !readSet.has(alert.id);
            const Icon = resolveAlertIcon(alert.category);

            return (
              <m.li
                key={alert.id}
                initial={{ y: 8 }}
                animate={{ y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.04, 0.12) }}
                className={`flex flex-col gap-3 rounded-2xl border bg-gradient-to-br ${
                  isSevere
                    ? "from-[var(--cl-danger)]/14 via-[var(--cl-surface)] to-[var(--cl-surface)]"
                    : "from-[var(--cl-fallback)]/12 via-[var(--cl-surface)] to-[var(--cl-surface)]"
                } p-4 transition-colors ${resolveAlertCardBorderClass(isUnread, isSevere)}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--cl-bg)] px-2.5 py-1 text-xs font-semibold"
                      style={{ color: isSevere ? "var(--cl-danger)" : "var(--cl-fallback)" }}
                    >
                      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span>{formatAlertCategoryLabel(alert.category)}</span>
                    </span>
                    <span className="text-xs font-semibold text-[var(--cl-muted)]">
                      {severityLabel(alert.severity)}
                    </span>
                    {isUnread ? (
                      <span
                        className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: isSevere ? "var(--cl-danger)" : "var(--cl-accent)",
                          color: isSevere ? "var(--cl-danger-fg)" : "var(--cl-accent-fg)",
                        }}
                      >
                        Nuevo
                      </span>
                    ) : null}
                  </div>

                  {alert.extraDelayMinutes > 0 ? (
                    <span
                      className="font-tabular inline-flex shrink-0 items-center gap-1 text-xs font-bold"
                      style={{ color: "var(--cl-fallback)" }}
                    >
                      <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span>+{alert.extraDelayMinutes} min</span>
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5">
                  <h3 className="font-display text-sm font-bold text-[var(--cl-text)]">
                    {alert.title}
                  </h3>
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--cl-muted)]">
                    <MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--cl-accent)]" />
                    <span>{alert.locationLabel}</span>
                  </p>
                  <p className="text-xs leading-relaxed text-[var(--cl-muted)]">{alert.description}</p>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-[var(--cl-border)]/30 pt-3">
                  <div className="font-tabular flex flex-col gap-0.5 text-[11px] font-medium text-[var(--cl-muted)]">
                    <span>Desde {formatCordobaTime(alert.startedAt)} hs</span>
                  </div>
                  <m.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => onInspectOnMap(alert)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--cl-border)]/70 bg-[var(--cl-bg)] px-3.5 text-xs font-bold text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
                  >
                    <Navigation aria-hidden="true" className="h-3.5 w-3.5 text-[var(--cl-accent)]" />
                    <span>Ver en mapa</span>
                  </m.button>
                </div>
              </m.li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
