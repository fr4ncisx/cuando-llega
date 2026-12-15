import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const arrivalsTrend = new Trend("arrivals_duration", true);
const alertsTrend = new Trend("alerts_duration", true);
const healthTrend = new Trend("health_duration", true);
const telemetryTrend = new Trend("telemetry_duration", true);
const serverErrors5xx = new Counter("server_errors_5xx");
const rateLimited429 = new Counter("rate_limited_429");
const unexpectedErrorRate = new Rate("unexpected_error_rate");

const PROFILE = (__ENV.K6_PROFILE || "staging").toLowerCase();

const PROFILES = {
  smoke: {
    reads: {
      executor: "constant-vus",
      vus: 10,
      duration: "10s",
      exec: "publicReads",
    },
    telemetry: {
      executor: "constant-vus",
      vus: 2,
      duration: "10s",
      exec: "telemetryIngest",
    },
  },
  staging: {
    reads: {
      executor: "ramping-vus",
      startVUs: 10,
      stages: [
        { duration: "15s", target: 50 },
        { duration: "30s", target: 120 },
        { duration: "30s", target: 150 },
        { duration: "15s", target: 0 },
      ],
      gracefulRampDown: "10s",
      exec: "publicReads",
    },
    telemetry: {
      executor: "ramping-vus",
      startVUs: 2,
      stages: [
        { duration: "15s", target: 15 },
        { duration: "30s", target: 30 },
        { duration: "30s", target: 30 },
        { duration: "15s", target: 0 },
      ],
      gracefulRampDown: "10s",
      exec: "telemetryIngest",
    },
  },
  stress: {
    reads: {
      executor: "ramping-vus",
      startVUs: 25,
      stages: [
        { duration: "20s", target: 150 },
        { duration: "30s", target: 300 },
        { duration: "20s", target: 300 },
        { duration: "20s", target: 0 },
      ],
      gracefulRampDown: "10s",
      exec: "publicReads",
    },
    telemetry: {
      executor: "ramping-vus",
      startVUs: 5,
      stages: [
        { duration: "20s", target: 40 },
        { duration: "50s", target: 60 },
        { duration: "20s", target: 0 },
      ],
      gracefulRampDown: "10s",
      exec: "telemetryIngest",
    },
  },
};

const activeProfile = PROFILES[PROFILE] || PROFILES.staging;

export const options = {
  scenarios: {
    public_reads: activeProfile.reads,
    telemetry_ingest: activeProfile.telemetry,
  },
  thresholds: {
    server_errors_5xx: ["count==0"],
    unexpected_error_rate: ["rate<0.01"],
    arrivals_duration: ["p(95)<250", "p(99)<500"],
    alerts_duration: ["p(95)<250", "p(99)<500"],
    health_duration: ["p(95)<200", "p(99)<400"],
    telemetry_duration: ["p(95)<300"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

function recordOutcome(res, expectedStatuses) {
  if (res.status >= 500 || res.status === 0) {
    serverErrors5xx.add(1);
  }
  if (res.status === 429) {
    rateLimited429.add(1);
  }
  unexpectedErrorRate.add(!expectedStatuses.includes(res.status));
}

export function publicReads() {
  const origin = __ITER % 2 === 0 ? "santa_fe" : "parana";
  const arrivalsRes = http.get(`${BASE_URL}/api/arrivals?origin=${origin}&limit=6`);
  arrivalsTrend.add(arrivalsRes.timings.duration);
  recordOutcome(arrivalsRes, [200]);
  check(arrivalsRes, {
    "arrivals 200": (r) => r.status === 200,
    "arrivals has items": (r) => Array.isArray(r.json("items")),
  });

  const alertsRes = http.get(`${BASE_URL}/api/alerts?origin=${origin}`);
  alertsTrend.add(alertsRes.timings.duration);
  recordOutcome(alertsRes, [200]);
  check(alertsRes, { "alerts 200": (r) => r.status === 200 });

  const healthRes = http.get(`${BASE_URL}/api/health`);
  healthTrend.add(healthRes.timings.duration);
  recordOutcome(healthRes, [200]);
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
  recordOutcome(telemetryRes, [200, 202, 429]);
  check(telemetryRes, {
    "telemetry accepted or backpressured": (r) => r.status === 202 || r.status === 200 || r.status === 429,
  });

  sleep(0.3);
}
