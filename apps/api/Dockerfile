# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --workspace=apps/api --include-workspace-root

FROM deps AS builder
COPY apps/api ./apps/api
ENV VPAY_NEXT_OUTPUT=standalone
RUN npm --workspace=apps/api run build

FROM base AS runner
ENV NODE_ENV=production \
    PORT=4000 \
    HOSTNAME=0.0.0.0 \
    VPAY_DB=/data/vpay.sqlite \
    VPAY_WORKER_HEARTBEAT_FILE=/tmp/vpay-worker-heartbeat.json

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 --ingroup nodejs vpay \
 && mkdir -p /data /app/apps/api/data \
 && chown -R vpay:nodejs /data /app

COPY --from=builder --chown=vpay:nodejs /app/apps/api/.next/standalone ./
COPY --from=builder --chown=vpay:nodejs /app/apps/api/.next/static ./apps/api/.next/static
COPY --from=builder --chown=vpay:nodejs /app/apps/api/worker.mjs ./apps/api/worker.mjs
COPY --from=builder --chown=vpay:nodejs /app/apps/api/simulate-carrier.mjs ./apps/api/simulate-carrier.mjs
COPY --from=builder --chown=vpay:nodejs /app/apps/api/scripts ./apps/api/scripts
COPY --from=builder --chown=vpay:nodejs /app/apps/api/lib ./apps/api/lib
COPY --from=deps --chown=vpay:nodejs /app/node_modules/@next/env ./node_modules/@next/env

USER vpay
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Override command with ["node", "apps/api/worker.mjs"] to run the background reconciliation worker.
CMD ["node", "apps/api/server.js"]
