import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const FROZEN_NOW_ISO = "2026-12-08T15:00:00.000Z";
const APP_PKG = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as { version: string };
const EMBEDDED_ROUTES = JSON.parse(
  readFileSync(resolve(process.cwd(), "../backend/transit/internal/domain/corridor_routes.json"), "utf8"),
) as Record<string, [number, number][]>;
const CANONICAL_TERMINALS = {
  santa_fe: [-31.64319, -60.70057] as [number, number],
  parana: [-31.73929, -60.51785] as [number, number],
};

async function mockPublicAPIs(
  page: Page,
  options: { empty?: boolean; scheduleOnly?: boolean; unavailable?: boolean; sixCarriers?: boolean } = {},
) {
  const telemetryRequests: string[] = [];

  await page.route("https://tile.openstreetmap.org/**", async (route) => {
    const emptyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
      "base64",
    );
    await route.fulfill({ status: 200, contentType: "image/png", body: emptyPng });
  });

  await page.route("**/api/telemetry", async (route) => {
    telemetryRequests.push(route.request().postData() ?? "");
    await route.fulfill({ status: 202, body: "" });
  });

  await page.route("**/api/arrivals**", async (route) => {
    if (options.unavailable) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ code: "upstream_unavailable", message: "backend service unavailable" }),
      });
      return;
    }

    const url = new URL(route.request().url());
    const origin = url.searchParams.get("origin") === "parana" ? "parana" : "santa_fe";
    const destination = origin === "santa_fe" ? "parana" : "santa_fe";

    const carriers = options.sixCarriers
      ? [
          { slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" },
          { slug: "fluviales", displayName: "Fluviales", logoPath: "/logos/fluviales.svg" },
          { slug: "litoral", displayName: "Expreso Litoral", logoPath: "/logos/fluviales.svg" },
          { slug: "costera", displayName: "Costera", logoPath: "/logos/etacer.svg" },
          { slug: "parana_express", displayName: "Paraná Express", logoPath: "/logos/fluviales.svg" },
          { slug: "tunel_bus", displayName: "Túnel Bus", logoPath: "/logos/etacer.svg" },
        ]
      : [
          { slug: "etacer", displayName: "Etacer", logoPath: "/logos/etacer.svg" },
          { slug: "fluviales", displayName: "Fluviales", logoPath: "/logos/fluviales.svg" },
        ];

    if (options.empty) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          serverTime: FROZEN_NOW_ISO,
          origin,
          destination,
          feedMode: "schedule_only",
          carriers,
          alerts: [],
          items: [],
        }),
      });
      return;
    }

    const items = options.scheduleOnly
      ? [
          {
            id: `${origin}-sched-1`,
            carrier: "etacer",
            mode: "direct",
            etaMinutes: 9,
            scheduledTime: "2026-12-08T15:09:00.000Z",
            estimatedArrivalTime: "2026-12-08T15:09:00.000Z",
            precisionSource: "schedule_fallback",
            confidenceSecondsAgo: null,
            platform: origin === "santa_fe" ? "12" : "04",
            trafficLevel: "normal",
            delayMinutes: 0,
            isDelayed: false,
          },
        ]
      : [
          {
            id: `${origin}-live-et-1`,
            vehicleId: "ET-204",
            carrier: "etacer",
            mode: "direct",
            etaMinutes: 6,
            scheduledTime: "2026-12-08T15:06:00.000Z",
            estimatedArrivalTime: "2026-12-08T15:06:00.000Z",
            precisionSource: "live_gps",
            confidenceSecondsAgo: 12,
            platform: origin === "santa_fe" ? "12" : "04",
            latitude: -31.64109,
            longitude: -60.68452,
            speedKmh: 36,
            trafficLevel: "normal",
            delayMinutes: 0,
            isDelayed: false,
            segmentLabel: "Terminal Santa Fe y Av. Alem",
          },
          {
            id: `${origin}-live-fl-1`,
            vehicleId: "FL-109",
            carrier: "fluviales",
            mode: "route",
            etaMinutes: 14,
            scheduledTime: "2026-12-08T15:14:00.000Z",
            estimatedArrivalTime: "2026-12-08T15:14:00.000Z",
            precisionSource: "live_gps",
            confidenceSecondsAgo: 18,
            platform: origin === "santa_fe" ? "08" : "07",
            latitude: -31.64482,
            longitude: -60.61812,
            speedKmh: 21,
            trafficLevel: "heavy",
            delayMinutes: 6,
            isDelayed: true,
            segmentLabel: "Ruta Nacional 168 (La Guardia)",
          },
          {
            id: `${origin}-sched-et-2`,
            carrier: "etacer",
            mode: "route",
            etaMinutes: 29,
            scheduledTime: "2026-12-08T15:29:00.000Z",
            estimatedArrivalTime: "2026-12-08T15:29:00.000Z",
            precisionSource: "schedule_fallback",
            confidenceSecondsAgo: null,
            platform: origin === "santa_fe" ? "12" : "04",
            trafficLevel: "normal",
            delayMinutes: 0,
            isDelayed: false,
          },
          {
            id: `${origin}-sched-fl-2`,
            carrier: "fluviales",
            mode: "route",
            etaMinutes: 44,
            scheduledTime: "2026-12-08T15:44:00.000Z",
            estimatedArrivalTime: "2026-12-08T15:44:00.000Z",
            precisionSource: "schedule_fallback",
            confidenceSecondsAgo: null,
            platform: origin === "santa_fe" ? "08" : "07",
            trafficLevel: "normal",
            delayMinutes: 0,
            isDelayed: false,
          },
          {
            id: `${origin}-live-et-3`,
            vehicleId: "ET-411",
            carrier: "etacer",
            mode: "direct",
            etaMinutes: 52,
            scheduledTime: "2026-12-08T15:52:00.000Z",
            estimatedArrivalTime: "2026-12-08T15:52:00.000Z",
            precisionSource: "live_gps",
            confidenceSecondsAgo: 15,
            platform: origin === "santa_fe" ? "12" : "04",
            latitude: -31.69035,
            longitude: -60.50587,
            speedKmh: 44,
            trafficLevel: "moderate",
            delayMinutes: 2,
            isDelayed: false,
            segmentLabel: "Túnel Subfluvial",
          },
          {
            id: `${origin}-sched-fl-3`,
            carrier: "fluviales",
            mode: "direct",
            etaMinutes: 64,
            scheduledTime: "2026-12-08T16:04:00.000Z",
            estimatedArrivalTime: "2026-12-08T16:04:00.000Z",
            precisionSource: "schedule_fallback",
            confidenceSecondsAgo: null,
            platform: origin === "santa_fe" ? "08" : "07",
            trafficLevel: "normal",
            delayMinutes: 0,
            isDelayed: false,
          },
        ];

    const alerts = options.scheduleOnly
      ? []
      : [
          {
            id: "mock-alert-rn168",
            title: "Accidente en Ruta Nacional 168",
            description: "Circulación lenta altura La Guardia con demoras estimadas de 6 minutos.",
            severity: "severe",
            category: "accident",
            direction: "both",
            segment: "rn168_la_guardia",
            locationLabel: "RN 168 km 14",
            latitude: -31.64352,
            longitude: -60.62412,
            extraDelayMinutes: 6,
            startedAt: "2026-12-08T14:35:00.000Z",
          },
        ];

    const travelDir = origin === "parana" ? "santa_fe_to_parana" : "parana_to_santa_fe";
    const routes = options.scheduleOnly
      ? []
      : carriers.flatMap((c) => [
          {
            carrier: c.slug,
            mode: "direct",
            path: EMBEDDED_ROUTES[`direct_${travelDir}`] ?? [],
          },
          {
            carrier: c.slug,
            mode: "route",
            path:
              c.slug === "fluviales"
                ? (EMBEDDED_ROUTES[`fluviales_route_${travelDir}`] ?? [])
                : (EMBEDDED_ROUTES[`etacer_route_${travelDir}`] ?? []),
          },
        ]);

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        serverTime: FROZEN_NOW_ISO,
        origin,
        destination,
        feedMode: options.scheduleOnly ? "schedule_only" : "live",
        carriers,
        terminals: CANONICAL_TERMINALS,
        routes,
        alerts,
        items,
      }),
    });
  });

  await page.route("**/api/client-id", async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        clientHash: "e2e0123456789abcdef0123456789abcdef0123456789abcdef0123456789abc",
        appVersion: "V20261208",
      }),
    });
  });

  return telemetryRequests;
}

