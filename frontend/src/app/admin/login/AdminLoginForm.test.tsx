import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { AdminLoginForm } from "./AdminLoginForm";

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}));

const server = setupServer(
  http.post("/api/admin/auth/login", () => HttpResponse.json({ otpRequired: true, expiresInSeconds: 180 })),
  http.post("/api/admin/auth/verify-otp", () => HttpResponse.json({ authenticated: true, expiresInSeconds: 900 })),
);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  pushMock.mockReset();
  refreshMock.mockReset();
});
afterAll(() => server.close());

describe("AdminLoginForm two-step OTP flow", () => {
  test("completes login and simulated OTP step without storing tokens in browser storage", async () => {
    const user = userEvent.setup();
    render(<AdminLoginForm isDevMode={true} />);

    expect(screen.getByText(/verificación simulada activa/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Usuario"), "admin");
    await user.type(screen.getByLabelText("Contraseña"), "dev-only-change-me");
    await user.click(screen.getByRole("button", { name: "Continuar" }));

    const otpInput = await screen.findByLabelText("Código de verificación");
    expect(otpInput).toHaveAttribute("inputmode", "numeric");
    expect(otpInput).toHaveAttribute("autocomplete", "one-time-code");

    await user.type(otpInput, "123456");
    await user.click(screen.getByRole("button", { name: "Verificar código" }));

    expect(pushMock).toHaveBeenCalledWith("/admin/telemetry");
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
