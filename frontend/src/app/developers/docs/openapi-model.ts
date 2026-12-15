export interface OpenApiSchema {
  $ref?: string;
  type?: string | string[];
  description?: string;
  enum?: readonly (string | number)[];
  default?: unknown;
  format?: string;
  required?: readonly string[];
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  minItems?: number;
  maxItems?: number;
  examples?: readonly unknown[];
}

export interface OpenApiParameter {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema: OpenApiSchema;
}

export interface OpenApiResponse {
  $ref?: string;
  description?: string;
  headers?: Record<string, { description?: string; schema: OpenApiSchema }>;
  content?: Record<string, { schema: OpenApiSchema }>;
}

export interface OpenApiOperation {
  operationId: string;
  tags: string[];
  summary: string;
  description: string;
  parameters: OpenApiParameter[];
  responses: Record<string, OpenApiResponse>;
}

export interface OpenApiDocument {
  info: { title: string; version: string; description: string };
  paths: Record<string, { get: OpenApiOperation }>;
  components: {
    responses: Record<string, OpenApiResponse>;
    schemas: Record<string, OpenApiSchema>;
  };
}

export interface FlatField {
  name: string;
  depth: number;
  type: string;
  required: boolean;
  nullable: boolean;
  description?: string;
  enumValues?: readonly (string | number)[];
}

export interface EndpointView {
  path: string;
  slug: string;
  operation: OpenApiOperation;
}

const SCHEMA_REF_PREFIX = "#/components/schemas/";
const RESPONSE_REF_PREFIX = "#/components/responses/";

export function endpointSlug(path: string): string {
  return path.split("/").filter(Boolean).at(-1) ?? "endpoint";
}

export function listEndpoints(doc: OpenApiDocument): EndpointView[] {
  return Object.entries(doc.paths).map(([path, item]) => ({
    path,
    slug: endpointSlug(path),
    operation: item.get,
  }));
}

export function resolveSchema(doc: OpenApiDocument, schema: OpenApiSchema): OpenApiSchema {
  if (schema.$ref?.startsWith(SCHEMA_REF_PREFIX)) {
    const target = doc.components.schemas[schema.$ref.slice(SCHEMA_REF_PREFIX.length)];
    return target ? resolveSchema(doc, target) : schema;
  }
  return schema;
}

export function resolveResponse(doc: OpenApiDocument, response: OpenApiResponse): OpenApiResponse {
  if (response.$ref?.startsWith(RESPONSE_REF_PREFIX)) {
    return doc.components.responses[response.$ref.slice(RESPONSE_REF_PREFIX.length)] ?? response;
  }
  return response;
}

function describeType(doc: OpenApiDocument, schema: OpenApiSchema): { type: string; nullable: boolean } {
  const resolved = resolveSchema(doc, schema);
  const raw = Array.isArray(resolved.type) ? resolved.type : resolved.type ? [resolved.type] : ["object"];
  const nullable = raw.includes("null");
  const base = raw.filter((t) => t !== "null")[0] ?? "object";
  if (base === "array" && resolved.items) {
    return { type: `${describeType(doc, resolved.items).type}[]`, nullable };
  }
  return { type: resolved.format ? `${base} (${resolved.format})` : base, nullable };
}

export function flattenSchema(
  doc: OpenApiDocument,
  schema: OpenApiSchema,
  depth = 0,
  seen: readonly string[] = [],
): FlatField[] {
  const refName = schema.$ref?.slice(SCHEMA_REF_PREFIX.length);
  if (refName && seen.includes(refName)) return [];
  const nextSeen = refName ? [...seen, refName] : seen;
  const resolved = resolveSchema(doc, schema);
  const target = resolved.type === "array" && resolved.items ? resolveSchema(doc, resolved.items) : resolved;
  const itemRef = resolved.type === "array" ? resolved.items?.$ref?.slice(SCHEMA_REF_PREFIX.length) : undefined;
  const walkSeen = itemRef ? [...nextSeen, itemRef] : nextSeen;
  const required = new Set(target.required ?? []);
  return Object.entries(target.properties ?? {}).flatMap(([name, prop]) => {
    const { type, nullable } = describeType(doc, prop);
    const propResolved = resolveSchema(doc, prop);
    const field: FlatField = {
      name,
      depth,
      type,
      required: required.has(name),
      nullable,
      description: propResolved.description,
      enumValues: propResolved.enum,
    };
    const hasChildren =
      propResolved.properties !== undefined ||
      (propResolved.type === "array" && propResolved.items !== undefined && resolveSchema(doc, propResolved.items).properties !== undefined);
    return hasChildren ? [field, ...flattenSchema(doc, prop, depth + 1, walkSeen)] : [field];
  });
}

export function buildQueryString(values: Readonly<Record<string, string>>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value.trim() !== "") params.set(key, value.trim());
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export type SnippetLang = "curl" | "javascript" | "python";

export function buildSnippet(lang: SnippetLang, origin: string, path: string, query: string, apiKey: string): string {
  const url = `${origin}${path}${query}`;
  if (lang === "javascript") {
    return `const res = await fetch("${url}", {\n  headers: { "X-API-Key": "${apiKey}" },\n});\nconst data = await res.json();`;
  }
  if (lang === "python") {
    return `import requests\n\nres = requests.get(\n    "${url}",\n    headers={"X-API-Key": "${apiKey}"},\n    timeout=10,\n)\ndata = res.json()`;
  }
  return `curl -sS -H "X-API-Key: ${apiKey}" "${url}"`;
}

export function exampleValue(doc: OpenApiDocument, schema: OpenApiSchema): unknown {
  const resolved = resolveSchema(doc, schema);
  const raw = Array.isArray(resolved.type) ? resolved.type.filter((t) => t !== "null")[0] : resolved.type;
  if (resolved.enum && resolved.enum.length > 0) return resolved.enum[0];
  if (raw === "array") {
    return resolved.items ? [exampleValue(doc, resolved.items)] : [];
  }
  if (raw === "object" || resolved.properties) {
    return Object.fromEntries(
      Object.entries(resolved.properties ?? {}).map(([k, v]) => [k, exampleValue(doc, v)]),
    );
  }
  if (raw === "integer" || raw === "number") return 0;
  if (raw === "boolean") return false;
  if (resolved.format === "date-time") return "2026-12-08T16:15:00Z";
  return "string";
}

export function statusTone(code: string): "ok" | "warn" | "error" {
  if (code.startsWith("2")) return "ok";
  if (code === "429") return "warn";
  return "error";
}
