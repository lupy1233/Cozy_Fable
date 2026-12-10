# Frontend Next.js 14 (output standalone). Build context = RADACINA monorepo-ului.
# docker build -f apps/frontend/Dockerfile .

FROM node:20-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@9.12.3 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/frontend/package.json apps/frontend/
COPY packages/shared/package.json packages/shared/
COPY packages/pricing/package.json packages/pricing/
RUN pnpm install --frozen-lockfile --filter frontend... --filter @marketplace/shared... --filter @marketplace/pricing...

COPY packages/shared packages/shared
COPY packages/pricing packages/pricing
COPY apps/frontend apps/frontend

# NEXT_PUBLIC_* se "coc" in bundle la build; BACKEND_INTERNAL_URL intra in rewrites.
ARG NEXT_PUBLIC_API_URL=/api/v1
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
# Adresa de suport publica (security.txt, contact la cont blocat); gol = nepublicata
ARG NEXT_PUBLIC_SUPPORT_EMAIL=
# 2026-11-30: casuta pentru vulnerabilitati din security.txt; gol = NEXT_PUBLIC_SUPPORT_EMAIL
ARG NEXT_PUBLIC_SECURITY_EMAIL=
ARG NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=
ARG BACKEND_INTERNAL_URL=
# E-admin-platform-8: tracker de erori + statistici fara cookie-uri; goale = dezactivate
ARG NEXT_PUBLIC_SENTRY_DSN=
ARG NEXT_PUBLIC_ANALYTICS_PROVIDER=
ARG NEXT_PUBLIC_ANALYTICS_HOST=
ARG NEXT_PUBLIC_ANALYTICS_SITE_ID=
ARG RELEASE_SHA=
# E-admin-platform-56: originile storage-ului + hosturi de imagini in plus pentru CSP; goale = largi
ARG NEXT_PUBLIC_STORAGE_ORIGIN=
ARG NEXT_PUBLIC_CSP_IMG_ORIGINS=
# 2026-12-04: statistici si publicitate, doar cu acordul vizitatorului; goale = dezactivate, fara banner
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID=
ARG NEXT_PUBLIC_GOOGLE_ADS_ID=
ARG NEXT_PUBLIC_META_PIXEL_ID=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_SUPPORT_EMAIL=$NEXT_PUBLIC_SUPPORT_EMAIL \
    NEXT_PUBLIC_SECURITY_EMAIL=$NEXT_PUBLIC_SECURITY_EMAIL \
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=$NEXT_PUBLIC_GOOGLE_MAPS_API_KEY \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_PUBLIC_ANALYTICS_PROVIDER=$NEXT_PUBLIC_ANALYTICS_PROVIDER \
    NEXT_PUBLIC_ANALYTICS_HOST=$NEXT_PUBLIC_ANALYTICS_HOST \
    NEXT_PUBLIC_ANALYTICS_SITE_ID=$NEXT_PUBLIC_ANALYTICS_SITE_ID \
    NEXT_PUBLIC_RELEASE_SHA=$RELEASE_SHA \
    NEXT_PUBLIC_STORAGE_ORIGIN=$NEXT_PUBLIC_STORAGE_ORIGIN \
    NEXT_PUBLIC_CSP_IMG_ORIGINS=$NEXT_PUBLIC_CSP_IMG_ORIGINS \
    NEXT_PUBLIC_GA_MEASUREMENT_ID=$NEXT_PUBLIC_GA_MEASUREMENT_ID \
    NEXT_PUBLIC_GOOGLE_ADS_ID=$NEXT_PUBLIC_GOOGLE_ADS_ID \
    NEXT_PUBLIC_META_PIXEL_ID=$NEXT_PUBLIC_META_PIXEL_ID \
    BACKEND_INTERNAL_URL=$BACKEND_INTERNAL_URL

# public/ e optional in Next; il garantam ca sa existe pentru COPY-ul din stagiul final
RUN mkdir -p apps/frontend/public \
  && pnpm -F @marketplace/shared build \
  && pnpm -F @marketplace/pricing build \
  && pnpm -F frontend build

FROM node:20-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
# structura standalone pastreaza layoutul monorepo: server.js e sub apps/frontend/
COPY --from=build /app/apps/frontend/.next/standalone ./
COPY --from=build /app/apps/frontend/.next/static ./apps/frontend/.next/static
COPY --from=build /app/apps/frontend/public ./apps/frontend/public
EXPOSE 3000
CMD ["node", "apps/frontend/server.js"]
