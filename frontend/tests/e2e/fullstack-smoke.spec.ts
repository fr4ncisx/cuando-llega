import { expect, test } from "@playwright/test";

test.describe("Full-Stack Smoke E2E (unmocked)", () => {
  test("health, arrivals, and opt-in telemetry work end-to-end against live backend", async ({ page, request }) => {
    const healthRes = await request.get("/api/health");
    expect(healthRes.ok()).toBe(true);

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "¿Querés ayudar a mejorar los horarios?" })).toBeVisible();

    const arrivalsRes = await request.get("/api/arrivals?origin=santa_fe");
    expect(arrivalsRes.status()).toBe(200);

    const [telemetryRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/telemetry") && res.request().method() === "POST"),
      page.getByRole("button", { name: "Sí, aceptar" }).click(),
    ]);
    expect(telemetryRes.status()).toBe(202);
  });
});
