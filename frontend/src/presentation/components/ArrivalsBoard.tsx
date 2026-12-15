"use client";

import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Clock,
  Ellipsis,
  MapPinned,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  WifiOff,
  X,
} from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  countUnreadAlerts,
  markAlertsAsRead,
  readReadAlertIds,
  readRememberAlertsEnabled,
  writeRememberAlertsEnabled,
} from "@/domain/alerts-read";
import {
  DEFAULT_CARRIERS,
  DEFAULT_TERMINALS_COORDINATES,
  filterArrivalItems,
  filterCorridorRoutes,
  formatCordobaTime,
  formatMinutesLabel,
  recomputeArrivalsCountdown,
  type ArrivalItem,
  type ArrivalsResponse,
  type CarrierSummary,
  type CorridorAlert,
  type CorridorRoute,
  type ServiceModeFilter,
  type TerminalId,
} from "@/domain/arrivals";
import {
  readCachedArrivals,
  readOfflineCacheEnabled,
  writeCachedArrivals,
  writeOfflineCacheEnabled,
} from "@/domain/swr-cache";
import {
  dispatchTelemetryIfConsented,
  readConsentStatus,
  readDeviceTelemetryEnabled,
  writeConsentStatus,
  writeDeviceTelemetryEnabled,
  type ConsentStatus,
} from "@/domain/telemetry";
import { BrandLogo } from "./BrandLogo";
import { CorridorAlertsView } from "./CorridorAlertsView";
import { FiltersDialog } from "./FiltersDialog";
import { ConsentPromptDialog } from "./PrivacyDialogs";
import { InfoView } from "./InfoView";
import { ThemeToggle, type ResolvedTheme } from "./ThemeToggle";

const CorridorMap = dynamic(() => import("./CorridorMap").then((mod) => mod.CorridorMap), {
  ssr: false,
  loading: () => (
    <div className="flex flex-1 items-center justify-center rounded-2xl border border-[var(--cl-border)]/50 bg-[var(--cl-surface)] text-xs font-medium text-[var(--cl-muted)]">
      Cargando mapa del corredor...
    </div>
  ),
});

const POLL_MS = Number(process.env.NEXT_PUBLIC_POLL_INTERVAL_MS || "180000");
const MAP_POLL_MS = 30000;
const CACHE_MAX_AGE_MS = Number(process.env.NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS || "300000");
const MAX_VISIBLE_CARDS = 6;

type BoardTab = "arrivals" | "map" | "alerts" | "info";

const TAB_INDEX: Record<BoardTab, number> = {
  arrivals: 0,
  map: 1,
  alerts: 2,
  info: 3,
};

const TAB_ROUTES: Record<BoardTab, string> = {
  arrivals: "/",
  map: "/map",
  alerts: "/alerts",
  info: "/info",
};

function resolveTabFromPathname(pathname: string | null): BoardTab | null {
  if (!pathname) return null;
  if (pathname === "/map" || pathname.startsWith("/map/")) return "map";
  if (pathname === "/alerts" || pathname.startsWith("/alerts/")) return "alerts";
  if (
    pathname === "/info" ||
    pathname.startsWith("/info/") ||
    pathname === "/privacy" ||
    pathname.startsWith("/privacy/")
  ) {
    return "info";
  }
  if (pathname === "/" || pathname === "/schedules" || pathname.startsWith("/schedules/")) return "arrivals";
  return null;
}

function resolveCarrierMeta(slug: string, carriers: readonly CarrierSummary[]): CarrierSummary {
  const found = carriers.find((c) => c.slug === slug);
  if (found) return found;
  if (slug === "etacer") return { slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" };
  if (slug === "fluviales") return { slug: "fluviales", displayName: "Fluviales", logoPath: "/logos/fluviales.svg" };
  return {
    slug,
    displayName: slug.charAt(0).toUpperCase() + slug.slice(1).replaceAll("_", " "),
    logoPath: "/logos/fluviales.svg",
  };
}

function CarrierLogo({ carrier, carriers }: { carrier: string; carriers: readonly CarrierSummary[] }) {
  const meta = resolveCarrierMeta(carrier, carriers);
  return (
    <img
      src={meta.logoPath}
      alt={meta.displayName}
      width={meta.slug === "etacer" ? 88 : 98}
      height={24}
      className="h-5 w-auto rounded"
    />
  );
}

function PrecisionBadge({ item }: { item: ArrivalItem }) {
  const isLive = item.precisionSource === "live_gps";
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-semibold"
      style={{ color: isLive ? "var(--cl-live)" : "var(--cl-muted)" }}
    >
      {isLive ? (
        <Radio aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <CalendarClock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      )}
      <span>{isLive ? "En camino" : "Programado"}</span>
    </span>
  );
}

