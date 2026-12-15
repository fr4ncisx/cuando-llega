import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";

const arrivalsTrend = new Trend("arrivals_duration", true);
const alertsTrend = new Trend("alerts_duration", true);
const healthTrend = new Trend("health_duration", true);
const telemetryTrend = new Trend("telemetry_duration", true);

export const options = {
  scenarios: {
    public_reads: {
      executor: "constant-vus",
      vus: 10,
      duration: "10s",
      exec: "publicReads",
    },
    telemetry_ingest: {
      executor: "constant-vus",
      vus: 2,
      duration: "10s",
      exec: "telemetryIngest",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    arrivals_duration: ["p(95)<200"],
    alerts_duration: ["p(95)<200"],
    health_duration: ["p(95)<200"],
    telemetry_duration: ["p(95)<200"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

export function publicReads() {
  const origin = __ITER % 2 === 0 ? "santa_fe" : "parana";
  const arrivalsRes = http.get(`${BASE_URL}/api/arrivals?origin=${origin}&limit=6`);
  arrivalsTrend.add(arrivalsRes.timings.duration);
  check(arrivalsRes, {
    "arrivals 200": (r) => r.status === 200,
    "arrivals has items": (r) => Array.isArray(r.json("items")),
  });

  const alertsRes = http.get(`${BASE_URL}/api/alerts?origin=${origin}`);
  alertsTrend.add(alertsRes.timings.duration);
  check(alertsRes, { "alerts 200": (r) => r.status === 200 });

  const healthRes = http.get(`${BASE_URL}/api/health`);
  healthTrend.add(healthRes.timings.duration);
  check(healthRes, { "health 200": (r) => r.status === 200 });

  sleep(0.2);
}

export function telemetryIngest() {
  const telemetryRes = http.post(
    `${BASE_URL}/api/telemetry`,
    JSON.stringify({
      eventType: "arrival_refresh",
      origin: __ITER % 2 === 0 ? "santa_fe" : "parana",
      carrierFilter: "all",
      modeFilter: "all",
      theme: "dark",
      browserFamily: "omitted",
      osFamily: "omitted",
      deviceFormFactor: "omitted",
      viewportBucket: "omitted",
      occurredAt: new Date().toISOString(),
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Origin: BASE_URL,
      },
    },
  );
  telemetryTrend.add(telemetryRes.timings.duration);
  check(telemetryRes, { "telemetry 202": (r) => r.status === 202 || r.status === 200 });

  sleep(0.5);
}
