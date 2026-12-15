# CuandoLlega

[English](README.md) | [Español](README.es.md)

Full-stack transit arrivals and telemetry platform built with two Go microservices, PostgreSQL, and a Next.js frontend orchestrated with Bun and Docker Compose.

## Architecture

- **`backend/transit`**: Go microservice for arrivals snapshots, carrier ingestion, and health endpoints.
- **`backend/telemetry-auth`**: Go microservice for opt-in telemetry batching and stateless admin authentication.
- **`frontend`**: Next.js App Router application with same-origin BFF routes.
- **`infra` / `compose.yaml`**: PostgreSQL database with isolated schemas and multistage container orchestration.
- **`scripts`**: Bun orchestration scripts for environment validation, static checks, and development/production startup.

## Prerequisites

- [Bun](https://bun.sh/)
- [Go](https://go.dev/)
- [Docker](https://www.docker.com/) with Docker Compose

## Quick Start

1. Copy the environment template and configure local values:

```bash
cp .env.example .env
```

2. Install workspace dependencies:

```bash
bun install
```

3. Run static checks, linting, type-checking, and Compose validation:

```bash
bun run check
```

4. Start the stack:

- **Development** (PostgreSQL in Docker, services running natively with hot reload):

```bash
bun run dev
```

- **Production** (full multistage Docker Compose stack with healthchecks):

```bash
bun run prod
```

- **Stop containers**:

```bash
bun run down
```

## Verification Commands

- Root checks (`oxlint`, `tsc`, `go vet`, Compose config, version & env sync): `bun run check`
- Backend unit & integration tests (in `backend/transit` and `backend/telemetry-auth`): `go test -race ./...`
- Frontend tests (in `frontend`): `bun run test`

## Git Workflow

- Active development targets `develop`.
- All features and fixes are developed on dedicated Git Flow branches (`feat/*`, `fix/*`) and merged into `develop`.
- Commits follow strict [Conventional Commits](https://www.conventionalcommits.org/).