function DelayedBadge({ item }: { item: ArrivalItem }) {
  if (!item.isDelayed) return null;
  if (typeof item.delayMinutes === "number" && item.delayMinutes > 0 && item.delayMinutes < 3) {
    return null;
  }
  const hasMinutes = Boolean(item.delayMinutes && item.delayMinutes >= 3);
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-bold"
      style={{ color: "var(--cl-fallback)" }}
    >
      <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {hasMinutes ? (
        <>
          <span className="sr-only">Demorado</span>
          <span>+{item.delayMinutes}m atraso</span>
        </>
      ) : (
        <span>Demorado</span>
      )}
    </span>
  );
}

export function ArrivalsBoard({
  initialOrigin = "santa_fe",
  children,
}: {
  initialOrigin?: TerminalId;
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const routeTab = resolveTabFromPathname(pathname);
  const [origin, setOrigin] = useState<TerminalId>(initialOrigin);
  const [fallbackTab, setFallbackTab] = useState<BoardTab>(routeTab ?? "arrivals");
  const [navDirection, setNavDirection] = useState<number>(1);
  const [hasNavigated, setHasNavigated] = useState<boolean>(false);
  const [focusedAlertId, setFocusedAlertId] = useState<string | null>(null);
  const [carrierFilter, setCarrierFilter] = useState<string>("all");
  const [modeFilter, setModeFilter] = useState<ServiceModeFilter>("all");
  const [snapshot, setSnapshot] = useState<ArrivalsResponse | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState<boolean>(true);
  const [showSkeleton, setShowSkeleton] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [consent, setConsent] = useState<ConsentStatus>("rejected");
  const [consentReady, setConsentReady] = useState<boolean>(false);
  const [deviceTelemetryEnabled, setDeviceTelemetryEnabled] = useState<boolean>(true);
  const [offlineCacheEnabled, setOfflineCacheEnabled] = useState<boolean>(true);
  const [rememberAlertsEnabled, setRememberAlertsEnabled] = useState<boolean>(true);
  const [readAlertIds, setReadAlertIds] = useState<string[]>([]);
  const [showFiltersModal, setShowFiltersModal] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const lastStatusRef = useRef<string>("");
  const lastSyncRef = useRef<number>(Date.now());
  const latestOriginRef = useRef<TerminalId>(origin);
  latestOriginRef.current = origin;
  const themeRef = useRef<ResolvedTheme>("light");
  const originLabelId = useId();

  const activeTab = routeTab ?? fallbackTab;
  const prevTabRef = useRef<BoardTab>(activeTab);

  useEffect(() => {
    if (prevTabRef.current !== activeTab) {
      setNavDirection(TAB_INDEX[activeTab] >= TAB_INDEX[prevTabRef.current] ? 1 : -1);
      setHasNavigated(true);
      prevTabRef.current = activeTab;
    }
  }, [activeTab]);

  const navigateTab = useCallback(
    (nextTab: BoardTab) => {
      if (activeTab === nextTab) return;
      setHasNavigated(true);
      setNavDirection(TAB_INDEX[nextTab] >= TAB_INDEX[activeTab] ? 1 : -1);
      setFallbackTab(nextTab);
      const href = TAB_ROUTES[nextTab];
      if (pathname !== href) {
        router.push(href);
      }
    },
    [activeTab, pathname, router],
  );

  const announceStatus = useCallback((msg: string) => {
    const next = msg === lastStatusRef.current ? `${msg}\u00A0` : msg;
    lastStatusRef.current = msg;
    setStatusMessage(next);
  }, []);

  useEffect(() => {
    if (!loading || snapshot !== null) {
      setShowSkeleton(false);
      return;
    }
    const timer = window.setTimeout(() => setShowSkeleton(true), 140);
    return () => window.clearTimeout(timer);
  }, [loading, snapshot]);

  const warmOppositeOrigin = useCallback(async (currentOrigin: TerminalId) => {
    const oppositeOrigin: TerminalId = currentOrigin === "santa_fe" ? "parana" : "santa_fe";
    if (readCachedArrivals(oppositeOrigin, Date.now(), CACHE_MAX_AGE_MS)) {
      return;
    }
    try {
      const res = await fetch(`/api/arrivals?origin=${oppositeOrigin}&carrier=all&mode=all&limit=12`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as ArrivalsResponse;
      writeCachedArrivals(oppositeOrigin, data, Date.now());
    } catch {
      return;
    }
  }, []);

  const fetchArrivals = useCallback(
    async (targetOrigin: TerminalId, isBackground: boolean) => {
      if (!isBackground) {
        setLoading(true);
        announceStatus("Cargando horarios");
      }
      setErrorMessage(null);

      try {
        const res = await fetch(`/api/arrivals?origin=${targetOrigin}&carrier=all&mode=all&limit=12`, {
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("unavailable");
        }
        const data = (await res.json()) as ArrivalsResponse;
        const ts = Date.now();
        writeCachedArrivals(targetOrigin, data, ts);
        if (latestOriginRef.current === targetOrigin) {
          lastSyncRef.current = ts;
          setSnapshot(data);
          setNowMs(ts);
          announceStatus("");
        }
        void warmOppositeOrigin(targetOrigin);
      } catch {
        if (latestOriginRef.current === targetOrigin) {
          setErrorMessage("No pudimos actualizar los horarios. Revisá tu conexión e intentá de nuevo.");
          announceStatus("No pudimos actualizar los horarios");
        }
      } finally {
        if (latestOriginRef.current === targetOrigin) {
          setLoading(false);
        }
      }
    },
    [announceStatus, warmOppositeOrigin],
  );

  useEffect(() => {
    setReadAlertIds(readReadAlertIds());
    setDeviceTelemetryEnabled(readDeviceTelemetryEnabled());
    setOfflineCacheEnabled(readOfflineCacheEnabled());
    setRememberAlertsEnabled(readRememberAlertsEnabled());
    const initialConsent = readConsentStatus();
    setConsent(initialConsent);
    setConsentReady(true);
    if (initialConsent === "accepted") {
      void dispatchTelemetryIfConsented({
        eventType: "app_open",
        origin: initialOrigin,
        carrierFilter: "all",
        modeFilter: "all",
        theme: themeRef.current,
        consentOverride: initialConsent,
      });
    }
  }, [initialOrigin]);

  useEffect(() => {
    const ts = Date.now();
    const cached = readCachedArrivals(origin, ts, CACHE_MAX_AGE_MS);
    if (cached) {
      setSnapshot(cached);
      setNowMs(ts);
      setLoading(false);
      void fetchArrivals(origin, true);
    } else {
      setSnapshot(null);
      void fetchArrivals(origin, false);
    }
  }, [origin, fetchArrivals]);

  useEffect(() => {
    const activeInterval = activeTab === "map" ? MAP_POLL_MS : POLL_MS;
    const tickId = window.setInterval(() => setNowMs(Date.now()), 5000);
    const pollId = window.setInterval(() => {
      void fetchArrivals(origin, true);
    }, activeInterval);

    const handleResumeSync = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      setNowMs(Date.now());
      if (Date.now() - lastSyncRef.current >= activeInterval) {
        void fetchArrivals(origin, true);
      }
    };

    document.addEventListener("visibilitychange", handleResumeSync);
    window.addEventListener("focus", handleResumeSync);
    return () => {
      window.clearInterval(tickId);
      window.clearInterval(pollId);
      document.removeEventListener("visibilitychange", handleResumeSync);
      window.removeEventListener("focus", handleResumeSync);
    };
  }, [origin, activeTab, fetchArrivals]);

  const activeCarriers = useMemo<readonly CarrierSummary[]>(() => {
    if (snapshot?.carriers && snapshot.carriers.length > 0) {
      return snapshot.carriers;
    }
    return DEFAULT_CARRIERS;
  }, [snapshot]);

  const activeTerminals = useMemo(
    () => snapshot?.terminals ?? DEFAULT_TERMINALS_COORDINATES,
    [snapshot],
  );

  const activeRoutes = useMemo<readonly CorridorRoute[]>(() => {
    if (!snapshot?.routes) return [];
    return filterCorridorRoutes(snapshot.routes, carrierFilter, modeFilter);
  }, [snapshot, carrierFilter, modeFilter]);

  const activeAlerts = useMemo<readonly CorridorAlert[]>(() => snapshot?.alerts ?? [], [snapshot]);
  const unreadAlertsCount = useMemo(
    () => countUnreadAlerts(activeAlerts, readAlertIds),
    [activeAlerts, readAlertIds],
  );

  const staleThresholdMs = Math.max(POLL_MS + 30000, 90000);
  const computed = useMemo(() => {
    if (!snapshot) return null;
    return recomputeArrivalsCountdown(snapshot, nowMs, staleThresholdMs);
  }, [snapshot, nowMs, staleThresholdMs]);

  const filteredItems = useMemo(() => {
    if (!computed) return [];
    return filterArrivalItems(computed.data.items, carrierFilter, modeFilter);
  }, [computed, carrierFilter, modeFilter]);

  const visibleItems = useMemo(() => filteredItems.slice(0, MAX_VISIBLE_CARDS), [filteredItems]);
  const delayedCount = useMemo(() => filteredItems.filter((item) => item.isDelayed).length, [filteredItems]);

  const heroItem = visibleItems[0] ?? null;
  const upcomingItems = visibleItems.slice(1);
  const activeFilterCount = (carrierFilter !== "all" ? 1 : 0) + (modeFilter !== "all" ? 1 : 0);

  const handleDirectionChange = (nextOrigin: TerminalId) => {
    if (nextOrigin === origin) return;
    setFocusedAlertId(null);
    setOrigin(nextOrigin);
    void dispatchTelemetryIfConsented({
      eventType: "filter_change",
      origin: nextOrigin,
      carrierFilter,
      modeFilter,
      theme: themeRef.current,
      consentOverride: consent,
    });
  };

  const applyFilters = (nextCarrier: string, nextMode: ServiceModeFilter) => {
    const changed = nextCarrier !== carrierFilter || nextMode !== modeFilter;
    setCarrierFilter(nextCarrier);
    setModeFilter(nextMode);
    setShowFiltersModal(false);
    if (changed) {
      void dispatchTelemetryIfConsented({
        eventType: "filter_change",
        origin,
        carrierFilter: nextCarrier,
        modeFilter: nextMode,
        theme: themeRef.current,
        consentOverride: consent,
      });
    }
  };

  const handleManualRefresh = () => {
    void fetchArrivals(origin, Boolean(snapshot));
    void dispatchTelemetryIfConsented({
      eventType: "arrival_refresh",
      origin,
      carrierFilter,
      modeFilter,
      theme: themeRef.current,
      consentOverride: consent,
    });
  };

  const handleConsentChoice = (choice: "accepted" | "rejected") => {
    writeConsentStatus(choice);
    setConsent(choice);
    if (choice === "accepted") {
      void dispatchTelemetryIfConsented({
        eventType: "app_open",
        origin,
        carrierFilter,
        modeFilter,
        theme: themeRef.current,
        consentOverride: "accepted",
      });
    }
  };

  const handleDeviceTelemetryChange = (enabled: boolean) => {
    writeDeviceTelemetryEnabled(enabled);
    setDeviceTelemetryEnabled(enabled);
  };

  const handleOfflineCacheChange = (enabled: boolean) => {
    writeOfflineCacheEnabled(enabled);
    setOfflineCacheEnabled(enabled);
  };

  const handleRememberAlertsChange = (enabled: boolean) => {
    writeRememberAlertsEnabled(enabled);
    setRememberAlertsEnabled(enabled);
    if (!enabled) {
      setReadAlertIds([]);
    }
  };

  const handleMarkAllAlertsRead = () => {
    if (activeAlerts.length === 0) return;
    setReadAlertIds((prev) => markAlertsAsRead(prev, activeAlerts.map((a) => a.id)));
  };

  const handleInspectAlertOnMap = (alert: CorridorAlert) => {
    setReadAlertIds((prev) => markAlertsAsRead(prev, [alert.id]));
    setFocusedAlertId(alert.id);
    navigateTab("map");
  };

  const carrierFilterLabel =
    carrierFilter === "all" ? null : resolveCarrierMeta(carrierFilter, activeCarriers).displayName;
  const modeFilterLabel =
    modeFilter === "direct" ? "Directo" : modeFilter === "route" ? "Recorrido" : null;

  return (
    <div className="flex flex-1 flex-col justify-between gap-2.5 overflow-hidden px-4 pb-2 pt-3">
      <header className="flex shrink-0 flex-col gap-3">
        <div className="cl-header-band flex items-center justify-between gap-2 rounded-2xl border border-[var(--cl-accent)]/25 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo className="h-8 w-8 shrink-0" />
            <h1 className="font-display truncate text-xl font-bold tracking-tight text-[var(--cl-text)]">
              CuandoLlega
            </h1>
          </div>

          <ThemeToggle
            onThemeChange={(nextTheme) => {
              themeRef.current = nextTheme;
              void dispatchTelemetryIfConsented({
                eventType: "theme_toggle",
                origin,
                carrierFilter,
                modeFilter,
                theme: nextTheme,
                consentOverride: consent,
              });
            }}
          />
        </div>

        {(activeTab === "arrivals" || activeTab === "map") ? (
          <div className="flex flex-col gap-1.5">
            <span id={originLabelId} className="text-xs font-medium text-[var(--cl-muted)]">
              Salidas desde
            </span>
            <div
              role="group"
              aria-labelledby={originLabelId}
              className="grid grid-cols-2 gap-1 rounded-2xl border border-[var(--cl-border)]/25 bg-[var(--cl-surface)] p-1"
            >
              {(
                [
                  ["santa_fe", "Santa Fe", "Salidas desde Santa Fe"],
                  ["parana", "Paraná", "Salidas desde Paraná"],
                ] as const
              ).map(([id, label, ariaLabel]) => {
                const selected = origin === id;
                return (
                  <m.button
                    key={id}
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    aria-label={ariaLabel}
                    aria-pressed={selected}
                    onClick={() => handleDirectionChange(id)}
                    className={`relative min-h-[44px] rounded-xl px-3 text-xs font-bold ${
                      selected ? "text-[var(--cl-accent-fg)]" : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                    }`}
                  >
                    {selected ? (
                      <m.span
                        layoutId="origin-active-pill"
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                        className="absolute inset-0 rounded-xl bg-[var(--cl-accent)] shadow-xs"
                      />
                    ) : null}
                    <span className="relative z-10">{label}</span>
                  </m.button>
                );
              })}
            </div>
          </div>
        ) : null}
      </header>

      <p className="sr-only" role="status">
        {statusMessage}
      </p>

      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {children}
        <m.div
          key={activeTab}
          initial={hasNavigated ? { opacity: 0, x: navDirection * 18 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="flex min-h-0 flex-1 flex-col gap-2"
        >
            {activeTab === "map" ? (
              <CorridorMap
                origin={origin}
                serverTime={snapshot?.serverTime ?? null}
                items={filteredItems}
                routes={activeRoutes}
                terminals={activeTerminals}
                alerts={activeAlerts}
                carriers={activeCarriers}
                focusedAlertId={focusedAlertId}
                carrierFilter={carrierFilter}
                modeFilter={modeFilter}
                onModeChange={(nextMode) => applyFilters(carrierFilter, nextMode)}
                onOpenCarrierFilter={() => setShowFiltersModal(true)}
                onClearFilters={() => applyFilters("all", "all")}
              />
            ) : activeTab === "alerts" ? (
              <CorridorAlertsView
                alerts={activeAlerts}
                readAlertIds={readAlertIds}
                delayedCount={delayedCount}
                onMarkAllRead={handleMarkAllAlertsRead}
                onInspectOnMap={handleInspectAlertOnMap}
              />
            ) : activeTab === "info" ? (
              <InfoView
                consent={consent}
                onConsentChange={handleConsentChoice}
                deviceTelemetryEnabled={deviceTelemetryEnabled}
                onDeviceTelemetryChange={handleDeviceTelemetryChange}
                offlineCacheEnabled={offlineCacheEnabled}
                onOfflineCacheChange={handleOfflineCacheChange}
                rememberAlertsEnabled={rememberAlertsEnabled}
                onRememberAlertsChange={handleRememberAlertsChange}
                initialSection={pathname?.startsWith("/privacy") ? "privacy" : "general"}
              />
            ) : (
              <>
                <div className="flex shrink-0 items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[var(--cl-muted)]">Próxima salida</h2>
                  <m.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => setShowFiltersModal(true)}
                    aria-label={activeFilterCount > 0 ? `Filtros: ${activeFilterCount} activos` : "Filtrar salidas"}
                    title="Filtrar salidas"
                    className={`inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold ${
                      activeFilterCount > 0
                        ? "border border-[var(--cl-accent)]/60 bg-[var(--cl-surface)] text-[var(--cl-text)]"
                        : "text-[var(--cl-muted)] hover:bg-[var(--cl-surface)] hover:text-[var(--cl-text)]"
                    }`}
                  >
                    <SlidersHorizontal aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>Filtrar</span>
                    {activeFilterCount > 0 ? (
                      <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--cl-accent)] px-1 text-[10px] font-bold text-[var(--cl-accent-fg)]">
                        {activeFilterCount}
                      </span>
                    ) : null}
                  </m.button>
                </div>

                <AnimatePresence initial={false}>
                  {activeFilterCount > 0 ? (
                    <m.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.16 }}
                      aria-label="Filtros aplicados"
                      className="flex shrink-0 flex-wrap items-center gap-2 overflow-hidden"
                    >
                      {carrierFilterLabel ? (
                        <m.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={() => applyFilters("all", modeFilter)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-3 text-xs font-semibold text-[var(--cl-text)]"
                        >
                          <span>{carrierFilterLabel}</span>
                          <X aria-hidden="true" className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
                        </m.button>
                      ) : null}
                      {modeFilterLabel ? (
                        <m.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={() => applyFilters(carrierFilter, "all")}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--cl-border)]/70 bg-[var(--cl-surface)] px-3 text-xs font-semibold text-[var(--cl-text)]"
                        >
                          <span>{modeFilterLabel}</span>
                          <X aria-hidden="true" className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
                        </m.button>
                      ) : null}
                    </m.div>
                  ) : null}
                </AnimatePresence>

                {errorMessage && snapshot ? (
                  <m.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    role="alert"
                    className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-[var(--cl-danger)]/60 bg-[var(--cl-surface)] py-1 pl-3.5 pr-1.5 text-xs"
                  >
                    <span className="inline-flex items-center gap-2 truncate font-medium">
                      <WifiOff aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--cl-danger)]" />
                      <span className="truncate">Mostrando los últimos horarios guardados</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleManualRefresh}
                      className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-2.5 text-xs font-bold text-[var(--cl-accent)]"
                    >
                      Reintentar
                    </button>
                  </m.div>
                ) : computed?.isStaleOffline ? (
                  <m.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-[var(--cl-border)]/60 bg-[var(--cl-surface)] py-1 pl-3.5 pr-1.5 text-xs text-[var(--cl-muted)]"
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <WifiOff aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Mostrando los últimos horarios guardados</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleManualRefresh}
                      className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-2.5 text-xs font-semibold text-[var(--cl-accent)]"
                    >
                      Actualizar
                    </button>
                  </m.div>
                ) : null}

                {loading && !snapshot ? (
                  showSkeleton ? (
                    <section
                      aria-label="Cargando próximos servicios"
                      className="skeleton flex flex-1 flex-col gap-2.5"
                      aria-busy="true"
                      inert
                      aria-hidden="true"
                    >
                      <div className="h-[88px] rounded-2xl border border-[var(--cl-border)]/40 bg-[var(--cl-surface)] p-4">
                        <div className="sk-block mb-3 h-5 w-28" />
                        <div className="sk-block h-6 w-36" />
                      </div>
                      <div className="divide-y divide-[var(--cl-border)]/35 rounded-2xl border border-[var(--cl-border)]/40 bg-[var(--cl-surface)]">
                        {[0, 1, 2, 3, 4].map((row) => (
                          <div key={row} className="px-4 py-2.5">
                            <div className="sk-block mb-1.5 h-4 w-24" />
                            <div className="sk-block h-3.5 w-32" />
                          </div>
                        ))}
                      </div>
                    </section>
                  ) : (
                    <div className="flex-1" />
                  )
                ) : errorMessage && !snapshot ? (
                  <m.section
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.2 }}
                    role="alert"
                    className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--cl-border)]/60 bg-[var(--cl-surface)] p-6 text-center"
                  >
                    <WifiOff aria-hidden="true" className="h-8 w-8 text-[var(--cl-danger)]" />
                    <h3 className="font-display text-lg font-bold">Sin conexión por ahora</h3>
                    <p className="max-w-[260px] text-xs leading-relaxed text-[var(--cl-muted)]">{errorMessage}</p>
                    <m.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      onClick={handleManualRefresh}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--cl-accent)] px-5 text-sm font-bold text-[var(--cl-accent-fg)]"
                    >
                      <RefreshCw aria-hidden="true" className="h-4 w-4" />
                      <span>Reintentar</span>
                    </m.button>
                  </m.section>
                ) : heroItem === null ? (
                  <m.section
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.2 }}
                    className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-2xl border border-[var(--cl-border)]/60 bg-[var(--cl-surface)] p-6 text-center"
                  >
                    <CalendarClock aria-hidden="true" className="h-8 w-8 text-[var(--cl-muted)]" />
                    <h3 className="font-display text-base font-bold">No hay salidas con este filtro</h3>
                    <p className="max-w-[260px] text-xs leading-relaxed text-[var(--cl-muted)]">
                      Probá elegir otra empresa o mostrar todos los recorridos.
                    </p>
                    {activeFilterCount > 0 ? (
                      <m.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => applyFilters("all", "all")}
                        className="mt-1 min-h-[48px] rounded-xl bg-[var(--cl-accent)] px-5 text-sm font-bold text-[var(--cl-accent-fg)]"
                      >
                        Ver todas las salidas
                      </m.button>
                    ) : null}
                  </m.section>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col gap-2.5">
                    <article
                      aria-label="Próxima salida"
                      className="cl-hero-surface flex shrink-0 items-center justify-between gap-4 rounded-2xl border-2 border-[var(--cl-accent)]/55 px-4 py-3.5 shadow-sm"
                    >
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <CarrierLogo carrier={heroItem.carrier} carriers={activeCarriers} />
                          <span className="text-xs font-semibold text-[var(--cl-text)]/80">
                            {heroItem.mode === "direct" ? "Directo" : "Recorrido"}
                          </span>
                          {heroItem.platform ? (
                            <span className="text-xs font-medium text-[var(--cl-muted)]">
                              Andén {heroItem.platform}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <PrecisionBadge item={heroItem} />
                          <DelayedBadge item={heroItem} />
                        </div>
                      </div>

                      <div className="shrink-0 text-right" aria-live="polite">
                        <p className="font-display text-3xl font-bold leading-none tracking-tight text-[var(--cl-accent)]">
                          {formatMinutesLabel(heroItem.etaMinutes)}
                        </p>
                        <p className="font-tabular mt-1 text-sm font-semibold text-[var(--cl-text)]/80">
                          {formatCordobaTime(heroItem.estimatedArrivalTime)} hs
                        </p>
                      </div>
                    </article>

                    {upcomingItems.length > 0 ? (
                      <div className="flex min-h-0 flex-1 flex-col gap-1.5">
                        <h3 className="shrink-0 text-xs font-semibold text-[var(--cl-muted)]">Siguientes salidas</h3>
                        <ul
                          aria-label="Siguientes servicios"
                          className="divide-y divide-[var(--cl-accent)]/15 rounded-2xl border border-[var(--cl-accent)]/25 bg-[var(--cl-surface)]/95"
                        >
                          {upcomingItems.map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                              <div className="flex min-w-0 flex-col gap-1">
                                <div className="flex flex-wrap items-center gap-3">
                                  <CarrierLogo carrier={item.carrier} carriers={activeCarriers} />
                                  <span className="text-xs font-semibold text-[var(--cl-text)]/80">
                                    {item.mode === "direct" ? "Directo" : "Recorrido"}
                                  </span>
                                  {item.platform ? (
                                    <span className="text-xs font-medium text-[var(--cl-muted)]">
                                      Andén {item.platform}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <PrecisionBadge item={item} />
                                  <DelayedBadge item={item} />
                                </div>
                              </div>

                              <div className="shrink-0 text-right">
                                <p className="font-display text-lg font-bold leading-none text-[var(--cl-text)]">
                                  {formatMinutesLabel(item.etaMinutes)}
                                </p>
                                <p className="font-tabular mt-1 text-xs font-medium text-[var(--cl-muted)]">
                                  {formatCordobaTime(item.estimatedArrivalTime)} hs
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                )}
              </>
            )}
        </m.div>
      </main>

      <nav
        aria-label="Navegación principal"
        className="grid shrink-0 grid-cols-4 gap-1 rounded-2xl border border-[var(--cl-accent)]/25 bg-[var(--cl-surface)]/95 p-1"
      >
        {(
          [
            { id: "arrivals", href: "/", label: "Horarios", ariaLabel: "Horarios", icon: Clock },
            { id: "map", href: "/map", label: "Mapa", ariaLabel: "Mapa", icon: MapPinned },
            {
              id: "alerts",
              href: "/alerts",
              label: "Avisos",
              ariaLabel: unreadAlertsCount > 0 ? `Avisos: ${unreadAlertsCount} sin leer` : "Avisos",
              icon: Bell,
            },
            { id: "info", href: "/info", label: "Más", ariaLabel: "Más", icon: Ellipsis },
          ] as const
        ).map((tab) => {
          const isCurrent = activeTab === tab.id;
          const Icon = tab.icon;
          const showBadge = tab.id === "alerts" && unreadAlertsCount > 0;

          return (
            <Link
              key={tab.id}
              href={tab.href}
              onClick={() => {
                if (tab.id === "arrivals") {
                  setFocusedAlertId(null);
                }
                if (activeTab !== tab.id) {
                  setHasNavigated(true);
                  setNavDirection(TAB_INDEX[tab.id] >= TAB_INDEX[activeTab] ? 1 : -1);
                  setFallbackTab(tab.id);
                }
              }}
              aria-current={isCurrent ? "page" : undefined}
              aria-label={tab.ariaLabel}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-semibold transition-transform active:scale-[0.96] ${
                isCurrent ? "text-[var(--cl-accent)]" : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
              }`}
            >
              {isCurrent ? (
                <m.span
                  layoutId="nav-active-pill"
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  className="absolute inset-0 rounded-xl border border-[var(--cl-accent)]/35 bg-[var(--cl-accent)]/12"
                />
              ) : null}
              <span className="relative z-10 inline-flex">
                <Icon aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.1} />
                <AnimatePresence initial={false}>
                  {showBadge ? (
                    <m.span
                      key="alerts-badge"
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.5, opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="absolute -right-2 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--cl-accent)] px-1 text-[10px] font-bold leading-none text-[var(--cl-accent-fg)]"
                    >
                      {unreadAlertsCount}
                    </m.span>
                  ) : null}
                </AnimatePresence>
              </span>
              <span className="relative z-10">{tab.label}</span>
            </Link>
          );
        })}
      </nav>

      <FiltersDialog
        open={showFiltersModal}
        carriers={activeCarriers}
        carrierFilter={carrierFilter}
        modeFilter={modeFilter}
        showModeSection={activeTab !== "map"}
        onApply={applyFilters}
        onClose={() => setShowFiltersModal(false)}
      />

      <ConsentPromptDialog
        open={consentReady && consent === "undecided" && !showFiltersModal && activeTab !== "info"}
        onChoice={handleConsentChoice}
      />
    </div>
  );
}
