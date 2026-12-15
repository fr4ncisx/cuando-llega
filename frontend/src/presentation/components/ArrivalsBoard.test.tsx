import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import packageJson from "../../../package.json";

vi.mock("next/navigation", () => ({
  usePathname: () => null,
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    onClick,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));
import { writeCachedArrivals } from "@/domain/swr-cache";
import { resetClientSupportCacheForTest } from "@/domain/client-support";
import { writeConsentStatus } from "@/domain/telemetry";
import { ArrivalsBoard } from "./ArrivalsBoard";
import { FiltersDialog } from "./FiltersDialog";
import { MotionProvider } from "./MotionProvider";

let telemetryCalls = 0;

function renderBoard() {
  return render(
    <MotionProvider>
      <ArrivalsBoard />
    </MotionProvider>,
  );
}

const server = setupServer(
  http.get("/api/arrivals", ({ request }) => {
    const url = new URL(request.url);
    const origin = url.searchParams.get("origin") === "parana" ? "parana" : "santa_fe";
    const destination = origin === "santa_fe" ? "parana" : "santa_fe";
    const now = Date.now();
    return HttpResponse.json({
      serverTime: new Date(now).toISOString(),
      origin,
      destination,
      feedMode: "live",
      carriers: [
        { slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" },
        { slug: "fluviales", displayName: "Fluviales", logoPath: "/logos/fluviales.svg" },
      ],
      alerts: [
        {
          id: "alert-rn168-1",
          title: "Accidente en Ruta Nacional 168",
          description: "Siniestro altura La Guardia con circulación lenta.",
          severity: "severe",
          category: "accident",
          direction: "both",
          segment: "rn168_la_guardia",
          locationLabel: "RN 168 km 14",
          latitude: -31.6562,
          longitude: -60.6185,
          extraDelayMinutes: 6,
          startedAt: new Date(now - 900_000).toISOString(),
        },
      ],
      items: [
        {
          id: `${origin}-et-1`,
          vehicleId: "ET-204",
          carrier: "etacer",
          mode: "direct",
          etaMinutes: 6,
          scheduledTime: new Date(now + 360_000).toISOString(),
          estimatedArrivalTime: new Date(now + 360_000).toISOString(),
          precisionSource: "live_gps",
          confidenceSecondsAgo: 10,
          platform: origin === "santa_fe" ? "12" : "04",
          latitude: -31.6512,
          longitude: -60.6921,
          speedKmh: 24,
          trafficLevel: "heavy",
          delayMinutes: 6,
          isDelayed: true,
          segmentLabel: "Ruta Nacional 168 (La Guardia)",
        },
        {
          id: `${origin}-fl-1`,
          carrier: "fluviales",
          mode: "route",
          etaMinutes: 14,
          scheduledTime: new Date(now + 840_000).toISOString(),
          estimatedArrivalTime: new Date(now + 840_000).toISOString(),
          precisionSource: "schedule_fallback",
          confidenceSecondsAgo: null,
          platform: origin === "santa_fe" ? "08" : "07",
          trafficLevel: "normal",
          delayMinutes: 0,
          isDelayed: false,
        },
      ],
    });
  }),
  http.post("/api/telemetry", () => {
    telemetryCalls++;
    return new HttpResponse(null, { status: 202 });
  }),
  http.post("/api/client-id", () =>
    HttpResponse.json(
      {
        clientHash: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
        appVersion: "V20261208",
      },
      { status: 201 },
    ),
  ),
);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetClientSupportCacheForTest();
  telemetryCalls = 0;
});
afterAll(() => server.close());

