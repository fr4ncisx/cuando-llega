# CuandoLlega

[English](README.md) | [Español](README.es.md)

Plataforma full-stack de arribos y telemetría construida con dos microservicios en Go, PostgreSQL y un frontend en Next.js orquestados con Bun y Docker Compose.

## Arquitectura

- **`backend/transit`**: Microservicio en Go para snapshots de arribos, ingesta de operadores y endpoints de salud.
- **`backend/telemetry-auth`**: Microservicio en Go para procesamiento por lotes de telemetría opt-in y autenticación administrativa sin estado.
- **`frontend`**: Aplicación Next.js App Router con rutas BFF de mismo origen.
- **`infra` / `compose.yaml`**: Base de datos PostgreSQL con esquemas aislados y orquestación multietapa en contenedores.
- **`scripts`**: Scripts de orquestación en Bun para validación de entorno, chequeos estáticos y arranque en desarrollo/producción.

## Requisitos previos

- [Bun](https://bun.sh/)
- [Go](https://go.dev/)
- [Docker](https://www.docker.com/) con Docker Compose

## Inicio rápido

1. Copiar la plantilla de entorno y configurar los valores locales:

```bash
cp .env.example .env
```

2. Instalar dependencias del workspace:

```bash
bun install
```

3. Ejecutar validaciones estáticas, linter, chequeo de tipos y configuración de Compose:

```bash
bun run check
```

4. Levantar el stack:

- **Desarrollo** (PostgreSQL en Docker, servicios nativos con recarga en caliente):

```bash
bun run dev
```

- **Producción** (stack completo en Docker Compose multietapa con healthchecks):

```bash
bun run prod
```

- **Detener contenedores**:

```bash
bun run down
```

## Comandos de verificación

- Chequeos raíz (`oxlint`, `tsc`, `go vet`, configuración Compose, sincronía de versiones y entorno): `bun run check`
- Tests de backend (en `backend/transit` y `backend/telemetry-auth`): `go test -race ./...`
- Tests de frontend (en `frontend`): `bun run test`

## Flujo de trabajo Git

- Todo el desarrollo activo se integra en la rama `develop`.
- Cada funcionalidad o corrección se desarrolla en una rama dedicada siguiendo Git Flow (`feat/*`, `fix/*`).
- Todos los commits siguen estrictamente [Conventional Commits](https://www.conventionalcommits.org/).
