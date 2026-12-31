import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  AdminTelemetryClient,
  type AdminAbuseOverviewData,
  type DemandPeaksData,
} from "./AdminTelemetryClient";

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}));

const initialPeaks: DemandPeaksData = {
  from: "2026-12-08T00:00:00.000Z",
  to: "2026-12-08T23:59:59.000Z",
  timezone: "America/Argentina/Cordoba",
  totalEvents: 120,
  hourlyBuckets: [
    { hour: 8, count: 45 },
    { hour: 18, count: 75 },
  ],
  byOrigin: { santa_fe: 70, parana: 50 },
  byCarrier: { etacer: 65, fluviales: 55 },
  byMode: { direct: 80, route: 40 },
  byDeviceFormFactor: { mobile: 110, desktop: 10 },
  byBrowserFamily: { chrome: 90, safari: 30 },
};

const initialAbuse: AdminAbuseOverviewData = {
  accounts: [
    {
      id: "dev-1",
      email: "dev@example.com",
      displayName: "Dev Uno",
      organization: "Transporte Test",
      strikeCount: 3,
      lastStrikeReason: "rate_limit_burst",
      suspendedAt: "2026-12-08T14:00:00.000Z",
      suspensionReason: "Excessive burst",
    },
  ],
  activeBans: [
    {
      id: "ban-1",
      developerId: "dev-1",
      ipHash: "iphash123",
      reason: "burst_abuse",
      strikeLevel: 2,
      persistentFp: true,
      ipExpiresAt: "2026-12-09T14:00:00.000Z",
      createdAt: "2026-12-08T14:00:00.000Z",
    },
  ],
  recentEvents: [
    {
      id: "evt-1",
      developerId: "dev-1",
      signal: "burst_429",
      actionTaken: "temp_ban",
      detail: "120 req/min",
      createdAt: "2026-12-08T14:00:00.000Z",
    },
  ],
};

const server = setupServer();

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  pushMock.mockReset();
  refreshMock.mockReset();
});
afterAll(() => server.close());

describe("AdminTelemetryClient authenticated dashboard", () => {
  test("filters demand peaks by terminal and redirects on 401", async () => {
    const requestedOrigins: string[] = [];
    server.use(
      http.get("/api/admin/telemetry/peaks", ({ request }) => {
        const origin = new URL(request.url).searchParams.get("origin") ?? "";
        requestedOrigins.push(origin);
        if (origin === "parana") {
          return HttpResponse.json({ message: "unauthorized" }, { status: 401 });
        }
        return HttpResponse.json({
          ...initialPeaks,
          totalEvents: 70,
        });
      }),
    );

    const user = userEvent.setup();
    render(<AdminTelemetryClient initialPeaks={initialPeaks} initialAbuse={initialAbuse} />);

    expect(screen.getByText("120")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Santa Fe" }));
    await waitFor(() => expect(requestedOrigins).toEqual(["santa_fe"]));
    expect(await screen.findByText("70")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Paraná" }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/admin/login"));
  });

  test("unsuspends account, revokes ban, refreshes overview, and logs out", async () => {
    let overviewCalls = 0;
    let unsuspendedId = "";
    let revokedBanId = "";
    let loggedOut = false;

    server.use(
      http.post("/api/admin/abuse/accounts/:id/unsuspend", ({ params }) => {
        unsuspendedId = String(params.id);
        return HttpResponse.json({ ok: true });
      }),
      http.delete("/api/admin/abuse/bans/:id", ({ params }) => {
        revokedBanId = String(params.id);
        return HttpResponse.json({ ok: true });
      }),
      http.get("/api/admin/abuse/overview", () => {
        overviewCalls += 1;
        return HttpResponse.json({
          accounts: [],
          activeBans: [],
          recentEvents: [],
        });
      }),
      http.post("/api/admin/auth/logout", () => {
        loggedOut = true;
        return HttpResponse.json({ ok: true });
      }),
    );

    const user = userEvent.setup();
    render(<AdminTelemetryClient initialPeaks={initialPeaks} initialAbuse={initialAbuse} />);

    await user.click(screen.getByRole("button", { name: "Rehabilitar cuenta" }));
    await user.click(screen.getByRole("button", { name: "Confirmar rehabilitación" }));
    await waitFor(() => expect(unsuspendedId).toBe("dev-1"));
    await waitFor(() => expect(overviewCalls).toBe(1));

    const user2 = userEvent.setup();
    const { unmount } = render(<AdminTelemetryClient initialPeaks={initialPeaks} initialAbuse={initialAbuse} />);
    const revokeButtons = screen.getAllByRole("button", { name: "Revocar bloqueo" });
    await user2.click(revokeButtons[0]!);
    await user2.click(screen.getByRole("button", { name: "Confirmar revocación" }));
    await waitFor(() => expect(revokedBanId).toBe("ban-1"));
    await waitFor(() => expect(overviewCalls).toBe(2));
    unmount();

    await user.click(screen.getAllByRole("button", { name: "Salir" })[0]!);
    await waitFor(() => expect(loggedOut).toBe(true));
    expect(pushMock).toHaveBeenCalledWith("/admin/login");
  });
});
