import { act, render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { writeConsentStatus } from "@/domain/telemetry";
import { ArrivalsBoard } from "./ArrivalsBoard";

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

const server = setupServer(
  http.post("/api/telemetry", () => new HttpResponse(null, { status: 202 })),
);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("ArrivalsBoard background polling", () => {
  test("continues polling interval even when document visibilityState is hidden", async () => {
    window.localStorage.clear();
    writeConsentStatus("rejected");
    const intervals: Array<{ fn: TimerHandler; delay?: number }> = [];
    const setIntervalSpy = vi.spyOn(window, "setInterval").mockImplementation(((
      fn: TimerHandler,
      delay?: number,
    ) => {
      intervals.push({ fn, delay });
      return intervals.length as unknown as number;
    }) as typeof window.setInterval);
    const clearIntervalSpy = vi.spyOn(window, "clearInterval").mockImplementation(() => undefined);

    let calls = 0;
    server.use(
      http.get("/api/arrivals", () => {
        calls += 1;
        return HttpResponse.json({
          serverTime: new Date().toISOString(),
          origin: "santa_fe",
          destination: "parana",
          feedMode: "live",
          items: [
            {
              id: `poll-${calls}`,
              carrier: "etacer",
              mode: "direct",
              etaMinutes: 5,
              scheduledTime: new Date(Date.now() + 300_000).toISOString(),
              estimatedArrivalTime: new Date(Date.now() + 300_000).toISOString(),
              precisionSource: "live_gps",
              confidenceSecondsAgo: 5,
              platform: calls >= 2 ? "09" : "12",
            },
          ],
        });
      }),
    );

    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });

    let view: ReturnType<typeof render> | undefined;
    try {
      await act(async () => {
        view = render(<ArrivalsBoard />);
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
      expect(screen.getByText(/Andén 12/)).toBeInTheDocument();
      const afterMount = calls;
      expect(afterMount).toBeGreaterThanOrEqual(1);

      const pollEntry = intervals.find((entry) => (entry.delay ?? 0) >= 60_000);
      expect(pollEntry).toBeDefined();
      await act(async () => {
        if (typeof pollEntry?.fn === "function") {
          pollEntry.fn();
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
      expect(calls).toBeGreaterThan(afterMount);
    } finally {
      await act(async () => {
        view?.unmount();
      });
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
      if (visibilityDescriptor) {
        Object.defineProperty(document, "visibilityState", visibilityDescriptor);
      } else {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      }
    }
  });
});
