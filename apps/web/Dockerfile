# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --workspace=apps/web --include-workspace-root

FROM deps AS builder
COPY apps/web ./apps/web
ARG NEXT_PUBLIC_STELLAR_NETWORK=TESTNET
ARG NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID=
ARG NEXT_PUBLIC_VARIAL_SDK_URL=
ENV VPAY_NEXT_OUTPUT=standalone \
    NEXT_PUBLIC_STELLAR_NETWORK=${NEXT_PUBLIC_STELLAR_NETWORK} \
    NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID=${NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID} \
    NEXT_PUBLIC_VARIAL_SDK_URL=${NEXT_PUBLIC_VARIAL_SDK_URL}
RUN npm --workspace=apps/web run build

FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    VPAY_API_ORIGIN=http://api:4000

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 --ingroup nodejs vpay \
 && chown -R vpay:nodejs /app

COPY --from=builder --chown=vpay:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=vpay:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=vpay:nodejs /app/apps/web/public ./apps/web/public

USER vpay
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/web/server.js"]
