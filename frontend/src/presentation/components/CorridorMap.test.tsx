import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { CorridorMap } from "./CorridorMap";

vi.mock("leaflet", () => {
  const layerMock = {
    addTo: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    setLatLng: vi.fn().mockReturnThis(),
    setIcon: vi.fn().mockReturnThis(),
    setStyle: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis(),
    getElement: vi.fn(() => null),
    bringToFront: vi.fn().mockReturnThis(),
  };
  const mapMock = {
    setView: vi.fn().mockReturnThis(),
    fitBounds: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    invalidateSize: vi.fn(),
    on: vi.fn().mockReturnThis(),
    getZoom: vi.fn(() => 12),
    panTo: vi.fn(),
  };
  const L = {
    map: vi.fn(() => mapMock),
    tileLayer: vi.fn(() => layerMock),
    layerGroup: vi.fn(() => ({
      addTo: vi.fn().mockReturnThis(),
      clearLayers: vi.fn(),
    })),
    polyline: vi.fn(() => layerMock),
    marker: vi.fn(() => layerMock),
    divIcon: vi.fn(() => ({})),
    latLngBounds: vi.fn(() => ({ extend: vi.fn().mockReturnThis(), isValid: vi.fn(() => true) })),
    control: {
      zoom: vi.fn(() => layerMock),
    },
  };
  return { default: L, ...L };
});

describe("CorridorMap controls and callbacks", () => {
  test("renders mode toggles and invokes onModeChange and onOpenCarrierFilter", async () => {
    const onModeChange = vi.fn();
    const onOpenCarrierFilter = vi.fn();
    const onClearFilters = vi.fn();
    const user = userEvent.setup();

    render(
      <CorridorMap
        origin="santa_fe"
        serverTime="2026-12-08T15:00:00.000Z"
        items={[
          {
            id: "et-1",
            carrier: "etacer",
            mode: "direct",
            etaMinutes: 5,
            scheduledTime: "2026-12-08T15:05:00.000Z",
            estimatedArrivalTime: "2026-12-08T15:05:00.000Z",
            precisionSource: "live_gps",
            confidenceSecondsAgo: 10,
            platform: "12",
            latitude: -31.64,
            longitude: -60.68,
            speedKmh: 40,
          },
        ]}
        routes={[]}
        terminals={{ santa_fe: [-31.64319, -60.70057], parana: [-31.73929, -60.51785] }}
        alerts={[]}
        carriers={[{ slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" }]}
        focusedAlertId={null}
        carrierFilter="all"
        modeFilter="all"
        onModeChange={onModeChange}
        onOpenCarrierFilter={onOpenCarrierFilter}
        onClearFilters={onClearFilters}
      />,
    );

    const modeGroup = screen.getByRole("region", { name: "Alternar tipo de recorrido en mapa" });
    expect(modeGroup).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Directo" }));
    expect(onModeChange).toHaveBeenCalledWith("direct");

    await user.click(screen.getByRole("button", { name: "Recorrido" }));
    expect(onModeChange).toHaveBeenCalledWith("route");

    await user.click(screen.getByRole("button", { name: "Filtrar por empresa" }));
    expect(onOpenCarrierFilter).toHaveBeenCalledTimes(1);
  });
});
