"use client";

import { ArrowRight, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ThemeToggle } from "@/presentation/components/ThemeToggle";

export interface DemandPeaksData {
  from: string;
  to: string;
  timezone: string;
  totalEvents: number;
  hourlyBuckets: Array<{ hour: number; count: number }>;
  byOrigin: Record<string, number>;
  byCarrier: Record<string, number>;
  byMode: Record<string, number>;
  byDeviceFormFactor: Record<string, number>;
  byBrowserFamily: Record<string, number>;
}

export interface DeveloperAbuseStatusItem {
  id: string;
  email: string;
  displayName: string;
  organization: string;
  strikeCount: number;
  lastStrikeReason?: string;
  lastStrikeAt?: string | null;
  cooldownUntil?: string | null;
  suspendedAt?: string | null;
  suspensionReason?: string;
}

export interface AbuseBanItem {
  id: string;
  developerId?: string;
  ipHash?: string;
  deviceFpHash?: string;
  reason: string;
  strikeLevel: number;
  persistentFp: boolean;
  ipExpiresAt: string;
  createdAt: string;
}

export interface AbuseEventItem {
  id: string;
  developerId?: string;
  keyId?: string;
  signal: string;
  actionTaken: string;
  detail: string;
  createdAt: string;
}

export interface AdminAbuseOverviewData {
  accounts: DeveloperAbuseStatusItem[];
  activeBans: AbuseBanItem[];
  recentEvents: AbuseEventItem[];
}

