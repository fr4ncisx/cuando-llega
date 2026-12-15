import type { CorridorRoute, LatLngTuple, ServiceMode } from "./arrivals";

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const MAX_DEAD_RECKON_SEC = 35;

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findMatchingRoutePath(
  routes: readonly CorridorRoute[],
  carrier: string,
  mode: ServiceMode,
): readonly LatLngTuple[] | null {
  const exact = routes.find((r) => r.carrier === carrier && r.mode === mode && r.path.length >= 2);
  if (exact) return exact.path;
  const byCarrier = routes.find((r) => r.carrier === carrier && r.path.length >= 2);
  if (byCarrier) return byCarrier.path;
  const fallback = routes.find((r) => r.path.length >= 2);
  return fallback ? fallback.path : null;
}

export function projectVehicleAlongPath(
  lat: number,
  lng: number,
  path: readonly LatLngTuple[] | null,
  speedKmh: number,
  elapsedSeconds: number,
): LatLngTuple {
  if (!path || path.length < 2 || speedKmh <= 0 || elapsedSeconds <= 0) {
    return [lat, lng];
  }

  const clampedSec = Math.min(MAX_DEAD_RECKON_SEC, Math.max(0, elapsedSeconds));
  const targetAdvanceM = (speedKmh / 3.6) * clampedSec;
  if (targetAdvanceM < 1) {
    return [lat, lng];
  }

  let bestSegIdx = 0;
  let bestT = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  const cosLat = Math.cos(lat * DEG_TO_RAD);

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    if (!a || !b) continue;
    const ax = a[1] * cosLat;
    const ay = a[0];
    const bx = b[1] * cosLat;
    const by = b[0];
    const px = lng * cosLat;
    const py = lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const rawT = lenSq > 1e-16 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
    const t = Math.max(0, Math.min(1, rawT));
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    const distSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestSegIdx = i;
      bestT = t;
    }
  }

  const startPt = path[bestSegIdx];
  const nextPt = path[bestSegIdx + 1];
  if (!startPt || !nextPt) {
    return [lat, lng];
  }

  let curLat = startPt[0] + (nextPt[0] - startPt[0]) * bestT;
  let curLng = startPt[1] + (nextPt[1] - startPt[1]) * bestT;
  let remainingM = targetAdvanceM;

  for (let i = bestSegIdx; i < path.length - 1; i++) {
    const end = path[i + 1];
    if (!end) continue;
    const segLenM = haversineMeters(curLat, curLng, end[0], end[1]);
    if (segLenM >= remainingM && segLenM > 0.01) {
      const ratio = remainingM / segLenM;
      return [curLat + (end[0] - curLat) * ratio, curLng + (end[1] - curLng) * ratio];
    }
    remainingM -= segLenM;
    curLat = end[0];
    curLng = end[1];
  }

  const last = path.at(-1);
  return last ? [last[0], last[1]] : [lat, lng];
}
