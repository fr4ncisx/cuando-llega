"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  AlertTriangle,
  Building2,
  Clock,
  Gauge,
  Radio,
  Wrench,
  X,
} from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatAlertCategoryLabel,
  formatCordobaTime,
  formatMinutesLabel,
  formatTrafficLabel,
  type ArrivalItem,
  type CarrierSummary,
  type CorridorAlert,
  type CorridorRoute,
  type ServiceModeFilter,
  type TerminalId,
  type TerminalsCoordinates,
} from "@/domain/arrivals";
import {
  findMatchingRoutePath,
  haversineMeters,
  projectVehicleAlongPath,
} from "@/domain/map-kinematics";
import {
  buildAlertMarkerIcon,
  buildBusMarkerIcon,
  buildTerminalIcon,
  resolveCarrierMarkUrl,
  syncMarkerAccessibility,
} from "@/infrastructure/map/leaflet-markers";

const MAX_SMOOTH_GLIDE_METERS = 180;
const GLIDE_DURATION_MS = 950;
const REALTIME_TICK_MS = 1000;

interface CorridorMapProps {
  origin: TerminalId;
  serverTime?: string | null;
  items: readonly ArrivalItem[];
  routes: readonly CorridorRoute[];
  terminals: TerminalsCoordinates;
  alerts: readonly CorridorAlert[];
  carriers: readonly CarrierSummary[];
  focusedAlertId: string | null;
  carrierFilter: string;
  modeFilter: ServiceModeFilter;
  isUnavailable?: boolean;
  onModeChange: (nextMode: ServiceModeFilter) => void;
  onOpenCarrierFilter: () => void;
  onClearFilters: () => void;
}

interface InterpolatedMarkerState {
  marker: L.Marker;
  iconKey: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  startedAtMs: number;
}