function formatAbuseTimestamp(iso: string | null | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function AdminTelemetryClient({
  initialPeaks,
  initialAbuse = { accounts: [], activeBans: [], recentEvents: [] },
}: Readonly<{
  initialPeaks: DemandPeaksData;
  initialAbuse?: AdminAbuseOverviewData;
}>) {
  const router = useRouter();
  const [peaks, setPeaks] = useState<DemandPeaksData>(initialPeaks);
  const [abuse, setAbuse] = useState<AdminAbuseOverviewData>(initialAbuse);
  const [originFilter, setOriginFilter] = useState<"all" | "santa_fe" | "parana">("all");
  const [loading, setLoading] = useState(false);
  const [abuseBusyId, setAbuseBusyId] = useState<string | null>(null);
  const [abuseError, setAbuseError] = useState<string | null>(null);

  const handleOriginFilter = async (next: "all" | "santa_fe" | "parana") => {
    setOriginFilter(next);
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/telemetry/peaks?origin=${next}`, { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        router.push("/admin/login");
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as DemandPeaksData;
        setPeaks(data);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  const refreshAbuseOverview = async () => {
    setAbuseError(null);
    setAbuseBusyId("refresh");
    try {
      const res = await fetch("/api/admin/abuse/overview", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        router.push("/admin/login");
        return;
      }
      if (!res.ok) {
        setAbuseError("No se pudo actualizar el panel de seguridad.");
        return;
      }
      const data = (await res.json()) as AdminAbuseOverviewData;
      setAbuse(data);
    } finally {
      setAbuseBusyId(null);
    }
  };

  const handleUnsuspendAccount = async (developerId: string) => {
    setAbuseError(null);
    setAbuseBusyId(developerId);
    try {
      const res = await fetch(`/api/admin/abuse/accounts/${encodeURIComponent(developerId)}/unsuspend`, {
        method: "POST",
      });
      if (!res.ok) {
        setAbuseError("No se pudo rehabilitar la cuenta.");
        return;
      }
      await refreshAbuseOverview();
    } finally {
      setAbuseBusyId(null);
    }
  };

  const handleRevokeBan = async (banId: string) => {
    setAbuseError(null);
    setAbuseBusyId(banId);
    try {
      const res = await fetch(`/api/admin/abuse/bans/${encodeURIComponent(banId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setAbuseError("No se pudo revocar el bloqueo.");
        return;
      }
      await refreshAbuseOverview();
    } finally {
      setAbuseBusyId(null);
    }
  };

  const peakHour = peaks.hourlyBuckets.reduce(
    (best, cur) => (cur.count > best.count ? cur : best),
    { hour: 0, count: 0 },
  );

  return (
    <main className="flex flex-1 flex-col gap-5">
      <header className="cl-header-band flex items-center justify-between gap-3 rounded-2xl border border-[var(--cl-accent)]/25 px-4 py-3.5">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-bold uppercase">Picos de Demanda</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--cl-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span>{peaks.from}</span>
              <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0" />
              <span>{peaks.to}</span>
            </span>
            <span>{peaks.timezone}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Salir"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] px-3 text-xs font-semibold"
          >
            <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Salir</span>
          </button>
        </div>
      </header>

      <div role="group" aria-label="Filtrar terminal" className="grid grid-cols-3 gap-2">
        {(
          [
            ["all", "Ambas"],
            ["santa_fe", "Santa Fe"],
            ["parana", "Paraná"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            aria-pressed={originFilter === val}
            onClick={() => handleOriginFilter(val)}
            className={`min-h-[44px] rounded-lg border px-2 text-xs font-semibold ${
              originFilter === val
                ? "border-[var(--cl-accent)] bg-[var(--cl-accent)] text-[var(--cl-accent-fg)]"
                : "border-[var(--cl-border)] bg-[var(--cl-surface)] text-[var(--cl-text)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="grid grid-cols-2 gap-3">
        <div className="cl-hero-surface rounded-xl border border-[var(--cl-accent)]/35 p-4">
          <p className="text-xs text-[var(--cl-muted)]">Eventos totales</p>
          <p className="font-display text-3xl font-bold text-[var(--cl-accent)]">
            {loading ? "..." : peaks.totalEvents}
          </p>
        </div>
        <div className="cl-hero-surface rounded-xl border border-[var(--cl-accent)]/35 p-4">
          <p className="text-xs text-[var(--cl-muted)]">Hora pico</p>
          <p className="font-display text-3xl font-bold text-[var(--cl-fallback)]">
            {String(peakHour.hour).padStart(2, "0")}:00
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4">
        <h2 className="font-display text-base font-semibold uppercase">Consultas por hora</h2>
        <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
          {peaks.hourlyBuckets.map((b) => (
            <div key={b.hour} className="flex items-center justify-between rounded border border-[var(--cl-border)]/40 px-2 py-1">
              <span className="text-[var(--cl-muted)]">{String(b.hour).padStart(2, "0")}h</span>
              <span className="font-display font-bold">{b.count}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-3">
          <h2 className="font-display text-sm font-semibold uppercase">Dispositivos</h2>
          <ul className="mt-2 flex flex-col gap-1">
            {Object.entries(peaks.byDeviceFormFactor).map(([k, v]) => (
              <li key={k} className="flex justify-between">
                <span>{k === "omitted" ? "Omitido" : k}</span>
                <span className="font-semibold">{v}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-3">
          <h2 className="font-display text-sm font-semibold uppercase">Navegadores</h2>
          <ul className="mt-2 flex flex-col gap-1">
            {Object.entries(peaks.byBrowserFamily).map(([k, v]) => (
              <li key={k} className="flex justify-between">
                <span>{k === "omitted" ? "Omitido" : k}</span>
                <span className="font-semibold">{v}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        aria-labelledby="admin-abuse-heading"
        className="flex flex-col gap-3 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--cl-accent)]" />
            <h2 id="admin-abuse-heading" className="font-display text-base font-semibold uppercase">
              Seguridad API
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void refreshAbuseOverview()}
            disabled={abuseBusyId === "refresh"}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)] px-3 text-xs font-semibold text-[var(--cl-text)] disabled:opacity-60"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Actualizar</span>
          </button>
        </div>

        {abuseError ? (
          <p role="alert" className="rounded-lg border border-[var(--cl-danger)] bg-[var(--cl-bg)] px-3 py-2 text-xs text-[var(--cl-text)]">
            {abuseError}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase text-[var(--cl-muted)]">
            Cuentas con alertas de uso: {abuse.accounts.length}
          </h3>
          {abuse.accounts.length === 0 ? (
            <p className="text-xs text-[var(--cl-muted)]">Sin cuentas sancionadas o suspendidas.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {abuse.accounts.map((acct) => (
                <li
                  key={acct.id}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--cl-border)]/60 bg-[var(--cl-bg)] p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[var(--cl-text)]">{acct.displayName}</p>
                      <p className="truncate text-[var(--cl-muted)]">{acct.email}</p>
                      {acct.organization ? (
                        <p className="truncate text-[11px] text-[var(--cl-muted)]">{acct.organization}</p>
                      ) : null}
                    </div>
                    <span className="shrink-0 rounded bg-[var(--cl-surface)] px-2 py-0.5 text-[11px] font-bold text-[var(--cl-accent)]">
                      {acct.suspendedAt ? "Suspendida" : `Strike ${acct.strikeCount}`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--cl-muted)]">
                    {acct.suspensionReason || acct.lastStrikeReason || "Actividad anómala"}
                  </p>
                  <button
                    type="button"
                    disabled={abuseBusyId === acct.id}
                    onClick={() => void handleUnsuspendAccount(acct.id)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--cl-border)] bg-[var(--cl-surface)] px-3 text-xs font-semibold text-[var(--cl-text)] disabled:opacity-60"
                  >
                    Rehabilitar cuenta
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase text-[var(--cl-muted)]">
            Bloqueos IP y fingerprints activos: {abuse.activeBans.length}
          </h3>
          {abuse.activeBans.length === 0 ? (
            <p className="text-xs text-[var(--cl-muted)]">Sin bloqueos activos por IP o huella digital.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {abuse.activeBans.map((ban) => (
                <li
                  key={ban.id}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--cl-border)]/60 bg-[var(--cl-bg)] p-3 text-xs"
                >
                  <p className="font-semibold text-[var(--cl-text)]">{ban.reason}</p>
                  <div className="flex flex-wrap gap-3 text-[11px] text-[var(--cl-muted)]">
                    <span>IP hasta {formatAbuseTimestamp(ban.ipExpiresAt)}</span>
                    {ban.persistentFp ? <span>Huella persistente</span> : null}
                  </div>
                  <button
                    type="button"
                    disabled={abuseBusyId === ban.id}
                    onClick={() => void handleRevokeBan(ban.id)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--cl-border)] bg-[var(--cl-surface)] px-3 text-xs font-semibold text-[var(--cl-text)] disabled:opacity-60"
                  >
                    Revocar bloqueo
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {abuse.recentEvents.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase text-[var(--cl-muted)]">
              Incidentes recientes: {abuse.recentEvents.length}
            </h3>
            <ul className="flex flex-col gap-1.5 text-[11px] text-[var(--cl-muted)]">
              {abuse.recentEvents.slice(0, 10).map((ev) => (
                <li key={ev.id} className="rounded border border-[var(--cl-border)]/40 bg-[var(--cl-bg)] p-2">
                  <div className="flex items-center justify-between gap-2 font-semibold text-[var(--cl-text)]">
                    <span>{ev.signal}</span>
                    <span>{formatAbuseTimestamp(ev.createdAt)}</span>
                  </div>
                  <p>{ev.detail}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </main>
  );
}
