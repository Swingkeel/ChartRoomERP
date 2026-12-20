# ==============================================================================
# ChartroomERP — Production Multi-Stage Dockerfile
# Target: Ubuntu Server 24.04 LTS (Docker Engine + Compose)
# Uses bun.lock (Bun 1.4.5, lockfileVersion 2) for reproducible installs and
# Node.js 22 Alpine for building and running the production server.
# ==============================================================================

FROM oven/bun:1.4.5-alpine AS deps
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM oven/bun:1.4.5-alpine AS prod-deps
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM node:22-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

RUN addgroup -S chartroom && adduser -S chartroom -G chartroom

COPY --from=builder /app/package.json /app/bun.lock ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/db ./db

RUN mkdir -p /var/lib/chartroom/documents /var/lib/chartroom/data && \
    chown -R chartroom:chartroom /app /var/lib/chartroom

USER chartroom

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/server.mjs"]
