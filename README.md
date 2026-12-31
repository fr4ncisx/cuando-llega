# CuandoLlega

**Real-time transit arrivals, corridor alerts, and developer telemetry platform**

Full-stack transit platform combining two Go microservices, PostgreSQL, and a Next.js App Router frontend orchestrated with Bun and Docker Compose.

[![Go](https://img.shields.io/badge/Go-1.26-00ADD8?style=flat-square&logo=go&logoColor=white)](https://go.dev/)
[![Next.js](https://img.shields.io/badge/Next.js-16.5.1-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-19.0-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4.5-FBF0DF?style=flat-square&logo=bun&logoColor=black)](https://bun.sh/)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue?style=flat-square)](LICENSE)

**[Español](README.es.md)** · **[Quickstart](#quickstart)** · **[Tech Stack](#tech-stack)** · **[Usage](#usage)** · **[Production Integration](#production-integration)** · **[Troubleshooting](#troubleshooting)**

![CuandoLlega OLED dark mode end-to-end showcase with live corridor map, developer API docs, arrivals board, admin login, alerts, info settings, and admin telemetry dashboard](assets/readme-bento.webp)

---

## Quickstart

Four steps: copy the environment template, install workspace dependencies, verify static checks, and start the stack.

**1. Copy the environment template**

```bash
# macOS / Linux
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

**2. Install dependencies**

```bash
bun install
```

**3. Verify checks and schemas**

```bash
bun run check
```

**4. Start the stack**

For local development (PostgreSQL in Docker with native hot reload):

```bash
bun run dev
```

For production (full multistage Docker Compose stack):

```bash
bun run prod
```

> **Note:** Both `bun run dev` and `bun run prod` fail fast if any variable declared in `.env.example` is missing or invalid for the selected profile.

---

## Table of Contents

- [Quickstart](#quickstart)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Components](#components)
- [Installation](#installation)
  - [Prerequisites](#prerequisites)
  - [Environment Variables](#environment-variables)
- [Usage](#usage)
  - [Running the Stack](#running-the-stack)
  - [Verification Commands](#verification-commands)
- [Production Integration](#production-integration)
  - [Push Telemetry via HMAC Webhook](#push-telemetry-via-hmac-webhook)
  - [Pull Telemetry from a Fleet API](#pull-telemetry-from-a-fleet-api)
  - [Registering a New Fleet or Agency](#registering-a-new-fleet-or-agency)
  - [Consuming the Public API](#consuming-the-public-api)
  - [Security and Turnstile](#security-and-turnstile)
- [Troubleshooting](#troubleshooting)
- [Feedback](#feedback)

---

## Features

| Feature | Summary |
| --- | --- |
| **Lock-free arrivals snapshots** | `transit` serves arrivals from atomic memory snapshots with singleflight refresh coalescing. |
| **Batched opt-in telemetry** | `telemetry-auth` buffers events in a bounded channel and flushes batches via `pgxpool`. |
| **Same-origin BFF proxy** | Next.js App Router routes proxy backend calls without exposing internal service URLs or tokens. |
| **Isolated database schemas** | One PostgreSQL instance separates `transit` and `telemetry_auth` schemas cleanly. |
| **Fail-fast orchestration** | `scripts/deploy.ts` validates `.env`, linting, types, builds, and `/health` readiness gates. |
| **Developer API portal** | Self-service API key management, proof-of-work challenges, and rate-limited `/api/v1/*` endpoints. |

---

## Tech Stack

| Layer | Technology | Version |
| --- | --- | --- |
| Backend services | Go | 1.26.0 (container builder 1.27.4) |
| Database driver | `pgx/v5` | 5.13.0 |
| Frontend framework | Next.js (App Router) | 16.5.1 |
| UI library | React | 19.3.1 |
| Language & styling | TypeScript / Tailwind CSS | 7.0.2 / 4.3.5 |
| Live corridor map | Leaflet | 1.9.4 |
| Data store | PostgreSQL (`alpine`) | 19.0 |
| Workspace runtime | Bun | 1.4.5 |
| Production web runner | Node.js (`alpine`) | 26.14.0 |
| Linting & testing | oxlint / Vitest / Playwright / MSW | 1.98.0 / 5.1.2 / 1.66.0 / 3.0.11 |

---

## Components

1. **Transit Service** (`backend/transit`) — Go microservice serving arrivals, corridor alerts, GPS ingestion, and `/v1/health`.
2. **Telemetry and Auth Service** (`backend/telemetry-auth`) — Go microservice handling opt-in telemetry batching, developer keys, and stateless JWT+OTP admin auth.
3. **Frontend Application** (`frontend`) — Next.js App Router web app, passenger views, developer portal, and same-origin BFF routes.
4. **Database and Compose** (`infra/postgres`, `compose.yaml`) — PostgreSQL initialization scripts and hardened multistage Docker Compose definitions.
5. **Workspace Scripts** (`scripts`) — Bun CLI scripts for environment validation, static checks, and orchestrated startup.

---

## Installation

### Prerequisites

- **Bun** 1.4.5 or newer for workspace scripts, frontend dependencies, and orchestration.
- **Go** 1.26.0 or newer for building and testing backend microservices.
- **Docker** with Docker Compose for PostgreSQL and multistage production containers.

### Environment Variables

Set these variables in `.env` based on `.env.example`.

| Variable | Default | Description |
| --- | --- | --- |
| `APP_ENV` | `development` | Runtime profile: `development` or `production`. |
| `CORS_ALLOWED_ORIGIN` | `http://localhost:3000` | Allowed origin for cross-origin browser requests. |
| `POSTGRES_DB` | `cuandollega` | PostgreSQL database name. |
| `POSTGRES_USER` | `cuandollega` | PostgreSQL connection user. |
| `POSTGRES_PASSWORD` | `dev-only-change-me` | PostgreSQL password; replace before production. |
| `POSTGRES_HOST_PORT` | `5433` | Host port mapped to PostgreSQL in development. |
| `DATABASE_URL` | `postgres://...` | Full PostgreSQL connection string used by both Go services. |
| `TRANSIT_PORT` | `8081` | HTTP listen port for `transit`. |
| `TRANSIT_SERVICE_URL` | `http://localhost:8081` | Internal URL used by the frontend BFF to reach `transit`. |
| `GPS_STALE_TTL_SECONDS` | `90` | Expiration window in seconds for live GPS positions. |
| `CARRIER_DATA_MODE` | `simulator` | Ingestion mode: `simulator`, `live`, or `schedule_only`. |
| `CARRIER_HTTP_TIMEOUT_MS` | `2500` | Timeout in milliseconds for outbound carrier HTTP requests. |
| `ETACER_PULL_URL`, `ETACER_API_KEY`, `ETACER_WEBHOOK_SECRET` | empty | Pull endpoint and credentials required for Etacer in `live` mode. |
| `FLUVIALES_PULL_URL`, `FLUVIALES_API_KEY`, `FLUVIALES_WEBHOOK_SECRET` | empty | Pull endpoint and credentials required for Fluviales in `live` mode. |
| `TELEMETRY_AUTH_PORT` | `8082` | HTTP listen port for `telemetry-auth`. |
| `TELEMETRY_AUTH_SERVICE_URL` | `http://localhost:8082` | Internal URL used by the frontend BFF to reach `telemetry-auth`. |
| `TELEMETRY_RETENTION_DAYS` | `90` | Retention period in days for aggregated telemetry events. |
| `TELEMETRY_BATCH_SIZE` | `100` | Maximum events flushed per PostgreSQL batch write. |
| `TELEMETRY_FLUSH_INTERVAL_MS` | `500` | Maximum flush wait interval in milliseconds. |
| `TELEMETRY_BUFFER_CAPACITY` | `2048` | Bounded in-memory channel capacity before `429` backpressure. |
| `JWT_SIGNING_KEY` | `dev-only-...` | Secret key of at least 32 bytes for signing admin JWTs. |
| `JWT_ISSUER` | `cuandollega-api` | Expected JWT issuer claim. |
| `JWT_AUDIENCE` | `cuandollega-admin` | Expected JWT audience claim. |
| `OTP_ENCRYPTION_KEY` | `dev-only-...` | Secret key of at least 32 bytes for AES encryption of OTP secrets. |
| `INTERNAL_SERVICE_TOKEN` | `dev-only-...` | Shared internal secret of at least 32 bytes between BFF and Go services. |
| `DEV_ADMIN_USER`, `DEV_ADMIN_PASSWORD`, `DEV_OTP_PIN` | `admin` / `dev-only-change-me` / `123456` | Development-only bootstrap admin credentials and 6-digit OTP PIN. |
| `TURNSTILE_SECRET_KEY` | `dev-only-...` | Server-side Cloudflare Turnstile secret key. |
| `FRONTEND_PORT` | `3000` | HTTP listen port for Next.js. |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public base URL of the web application. |
| `NEXT_PUBLIC_POLL_INTERVAL_MS` | `180000` | Background polling interval in milliseconds for public arrivals. |
| `NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS` | `300000` | Maximum client SWR cache age in milliseconds for public arrivals. |
| `NEXT_PUBLIC_TURNSTILE_SITE_ID` | empty | Public Cloudflare Turnstile site key for production forms. |

---

## Usage

### Running the Stack

1. Run `bun run dev` to start PostgreSQL in Docker and run `transit` on port `8081`, `telemetry-auth` on port `8082`, and `frontend` on port `3000`.
2. Open `http://localhost:3000` in your browser to inspect live arrivals, corridor map, and alerts.
3. Open `http://developers.localhost:3000` in your browser to generate API keys and test `/api/v1/arrivals`, `/api/v1/alerts`, and `/api/v1/corridor`.
4. Run `bun run down` when finished to stop and remove Docker containers and volumes.

> **Note:** When running locally with `APP_ENV=development`, database migrations automatically seed a test developer account so you can sign in and issue API keys immediately. This account is never created when `APP_ENV=production`.

| Portal | Email | Password | Profile |
| --- | --- | --- | --- |
| `http://developers.localhost:3000` | `dev@cuandollega.local` | `DevPassword!2026` | `APP_ENV=development` only |

### Verification Commands

| Check | Command | Scope |
| --- | --- | --- |
| Static suite | `bun run check` | `oxlint --deny-warnings`, `tsc --noEmit`, `go vet`, Compose config, and sync checks |
| Transit tests | `go test ./...` | Run inside `backend/transit`; add `-race` on Linux/macOS with CGO |
| Telemetry tests | `go test ./...` | Run inside `backend/telemetry-auth`; uses Testcontainers PostgreSQL |
| Frontend tests | `bun run test` | Run inside `frontend` with Vitest, Testing Library, and MSW |
| End-to-end suite | `bunx playwright test` | Run inside `frontend` for browser, contrast, and visual checks |

---

## Production Integration

### Push Telemetry via HMAC Webhook

> **Warning:** `CARRIER_DATA_MODE=simulator` is rejected in production. Set `CARRIER_DATA_MODE=live` for real carrier feeds or `schedule_only` for static timetables.

External fleet trackers or government transit gateways push signed GPS pings to `POST /v1/ingest/telemetry`, `POST /v1/ingest/telemetry/batch`, and service notices to `POST /v1/ingest/alerts`. Each request must include `X-Carrier-Key`, an RFC3339 `X-Timestamp` within five minutes of server time, and `X-Signature-256` computed as `sha256=` plus the lowercase hex HMAC-SHA256 of `<timestamp>.<raw_json_body>` using the carrier webhook secret.

```bash
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
BODY='{"vehicleId":"unit-402","carrier":"etacer","mode":"direct","direction":"santa_fe_to_parana","latitude":-31.6488,"longitude":-60.7082,"etaSeconds":420,"speedKmh":54.5,"platform":"12","observedAt":"'"$TS"'"}'
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$CARRIER_WEBHOOK_SECRET" -hex | awk '{print $NF}')

curl -X POST http://localhost:8081/v1/ingest/telemetry \
  -H "Content-Type: application/json" \
  -H "X-Carrier-Key: $CARRIER_API_KEY" \
  -H "X-Timestamp: $TS" \
  -H "X-Signature-256: sha256=$SIG" \
  -d "$BODY"
```

### Pull Telemetry from a Fleet API

When `CARRIER_DATA_MODE=live` is active and a carrier pull URL is configured, `transit` polls `GET <PULL_URL>?direction=<direction>` with header `X-API-Key` and expects a JSON array of vehicle ping objects under 256 KB with no unknown fields.

```json
[
  {
    "vehicleId": "unit-402",
    "mode": "direct",
    "direction": "santa_fe_to_parana",
    "latitude": -31.6488,
    "longitude": -60.7082,
    "etaSeconds": 420,
    "speedKmh": 54.5,
    "platform": "12",
    "observedAt": "2026-12-14T22:30:00Z"
  }
]
```

### Registering a New Fleet or Agency

1. Add the new carrier slug to `backend/transit/internal/domain/` so `ValidateCarrier` accepts it.
2. Wire its pull URL, API key, and webhook secret in `backend/transit/cmd/api/main.go`.
3. Declare the matching environment variables in `.env.example` and `scripts/env-validator.ts`.

### Consuming the Public API

External web apps, mobile clients, and municipal dashboards can consume `/api/v1/arrivals`, `/api/v1/alerts`, and `/api/v1/corridor` using a `cl_dev_` key issued at `/developers`.

```bash
curl -s "https://your-domain.example/api/v1/arrivals?origin=santa_fe&carrier=all&mode=all&limit=6" \
  -H "X-API-Key: cl_dev_your_api_key_here"
```

### Security and Turnstile

1. Set `APP_ENV=production` and update `CORS_ALLOWED_ORIGIN` and `NEXT_PUBLIC_APP_URL` to your HTTPS domain.
2. Generate unique 32+ byte secrets for `POSTGRES_PASSWORD`, `JWT_SIGNING_KEY`, `OTP_ENCRYPTION_KEY`, and `INTERNAL_SERVICE_TOKEN`.
3. Configure real Cloudflare Turnstile credentials in `TURNSTILE_SECRET_KEY` and `NEXT_PUBLIC_TURNSTILE_SITE_ID`.
4. Run `bun run prod` to build multistage images and wait until `/health` passes across all four containers.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `bun run prod` exits with `.env` errors | Replace `dev-only` keys, set `APP_ENV=production`, and switch `CARRIER_DATA_MODE` from `simulator`. |
| `go test -race ./...` fails on Windows | Enable CGO with a C compiler installed or run `go test ./...` locally. |
| Port `5433` or `3000` already in use | Stop the conflicting local process or update `POSTGRES_HOST_PORT` and `FRONTEND_PORT` in `.env`. |
| Docker Compose fails healthcheck startup | Run `bun run down`, verify Docker Desktop is running, and retry `bun run dev` or `bun run prod`. |

---

## Feedback

Open an issue or pull request against `develop` using Conventional Commits. Licensed under [Apache 2.0](LICENSE).
