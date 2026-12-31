import L from "leaflet";
import type { ArrivalItem, CarrierSummary, CorridorAlert } from "@/domain/arrivals";

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function resolveCarrierMarkUrl(slug: string, carriers: readonly CarrierSummary[]): string {
  if (slug === "etacer") return "/logos/etacer-mark.svg";
  if (slug === "fluviales") return "/logos/fluviales-mark.svg";
  const found = carriers.find((c) => c.slug === slug);
  if (found?.logoPath && found.logoPath.startsWith("/logos/") && !found.logoPath.includes("..")) {
    return found.logoPath;
  }
  return "/logos/fluviales-mark.svg";
}

function resolveBusMarkerBg(carrier: string): string {
  if (carrier === "etacer") return "var(--cl-carrier-marker-etacer)";
  if (carrier === "fluviales") return "var(--cl-carrier-marker-fluviales)";
  return "var(--cl-carrier-marker-default)";
}

function resolveBusBorderRing(selected: boolean, isDelayed?: boolean): string {
  if (selected) return "3px solid var(--cl-accent)";
  if (isDelayed) return "2.5px solid var(--cl-fallback)";
  return "2px solid var(--cl-marker-border)";
}

export function buildBusMarkerIcon(
  item: ArrivalItem,
  carriers: readonly CarrierSummary[],
  selected: boolean,
): L.DivIcon {
  const bgColor = resolveBusMarkerBg(item.carrier);
  const markUrl = escapeHtml(resolveCarrierMarkUrl(item.carrier, carriers));
  const hitboxSize = selected ? 48 : 44;
  const hitboxHalf = hitboxSize / 2;
  const visualSize = selected ? 42 : 34;
  const opacity = selected ? "1" : "0.94";
  const borderRing = resolveBusBorderRing(selected, item.isDelayed);
  const halo = selected
    ? "0 0 0 4px color-mix(in oklab, var(--cl-accent) 35%, transparent), 0 4px 14px rgba(0,0,0,0.55)"
    : "0 2px 6px rgba(0,0,0,0.4)";
  const badgeSize = selected ? 16 : 14;
  const badgeHtml = item.isDelayed
    ? `<span style="position:absolute;top:-4px;right:-4px;width:${badgeSize}px;height:${badgeSize}px;border-radius:9999px;background:var(--cl-fallback);color:var(--cl-accent-fg);display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:900;border:1.5px solid var(--cl-route-casing);">!</span>`
    : "";

  return L.divIcon({
    className: selected ? "cl-bus-marker-wrapper cl-bus-marker-selected" : "cl-bus-marker-wrapper",
    iconSize: [hitboxSize, hitboxSize],
    iconAnchor: [hitboxHalf, hitboxHalf],
    html: `<div style="width:${hitboxSize}px;height:${hitboxSize}px;display:flex;align-items:center;justify-content:center;pointer-events:none;"><div style="position:relative;width:${visualSize}px;height:${visualSize}px;border-radius:9999px;background:${bgColor};border:${borderRing};opacity:${opacity};display:flex;align-items:center;justify-content:center;box-shadow:${halo};pointer-events:auto;"><img src="${markUrl}" alt="" width="${visualSize}" height="${visualSize}" style="width:100%;height:100%;object-fit:contain;border-radius:9999px;display:block;pointer-events:none;"/>${badgeHtml}</div></div>`,
  });
}

export function buildAlertMarkerIcon(alert: CorridorAlert, selected: boolean): L.DivIcon {
  const isSevere = alert.severity === "severe";
  const bg = isSevere ? "var(--cl-danger)" : "var(--cl-fallback)";
  const fg = isSevere ? "var(--cl-danger-fg)" : "var(--cl-accent-fg)";
  const ring = selected ? "3px solid var(--cl-accent)" : "2px solid var(--cl-marker-border)";
  const visualSize = selected ? 38 : 32;
  return L.divIcon({
    className: selected ? "cl-alert-marker-wrapper cl-alert-marker-selected" : "cl-alert-marker-wrapper",
    iconSize: [44, 44],
    iconAnchor: [22, 44],
    html: `<div style="width:44px;height:44px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:5px;"><div style="position:relative;width:${visualSize}px;height:${visualSize}px;border-radius:10px;background:${bg};border:${ring};color:${fg};display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:900;box-shadow:0 2px 8px rgba(0,0,0,0.45);">!<span style="pointer-events:none;position:absolute;bottom:-5px;left:50%;width:8px;height:8px;transform:translateX(-50%) rotate(45deg);background:${bg};border-right:1.5px solid var(--cl-marker-border);border-bottom:1.5px solid var(--cl-marker-border);"></span></div></div>`,
  });
}

const KEYBOARD_BOUND_ATTR = "data-cl-kb-bound";

export function syncMarkerAccessibility(marker: L.Marker, label: string, interactive = true): void {
  const el = marker.getElement();
  if (!el) return;
  el.setAttribute("title", label);
  el.setAttribute("aria-label", label);
  if (!interactive) {
    el.setAttribute("role", "img");
    el.removeAttribute("tabindex");
    return;
  }
  el.setAttribute("role", "button");
  if (!el.hasAttribute("tabindex")) {
    el.setAttribute("tabindex", "0");
  }
  if (!el.hasAttribute(KEYBOARD_BOUND_ATTR)) {
    el.setAttribute(KEYBOARD_BOUND_ATTR, "1");
    el.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        marker.fire("click");
      }
    });
  }
}

export function buildTerminalIcon(label: string, active: boolean): L.DivIcon {
  const short = escapeHtml(label);
  const bg = active ? "var(--cl-accent)" : "var(--cl-terminal-inactive-bg)";
  const fg = active ? "var(--cl-accent-fg)" : "var(--cl-terminal-inactive-fg)";
  return L.divIcon({
    className: "cl-terminal-marker",
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div title="${short}" style="width:30px;height:30px;border-radius:9px;background:${bg};color:${fg};border:2px solid var(--cl-marker-border);display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.45);"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="3.5" width="12" height="12" rx="2.5"/><path d="M6 9.5h12"/><path d="M4 7v2.5"/><path d="M20 7v2.5"/><circle cx="9" cy="12.5" r="0.9" fill="currentColor" stroke="none"/><circle cx="15" cy="12.5" r="0.9" fill="currentColor" stroke="none"/><path d="M8.5 15.5v2.5"/><path d="M15.5 15.5v2.5"/><path d="M3.5 19.5h17"/></svg></div>`,
  });
}
