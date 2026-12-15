import { describe, expect, test } from "vitest";
import {
  countUnreadAlerts,
  markAlertsAsRead,
  readReadAlertIds,
} from "./alerts-read";
import { formatAlertCategoryLabel, type CorridorAlert } from "./arrivals";

const SAMPLE_ALERTS: CorridorAlert[] = [
  {
    id: "alert-rn168",
    title: "Accidente en RN 168",
    description: "Circulación lenta altura Colastiné",
    severity: "severe",
    category: "accident",
    direction: "both",
    segment: "rn168_la_guardia",
    locationLabel: "RN 168 km 14",
    latitude: -31.6518,
    longitude: -60.6255,
    extraDelayMinutes: 6,
    startedAt: "2026-12-08T14:00:00.000Z",
  },
  {
    id: "alert-tunel",
    title: "Mantenimiento Túnel",
    description: "Velocidad asistida",
    severity: "moderate",
    category: "roadwork",
    direction: "both",
    segment: "tunel_subfluvial",
    locationLabel: "Túnel Subfluvial",
    latitude: -31.696,
    longitude: -60.5425,
    extraDelayMinutes: 2,
    startedAt: "2026-12-08T14:10:00.000Z",
  },
];

describe("corridor alerts read tracking in localStorage", () => {
  test("counts unread notices, marks individual/all as read, and detects newly added alert IDs", () => {
    window.localStorage.clear();
    expect(countUnreadAlerts(SAMPLE_ALERTS, readReadAlertIds())).toBe(2);

    const afterOne = markAlertsAsRead(readReadAlertIds(), ["alert-rn168"]);
    expect(countUnreadAlerts(SAMPLE_ALERTS, afterOne)).toBe(1);

    const afterAll = markAlertsAsRead(
      afterOne,
      SAMPLE_ALERTS.map((a) => a.id),
    );
    expect(countUnreadAlerts(SAMPLE_ALERTS, afterAll)).toBe(0);
    expect(readReadAlertIds()).toEqual(["alert-rn168", "alert-tunel"]);

    const firstAlert = SAMPLE_ALERTS[0]!;
    const withNewAlert: CorridorAlert[] = [
      ...SAMPLE_ALERTS,
      { ...firstAlert, id: "alert-access" },
    ];
    expect(countUnreadAlerts(withNewAlert, readReadAlertIds())).toBe(1);
    expect(formatAlertCategoryLabel("breakdown")).toBe("Avería mecánica");
  });
});
