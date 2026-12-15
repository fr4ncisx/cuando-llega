import { describe, expect, test } from "vitest";
import spec from "./openapi.public.json";
import {
  buildQueryString,
  buildSnippet,
  exampleValue,
  flattenSchema,
  listEndpoints,
  resolveResponse,
  type OpenApiDocument,
} from "./openapi-model";

const doc = spec as unknown as OpenApiDocument;

describe("openapi public model", () => {
  test("lists the three public endpoints with slugs", () => {
    expect(listEndpoints(doc).map((e) => e.slug)).toEqual(["arrivals", "alerts", "corridor"]);
  });

  test("every endpoint documents 200, 4xx and 5xx responses", () => {
    for (const endpoint of listEndpoints(doc)) {
      expect(Object.keys(endpoint.operation.responses).sort()).toEqual([
        "200",
        "400",
        "401",
        "403",
        "429",
        "500",
        "502",
        "503",
      ]);
    }
  });

  test("flattens nested arrival fields with nullable and enum metadata", () => {
    const fields = flattenSchema(doc, { $ref: "#/components/schemas/ArrivalsResponse" });
    const names = fields.map((f) => f.name);
    expect(names).toContain("items");
    expect(names).toContain("etaMinutes");
    const platform = fields.find((f) => f.name === "platform");
    expect(platform?.nullable).toBe(true);
    expect(platform?.depth).toBe(1);
    const mode = fields.find((f) => f.name === "mode");
    expect(mode?.enumValues).toEqual(["direct", "route"]);
  });

  test("resolves shared responses and exposes retry headers", () => {
    const limited = resolveResponse(doc, { $ref: "#/components/responses/RateLimited" });
    expect(Object.keys(limited.headers ?? {})).toContain("Retry-After");
  });

  test("builds query strings skipping blanks and snippets with the key", () => {
    expect(buildQueryString({ origin: "parana", mode: "", carrier: " etacer " })).toBe("?origin=parana&carrier=etacer");
    expect(buildQueryString({ origin: "" })).toBe("");
    const curl = buildSnippet("curl", "http://x", "/api/v1/alerts", "?origin=all", "cl_dev_k");
    expect(curl).toBe('curl -sS -H "X-API-Key: cl_dev_k" "http://x/api/v1/alerts?origin=all"');
    expect(buildSnippet("python", "http://x", "/p", "", "k")).toContain("requests.get");
    expect(buildSnippet("javascript", "http://x", "/p", "", "k")).toContain("fetch(");
  });

  test("generates an example payload from the schema", () => {
    const example = exampleValue(doc, { $ref: "#/components/schemas/AlertsResponse" }) as { alerts: unknown[] };
    expect(Array.isArray(example.alerts)).toBe(true);
    expect(example.alerts).toHaveLength(1);
  });
});
