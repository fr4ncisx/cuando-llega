FROM oven/bun:1.4.5-alpine AS deps

WORKDIR /app
COPY package.json ./
RUN bun install

FROM oven/bun:1.4.5-alpine AS builder

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_POLL_INTERVAL_MS
ARG NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS
ARG NEXT_PUBLIC_TURNSTILE_SITE_ID
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
ENV NEXT_PUBLIC_POLL_INTERVAL_MS=${NEXT_PUBLIC_POLL_INTERVAL_MS}
ENV NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS=${NEXT_PUBLIC_ARRIVALS_CACHE_MAX_AGE_MS}
ENV NEXT_PUBLIC_TURNSTILE_SITE_ID=${NEXT_PUBLIC_TURNSTILE_SITE_ID}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN bun run build

FROM node:26.14.0-alpine3.25 AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
