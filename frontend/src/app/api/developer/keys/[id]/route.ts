import { NextRequest, NextResponse } from "next/server";
import { telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";

const KEY_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!KEY_ID_RE.test(id)) {
    return NextResponse.json(
      { error: "Invalid API key identifier" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const cookieHeader = req.headers.get("cookie") ?? "";
  try {
    const upstream = await fetch(
      `${telemetryAuthBaseUrl()}/v1/developer/keys/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      },
    );
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Developer service unavailable" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
