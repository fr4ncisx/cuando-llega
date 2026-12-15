import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { telemetryAuthBaseUrl } from "@/infrastructure/bff/proxy";
import {
  AdminTelemetryClient,
  type AdminAbuseOverviewData,
  type DemandPeaksData,
} from "./AdminTelemetryClient";

export const dynamic = "force-dynamic";

const EMPTY_ABUSE: AdminAbuseOverviewData = {
  accounts: [],
  activeBans: [],
  recentEvents: [],
};

export default async function AdminTelemetryPage() {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get("cl_admin_session")?.value;
  if (!sessionToken) {
    redirect("/admin/login");
  }

  let peaks: DemandPeaksData | null = null;
  let initialAbuse: AdminAbuseOverviewData = EMPTY_ABUSE;
  try {
    const [peaksRes, abuseRes] = await Promise.all([
      fetch(`${telemetryAuthBaseUrl()}/v1/admin/telemetry/peaks`, {
        headers: {
          cookie: `cl_admin_session=${sessionToken}`,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      }),
      fetch(`${telemetryAuthBaseUrl()}/v1/admin/abuse/overview`, {
        headers: {
          cookie: `cl_admin_session=${sessionToken}`,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      }),
    ]);
    if (!peaksRes.ok) {
      redirect("/admin/login");
    }
    peaks = (await peaksRes.json()) as DemandPeaksData;
    if (abuseRes.ok) {
      initialAbuse = (await abuseRes.json()) as AdminAbuseOverviewData;
    }
  } catch {
    redirect("/admin/login");
  }

  return <AdminTelemetryClient initialPeaks={peaks} initialAbuse={initialAbuse} />;
}
