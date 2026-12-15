<div align="center">

# CuandoLlega

**Plataforma de arribos en tiempo real, avisos de corredor y telemetría**

Plataforma full-stack que combina dos microservicios en Go, PostgreSQL y un frontend en Next.js App Router orquestados con Bun y Docker Compose.

[![Go](https://img.shields.io/badge/Go-1.26+-00ADD8?style=flat-square&logo=go&logoColor=white)](https://go.dev/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-19-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Bun](https://img.shields.io/badge/Bun-runtime-FBF0DF?style=flat-square&logo=bun&logoColor=black)](https://bun.sh/)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue?style=flat-square)](LICENSE)

[**English**](README.md) · [**Inicio rápido**](#inicio-rápido) · [**Uso**](#uso) · [**Integración en producción**](#integración-en-producción) · [**Solución de problemas**](#solución-de-problemas)

</div>

---

## Inicio rápido

Cuatro pasos: copiar la plantilla de entorno, instalar dependencias, verificar chequeos estáticos y levantar el stack de desarrollo.

**1. Copiar la plantilla de entorno**

```bash
# macOS / Linux
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

**2. Instalar dependencias**

```bash
bun install
```

**3. Verificar chequeos y esquemas**

```bash
bun run check
```

**4. Levantar el stack**

<details open>
<summary><b>Modo desarrollo</b> — PostgreSQL en Docker con recarga en caliente nativa</summary>

```bash
bun run dev
```

</details>

<details>
<summary><b>Modo producción</b> — stack completo multietapa en Docker Compose</summary>

```bash
bun run prod
```

</details>

> **Nota:** Tanto `bun run dev` como `bun run prod` fallan de forma temprana si falta alguna variable declarada en `.env.example` o si es inválida para el perfil elegido.

---

## Tabla de contenidos

- [Inicio rápido](#inicio-rápido)
- [Características](#características)
- [Componentes](#componentes)
- [Instalación](#instalación)
  - [Requisitos previos](#requisitos-previos)
  - [Variables de entorno](#variables-de-entorno)
- [Uso](#uso)
  - [Ejecución del stack](#ejecución-del-stack)
  - [Comandos de verificación](#comandos-de-verificación)
- [Integración en producción](#integración-en-producción)
  - [Envío de telemetría por Webhook HMAC](#envío-de-telemetría-por-webhook-hmac)
  - [Consulta Pull a una API de flota](#consulta-pull-a-una-api-de-flota)
  - [Alta de una nueva empresa o ente estatal](#alta-de-una-nueva-empresa-o-ente-estatal)
  - [Consumo de la API pública](#consumo-de-la-api-pública)
  - [Seguridad y Turnstile](#seguridad-y-turnstile)
- [Solución de problemas](#solución-de-problemas)
- [Contribuciones](#contribuciones)

---

## Características

| | |
|---|---|
| **Snapshots sin bloqueos** | `transit` responde arribos desde snapshots atómicos en memoria con coalescencia `singleflight`. |
| **Telemetría opt-in por lotes** | `telemetry-auth` agrupa eventos en un canal acotado y persiste lotes mediante `pgxpool`. |
| **Proxy BFF de mismo origen** | Las rutas de Next.js App Router proxian el backend sin exponer URLs internas ni tokens. |
| **Esquemas aislados** | Una instancia de PostgreSQL separa los esquemas `transit` y `telemetry_auth`. |
| **Orquestación fail-fast** | `scripts/deploy.ts` valida `.env`, linter, tipos, compilación y salud `/health` antes de iniciar. |
| **Portal API para desarrolladores** | Gestión de API keys, desafíos proof-of-work y endpoints `/api/v1/*` con cuota de uso. |

---

## Componentes

1. **Servicio Transit** (`backend/transit`) — Microservicio Go para arribos, avisos del corredor, ingesta GPS y `/v1/health`.
2. **Servicio Telemetry y Auth** (`backend/telemetry-auth`) — Microservicio Go para telemetría opt-in, API keys y autenticación administrativa JWT+OTP.
3. **Aplicación Frontend** (`frontend`) — App Next.js App Router para pasajeros, portal de desarrolladores y rutas BFF.
4. **Base de datos y Compose** (`infra/postgres`, `compose.yaml`) — Scripts iniciales de PostgreSQL y contenedores Docker multietapa endurecidos.
5. **Scripts del workspace** (`scripts`) — Scripts en Bun para validación de entorno, chequeos estáticos y arranque orquestado.

---

## Instalación

### Requisitos previos

- **Bun** 1.3 o superior para scripts del workspace, dependencias y orquestación.
- **Go** 1.26 o superior para compilar y testear los microservicios backend.
- **Docker** con Docker Compose para PostgreSQL y contenedores multietapa de producción.

### Variables de entorno

Configurá estas variables en `.env` tomando como base `.env.example`.

| Variable | Valor por defecto | Descripción |
|---|---|---|
| `APP_ENV` | `development` | Perfil de ejecución: `development` o `production`. |
| `CORS_ALLOWED_ORIGIN` | `http://localhost:3000` | Origen permitido para solicitudes de navegador. |
| `POSTGRES_DB` | `cuandollega` | Nombre de la base de datos PostgreSQL. |
| `POSTGRES_USER` | `cuandollega` | Usuario de conexión a PostgreSQL. |
| `POSTGRES_PASSWORD` | `dev-only-change-me` | Contraseña de PostgreSQL; reemplazar antes de producción. |
| `POSTGRES_HOST_PORT` | `5433` | Puerto del host mapeado a PostgreSQL. |
| `DATABASE_URL` | `postgres://...` | Cadena de conexión completa usada por ambos servicios Go. |
| `TRANSIT_PORT` | `8081` | Puerto HTTP de escucha para `transit`. |
| `TRANSIT_SERVICE_URL` | `http://localhost:8081` | URL interna usada por el BFF para consultar `transit`. |
| `GPS_STALE_TTL_SECONDS` | `90` | Ventana de expiración en segundos para posiciones GPS activas. |
| `CARRIER_DATA_MODE` | `simulator` | Modo de ingesta: `simulator`, `live` o `schedule_only`. |
| `CARRIER_HTTP_TIMEOUT_MS` | `2500` | Timeout en milisegundos para consultas HTTP salientes a operadores. |
| `TELEMETRY_AUTH_PORT` | `8082` | Puerto HTTP de escucha para `telemetry-auth`. |
| `TELEMETRY_AUTH_SERVICE_URL` | `http://localhost:8082` | URL interna usada por el BFF para consultar `telemetry-auth`. |
| `JWT_SIGNING_KEY` | `dev-only-...` | Clave secreta de al menos 32 bytes para firmar JWT administrativos. |
| `OTP_ENCRYPTION_KEY` | `dev-only-...` | Clave secreta de al menos 32 bytes para cifrado AES de secretos OTP. |
| `TURNSTILE_SECRET_KEY` | `dev-only-...` | Clave secreta de Cloudflare Turnstile del lado servidor. |
| `FRONTEND_PORT` | `3000` | Puerto HTTP de escucha para Next.js. |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | URL pública base de la aplicación web. |
| `NEXT_PUBLIC_TURNSTILE_SITE_ID` | vacío | Site key pública de Cloudflare Turnstile para formularios en producción. |

---

## Uso

### Ejecución del stack

1. Ejecutá `bun run dev` para iniciar PostgreSQL en Docker junto con `transit` en el puerto `8081`, `telemetry-auth` en `8082` y `frontend` en `3000`.
2. Abrí `http://localhost:3000` en tu navegador para consultar arribos, mapa del corredor y avisos.
3. Abrí `http://developers.localhost:3000` en tu navegador para generar API keys y probar `/api/v1/arrivals`, `/api/v1/alerts` y `/api/v1/corridor`.
4. Ejecutá `bun run down` al finalizar para detener y eliminar contenedores y volúmenes Docker.

> [!NOTE]
> **Cuenta de prueba para desarrolladores (exclusiva de `APP_ENV=development`)**
> Al iniciar localmente con `APP_ENV=development`, las migraciones crean automáticamente una cuenta de prueba para iniciar sesión y generar API keys sin pasos extra. Esta cuenta **nunca** se crea cuando `APP_ENV=production`.
>
> | Portal | Email | Contraseña | Perfil |
> |---|---|---|---|
> | `http://developers.localhost:3000` | `dev@cuandollega.local` | `DevPassword!2026` | Solo `APP_ENV=development` |

### Comandos de verificación

| Verificación | Comando | Alcance |
|---|---|---|
| Suite estática | `bun run check` | `oxlint --deny-warnings`, `tsc --noEmit`, `go vet`, Compose y sincronía |
| Tests transit | `go test ./...` | En `backend/transit`; sumar `-race` en Linux/macOS con CGO |
| Tests telemetry | `go test ./...` | En `backend/telemetry-auth`; usa PostgreSQL real vía Testcontainers |
| Tests frontend | `bun run test` | En `frontend` con Vitest, Testing Library y MSW |
| Suite end-to-end | `bunx playwright test` | En `frontend` para navegador, contraste y regresión visual |

---

## Integración en producción

### Envío de telemetría por Webhook HMAC

> **Advertencia:** `CARRIER_DATA_MODE=simulator` está bloqueado en producción. Configurá `CARRIER_DATA_MODE=live` para feeds reales o `schedule_only` para horarios estáticos.

Sistemas de rastreo de flotas u organismos gubernamentales envían pings GPS firmados a `POST /v1/ingest/telemetry`, `POST /v1/ingest/telemetry/batch` y avisos de servicio a `POST /v1/ingest/alerts`. Cada solicitud debe incluir `X-Carrier-Key`, `X-Timestamp` en formato RFC3339 dentro de cinco minutos de tolerancia y `X-Signature-256` calculado como `sha256=` más el HMAC-SHA256 hexadecimal en minúsculas de `<timestamp>.<raw_json_body>` usando el secreto webhook del operador.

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

### Consulta Pull a una API de flota

Con `CARRIER_DATA_MODE=live` activo y una URL pull configurada, `transit` consulta `GET <PULL_URL>?direction=<direction>` enviando el header `X-API-Key` y espera un arreglo JSON de objetos de vehículo menor a 256 KB sin campos desconocidos.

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

### Alta de una nueva empresa o ente estatal

1. Registrá el slug del nuevo operador en `backend/transit/internal/domain/` para que `ValidateCarrier` lo acepte.
2. Conectá su URL pull, API key y secreto webhook en `backend/transit/cmd/api/main.go`.
3. Declarás las nuevas variables de entorno en `.env.example` y `scripts/env-validator.ts`.

### Consumo de la API pública

Aplicaciones externas, clientes móviles y tableros municipales pueden consultar `/api/v1/arrivals`, `/api/v1/alerts` y `/api/v1/corridor` usando una API key `cl_dev_` generada en `/developers`.

```bash
curl -s "https://tu-dominio.example/api/v1/arrivals?origin=santa_fe&carrier=all&mode=all&limit=6" \
  -H "X-API-Key: cl_dev_tu_api_key_aqui"
```

### Seguridad y Turnstile

1. Configurá `APP_ENV=production` y actualizá `CORS_ALLOWED_ORIGIN` y `NEXT_PUBLIC_APP_URL` a tu dominio HTTPS.
2. Generá secretos únicos de 32+ bytes para `POSTGRES_PASSWORD`, `JWT_SIGNING_KEY` y `OTP_ENCRYPTION_KEY`.
3. Cargá credenciales reales de Cloudflare Turnstile en `TURNSTILE_SECRET_KEY` y `NEXT_PUBLIC_TURNSTILE_SITE_ID`.
4. Ejecutá `bun run prod` para construir las imágenes multietapa y esperar `/health` en los cuatro contenedores.

---

## Solución de problemas

| Problema | Solución |
|---|---|
| `bun run prod` falla por validación de `.env` | Reemplazá las claves `dev-only`, definí `APP_ENV=production` y quitá `CARRIER_DATA_MODE=simulator`. |
| `go test -race ./...` falla en Windows | Habilitá CGO con un compilador C instalado o ejecutá `go test ./...` localmente. |
| El puerto `5433` o `3000` está ocupado | Detené el proceso en conflicto o cambiá `POSTGRES_HOST_PORT` y `FRONTEND_PORT` en `.env`. |
| Docker Compose falla al esperar salud | Ejecutá `bun run down`, verificá que Docker Desktop esté activo y reintentá `bun run dev` o `bun run prod`. |

---

## Contribuciones

Abrí un issue o pull request hacia `develop` usando Conventional Commits.

---

<div align="center">

**Dejá una estrella en el repositorio si esta arquitectura te resulta útil.**

</div>
