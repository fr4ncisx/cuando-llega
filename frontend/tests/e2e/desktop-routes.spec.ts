import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Desktop Viewport Routes (/developers, /developers/docs, /admin/login)", () => {
  test("renders /developers without horizontal overflow or WCAG AA violations", async ({ page }) => {
    await page.route("**/api/developer/me", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ code: "unauthorized", message: "missing session" }),
      });
    });

    await page.goto("/developers");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);

    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("renders /developers/docs and /admin/login cleanly on desktop", async ({ page }) => {
    await page.route("**/api/developer/me", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ code: "unauthorized", message: "missing session" }),
      });
    });

    await page.goto("/developers/docs");
    const docsOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(docsOverflow).toBe(false);

    await page.goto("/admin/login");
    await expect(page.getByLabel("Usuario")).toBeVisible();
    const loginOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(loginOverflow).toBe(false);

    const loginAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(loginAxe.violations).toEqual([]);
  });
});
