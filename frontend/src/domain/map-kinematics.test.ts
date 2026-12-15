import { describe, expect, test } from "vitest";
import type { LatLngTuple } from "./arrivals";
import { haversineMeters, projectVehicleAlongPath } from "./map-kinematics";

describe("map kinematics dead reckoning", () => {
  const endpoint: LatLngTuple = [-31.65, -60.68];
  const straightPath: readonly LatLngTuple[] = [
    [-31.70, -60.55],
    [-31.68, -60.60],
    endpoint,
  ];

  test("advances forward along polyline at vehicle speed without overshooting terminal", () => {
    const [nextLat, nextLng] = projectVehicleAlongPath(-31.70, -60.55, straightPath, 72, 10);
    const traveledM = haversineMeters(-31.70, -60.55, nextLat, nextLng);
    expect(traveledM).toBeGreaterThan(185);
    expect(traveledM).toBeLessThan(215);

    const [clampedLat, clampedLng] = projectVehicleAlongPath(-31.65, -60.679, straightPath, 72, 30);
    expect(clampedLat).toBeCloseTo(endpoint[0], 4);
    expect(clampedLng).toBeCloseTo(endpoint[1], 4);
  });

  test("caps dead reckoning window at 35 seconds so stale snapshots never run away", () => {
    const at35 = projectVehicleAlongPath(-31.70, -60.55, straightPath, 60, 35);
    const at120 = projectVehicleAlongPath(-31.70, -60.55, straightPath, 60, 120);
    expect(at120[0]).toBeCloseTo(at35[0], 6);
    expect(at120[1]).toBeCloseTo(at35[1], 6);
  });
});
