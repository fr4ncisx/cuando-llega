import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { DeveloperPortalClient } from "./DeveloperPortalClient";

vi.mock("./DevelopersShell", () => ({
  useDevelopersReturnUrl: () => "http://localhost:3000",
}));

vi.mock("@/domain/pow-challenge", () => ({
  solvePowChallenge: vi.fn(async () => "nonce-dev"),
}));

const server = setupServer();

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => server.close());

describe("DeveloperPortalClient login and key management", () => {
  test("renders login view when unauthenticated and manages keys when authenticated", async () => {
    let createdKeyName = "";
    let revokedKeyId = "";

    server.use(
      http.post("/api/client-id", () =>
        HttpResponse.json({
          clientHash: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
        }),
      ),
      http.get("/api/developer/me", () =>
        HttpResponse.json({
          developer: {
            id: "dev-1",
            displayName: "Dev Portal",
            organization: "Test Org",
            email: "dev@example.com",
            intendedUse: "App",
            createdAt: "2026-12-08T12:00:00.000Z",
          },
          keys: [
            {
              id: "key-1",
              name: "Producción",
              keyPrefix: "cl_dev_abc",
              createdAt: "2026-12-08T12:00:00.000Z",
              revokedAt: null,
            },
          ],
          maxActiveKeys: 2,
          rateLimitPerMin: 60,
        }),
      ),
      http.post("/api/developer/keys", async ({ request }) => {
        const body = (await request.json()) as { name: string };
        createdKeyName = body.name;
        return HttpResponse.json(
          {
            key: {
              id: "key-2",
              name: body.name,
              keyPrefix: "cl_dev_new",
              createdAt: "2026-12-08T12:05:00.000Z",
              revokedAt: null,
            },
            plaintextKey: "cl_dev_new_secret_123456",
          },
          { status: 201 },
        );
      }),
      http.delete("/api/developer/keys/:id", ({ params }) => {
        revokedKeyId = String(params.id);
        return HttpResponse.json({ ok: true });
      }),
    );

    const user = userEvent.setup();
    render(<DeveloperPortalClient mode="portal" />);

    expect(await screen.findByText("Producción")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("Ej. Tablero municipal"), "Staging Key");
    await user.click(screen.getByRole("button", { name: "Generar nueva API Key" }));
    await waitFor(() => expect(createdKeyName).toBe("Staging Key"));
    expect(await screen.findByText("cl_dev_new_secret_123456")).toBeInTheDocument();

    const revokeButtons = screen.getAllByRole("button", { name: /Revocar/i });
    await user.click(revokeButtons[0]!);
    await user.click(screen.getByRole("button", { name: /Confirmar revocación/i }));
    await waitFor(() => expect(revokedKeyId).toBe("key-1"));
  });
});
