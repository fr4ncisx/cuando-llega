import { describe, expect, test } from "vitest";
import { buildDevelopersOrigin, buildPassengerOrigin, isDevelopersHost } from "./developers-url";

describe("developers subdomain URL helpers", () => {
  test("detects developers hostnames with or without port", () => {
    expect(isDevelopersHost("developers.localhost:3000")).toBe(true);
    expect(isDevelopersHost("developers.cuandollega.gob.ar")).toBe(true);
    expect(isDevelopersHost("localhost:3000")).toBe(false);
    expect(isDevelopersHost("127.0.0.1:3000")).toBe(false);
    expect(isDevelopersHost(null)).toBe(false);
  });

  test("builds developers origin from localhost, IPv4, www, and apex domains", () => {
    expect(buildDevelopersOrigin("http://localhost:3000")).toBe("http://developers.localhost:3000");
    expect(buildDevelopersOrigin("127.0.0.1:3000", "http:")).toBe("http://developers.localhost:3000");
    expect(buildDevelopersOrigin("https://www.cuandollega.ar")).toBe("https://developers.cuandollega.ar");
    expect(buildDevelopersOrigin("https://developers.cuandollega.ar")).toBe("https://developers.cuandollega.ar");
  });

  test("builds passenger origin from developers subdomain", () => {
    expect(buildPassengerOrigin("http://developers.localhost:3000")).toBe("http://localhost:3000");
    expect(buildPassengerOrigin("https://developers.cuandollega.ar")).toBe("https://cuandollega.ar");
  });
});
