# Changelog / Registro de cambios

## V20261231

- **EN:** Switch dark mode to an OLED black and gold palette, apply UI/UX and WCAG 2.2 AA accessibility remediations across passenger, developer, and admin views (including inline two-step confirmations and keyboard navigation), harden frontend forwarded host/protocol validation, `x-cl-surface` handling, and BFF CSRF origin checks, and rewrite `README.md` / `README.es.md` in pure Markdown with an OLED asymmetric bento grid E2E showcase (`assets/readme-bento.webp`).
- **ES:** Transición del modo oscuro a paleta OLED negro/dorado, remediaciones de UI/UX y accesibilidad WCAG 2.2 AA en vistas de pasajero, desarrolladores y administración (incluyendo confirmaciones inline en dos pasos y navegación por teclado), endurecimiento en frontend de validación de `x-forwarded-host`/`x-forwarded-proto`, sanitización de `x-cl-surface` y chequeo CSRF same-origin en el BFF, y reescritura de `README.md` / `README.es.md` en Markdown puro con captura bento grid asimétrica E2E en modo oscuro OLED (`assets/readme-bento.webp`).

## V20261215

- **EN:** Redesign brand icon/favicon, adopt WCAG 2.2 AA Indigo/Cyan palette, separate `Más` into `General` and `Privacidad`, streamline the developer portal with single-sidebar docs navigation, align corridor routes and alerts to the real interurban crossing, unify `4xx`/`5xx` error views, harden BFF/container security, refactor backend/frontend modules, stabilize Vitest/Playwright QA suites (including desktop and full-stack smoke specs, `hybrid_feed` coalescing/backoff, and CI integration/E2E jobs), update dependencies, and add GitHub Actions PR CI with SHA-pinned actions and Dependabot.
- **ES:** Rediseño de ícono/favicon de marca, paleta Índigo/Cian WCAG 2.2 AA, separación de `Más` en `General` y `Privacidad`, portal de desarrolladores con navegación lateral única sin saltos de scroll, trazas y alertas alineadas al cruce real, vistas unificadas `4xx`/`5xx`, endurecimiento de seguridad en BFF/contenedores, refactorización modular, estabilización QA en Vitest/Playwright (incluyendo specs desktop y full-stack smoke, coalescencia/backoff en `hybrid_feed` y jobs de integración/E2E en CI), actualización de dependencias y workflow de CI en GitHub Actions con acciones pineadas por SHA y Dependabot.

## V20261214

- **EN:** Initialize full-stack workspace (`backend/transit`, `backend/telemetry-auth`, `frontend`, `infra`, `scripts`, `compose.yaml`, `compose.dev.yaml`), bilingual documentation (`README.md`, `README.es.md`), strict `.gitignore` rules, and Git Flow on `develop`.
- **ES:** Inicialización del workspace full-stack (`backend/transit`, `backend/telemetry-auth`, `frontend`, `infra`, `scripts`, `compose.yaml`, `compose.dev.yaml`), documentación bilingüe (`README.md`, `README.es.md`), reglas estrictas en `.gitignore` y Git Flow sobre `develop`.

## V20261208

- **EN:** Add PostgreSQL-aligned `.env.example` template and initial `VERSION` baseline (`V20261208`).
- **ES:** Incorporación de plantilla `.env.example` alineada a PostgreSQL y línea base inicial `VERSION` (`V20261208`).
