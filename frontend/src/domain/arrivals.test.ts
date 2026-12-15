import { describe, expect, test } from "vitest";
import { recomputeArrivalsCountdown, type ArrivalsResponse } from "./arrivals";
import { readCachedArrivals, writeCachedArrivals } from "./swr-cache";

describe("arrivals live countdown and persisted SWR cache", () => {
  test("recomputes countdown live and downgrades stale GPS after 90s", () => {
    const serverTime = new Date("2026-12-08T15:00:00.000Z");
    const snapshot: ArrivalsResponse = {
      serverTime: serverTime.toISOString(),
      origin: "santa_fe",
      destination: "parana",
      feedMode: "live",
      items: [
        {
          id: "live-et-1",
          vehicleId: "ET-204",
          carrier: "etacer",
          mode: "direct",
          etaMinutes: 10,
          scheduledTime: "2026-12-08T15:10:00.000Z",
          estimatedArrivalTime: "2026-12-08T15:10:00.000Z",
          precisionSource: "live_gps",
          confidenceSecondsAgo: 20,
          platform: "12",
          latitude: -31.655,
          longitude: -60.625,
          speedKmh: 58,
          trafficLevel: "normal",
          delayMinutes: 0,
          isDelayed: false,
        },
      ],
    };

    const afterTwoMin = serverTime.getTime() + 120_000;
    const { data, isStaleOffline } = recomputeArrivalsCountdown(snapshot, afterTwoMin);
    expect(isStaleOffline).toBe(true);
    expect(data.items[0]?.etaMinutes).toBe(8);
    expect(data.items[0]?.precisionSource).toBe("schedule_fallback");
    expect(data.items[0]?.latitude).toBeNull();
    expect(data.items[0]?.speedKmh).toBeNull();
  });

  test("expires persisted SWR cache strictly beyond maxAgeMs", () => {
    const payload: ArrivalsResponse = {
      serverTime: "2026-12-08T15:00:00.000Z",
      origin: "parana",
      destination: "santa_fe",
      feedMode: "schedule_only",
      items: [],
    };
    writeCachedArrivals("parana", payload, 1000);
    expect(readCachedArrivals("parana", 200_000, 300_000)?.origin).toBe("parana");
    expect(readCachedArrivals("parana", 350_000, 300_000)).toBeNull();
  });
});
