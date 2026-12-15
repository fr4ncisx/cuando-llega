export type TerminalId = "santa_fe" | "parana";
export type ServiceMode = "direct" | "route";
export type ServiceModeFilter = "all" | ServiceMode;
export type PrecisionSource = "live_gps" | "schedule_fallback";
export type FeedMode = "live" | "mixed" | "schedule_only";
export type TrafficLevel = "normal" | "moderate" | "heavy";
export type AlertSeverity = "info" | "moderate" | "severe";
export type AlertCategory = "accident" | "roadwork" | "weather" | "traffic" | "breakdown";
export type AlertDirection = "both" | "santa_fe_to_parana" | "parana_to_santa_fe";

export interface CarrierSummary {
  slug: string;
  displayName: string;
  logoPath: string;
}

export type LatLngTuple = readonly [number, number];

export interface TerminalsCoordinates {
  santa_fe: LatLngTuple;
  parana: LatLngTuple;
}

export interface CorridorRoute {
  carrier: string;
  mode: ServiceMode;
  path: readonly LatLngTuple[];
}

export const DEFAULT_TERMINALS_COORDINATES: TerminalsCoordinates = {
  santa_fe: [-31.64319, -60.70057],
  parana: [-31.73929, -60.51785],
};

export const DEFAULT_CARRIERS: readonly CarrierSummary[] = [
  { slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" },
  { slug: "fluviales", displayName: "Fluviales", logoPath: "/logos/fluviales.svg" },
];

export interface CorridorAlert {
  id: string;
  title: string;
  description: string;
  severity: AlertSeverity;
  category: AlertCategory;
  direction: AlertDirection;
  segment: string;
  locationLabel: string;
  latitude: number;
  longitude: number;
  extraDelayMinutes: number;
  startedAt: string;
  expiresAt?: string | null;
}

export interface ArrivalItem {
  id: string;
  vehicleId?: string | null;
  carrier: string;
  mode: ServiceMode;
  etaMinutes: number;
  scheduledTime: string;
  estimatedArrivalTime: string;
  precisionSource: PrecisionSource;
  confidenceSecondsAgo: number | null;
  platform: string | null;
  latitude?: number | null;
  longitude?: number | null;
  speedKmh?: number | null;
  trafficLevel?: TrafficLevel;
  delayMinutes?: number;
  isDelayed?: boolean;
  segmentLabel?: string | null;
}

export interface ArrivalsResponse {
  serverTime: string;
  origin: TerminalId;
  destination: TerminalId;
  feedMode: FeedMode;
  carriers?: CarrierSummary[];
  terminals?: TerminalsCoordinates;
  routes?: CorridorRoute[];
  alerts?: CorridorAlert[];
  items: ArrivalItem[];
}

const CORDOBA_TIME_FORMATTER = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Cordoba",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatCordobaTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--";
  return CORDOBA_TIME_FORMATTER.format(date);
}

export function formatMinutesLabel(minutes: number): string {
  if (minutes <= 0) return "Llegando";
  if (minutes === 1) return "1 min";
  return `${minutes} min`;
}

export function formatTrafficLabel(level?: TrafficLevel): string {
  if (level === "heavy") return "Congestionado";
  if (level === "moderate") return "Tránsito moderado";
  return "Fluido";
}

export function formatAlertCategoryLabel(category: AlertCategory): string {
  switch (category) {
    case "accident":
      return "Accidente";
    case "roadwork":
      return "Obra vial";
    case "weather":
      return "Clima";
    case "breakdown":
      return "Avería mecánica";
    default:
      return "Tránsito";
  }
}

export function recomputeArrivalsCountdown(
  snapshot: ArrivalsResponse,
  nowMs: number,
  staleThresholdMs = 90000,
): { data: ArrivalsResponse; isStaleOffline: boolean } {
  const serverMs = new Date(snapshot.serverTime).getTime();
  const elapsedMs = Number.isNaN(serverMs) ? 0 : Math.max(0, nowMs - serverMs);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const isStaleOffline = elapsedMs > staleThresholdMs;

  const items = snapshot.items
    .map((item): ArrivalItem | null => {
      const estMs = new Date(item.estimatedArrivalTime).getTime();
      if (Number.isNaN(estMs)) return null;
      const diffMinutes = Math.max(0, Math.round((estMs - nowMs) / 60000));
      const updatedConfidence =
        item.confidenceSecondsAgo === null ? null : item.confidenceSecondsAgo + elapsedSeconds;
      const downgraded = updatedConfidence !== null && updatedConfidence > 90;
      const downgradedPrecision: PrecisionSource = downgraded
        ? "schedule_fallback"
        : item.precisionSource;
      if (estMs - nowMs < -60000) return null;
      return {
        ...item,
        etaMinutes: diffMinutes,
        precisionSource: downgradedPrecision,
        confidenceSecondsAgo: updatedConfidence,
        latitude: downgraded ? null : item.latitude,
        longitude: downgraded ? null : item.longitude,
        speedKmh: downgraded ? null : item.speedKmh,
      };
    })
    .filter((x): x is ArrivalItem => x !== null);

  return {
    data: {
      ...snapshot,
      items,
    },
    isStaleOffline,
  };
}

export function filterArrivalItems(
  items: ArrivalItem[],
  carrier: string,
  mode: ServiceModeFilter,
): ArrivalItem[] {
  return items.filter((item) => {
    if (carrier !== "all" && item.carrier !== carrier) return false;
    if (mode !== "all" && item.mode !== mode) return false;
    return true;
  });
}

export function filterCorridorRoutes(
  routes: readonly CorridorRoute[],
  carrier: string,
  mode: ServiceModeFilter,
): CorridorRoute[] {
  return routes.filter((route) => {
    if (carrier !== "all" && route.carrier !== carrier) return false;
    if (mode !== "all" && route.mode !== mode) return false;
    return route.path.length >= 2;
  });
}