describe("ArrivalsBoard behavior with MSW, scalable filters dialog, and privacy UX", () => {
  test("filters via draft modal with explicit confirm, removes active chip, and switches direction", async () => {
    writeConsentStatus("rejected");
    const user = userEvent.setup();
    renderBoard();

    expect(await screen.findByRole("img", { name: "Etacer" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Fluviales" })).toBeInTheDocument();
    expect(screen.getByText("En camino")).toBeInTheDocument();
    expect(screen.getByText("Programado")).toBeInTheDocument();
    expect(screen.queryByText(/En vivo|Por grilla|Actualizado|Salida:|\(GPS\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/[→↔●◷—]/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Filtrar salidas" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Fluviales" }));
    expect(screen.getByRole("img", { name: "Etacer" })).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Aplicar filtros" }));
    expect(screen.queryByRole("img", { name: "Etacer" })).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Fluviales" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Fluviales" }));
    expect(screen.getByRole("img", { name: "Etacer" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Salidas desde Paraná" }));
    expect(await screen.findByText("Andén 04")).toBeInTheDocument();
  });

  test("scales filter modal with search input when more than 5 bus carriers exist", async () => {
    writeConsentStatus("rejected");
    const now = Date.now();
    server.use(
      http.get("/api/arrivals", () =>
        HttpResponse.json({
          serverTime: new Date(now).toISOString(),
          origin: "santa_fe",
          destination: "parana",
          feedMode: "live",
          carriers: [
            { slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" },
            { slug: "fluviales", displayName: "Fluviales", logoPath: "/logos/fluviales.svg" },
            { slug: "litoral", displayName: "Expreso Litoral", logoPath: "/logos/fluviales.svg" },
            { slug: "costera", displayName: "Costera", logoPath: "/logos/etacer.svg" },
            { slug: "parana_express", displayName: "Paraná Express", logoPath: "/logos/fluviales.svg" },
            { slug: "tunel_bus", displayName: "Túnel Bus", logoPath: "/logos/etacer.svg" },
          ],
          items: [
            {
              id: "tb-1",
              carrier: "tunel_bus",
              mode: "direct",
              etaMinutes: 5,
              scheduledTime: new Date(now + 300_000).toISOString(),
              estimatedArrivalTime: new Date(now + 300_000).toISOString(),
              precisionSource: "live_gps",
              confidenceSecondsAgo: 5,
              platform: "03",
            },
          ],
        }),
      ),
    );

    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Andén 03");

    await user.click(screen.getByRole("button", { name: "Filtrar salidas" }));
    const search = screen.getByLabelText("Buscar empresa");
    await user.type(search, "Túnel");
    expect(screen.getByRole("button", { name: "Túnel Bus" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Costera" })).not.toBeInTheDocument();
  });

  test("hydrates immediately from persisted SWR cache before network finishes", async () => {
    writeConsentStatus("rejected");
    const now = Date.now();
    writeCachedArrivals(
      "santa_fe",
      {
        serverTime: new Date(now).toISOString(),
        origin: "santa_fe",
        destination: "parana",
        feedMode: "live",
        items: [
          {
            id: "cached-et-99",
            carrier: "etacer",
            mode: "direct",
            etaMinutes: 4,
            scheduledTime: new Date(now + 240_000).toISOString(),
            estimatedArrivalTime: new Date(now + 240_000).toISOString(),
            precisionSource: "live_gps",
            confidenceSecondsAgo: 5,
            platform: "19",
          },
        ],
      },
      now,
    );

    server.use(
      http.get("/api/arrivals", async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
        return HttpResponse.json({
          serverTime: new Date().toISOString(),
          origin: "santa_fe",
          destination: "parana",
          feedMode: "live",
          items: [
            {
              id: "fresh-et-1",
              carrier: "etacer",
              mode: "direct",
              etaMinutes: 7,
              scheduledTime: new Date(Date.now() + 420_000).toISOString(),
              estimatedArrivalTime: new Date(Date.now() + 420_000).toISOString(),
              precisionSource: "live_gps",
              confidenceSecondsAgo: 2,
              platform: "12",
            },
          ],
        });
      }),
    );

    renderBoard();
    expect(screen.getByText("Andén 19")).toBeInTheDocument();
    expect(await screen.findByText("Andén 12")).toBeInTheDocument();
  });

  test("opens human consent prompt first and integrated navbar Más view without modal", async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole("img", { name: "Etacer" });

    expect(screen.getByRole("heading", { name: "¿Querés ayudar a mejorar los horarios?" })).toBeInTheDocument();
    expect(screen.queryByText(/sin cuenta|cookies/i)).not.toBeInTheDocument();
    expect(telemetryCalls).toBe(0);

    await user.click(screen.getByRole("button", { name: "No, gracias" }));
    expect(screen.queryByRole("heading", { name: "¿Querés ayudar a mejorar los horarios?" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Salidas desde Paraná" }));
    expect(telemetryCalls).toBe(0);

    await user.click(screen.getByRole("link", { name: /^Más$/ }));
    expect(await screen.findByRole("heading", { name: "Acerca de la aplicación" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Preferencias" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Soporte" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Para desarrolladores" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Salidas desde")).not.toBeInTheDocument();
    expect(screen.getByText(packageJson.version)).toBeInTheDocument();
    expect(screen.queryByText("a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90")).not.toBeInTheDocument();
    expect(screen.queryByText(/sin cuenta|cookies|Borrar horarios/i)).not.toBeInTheDocument();

    const offlineToggle = screen.getByRole("switch", { name: "Guardar últimos horarios sin conexión" });
    const alertsToggle = screen.getByRole("switch", { name: "Recordar avisos leídos" });
    expect(offlineToggle).toHaveAttribute("aria-checked", "true");
    expect(alertsToggle).toHaveAttribute("aria-checked", "true");

    await user.click(offlineToggle);
    expect(offlineToggle).toHaveAttribute("aria-checked", "false");
    await user.click(alertsToggle);
    expect(alertsToggle).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByRole("tab", { name: "Privacidad" }));
    expect(screen.getByText("En este dispositivo")).toBeInTheDocument();
    expect(screen.getByText("Sin nombre ni ubicación")).toBeInTheDocument();
    const toggle = screen.getByRole("switch", { name: "Registrar consultas de forma anónima" });
    const deviceToggle = screen.getByRole("switch", { name: "Incluir datos técnicos de dispositivo" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(deviceToggle).toBeDisabled();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(deviceToggle).toBeEnabled();
    await waitFor(() => expect(telemetryCalls).toBe(1));

    await user.click(screen.getByRole("link", { name: /^Horarios$/ }));
    expect(await screen.findByRole("heading", { name: "Próxima salida" })).toBeInTheDocument();
  });

  test("accepting ConsentPromptDialog closes cleanly without reverting choice to rejected", async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole("img", { name: "Etacer" });

    await user.click(screen.getByRole("button", { name: "Sí, aceptar" }));
    expect(screen.queryByRole("heading", { name: "¿Querés ayudar a mejorar los horarios?" })).not.toBeInTheDocument();
    await waitFor(() => expect(telemetryCalls).toBe(1));

    await user.click(screen.getByRole("link", { name: /^Más$/ }));
    await user.click(await screen.findByRole("tab", { name: "Privacidad" }));
    expect(await screen.findByRole("switch", { name: "Registrar consultas de forma anónima" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  test("renders non-technical offline error view when network fails without cache", async () => {
    window.localStorage.clear();
    writeConsentStatus("rejected");
    server.use(http.get("/api/arrivals", () => new HttpResponse(null, { status: 503 })));
    renderBoard();
    expect(await screen.findByRole("heading", { name: "Sin conexión por ahora" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });

  test("displays Demorado indicator, unread badge, and clears badge on Marcar todo como leído", async () => {
    window.localStorage.clear();
    writeConsentStatus("rejected");
    const user = userEvent.setup();
    renderBoard();

    expect(await screen.findByText("+6m atraso")).toBeInTheDocument();
    expect(screen.getByText("Demorado")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Avisos: 1 sin leer" }));
    expect(await screen.findByRole("heading", { name: "Accidente en Ruta Nacional 168" })).toBeInTheDocument();
    expect(screen.queryByText("Salidas desde")).not.toBeInTheDocument();
    expect(screen.getByText("RN 168 km 14")).toBeInTheDocument();
    expect(screen.getByText("Nuevo")).toBeInTheDocument();

    const markAllBtn = screen.getByRole("button", { name: "Marcar todo como leído" });
    expect(screen.queryByText(/sin leer/i)).not.toBeInTheDocument();
    await user.click(markAllBtn);
    expect(markAllBtn).toBeDisabled();
    expect(screen.queryByText("Nuevo")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Avisos$/ })).toBeInTheDocument();
  });

  test("FiltersDialog omits mode selector when showModeSection is false for map company picker", async () => {
    const user = userEvent.setup();
    let appliedCarrier = "all";
    let appliedMode = "direct";
    render(
      <FiltersDialog
        open
        carriers={[
          { slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" },
          { slug: "fluviales", displayName: "Fluviales", logoPath: "/logos/fluviales.svg" },
        ]}
        carrierFilter="etacer"
        modeFilter="direct"
        showModeSection={false}
        onApply={(c, m) => {
          appliedCarrier = c;
          appliedMode = m;
        }}
        onClose={() => {}}
      />,
    );

    expect(screen.getByRole("heading", { name: "Filtrar por empresa" })).toBeInTheDocument();
    expect(screen.queryByText("Tipo de recorrido")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restablecer" }));
    await user.click(screen.getByRole("button", { name: "Aplicar filtros" }));
    expect(appliedCarrier).toBe("all");
    expect(appliedMode).toBe("direct");
  });

  test("continues polling interval even when document visibilityState is hidden", async () => {
    window.localStorage.clear();
    writeConsentStatus("rejected");
    vi.useFakeTimers();
    let calls = 0;
    server.use(
      http.get("/api/arrivals", () => {
        calls += 1;
        return HttpResponse.json({
          serverTime: new Date().toISOString(),
          origin: "santa_fe",
          destination: "parana",
          feedMode: "live",
          items: [],
        });
      }),
    );

    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });

    try {
      renderBoard();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      const afterMount = calls;
      expect(afterMount).toBeGreaterThanOrEqual(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(180_000);
      });
      expect(calls).toBeGreaterThan(afterMount);
    } finally {
      vi.useRealTimers();
      if (visibilityDescriptor) {
        Object.defineProperty(document, "visibilityState", visibilityDescriptor);
      } else {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      }
    }
  });

  test("renders clean single-row passenger header and moves version, API portal and /report links to Más", async () => {
    writeConsentStatus("rejected");
    const user = userEvent.setup();
    renderBoard();

    await screen.findByText(/Andén 12/);
    expect(screen.queryByRole("button", { name: /Actualizar horarios/i })).not.toBeInTheDocument();
    expect(screen.queryByText(packageJson.version)).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Más" }));
    expect(await screen.findByText(packageJson.version)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Reportar una falla/i })).toHaveAttribute("href", "/report");
    expect(screen.getByRole("link", { name: /Portal API para desarrolladores/i })).toHaveAttribute(
      "href",
      expect.stringMatching(/^https?:\/\/developers\./),
    );
    expect(screen.queryByText("Copiar")).not.toBeInTheDocument();
  });

  test("renders corridor alerts sorted newest-first regardless of API payload order", async () => {
    const now = Date.now();
    server.use(
      http.get("/api/arrivals", () => {
        return HttpResponse.json({
          serverTime: new Date(now).toISOString(),
          origin: "santa_fe",
          destination: "parana",
          feedMode: "live",
          alerts: [
            {
              id: "alert-older",
              title: "Obra vieja en Túnel",
              description: "Control de velocidad.",
              severity: "moderate",
              category: "roadwork",
              direction: "both",
              segment: "tunel_subfluvial",
              locationLabel: "Túnel Subfluvial",
              latitude: -31.70194,
              longitude: -60.50373,
              extraDelayMinutes: 2,
              startedAt: new Date(now - 1_800_000).toISOString(),
            },
            {
              id: "alert-newer",
              title: "Avería reciente en RN 168",
              description: "Unidad detenida.",
              severity: "moderate",
              category: "breakdown",
              direction: "both",
              segment: "rn168_la_guardia",
              locationLabel: "RN 168 km 14",
              latitude: -31.64352,
              longitude: -60.62412,
              extraDelayMinutes: 3,
              startedAt: new Date(now - 120_000).toISOString(),
            },
          ],
          items: [],
        });
      }),
    );
    writeConsentStatus("rejected");
    const user = userEvent.setup();
    renderBoard();

    await user.click(await screen.findByRole("link", { name: "Avisos: 2 sin leer" }));
    const headings = await screen.findAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual([
      "Avería reciente en RN 168",
      "Obra vieja en Túnel",
    ]);
  });
});