test.describe("CuandoLlega Mobile-Only Visual & E2E Strict Gate", () => {
  for (const vp of [
    { name: "375x812", width: 375, height: 812 },
    { name: "390x844", width: 390, height: 844 },
    { name: "412x915", width: 412, height: 915 },
    { name: "1280x800", width: 1280, height: 800 },
  ]) {
    test(`zero scroll, Plus Jakarta Sans, logos, and clean text on ${vp.name}`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => consoleErrors.push(err.message));

      await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.addInitScript(() => {
        window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
      });
      await mockPublicAPIs(page);

      await page.goto("/");
      await expect(page.getByRole("img", { name: "Etacer" }).first()).toBeVisible();
      await expect(page.getByRole("img", { name: "Fluviales" }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: /Actualizar horarios/i })).toHaveCount(0);
      await expect(page.getByText("·")).toHaveCount(0);
      await expect(page.getByText("Copiar")).toHaveCount(0);

      const layoutMetrics = await page.evaluate(async () => {
        await document.fonts.ready;
        const etacerImg = document.querySelector('img[alt="Etacer"]') as HTMLImageElement | null;
        const fluvialesImg = document.querySelector('img[alt="Fluviales"]') as HTMLImageElement | null;
        const heading = document.querySelector("h1");
        const adminLinks = Array.from(document.querySelectorAll('a[href*="/admin"]')).length;
        const shell = document.body.firstElementChild as HTMLElement | null;
        const bodyText = document.body.innerText;
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          overflowY: document.documentElement.scrollHeight > document.documentElement.clientHeight,
          etacerLoaded: Boolean(etacerImg && etacerImg.complete && etacerImg.naturalWidth > 0),
          fluvialesLoaded: Boolean(fluvialesImg && fluvialesImg.complete && fluvialesImg.naturalWidth > 0),
          headingFont: heading ? getComputedStyle(heading).fontFamily : "",
          bodyFont: getComputedStyle(document.body).fontFamily,
          shellWidth: shell ? shell.getBoundingClientRect().width : 0,
          adminLinks,
          hasForbiddenGlyphs: /[→↔●◷—]/.test(bodyText),
          hasRedundantText: /\(GPS\)|En vivo|Por grilla|Actualizado|Salida:|sin cuenta|cookies/i.test(bodyText),
          hasHeaderLogo: Boolean(document.querySelector("header h1")?.previousElementSibling?.tagName?.toLowerCase() === "svg"),
          faviconLinks: Array.from(document.querySelectorAll('link[rel*="icon"]')).map((el) =>
            el.getAttribute("href"),
          ),
        };
      });

      expect(layoutMetrics.overflowX).toBe(false);
      expect(layoutMetrics.overflowY).toBe(false);
      expect(layoutMetrics.etacerLoaded).toBe(true);
      expect(layoutMetrics.fluvialesLoaded).toBe(true);
      expect(layoutMetrics.hasHeaderLogo).toBe(true);
      expect(layoutMetrics.faviconLinks.length).toBeGreaterThanOrEqual(1);
      expect(layoutMetrics.headingFont.toLowerCase()).toContain("plus jakarta sans");
      expect(layoutMetrics.bodyFont.toLowerCase()).toContain("plus jakarta sans");
      expect(layoutMetrics.shellWidth).toBeLessThanOrEqual(430);
      expect(layoutMetrics.adminLinks).toBe(0);
      expect(layoutMetrics.hasForbiddenGlyphs).toBe(false);
      expect(layoutMetrics.hasRedundantText).toBe(false);
      expect(consoleErrors).toEqual([]);
    });
  }

  test("light white/red and dark black/gold visual snapshots and WCAG AA audit", async ({ page }) => {
    await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    await mockPublicAPIs(page);

    await page.goto("/");
    await expect(page.getByRole("img", { name: "Etacer" }).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const iconHrefs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('link[rel*="icon"], link[rel="apple-touch-icon"]')).map((el) =>
        el.getAttribute("href"),
      ),
    );
    expect(iconHrefs.length).toBeGreaterThanOrEqual(2);
    for (const href of iconHrefs) {
      expect(href).toBeTruthy();
      const iconRes = await page.request.get(href!);
      expect(iconRes.status()).toBe(200);
    }

    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightBg).toBe("rgb(248, 250, 252)");

    const lightAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(lightAxe.violations).toEqual([]);
    await expect(page).toHaveScreenshot("home-light-390.png", { fullPage: true, animations: "disabled" });

    await page.getByRole("button", { name: "Cambiar a modo oscuro" }).click();
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe("rgb(0, 0, 0)");

    const darkAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(darkAxe.violations).toEqual([]);
    await expect(page).toHaveScreenshot("home-dark-390.png", { fullPage: true, animations: "disabled" });
  });

  test("consent modal accessibility and zero telemetry before opt-in", async ({ page }) => {
    await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
    await page.setViewportSize({ width: 390, height: 844 });
    const telemetryRequests = await mockPublicAPIs(page, { sixCarriers: true });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "¿Querés ayudar a mejorar los horarios?" })).toBeVisible();
    expect(telemetryRequests.length).toBe(0);

    const modalAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(modalAxe.violations).toEqual([]);

    await expect.poll(async () => (await page.getByRole("button", { name: "No, gracias" }).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
    const acceptBox = await page.getByRole("button", { name: "Sí, aceptar" }).boundingBox();
    expect(acceptBox?.height ?? 0).toBeGreaterThanOrEqual(48);

    await page.getByRole("button", { name: "No, gracias" }).click();
    await expect(page.getByRole("heading", { name: "¿Querés ayudar a mejorar los horarios?" })).not.toBeVisible();

    await expect(page.getByText(/En camino/).first()).toBeVisible();
    await expect(page.getByText("+6m atraso")).toBeVisible();
    expect(telemetryRequests.length).toBe(0);
  });

  test("corridor alerts page, WCAG AA audit, and mark all as read", async ({ page }) => {
    await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    await mockPublicAPIs(page, { sixCarriers: true });

    await page.goto("/");
    await page.getByRole("link", { name: "Avisos: 1 sin leer" }).click();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(page.getByText("Salidas desde")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Accidente en Ruta Nacional 168" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Marcar todo como leído" })).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(page.getByRole("heading", { name: "Accidente en Ruta Nacional 168" })).toBeVisible();
    await expect
      .poll(() => page.locator("main > div").evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(1);
    const alertsAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(alertsAxe.violations).toEqual([]);

    await expect(page.getByText(/sin leer/i)).toHaveCount(0);

    await page.getByRole("button", { name: "Marcar todo como leído" }).click();
    await expect(page.getByRole("link", { name: "Avisos", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Marcar todo como leído" })).toBeDisabled();
  });

  test("map view, marker selection, mode switch, and scalable 6-carrier filters", async ({ page }) => {
    await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    const telemetryRequests = await mockPublicAPIs(page, { sixCarriers: true });

    await page.goto("/alerts");
    await page.getByRole("button", { name: "Ver en mapa" }).click();
    await expect(page).toHaveURL(/\/map$/);
    await expect(page.getByText("Salidas desde")).toBeVisible();
    await expect(page.getByLabel("Mapa en tiempo real del corredor Santa Fe y Paraná")).toBeVisible();
    await expect(page.getByLabel("Detalle del incidente seleccionado")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cerrar aviso y ver corredor" })).toBeVisible();
    await expect(page.getByText(/cada \d+\s*s/i)).toHaveCount(0);
    await expect
      .poll(() => page.locator(".cl-bus-marker-wrapper img").count())
      .toBeGreaterThanOrEqual(3);
    const busTextContents = await page.locator(".cl-bus-marker-wrapper").allInnerTexts();
    for (const txt of busTextContents) {
      expect(txt.replaceAll("!", "").trim()).toBe("");
    }
    await page.reload();
    await expect(page).toHaveURL(/\/map$/);
    await expect(page.getByLabel("Mapa en tiempo real del corredor Santa Fe y Paraná")).toBeVisible();
    await expect
      .poll(() => page.locator("main > div").evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(1);
    const mapScrollMetrics = await page.evaluate(() => ({
      docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      anyChildScrollX: Array.from(document.querySelectorAll("main *")).some(
        (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !el.closest(".leaflet-container"),
      ),
    }));
    expect(mapScrollMetrics.docOverflowX).toBe(false);
    expect(mapScrollMetrics.anyChildScrollX).toBe(false);

    const mapAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(mapAxe.violations).toEqual([]);

    await expect(page.getByRole("button", { name: "Unidad anterior" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Siguiente unidad" })).toHaveCount(0);
    await expect(page.locator(".cl-terminal-marker svg")).toHaveCount(2);
    expect((await page.locator(".cl-terminal-marker").allInnerTexts()).join("").trim()).toBe("");
    await expect.poll(() => page.locator(".leaflet-overlay-pane path").count()).toBeGreaterThanOrEqual(3);

    const fluvialesMarker = page.locator('.leaflet-marker-icon[title*="Fluviales"]').first();
    const fluvialesBox = await fluvialesMarker.boundingBox();
    expect(fluvialesBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(fluvialesBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await fluvialesMarker.click();
    await expect(page.getByLabel("Detalle de la unidad seleccionada")).toContainText("21 km/h");
    await expect(page.locator(".cl-bus-marker-selected")).toHaveCount(1);

    const modeSwitchGroup = page.getByRole("region", { name: "Alternar tipo de recorrido en mapa" });
    await expect(modeSwitchGroup).toBeVisible();
    const directToggleBox = await modeSwitchGroup.getByRole("button", { name: "Directo" }).boundingBox();
    const routeToggleBox = await modeSwitchGroup.getByRole("button", { name: "Recorrido" }).boundingBox();
    expect(directToggleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(routeToggleBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await modeSwitchGroup.getByRole("button", { name: "Directo" }).click();
    await expect(modeSwitchGroup.getByRole("button", { name: "Directo" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Unidades en ruta: 2")).toBeVisible();
    await expect.poll(() => page.locator(".leaflet-overlay-pane path").count()).toBe(2);

    await modeSwitchGroup.getByRole("button", { name: "Recorrido" }).click();
    await expect(modeSwitchGroup.getByRole("button", { name: "Recorrido" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Unidades en ruta: 1")).toBeVisible();
    await expect(page.getByLabel("Detalle de la unidad seleccionada")).toContainText("21 km/h");

    await modeSwitchGroup.getByRole("button", { name: "Todos" }).click();
    await expect(page.getByText("Unidades en ruta: 3")).toBeVisible();

    await page.getByRole("button", { name: "Filtrar por empresa" }).click();
    await expect(page.getByRole("heading", { name: "Filtrar por empresa" })).toBeVisible();
    await expect(page.getByText("Tipo de recorrido")).toHaveCount(0);
    await page.getByRole("button", { name: "Etacer", exact: true }).click();
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByRole("button", { name: "Empresa: Etacer" })).toBeVisible();
    await expect(page.getByText("Unidades en ruta: 2")).toBeVisible();

    await page.getByRole("link", { name: "Horarios", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("img", { name: "Fluviales" })).not.toBeVisible();
    await page.getByRole("button", { name: "Filtros: 1 activos" }).click();
    await page.getByRole("button", { name: "Restablecer" }).click();
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByRole("img", { name: "Fluviales" }).first()).toBeVisible();

    await page.getByRole("button", { name: "Salidas desde Paraná" }).click();
    await expect(page.getByLabel("Próxima salida")).toContainText("Andén 04");
    await page.getByRole("button", { name: "Salidas desde Santa Fe" }).click();
    await expect(page.getByLabel("Próxima salida")).toContainText("Andén 12");
    await page.getByRole("button", { name: "Filtrar salidas", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Filtrar salidas" })).toBeVisible();

    const closeFiltersBtn = page.getByRole("button", { name: "Cerrar filtros" });
    await expect.poll(async () => (await closeFiltersBtn.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
    const closeFiltersBox = await closeFiltersBtn.boundingBox();
    const resetBtnBox = await page.getByRole("button", { name: "Restablecer" }).boundingBox();
    const applyBtnBox = await page.getByRole("button", { name: "Aplicar filtros" }).boundingBox();
    const todosBtnBox = await page.getByRole("button", { name: "Todos" }).boundingBox();
    const searchInputBox = await page.getByLabel("Buscar empresa").boundingBox();
    const carrierBtnBox = await page.getByRole("button", { name: "Todas las empresas" }).boundingBox();
    const spacingMetrics = await page.evaluate(() => {
      const modeLabel = Array.from(document.querySelectorAll("dialog span")).find(
        (el) => el.textContent?.trim() === "Tipo de recorrido",
      );
      const carrierLabel = Array.from(document.querySelectorAll("dialog span")).find(
        (el) => el.textContent?.trim() === "Empresa",
      );
      const modeGroup = modeLabel?.closest('[role="group"]');
      const modeBox = modeLabel?.nextElementSibling;
      const searchEl = document.querySelector('dialog input[type="search"]');
      const searchWrapper = searchEl?.closest("div");
      if (!modeLabel || !modeGroup || !modeBox || !carrierLabel || !searchWrapper) {
        return null;
      }
      return {
        modeTitleGap: modeBox.getBoundingClientRect().top - modeLabel.getBoundingClientRect().bottom,
        carrierTitleGap: searchWrapper.getBoundingClientRect().top - carrierLabel.getBoundingClientRect().bottom,
        sectionGap: carrierLabel.getBoundingClientRect().top - modeGroup.getBoundingClientRect().bottom,
      };
    });

    expect(closeFiltersBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(closeFiltersBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(todosBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(searchInputBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(carrierBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(resetBtnBox?.height ?? 0).toBeGreaterThanOrEqual(48);
    expect(applyBtnBox?.height ?? 0).toBeGreaterThanOrEqual(48);
    expect(spacingMetrics).not.toBeNull();
    expect(spacingMetrics!.modeTitleGap).toBeGreaterThanOrEqual(11);
    expect(spacingMetrics!.carrierTitleGap).toBeGreaterThanOrEqual(11);
    expect(spacingMetrics!.sectionGap).toBeGreaterThanOrEqual(22);

    await page.getByLabel("Buscar empresa").fill("Fluviales");
    await page.getByRole("button", { name: "Fluviales" }).click();
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByRole("img", { name: "Etacer" })).not.toBeVisible();
    await expect(page.getByRole("img", { name: "Fluviales" }).first()).toBeVisible();
    expect(telemetryRequests.length).toBe(0);
  });

  test("info, privacy switch, direct /privacy and /schedules routes", async ({ page }) => {
    await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    const telemetryRequests = await mockPublicAPIs(page, { sixCarriers: true });

    await page.goto("/info");
    await expect(page.getByText("Salidas desde")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Acerca de la aplicación" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Preferencias" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Soporte" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Para desarrolladores" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await expect(page).toHaveURL(/\/info$/);
    await expect(page.getByText("Salidas desde")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Acerca de la aplicación" })).toBeVisible();
    await expect(page.getByText(/e2e01234/)).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Guardar últimos horarios sin conexión" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("switch", { name: "Recordar avisos leídos" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/sin cuenta|cookies/i)).toHaveCount(0);
    await expect
      .poll(() => page.locator("main > div").evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(1);
    const generalAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(generalAxe.violations).toEqual([]);

    await page.getByRole("tab", { name: "Privacidad" }).click();
    await expect(page.getByText("En este dispositivo")).toBeVisible();
    await expect(page.getByText("Sin nombre ni ubicación")).toBeVisible();
    await expect(page.getByRole("switch", { name: "Incluir datos técnicos de dispositivo" })).toBeDisabled();
    const privAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(privAxe.violations).toEqual([]);

    const switchBtn = page.getByRole("switch", { name: "Registrar consultas de forma anónima" });
    const switchBox = await switchBtn.boundingBox();
    expect(switchBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(switchBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await expect(switchBtn).toHaveAttribute("aria-checked", "false");
    await switchBtn.click();
    await expect(switchBtn).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => telemetryRequests.length).toBe(1);

    await page.goto("/privacy");
    await expect(page).toHaveURL(/\/info$/);
    await expect(page.getByRole("heading", { name: "Acerca de la aplicación" })).toBeVisible();

    await page.goto("/schedules");
    await expect(page.getByRole("heading", { name: "Próxima salida" })).toBeVisible();
  });

  test("error views for 404 and service unavailable render cleanly without scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/ruta-que-no-existe");
    await expect(page.getByText("HTTP 404")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Volver a horarios" })).toBeVisible();

    await page.goto("/offline");
    await expect(page.getByRole("heading", { name: "Sin conexión a internet" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Volver a intentar" })).toBeVisible();
    const offlineAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(offlineAxe.violations).toEqual([]);

    await page.goto("/developers/ruta-inexistente");
    await expect(page.getByText("HTTP 404")).toBeVisible();
    await expect(page.getByRole("heading", { name: "No encontramos esta ruta del portal" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Referencia API" })).toBeVisible();
    const devNotFoundAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(devNotFoundAxe.violations).toEqual([]);

    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    await mockPublicAPIs(page, { unavailable: true });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sin conexión por ahora" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  });

  test("admin route fails closed without session and renders accessible 2-step login", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/telemetry");
    await expect(page).toHaveURL(/\/admin\/login/);

    const loginAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(loginAxe.violations).toEqual([]);

    await page.route("**/api/admin/auth/login", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ otpRequired: true, expiresInSeconds: 180 }),
      });
    });

    await page.getByLabel("Usuario").fill("admin");
    await page.getByLabel("Contraseña").fill("dev-only-change-me");
    await page.getByRole("button", { name: "Continuar" }).click();

    await expect(page.getByLabel("Código de verificación")).toBeVisible();
    const storageCounts = await page.evaluate(() => ({
      ls: window.localStorage.length,
      ss: window.sessionStorage.length,
    }));
    expect(storageCounts.ls).toBe(0);
    expect(storageCounts.ss).toBe(0);
  });

  test("map renders non-house bus platform terminal icon and Más hosts API link", async ({ page }) => {
    await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    await mockPublicAPIs(page);

    await page.route("**/api/developer/me", async (route) => {
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "unauthorized" }) });
    });

    await page.goto("/info");
    const apiLink = page.locator('a[href^="http://developers."]');
    await expect(apiLink).toBeVisible();
    const apiBox = await apiLink.boundingBox();
    expect(apiBox?.height ?? 0).toBeGreaterThanOrEqual(48);

    await apiLink.click();
    await expect(page.getByRole("heading", { name: "API Pública v1" })).toBeVisible();
    expect(new URL(page.url()).hostname).toBe("developers.localhost");

    await page.getByRole("link", { name: "Referencia API" }).click();
    await expect(page.getByRole("heading", { name: "Autenticación con API Key" })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/docs");

    await page.getByRole("button", { name: "Volver" }).click();
    await page.waitForURL((url) => url.hostname !== "developers.localhost" && url.pathname === "/info");
    expect(new URL(page.url()).hostname).not.toBe("developers.localhost");
    expect(new URL(page.url()).pathname).toBe("/info");

    await page.goto("/map");
    await expect(page.locator(".cl-terminal-marker").first()).toBeVisible();

    const terminalSvgCheck = await page.evaluate(() => {
      const markers = Array.from(document.querySelectorAll(".cl-terminal-marker"));
      const htmls = markers.map((el) => el.innerHTML);
      return {
        count: markers.length,
        hasHouseRoofPath: htmls.some((h) => h.includes("M3 10l9-6 9 6")),
        hasBusFrontRect: htmls.every((h) => h.includes("<rect") && h.includes("M3.5 19.5h17")),
      };
    });
    expect(terminalSvgCheck.count).toBeGreaterThanOrEqual(2);
    expect(terminalSvgCheck.hasHouseRoofPath).toBe(false);
    expect(terminalSvgCheck.hasBusFrontRect).toBe(true);
  });

  test("developer portal signup, one-time API key creation, revocation, WCAG AA, and zero storage tokens", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    let signedIn = false;
    let capturedRegisterPayload: Record<string, unknown> | null = null;
    let capturedDeviceFingerprintHeader: string | null = null;
    const keys: Array<{
      id: string;
      name: string;
      keyPrefix: string;
      createdAt: string;
      revokedAt?: string | null;
    }> = [];

    await page.route("**/api/developer/me", async (route) => {
      if (!signedIn) {
        await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "unauthorized" }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          developer: {
            id: "dev-1",
            email: "dev@santafe.gob.ar",
            displayName: "Equipo Movilidad",
            organization: "Observatorio Santa Fe",
            intendedUse: "Tablero informativo en paradas urbanas",
            acceptedTermsAt: FROZEN_NOW_ISO,
            createdAt: FROZEN_NOW_ISO,
          },
          keys,
          maxActiveKeys: 1,
          rateLimitPerMin: 60,
        }),
      });
    });

    await page.route("**/api/client-id", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          clientHash: "e2e0123456789abcdef0123456789abcdef0123456789abcdef0123456789abc",
          appVersion: "V20261208",
        }),
      });
    });

    await page.route("**/api/developer/challenge", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          token: "mockpayload.mocksig",
          salt: "e2e-salt-01",
          difficulty: 8,
          expiresAt: FROZEN_NOW_ISO,
        }),
      });
    });

    await page.route("**/api/developer/register", async (route) => {
      capturedRegisterPayload = route.request().postDataJSON() as Record<string, unknown>;
      capturedDeviceFingerprintHeader = route.request().headers()["x-device-fingerprint"] ?? null;
      signedIn = true;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          developer: {
            id: "dev-1",
            email: "dev@santafe.gob.ar",
            displayName: "Equipo Movilidad",
            organization: "Observatorio Santa Fe",
            intendedUse: "Tablero informativo en paradas urbanas",
            acceptedTermsAt: FROZEN_NOW_ISO,
            createdAt: FROZEN_NOW_ISO,
          },
        }),
      });
    });

    await page.route("**/api/developer/keys", async (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as { name: string };
        const id = `key_${keys.length + 1}`;
        const plaintextKey = `cl_dev_${"abcd1234".repeat(8)}`;
        keys.unshift({
          id,
          name: body.name,
          keyPrefix: plaintextKey.slice(0, 15),
          createdAt: FROZEN_NOW_ISO,
          revokedAt: null,
        });
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ key: keys[0], plaintextKey }),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ keys }) });
    });

    await page.route("**/api/developer/keys/*", async (route) => {
      const url = route.request().url();
      const id = url.split("/").pop() ?? "";
      const target = keys.find((k) => k.id === id);
      if (target) target.revokedAt = FROZEN_NOW_ISO;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ revoked: true, id }) });
    });

    await page.goto("/developers");
    expect(new URL(page.url()).hostname).toBe("developers.localhost");
    await expect(page.getByRole("heading", { name: "API Pública v1" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Volver" })).toBeVisible();
    await expect(page.getByText("Inicio", { exact: true })).toHaveCount(0);
    await expect(page.locator("header").getByText(APP_PKG.version, { exact: true })).toHaveCount(0);
    const footerVersion = page.locator("footer").getByText(APP_PKG.version, { exact: true });
    await expect(footerVersion).toBeVisible();
    const layoutBoxes = await page.evaluate(() => {
      const overview = document.querySelector('section[aria-label="Resumen de la API"]')?.getBoundingClientRect();
      const loginTab = document.querySelector('[role="tablist"][aria-label="Acceso desarrolladores"]')?.getBoundingClientRect();
      const footer = document.querySelector("footer")?.getBoundingClientRect();
      return {
        overviewX: overview?.x ?? 0,
        authX: loginTab?.x ?? 0,
        footerBottom: footer?.bottom ?? 0,
      };
    });
    expect(layoutBoxes.overviewX).toBeLessThan(layoutBoxes.authX);
    expect(layoutBoxes.footerBottom).toBeGreaterThanOrEqual(760);
    await expect(page.getByText("Soporte ante fallas")).toHaveCount(0);
    await expect(page.getByText("Referencia OpenAPI v1")).toHaveCount(0);
    await expect(page.getByText("/api/v1/arrivals")).toHaveCount(0);

    await expect(page.getByRole("tab", { name: "Iniciar sesión" })).toHaveAttribute("aria-selected", "true");
    await page.getByLabel(/Email/).fill("asd");
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByText("Ingresá un correo válido con formato nombre@dominio.com.")).toBeVisible();
    await expect(page.getByText("Ingresá tu contraseña.")).toBeVisible();

    await page.getByRole("tab", { name: "Crear cuenta" }).click();
    await expect(page.getByText(/Campos obligatorios/)).toBeVisible();
    await expect(page.getByText("Paso 1 de 2")).toBeVisible();
    await expect(page.getByPlaceholder("Ej. Equipo Movilidad Santa Fe")).toBeVisible();
    await expect(page.getByPlaceholder("Mínimo 12 caracteres")).toBeVisible();
    await expect(page.getByPlaceholder("Repetí tu contraseña")).toBeVisible();

    const stepOneHeight = await page.evaluate(() => {
      const form = document.querySelector("form");
      return form?.closest("section")?.getBoundingClientRect().height ?? 0;
    });
    expect(stepOneHeight).toBeLessThan(640);

    const clipboardBlocked = await page.evaluate(() => {
      const emailInput = document.getElementById("dev-email") as HTMLInputElement;
      const copyEv = new ClipboardEvent("copy", { cancelable: true, bubbles: true });
      const cutEv = new ClipboardEvent("cut", { cancelable: true, bubbles: true });
      const pasteEv = new ClipboardEvent("paste", { cancelable: true, bubbles: true });
      return {
        copyCanceled: !emailInput.dispatchEvent(copyEv),
        cutCanceled: !emailInput.dispatchEvent(cutEv),
        pasteCanceled: !emailInput.dispatchEvent(pasteEv),
      };
    });
    expect(clipboardBlocked).toEqual({ copyCanceled: false, cutCanceled: false, pasteCanceled: false });
    await expect(page.getByText(/no se puede copiar|no se puede pegar/i)).toHaveCount(0);

    const guestAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(guestAxe.violations).toEqual([]);

    await page.getByLabel(/Nombre o equipo/).fill("Equipo Movilidad");
    await page.getByLabel(/Email/).fill("dev@santafe.gob.ar");
    await page.getByPlaceholder("Mínimo 12 caracteres").fill("ClaveSegura2026!");
    await page.getByPlaceholder("Repetí tu contraseña").fill("OtraClave2026!");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText("Las contraseñas no coinciden.")).toBeVisible();

    await page.getByPlaceholder("Repetí tu contraseña").fill("ClaveSegura2026!");
    await page.getByRole("button", { name: "Continuar" }).click();

    await expect(page.getByText("Paso 2 de 2")).toBeVisible();
    await expect(page.getByText("Protección anti-bots verificada")).toBeVisible();
    await page.getByRole("button", { name: "Atrás" }).click();
    await expect(page.getByLabel(/Nombre o equipo/)).toHaveValue("Equipo Movilidad");
    await page.getByRole("button", { name: "Continuar" }).click();

    await page.getByLabel(/Organización o proyecto/).fill("Observatorio Santa Fe");
    await page.getByLabel(/Motivo de uso/).fill("Tablero informativo en paradas urbanas");
    await page.getByLabel(/Acepto la cuota gratuita de/).check();
    await page.getByRole("button", { name: "Crear cuenta" }).click();

    await expect(page.getByText("Equipo Movilidad")).toBeVisible();
    await expect(page.getByText("Observatorio Santa Fe")).toBeVisible();
    expect(capturedRegisterPayload).toMatchObject({
      email: "dev@santafe.gob.ar",
      displayName: "Equipo Movilidad",
      organization: "Observatorio Santa Fe",
      intendedUse: "Tablero informativo en paradas urbanas",
      acceptedTerms: true,
    });
    expect(capturedDeviceFingerprintHeader).toMatch(/^[0-9a-f]{64}$/);
    await page.getByRole("button", { name: "Autenticación" }).click();
    await expect(page.getByRole("heading", { name: "Autenticación con API Key" })).toBeVisible();
    const gpsBtn = page.getByRole("button", { name: "Tiempos y GPS" });
    await gpsBtn.scrollIntoViewIfNeeded();
    const scrollBeforeClick = await page.evaluate(() => window.scrollY);
    await gpsBtn.click();
    await expect(page.getByRole("heading", { name: "Cómo calculamos los tiempos y el GPS" })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBeforeClick);

    await page.getByRole("button", { name: "Cuotas y límites" }).click();
    await expect(page.getByRole("heading", { name: "Cuota gratuita y protección automática" })).toBeVisible();
    await page.getByRole("button", { name: "Recomendaciones" }).click();
    await expect(page.getByRole("heading", { name: "Recomendaciones de integración" })).toBeVisible();

    await page.getByRole("button", { name: /arrivals/i }).click();
    await expect(page.getByText("/api/v1/arrivals").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Probar solicitud" })).toBeVisible();

    await page.getByRole("button", { name: "Mi Cuenta y API Key" }).click();
    await page.getByLabel(/Nombre de aplicación o proyecto/).fill("Panel Ciudad");
    await page.getByRole("button", { name: "Generar nueva API Key" }).click();

    await expect(page.getByText(/no vuelve a mostrarse/i)).toBeVisible();
    await expect(
      page.getByText("cl_dev_abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("1/1 activas")).toBeVisible();
    await expect(page.getByRole("button", { name: /Límite de 1 key activa alcanzado/ })).toBeDisabled();
    await expect(page.locator("section#api-key")).toHaveCSS("opacity", "1");

    const authAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(authAxe.violations).toEqual([]);

    await page.getByRole("button", { name: "Revocar Panel Ciudad" }).click();
    await page.getByRole("button", { name: "Confirmar revocación de Panel Ciudad" }).click();
    await expect(page.getByText(/Revocada/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Generar nueva API Key" })).toBeEnabled();

    const overflowCheck = await page.evaluate(() => {
      const lsEntries = Object.entries(window.localStorage);
      const ssEntries = Object.entries(window.sessionStorage);
      return {
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        lsAuthLeaks: lsEntries.filter(([k, v]) => k !== "cuandollega:support-client-hash:v1" && /cl_dev_|token|jwt|session/i.test(`${k}:${v}`)),
        ssCount: ssEntries.length,
        clientHash: window.localStorage.getItem("cuandollega:support-client-hash:v1"),
      };
    });
    expect(overflowCheck.overflowX).toBe(false);
    expect(overflowCheck.lsAuthLeaks).toEqual([]);
    expect(overflowCheck.ssCount).toBe(0);
    expect(overflowCheck.clientHash).toBe("e2e0123456789abcdef0123456789abcdef0123456789abcdef0123456789abc");
  });

  test("API docs viewer gates content by session, documents schemas and errors, and runs Probar without persisting the key", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    let signedIn = false;
    let capturedApiKeyHeader: string | null = null;

    await page.route("**/api/developer/me", async (route) => {
      if (!signedIn) {
        await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "unauthorized" }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          developer: { id: "dev-1", email: "dev@santafe.gob.ar", displayName: "Equipo", createdAt: FROZEN_NOW_ISO },
          keys: [],
          maxActiveKeys: 1,
          rateLimitPerMin: 60,
        }),
      });
    });
    await page.route("**/api/client-id", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ clientHash: "e2e0123456789abcdef0123456789abcdef0123456789abcdef0123456789abc", appVersion: "V20261208" }),
      });
    });
    await page.route("**/api/v1/arrivals**", async (route) => {
      capturedApiKeyHeader = route.request().headers()["x-api-key"] ?? null;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "59" },
        body: JSON.stringify({ serverTime: FROZEN_NOW_ISO, origin: "santa_fe", items: [] }),
      });
    });

    await page.goto("/developers/docs");
    expect(new URL(page.url()).hostname).toBe("developers.localhost");
    expect(new URL(page.url()).pathname).toBe("/docs");
    await expect(page.getByRole("button", { name: "Autenticación" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tiempos y GPS" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Próximos arribos/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Cómo empezar" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Iniciar sesión" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Probar solicitud" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ingresá o creá tu cuenta/ })).toBeVisible();

    const gpsBtn = page.getByRole("button", { name: "Tiempos y GPS" });
    await gpsBtn.scrollIntoViewIfNeeded();
    const scrollBeforeClick = await page.evaluate(() => window.scrollY);
    await gpsBtn.click();
    await expect(page.getByRole("heading", { name: "Cómo calculamos los tiempos y el GPS" })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBeforeClick);

    await page.getByRole("button", { name: /Próximos arribos/i }).click();
    await expect(page.getByRole("columnheader", { name: "Parámetro" })).toBeVisible();

    const keyInput = page.getByLabel("API Key en memoria");
    await expect(keyInput).toBeVisible();
    await keyInput.fill(`cl_dev_${"e".repeat(64)}`);

    await page.getByRole("tab", { name: /^Campos/ }).click();
    await expect(page.getByText("etaMinutes", { exact: true }).first()).toBeVisible();
    await page.getByRole("tab", { name: /^Errores/ }).click();
    await expect(page.getByText("429", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("500", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("502", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("503", { exact: true }).first()).toBeVisible();
    await page.getByRole("tab", { name: "Python" }).click();
    await expect(page.getByLabel("Ejemplo python")).toContainText("requests.get");

    await page.getByLabel("origin").selectOption("parana");
    await page.getByRole("button", { name: "Enviar prueba" }).click();
    await expect(page.getByText("HTTP 200")).toBeVisible();
    await expect(page.getByText("x-ratelimit-remaining", { exact: true })).toBeVisible();
    expect(capturedApiKeyHeader).toBe(`cl_dev_${"e".repeat(64)}`);

    const docsAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(docsAxe.violations).toEqual([]);

    const storage = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      leaks: Object.entries(window.localStorage).filter(([, v]) => /cl_dev_e/.test(v)),
      ssCount: window.sessionStorage.length,
    }));
    expect(storage.overflowX).toBe(false);
    expect(storage.leaks).toEqual([]);
    expect(storage.ssCount).toBe(0);
  });

  test("map advances buses steadily while unfocused without high-speed sprint on focus return", async ({ page }) => {
    await page.clock.setFixedTime(new Date(FROZEN_NOW_ISO));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    await mockPublicAPIs(page);

    await page.goto("/map");
    const firstBus = page.locator(".cl-bus-marker-wrapper").first();
    await expect(firstBus).toBeVisible();
    const initialTransform = await firstBus.evaluate((el) => el.style.transform);

    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.clock.setFixedTime(new Date(Date.parse(FROZEN_NOW_ISO) + 25_000));

    await expect(async () => {
      const movedTransform = await firstBus.evaluate((el) => el.style.transform);
      expect(movedTransform).not.toBe(initialTransform);
    }).toPass({ timeout: 4000 });

    const beforeFocusTransform = await firstBus.evaluate((el) => el.style.transform);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const afterFocusTransform = await firstBus.evaluate((el) => el.style.transform);
    expect(afterFocusTransform).toBe(beforeFocusTransform);
  });

  test("dedicated /report route attaches version and full SHA-256 automatically without manual copy", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.localStorage.setItem("cuandollega:telemetry-consent:v1", "rejected");
    });
    await mockPublicAPIs(page);

    const capturedReports: Array<Record<string, unknown>> = [];
    await page.route("**/api/report/challenge", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          token: "rpt-token-1234567890",
          salt: "e2e-rpt-salt",
          difficulty: 8,
          expiresAt: FROZEN_NOW_ISO,
        }),
      });
    });
    await page.route("**/api/bug-reports", async (route) => {
      capturedReports.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          reportCode: "RPT-E2E01234",
          appVersion: "V20261208",
          createdAt: FROZEN_NOW_ISO,
        }),
      });
    });

    await page.goto("/info");
    await page.getByRole("link", { name: /Reportar una falla/i }).click();
    await expect(page).toHaveURL(/\/report$/);
    await expect(page.getByRole("heading", { name: "Reportar falla" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Volver atrás" })).toBeVisible();
    await expect(page.getByText("Inicio", { exact: true })).toHaveCount(0);
    await expect(page.getByText(/e2e01234/)).toHaveCount(0);

    const reportAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(reportAxe.violations).toEqual([]);

    await page.getByRole("button", { name: "Enviar reporte" }).click();
    await expect(page.getByText("Contanos qué pasó usando entre 10 y 500 caracteres.")).toBeVisible();

    await page.getByRole("radio", { name: "Mapa" }).click();
    await page
      .getByLabel(/Contanos brevemente qué pasó/)
      .fill("El colectivo aparece detenido hace 15 minutos en la ruta.");
    await page.getByRole("button", { name: "Enviar reporte" }).click();

    await expect(page.getByRole("heading", { name: "Reporte enviado" })).toBeVisible();
    await expect(page.getByText("RPT-E2E01234")).toBeVisible();
    expect(capturedReports.length).toBe(1);
    const capturedReport = capturedReports[0]!;
    expect(capturedReport.clientHash).toBe("e2e0123456789abcdef0123456789abcdef0123456789abcdef0123456789abc");
    expect(capturedReport.appVersion).toBe(APP_PKG.version);
    expect(capturedReport.category).toBe("map");
    expect(capturedReport.route).toBe("/report");
    expect(String(capturedReport.challengeNonce ?? "").length).toBeGreaterThanOrEqual(1);
  });
});