function readCssToken(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

function routeStrokeColor(carrier: string): string {
  if (carrier === "etacer") return readCssToken("--cl-carrier-etacer", "currentColor");
  if (carrier === "fluviales") return readCssToken("--cl-carrier-fluviales", "currentColor");
  return readCssToken("--cl-carrier-default", "currentColor");
}

function buildRouteSignature(route: CorridorRoute): string {
  const n = route.path.length;
  const mid = route.path[Math.floor(n / 2)];
  const midPart = mid ? `${mid[0].toFixed(3)},${mid[1].toFixed(3)}` : "";
  return `${route.mode}:${n}:${midPart}`;
}

function resolveCarrierDisplayName(slug: string, carriers: readonly CarrierSummary[]): string {
  const found = carriers.find((c) => c.slug === slug);
  if (found) return found.displayName;
  if (slug === "etacer") return "Etacer";
  if (slug === "fluviales") return "Fluviales";
  return slug;
}

function pruneRemovedBusMarkers(
  busLayer: Map<string, InterpolatedMarkerState>,
  activeKeySet: Set<string>,
) {
  for (const [key, entry] of busLayer.entries()) {
    if (!activeKeySet.has(key)) {
      entry.marker.remove();
      busLayer.delete(key);
    }
  }
}

function upsertAlertMarker(
  map: L.Map,
  alertLayer: Map<string, L.Marker>,
  alert: CorridorAlert,
  isSelected: boolean,
  onSelectAlert: (id: string) => void,
) {
  const icon = buildAlertMarkerIcon(alert, isSelected);
  const existing = alertLayer.get(alert.id);
  if (!existing) {
    const marker = L.marker([alert.latitude, alert.longitude], {
      icon,
      title: alert.title,
      zIndexOffset: isSelected ? 350 : 200,
    }).addTo(map);
    syncMarkerAccessibility(marker, alert.title);
    marker.on("click", () => {
      onSelectAlert(alert.id);
      map.panTo([alert.latitude, alert.longitude], { animate: true });
    });
    alertLayer.set(alert.id, marker);
    return;
  }
  existing.setIcon(icon);
  existing.setZIndexOffset(isSelected ? 350 : 200);
  existing.setLatLng([alert.latitude, alert.longitude]);
  syncMarkerAccessibility(existing, alert.title);
}

function pruneRemovedAlertMarkers(
  alertLayer: Map<string, L.Marker>,
  activeAlertKeys: Set<string>,
) {
  for (const [id, marker] of alertLayer.entries()) {
    if (!activeAlertKeys.has(id)) {
      marker.remove();
      alertLayer.delete(id);
    }
  }
}

export function CorridorMap({
  origin,
  serverTime,
  items,
  routes,
  terminals,
  alerts,
  carriers,
  focusedAlertId,
  carrierFilter,
  modeFilter,
  isUnavailable = false,
  onModeChange,
  onOpenCarrierFilter,
  onClearFilters,
}: Readonly<CorridorMapProps>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const busLayerRef = useRef<Map<string, InterpolatedMarkerState>>(new Map());
  const alertLayerRef = useRef<Map<string, L.Marker>>(new Map());
  const terminalLayerRef = useRef<L.LayerGroup | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const prevOriginRef = useRef<TerminalId>(origin);
  const hasFittedBoundsRef = useRef<boolean>(false);
  const snapshotAnchorMsRef = useRef<number>(Date.now());
  const lastFocusedAlertIdRef = useRef<string | null>(null);
  const latestDataRef = useRef<{
    origin: TerminalId;
    liveVehicles: readonly (ArrivalItem & { latitude: number; longitude: number })[];
    routes: readonly CorridorRoute[];
    carriers: readonly CarrierSummary[];
    selectedKey: string | null;
  }>({
    origin,
    liveVehicles: [],
    routes,
    carriers,
    selectedKey: null,
  });

  const liveVehicles = useMemo(
    () =>
      items.filter(
        (item): item is ArrivalItem & { latitude: number; longitude: number } =>
          item.precisionSource === "live_gps" &&
          typeof item.latitude === "number" &&
          typeof item.longitude === "number",
      ),
    [items],
  );

  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(focusedAlertId);

  useEffect(() => {
    if (focusedAlertId) {
      setSelectedAlertId(focusedAlertId);
      setSelectedVehicleId(null);
    }
  }, [focusedAlertId]);

  const activeVehicleIndex = useMemo(() => {
    if (selectedAlertId || liveVehicles.length === 0) return -1;
    if (selectedVehicleId) {
      const idx = liveVehicles.findIndex((v) => (v.vehicleId ?? v.id) === selectedVehicleId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [liveVehicles, selectedVehicleId, selectedAlertId]);

  const activeVehicle = activeVehicleIndex >= 0 ? (liveVehicles[activeVehicleIndex] ?? null) : null;

  const activeAlert = useMemo(() => {
    if (!selectedAlertId) return null;
    return alerts.find((a) => a.id === selectedAlertId) ?? null;
  }, [alerts, selectedAlertId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      zoomControl: false,
      attributionControl: true,
    }).setView([-31.685, -60.61], 11);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 18,
    }).addTo(map);

    L.control.zoom({ position: "topright" }).addTo(map);

    const routeGroup = L.layerGroup().addTo(map);
    routeLayerRef.current = routeGroup;

    const terminalGroup = L.layerGroup().addTo(map);
    terminalLayerRef.current = terminalGroup;
    mapRef.current = map;

    const trackedMarkers = busLayerRef.current;
    const trackedAlerts = alertLayerRef.current;

    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
      trackedMarkers.clear();
      trackedAlerts.clear();
      routeLayerRef.current = null;
      terminalLayerRef.current = null;
      hasFittedBoundsRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const fitCorridorBounds = useCallback(
    (map: L.Map, animate = false) => {
      map.fitBounds(
        [
          [terminals.santa_fe[0], terminals.santa_fe[1]],
          [terminals.parana[0], terminals.parana[1]],
          [-31.70194, -60.50373],
          [-31.6485, -60.7085],
        ],
        { padding: [26, 26], animate },
      );
    },
    [terminals],
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map || hasFittedBoundsRef.current) return;
    hasFittedBoundsRef.current = true;
    fitCorridorBounds(map, false);
  }, [fitCorridorBounds]);

  useEffect(() => {
    const group = terminalLayerRef.current;
    if (!group) return;
    group.clearLayers();
    const sfMarker = L.marker([terminals.santa_fe[0], terminals.santa_fe[1]], {
      icon: buildTerminalIcon("Terminal Santa Fe", origin === "santa_fe"),
      title: "Terminal de Ómnibus Santa Fe",
      keyboard: false,
      interactive: false,
    }).addTo(group);
    syncMarkerAccessibility(sfMarker, "Terminal de Ómnibus Santa Fe", false);
    const paMarker = L.marker([terminals.parana[0], terminals.parana[1]], {
      icon: buildTerminalIcon("Terminal Paraná", origin === "parana"),
      title: "Terminal de Ómnibus Paraná",
      keyboard: false,
      interactive: false,
    }).addTo(group);
    syncMarkerAccessibility(paMarker, "Terminal de Ómnibus Paraná", false);
  }, [origin, terminals]);

  useEffect(() => {
    const group = routeLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (routes.length === 0) return;

    const primaryCarrier = activeVehicle?.carrier ?? routes[0]?.carrier;
    const primaryMode = activeVehicle?.mode ?? routes[0]?.mode;
    const primaryKey = primaryCarrier && primaryMode ? `${primaryCarrier}:${primaryMode}` : null;

    const primaryRoute =
      routes.find((r) => `${r.carrier}:${r.mode}` === primaryKey) ?? routes[0] ?? null;
    const seenSignatures = new Set<string>();
    if (primaryRoute) {
      seenSignatures.add(buildRouteSignature(primaryRoute));
    }

    for (const route of routes) {
      if (route === primaryRoute) continue;
      const sig = buildRouteSignature(route);
      if (seenSignatures.has(sig)) continue;
      seenSignatures.add(sig);
      const latLngs = route.path.map(([lat, lng]) => [lat, lng] as L.LatLngExpression);
      L.polyline(latLngs, {
        color: routeStrokeColor(route.carrier),
        weight: 2.5,
        opacity: 0.34,
        dashArray: "5 7",
        interactive: false,
      }).addTo(group);
    }

    if (primaryRoute && primaryRoute.path.length >= 2) {
      const latLngs = primaryRoute.path.map(([lat, lng]) => [lat, lng] as L.LatLngExpression);
      L.polyline(latLngs, {
        color: readCssToken("--cl-route-casing", "currentColor"),
        weight: 7,
        opacity: 0.55,
        interactive: false,
      }).addTo(group);
      L.polyline(latLngs, {
        color: routeStrokeColor(primaryRoute.carrier),
        weight: 4,
        opacity: 0.96,
        interactive: false,
      }).addTo(group);
    }
  }, [routes, activeVehicle]);

  useEffect(() => {
    const parsed = serverTime ? Date.parse(serverTime) : Number.NaN;
    snapshotAnchorMsRef.current = Number.isNaN(parsed) ? Date.now() : parsed;
  }, [serverTime, items]);

  const syncBusMarkers = useCallback((snapImmediately: boolean) => {
    const map = mapRef.current;
    if (!map) return;

    const {
      origin: curOrigin,
      liveVehicles: vehicles,
      routes: curRoutes,
      carriers: curCarriers,
      selectedKey: currentSelectedKey,
    } = latestDataRef.current;

    if (prevOriginRef.current !== curOrigin) {
      prevOriginRef.current = curOrigin;
      for (const entry of busLayerRef.current.values()) {
        entry.marker.remove();
      }
      busLayerRef.current.clear();
      setSelectedVehicleId(null);
      setSelectedAlertId(null);
    }

    const activeKeySet = new Set<string>();
    const nowPerf = performance.now();
    const elapsedSeconds = Math.max(0, (Date.now() - snapshotAnchorMsRef.current) / 1000);
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const forceSnap = snapImmediately || reducedMotion;

    const upsertOneBus = (bus: ArrivalItem & { latitude: number; longitude: number }) => {
      const key = bus.vehicleId ?? bus.id;
      activeKeySet.add(key);
      const existing = busLayerRef.current.get(key);
      const isSelected = key === currentSelectedKey;
      const iconKey = `${bus.carrier}:${isSelected ? 1 : 0}:${bus.isDelayed ? 1 : 0}:${bus.etaMinutes}`;
      const delayedSuffix = bus.isDelayed ? " Demorado" : "";
      const markerTitle = `${resolveCarrierDisplayName(bus.carrier, curCarriers)} ${formatMinutesLabel(bus.etaMinutes)}${delayedSuffix}`;
      const path = findMatchingRoutePath(curRoutes, bus.carrier, bus.mode);
      const [targetLat, targetLng] = projectVehicleAlongPath(
        bus.latitude,
        bus.longitude,
        path,
        bus.speedKmh ?? 0,
        elapsedSeconds,
      );

      if (!existing) {
        const marker = L.marker([targetLat, targetLng], {
          icon: buildBusMarkerIcon(bus, curCarriers, isSelected),
          title: markerTitle,
          zIndexOffset: isSelected ? 1000 : 400,
        }).addTo(map);
        syncMarkerAccessibility(marker, markerTitle);
        marker.on("click", () => {
          setSelectedAlertId(null);
          setSelectedVehicleId(key);
          const pos = marker.getLatLng();
          if (!map.getBounds().contains(pos)) {
            map.panTo([pos.lat, pos.lng], { animate: true });
          }
        });
        busLayerRef.current.set(key, {
          marker,
          iconKey,
          fromLat: targetLat,
          fromLng: targetLng,
          toLat: targetLat,
          toLng: targetLng,
          startedAtMs: nowPerf,
        });
        return;
      }

      if (existing.iconKey !== iconKey) {
        existing.iconKey = iconKey;
        existing.marker.setIcon(buildBusMarkerIcon(bus, curCarriers, isSelected));
        existing.marker.setZIndexOffset(isSelected ? 1000 : 400);
        syncMarkerAccessibility(existing.marker, markerTitle);
      }

      const currentPos = existing.marker.getLatLng();
      const jumpMeters = haversineMeters(currentPos.lat, currentPos.lng, targetLat, targetLng);
      if (forceSnap || jumpMeters > MAX_SMOOTH_GLIDE_METERS) {
        existing.fromLat = targetLat;
        existing.fromLng = targetLng;
        existing.toLat = targetLat;
        existing.toLng = targetLng;
        existing.startedAtMs = nowPerf;
        existing.marker.setLatLng([targetLat, targetLng]);
      } else if (existing.toLat !== targetLat || existing.toLng !== targetLng) {
        existing.fromLat = currentPos.lat;
        existing.fromLng = currentPos.lng;
        existing.toLat = targetLat;
        existing.toLng = targetLng;
        existing.startedAtMs = nowPerf;
      }
    };

    for (const bus of vehicles) {
      upsertOneBus(bus);
    }

    pruneRemovedBusMarkers(busLayerRef.current, activeKeySet);

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    if (forceSnap) {
      for (const entry of busLayerRef.current.values()) {
        entry.marker.setLatLng([entry.toLat, entry.toLng]);
      }
      return;
    }

    const step = (ts: number) => {
      let anyPending = false;
      for (const entry of busLayerRef.current.values()) {
        const t = Math.min(1, Math.max(0, (ts - entry.startedAtMs) / GLIDE_DURATION_MS));
        if (t < 1) {
          anyPending = true;
        }
        const lat = entry.fromLat + (entry.toLat - entry.fromLat) * t;
        const lng = entry.fromLng + (entry.toLng - entry.fromLng) * t;
        entry.marker.setLatLng([lat, lng]);
      }
      if (anyPending) {
        animFrameRef.current = requestAnimationFrame(step);
      }
    };
    animFrameRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    latestDataRef.current = {
      origin,
      liveVehicles,
      routes,
      carriers,
      selectedKey: activeVehicle ? (activeVehicle.vehicleId ?? activeVehicle.id) : null,
    };
    syncBusMarkers(false);
  }, [origin, liveVehicles, routes, carriers, activeVehicle, syncBusMarkers]);

  useEffect(() => {
    const tickId = window.setInterval(() => {
      syncBusMarkers(false);
    }, REALTIME_TICK_MS);

    const handleResumeSnap = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      syncBusMarkers(true);
    };

    document.addEventListener("visibilitychange", handleResumeSnap);
    window.addEventListener("focus", handleResumeSnap);
    return () => {
      window.clearInterval(tickId);
      document.removeEventListener("visibilitychange", handleResumeSnap);
      window.removeEventListener("focus", handleResumeSnap);
    };
  }, [syncBusMarkers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeAlertKeys = new Set<string>();
    const handleSelectAlert = (id: string) => {
      setSelectedVehicleId(null);
      setSelectedAlertId(id);
    };
    for (const alert of alerts) {
      activeAlertKeys.add(alert.id);
      upsertAlertMarker(map, alertLayerRef.current, alert, selectedAlertId === alert.id, handleSelectAlert);
    }

    pruneRemovedAlertMarkers(alertLayerRef.current, activeAlertKeys);
  }, [alerts, selectedAlertId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!focusedAlertId) {
      lastFocusedAlertIdRef.current = null;
      return;
    }
    if (lastFocusedAlertIdRef.current === focusedAlertId) return;
    const target = alerts.find((a) => a.id === focusedAlertId);
    if (target) {
      lastFocusedAlertIdRef.current = focusedAlertId;
      map.setView([target.latitude, target.longitude], 13, { animate: true });
    }
  }, [alerts, focusedAlertId]);

  const closeAlertAndFitCorridor = () => {
    setSelectedAlertId(null);
    setSelectedVehicleId(null);
    if (mapRef.current) {
      fitCorridorBounds(mapRef.current, true);
    }
  };

  const activeCarrierLabel =
    carrierFilter === "all" ? null : resolveCarrierDisplayName(carrierFilter, carriers);
  const hasActiveFilter = carrierFilter !== "all" || modeFilter !== "all";

  const renderSelectionBanner = () => {
    if (activeAlert) {
      const isSevereAlert = activeAlert.severity === "severe";
      const alertBorderClass = isSevereAlert ? "border-[var(--cl-danger)]" : "border-[var(--cl-accent)]";
      const alertBadgeClass = isSevereAlert ? "text-[var(--cl-danger)]" : "text-[var(--cl-accent)]";
      return (
        <m.div
          key={`alert-${activeAlert.id}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          aria-label="Detalle del incidente seleccionado"
          className={`flex shrink-0 items-center justify-between gap-3 rounded-2xl border-2 ${alertBorderClass} bg-[var(--cl-surface)] p-3.5`}
        >
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${alertBadgeClass}`}>
                {activeAlert.category === "breakdown" ? (
                  <Wrench aria-hidden="true" className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
                )}
                <span>{formatAlertCategoryLabel(activeAlert.category)}</span>
              </span>
              {activeAlert.extraDelayMinutes > 0 ? (
                <span className="text-xs font-bold" style={{ color: "var(--cl-fallback)" }}>
                  Demora +{activeAlert.extraDelayMinutes} min
                </span>
              ) : null}
            </div>
            <p className="font-display text-sm font-bold text-[var(--cl-text)]">{activeAlert.title}</p>
            <p className="truncate text-xs text-[var(--cl-muted)]">{activeAlert.locationLabel}</p>
          </div>

          <button
            type="button"
            onClick={closeAlertAndFitCorridor}
            aria-label="Cerrar aviso y ver corredor"
            title="Cerrar"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--cl-border)]/50 bg-[var(--cl-bg)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </m.div>
      );
    }

    if (activeVehicle) {
      const speedLabel =
        typeof activeVehicle.speedKmh === "number" ? `${Math.round(activeVehicle.speedKmh)} km/h` : "-- km/h";
      const showDelay =
        Boolean(activeVehicle.isDelayed) &&
        (typeof activeVehicle.delayMinutes !== "number" ||
          activeVehicle.delayMinutes === 0 ||
          activeVehicle.delayMinutes >= 3);
      const hasMinutes = Boolean(activeVehicle.delayMinutes && activeVehicle.delayMinutes >= 3);
      return (
        <m.div
          key={`bus-${activeVehicle.vehicleId ?? activeVehicle.id}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          aria-label="Detalle de la unidad seleccionada"
          className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border-2 border-[var(--cl-accent)] bg-[var(--cl-surface)] px-4 py-3"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <img
                src={resolveCarrierMarkUrl(activeVehicle.carrier, carriers)}
                alt=""
                width={20}
                height={20}
                className="h-5 w-5 shrink-0 rounded-md object-cover"
              />
              <span className="font-display text-sm font-bold text-[var(--cl-text)]">
                {resolveCarrierDisplayName(activeVehicle.carrier, carriers)}
              </span>
              {activeVehicle.vehicleId ? (
                <span className="rounded bg-[var(--cl-bg)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--cl-text)]">
                  {activeVehicle.vehicleId}
                </span>
              ) : null}
              <span className="text-xs font-semibold text-[var(--cl-text)]/80">
                {activeVehicle.mode === "direct" ? "Directo" : "Recorrido"}
              </span>
              {showDelay ? (
                <span
                  className="inline-flex items-center gap-1 text-xs font-bold"
                  style={{ color: "var(--cl-fallback)" }}
                >
                  <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  {hasMinutes ? (
                    <>
                      <span className="sr-only">Demorado</span>
                      <span className="font-tabular">+{activeVehicle.delayMinutes}m atraso</span>
                    </>
                  ) : (
                    <span>Demorado</span>
                  )}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--cl-muted)]">
              <span className="font-tabular inline-flex items-center gap-1 font-semibold text-[var(--cl-text)]">
                <Gauge aria-hidden="true" className="h-3.5 w-3.5 text-[var(--cl-accent)]" />
                <span>{speedLabel}</span>
              </span>
              <span>{formatTrafficLabel(activeVehicle.trafficLevel)}</span>
              {activeVehicle.segmentLabel ? (
                <span className="min-w-0 truncate">{activeVehicle.segmentLabel}</span>
              ) : null}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-display text-xl font-bold leading-none text-[var(--cl-accent)]">
              {formatMinutesLabel(activeVehicle.etaMinutes)}
            </p>
            <p className="font-tabular mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--cl-muted)]">
              <Clock aria-hidden="true" className="h-3 w-3 shrink-0" />
              <span>{formatCordobaTime(activeVehicle.estimatedArrivalTime)} hs</span>
            </p>
          </div>
        </m.div>
      );
    }

    let emptyMessage = "No hay unidades circulando en este momento.";
    if (hasActiveFilter) {
      emptyMessage = "No hay unidades en ruta con este filtro.";
    } else if (isUnavailable) {
      emptyMessage = "Servicio de seguimiento no disponible en este momento.";
    }

    return (
      <m.div
        key="no-bus"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        className="flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-[var(--cl-border)]/50 bg-[var(--cl-surface)] px-4 py-3 text-xs text-[var(--cl-muted)]"
      >
        <span>{emptyMessage}</span>
        {hasActiveFilter ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="inline-flex min-h-11 shrink-0 items-center font-bold text-[var(--cl-accent)]"
          >
            Ver todas
          </button>
        ) : null}
      </m.div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-x-clip">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <h2 className="font-tabular text-xs font-semibold text-[var(--cl-muted)]">
            Unidades en ruta: {liveVehicles.length}
          </h2>
          {!isUnavailable && liveVehicles.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--cl-live)]">
              <Radio aria-hidden="true" className="h-3 w-3 shrink-0" />
              <span>En vivo</span>
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <section
          aria-label="Alternar tipo de recorrido en mapa"
          className="grid flex-1 grid-cols-3 gap-1 rounded-xl border border-[var(--cl-border)]/35 bg-[var(--cl-surface)] p-1"
        >
          {(
            [
              ["all", "Todos"],
              ["direct", "Directo"],
              ["route", "Recorrido"],
            ] as const
          ).map(([value, label]) => {
            const selected = modeFilter === value;
            return (
              <m.button
                key={value}
                type="button"
                whileTap={{ scale: 0.98 }}
                aria-pressed={selected}
                onClick={() => onModeChange(value)}
                className={`relative min-h-11 rounded-lg px-2 text-xs font-bold ${
                  selected ? "text-[var(--cl-accent-fg)]" : "text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                }`}
              >
                {selected ? (
                  <m.span
                    layoutId="map-mode-active-pill"
                    transition={{ duration: 0.08, ease: "easeOut" }}
                    className="absolute inset-0 rounded-lg bg-[var(--cl-accent)]"
                  />
                ) : null}
                <span className="relative z-10">{label}</span>
              </m.button>
            );
          })}
        </section>

        <m.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onClick={onOpenCarrierFilter}
          aria-label={activeCarrierLabel ? `Empresa: ${activeCarrierLabel}` : "Filtrar por empresa"}
          title={activeCarrierLabel ? `Empresa: ${activeCarrierLabel}` : "Filtrar por empresa"}
          className={`relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
            activeCarrierLabel
              ? "border-[var(--cl-accent)] bg-[var(--cl-surface)] text-[var(--cl-text)]"
              : "border-[var(--cl-border)]/35 bg-[var(--cl-surface)] text-[var(--cl-muted)] hover:border-[var(--cl-accent)] hover:text-[var(--cl-text)]"
          }`}
        >
          <Building2 aria-hidden="true" className="h-4 w-4" />
          {activeCarrierLabel ? (
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--cl-accent)]"
            />
          ) : null}
        </m.button>
      </div>

      <div className="cl-leaflet-host relative min-h-50 flex-1 overflow-hidden rounded-2xl border border-[var(--cl-border)]/60 bg-[var(--cl-surface)]">
        <div
          ref={containerRef}
          role="region"
          className="h-full w-full"
          aria-label="Mapa en tiempo real del corredor Santa Fe y Paraná"
        />
      </div>

      <div aria-live="polite" className="shrink-0">
        <AnimatePresence mode="wait" initial={false}>
          {renderSelectionBanner()}
        </AnimatePresence>
      </div>
    </div>
  );
}
