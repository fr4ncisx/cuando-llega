import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { CLIENT_HASH_STORAGE_KEY } from "@/domain/client-support";
import { ReportIssueClient } from "./ReportIssueClient";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/domain/pow-challenge", () => ({
  solvePowChallenge: vi.fn(async () => "nonce-123"),
}));

const server = setupServer();

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  window.localStorage.clear();
});
afterAll(() => server.close());

describe("ReportIssueClient form validation and submission", () => {
  test("validates description length and submits bug report successfully", async () => {
    const validSha = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
    window.localStorage.setItem(CLIENT_HASH_STORAGE_KEY, validSha);

    const captured: { body: { clientHash?: string } | null } = { body: null };
    server.use(
      http.post("/api/client-id", () => HttpResponse.json({ clientHash: validSha })),
      http.get("/api/report/challenge", () =>
        HttpResponse.json({ token: "tok-1", salt: "salt-1", difficulty: 1 }),
      ),
      http.post("/api/bug-reports", async ({ request }) => {
        captured.body = (await request.json()) as { clientHash?: string };
        return HttpResponse.json(
          {
            id: "rep-100",
            reportCode: "CL-20261215-001",
            appVersion: "V20261215",
            receivedAt: "2026-12-08T15:00:00.000Z",
            status: "received",
          },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    render(<ReportIssueClient />);

    await user.type(screen.getByRole("textbox"), "Corto");
    await user.click(screen.getByRole("button", { name: /Enviar reporte/i }));
    expect(screen.getByText("Contanos qué pasó usando entre 10 y 500 caracteres.")).toBeInTheDocument();

    const textarea = screen.getByRole("textbox");
    await user.clear(textarea);
    await user.type(textarea, "El coche de las 15:00 no apareció en el tablero.");
    await user.click(screen.getByRole("button", { name: /Enviar reporte/i }));

    await waitFor(() => expect(captured.body).not.toBeNull());
    expect(captured.body?.clientHash).toBe(validSha);
    expect(await screen.findByText(/Recibimos tu aviso/i)).toBeInTheDocument();
  });
});
