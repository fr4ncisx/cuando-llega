import { NextResponse } from "next/server";
import { telemetryAuthBaseUrl, transitBaseUrl } from "@/infrastructure/bff/proxy";

async function checkService(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function GET() {
  const [transitOk, telemetryOk] = await Promise.all([
    checkService(`${transitBaseUrl()}/v1/health`),
    checkService(`${telemetryAuthBaseUrl()}/v1/health`),
  ]);

  const healthy = transitOk && telemetryOk;
  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      services: {
        transit: transitOk ? "ok" : "down",
        telemetryAuth: telemetryOk ? "ok" : "down",
      },
    },
    { status: healthy ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
