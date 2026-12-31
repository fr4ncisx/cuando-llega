import { describe, expect, test } from "vitest";
import {
  buildDevelopersOrigin,
  buildPassengerOrigin,
  isDevelopersHost,
  resolveDevelopersReturnUrl,
  resolveTrustedProtocol,
  resolveTrustedRequestHost,
} from "./developers-url";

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

  test("rejects non-http protocols in origin builders and trusted protocol helper", () => {
    expect(resolveTrustedProtocol("https, http", "http:")).toBe("https:");
    expect(resolveTrustedProtocol("http", "https:")).toBe("http:");
    expect(resolveTrustedProtocol("javascript", "https:")).toBe("https:");
    expect(resolveTrustedProtocol("data:\r\n", "https:")).toBe("https:");
    expect(resolveTrustedProtocol(null, "http:")).toBe("http:");
    expect(buildDevelopersOrigin("localhost:3000", "javascript:")).toBe("https://developers.localhost:3000");
    expect(buildPassengerOrigin("developers.localhost:3000", "javascript:")).toBe("https://localhost:3000");
  });

  test("validates x-forwarded-host against configured origins and host header", () => {
    expect(
      resolveTrustedRequestHost("evil.example", "localhost:3000", "localhost:3000", [
        "https://cuandollega.ar",
      ]),
    ).toBe("localhost:3000");
    expect(
      resolveTrustedRequestHost("user@cuandollega.ar", "cuandollega.ar", "cuandollega.ar", [
        "https://cuandollega.ar",
      ]),
    ).toBe("cuandollega.ar");
    expect(
      resolveTrustedRequestHost(
        "developers.cuandollega.ar, evil.example",
        "localhost:3000",
        "localhost:3000",
        ["https://cuandollega.ar"],
      ),
    ).toBe("developers.cuandollega.ar");
    expect(
      resolveTrustedRequestHost("developers.localhost:3000", "localhost:3000", "localhost:3000", [
        "http://localhost:3000",
      ]),
    ).toBe("developers.localhost:3000");
    expect(
      resolveTrustedRequestHost("evil.example", "evil.example", "cuandollega.ar", [
        "https://cuandollega.ar",
      ]),
    ).toBe("cuandollega.ar");
  });

  test("builds passenger origin from developers subdomain", () => {
    expect(buildPassengerOrigin("http://developers.localhost:3000")).toBe("http://localhost:3000");
    expect(buildPassengerOrigin("https://developers.cuandollega.ar")).toBe("https://cuandollega.ar");
  });

  test("resolves return URL to previous passenger view and ignores developers or external referrers", () => {
    expect(resolveDevelopersReturnUrl("http://developers.localhost:3000", "http://localhost:3000/info")).toBe(
      "http://localhost:3000/info",
    );
    expect(resolveDevelopersReturnUrl("http://developers.localhost:3000", "http://localhost:3000/", "/info")).toBe(
      "http://localhost:3000/info",
    );
    expect(resolveDevelopersReturnUrl("http://developers.localhost:3000", "", "//evil.example")).toBe(
      "http://localhost:3000",
    );
    expect(resolveDevelopersReturnUrl("http://developers.localhost:3000", "http://developers.localhost:3000/")).toBe(
      "http://localhost:3000",
    );
    expect(resolveDevelopersReturnUrl("http://developers.localhost:3000", "https://evil.example/phish")).toBe(
      "http://localhost:3000",
    );
    expect(resolveDevelopersReturnUrl("http://developers.localhost:3000", "")).toBe("http://localhost:3000");
  });
});
