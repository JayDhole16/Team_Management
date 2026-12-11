# Leaders Key server image (Phase 11): the API, Socket.IO and the built web app on one port.
# Built on the server PC by deploy/install.ps1 and deploy/update.ps1 (deploy/docker-compose.prod.yml).
# The desktop agent is not part of it (installers are built separately, docs/DEPLOYMENT.md).

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# openssl: Prisma's schema engine (migrate deploy). ca-certificates: Web Push over https.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.18.1 --activate
WORKDIR /app

# Workspace manifests only, so the dependency layers are cached until a package.json changes.
FROM base AS manifests
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc tsconfig.base.json ./
COPY apps/server/package.json apps/server/prisma.config.ts apps/server/
COPY apps/server/prisma apps/server/prisma
COPY apps/web/package.json apps/web/
COPY apps/agent/package.json apps/agent/
COPY packages/shared/package.json packages/shared/
COPY packages/face/package.json packages/face/

# The web app: vite build (copies the face models first).
FROM manifests AS web-build
RUN pnpm install --frozen-lockfile --filter "web..."
COPY packages packages
COPY apps/web apps/web
COPY scripts/check-no-fake-face.mjs scripts/
RUN pnpm --filter web build

# The server runs from TypeScript through tsx: the shared package is TypeScript source with no build
# step, so tsx (and the Prisma CLI for migrate deploy) are needed at run time.
FROM manifests AS server-build
RUN pnpm install --frozen-lockfile --filter "server..."
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN cd apps/server && node_modules/.bin/prisma generate

FROM base AS runtime
ENV NODE_ENV=production \
    WEB_DIST_DIR=/app/apps/web/dist \
    DOWNLOADS_DIR=/app/downloads
COPY --from=server-build --chown=node:node /app /app
COPY --from=web-build --chown=node:node /app/apps/web/dist /app/apps/web/dist
COPY --chown=node:node scripts/setup-env.mjs /app/scripts/setup-env.mjs
COPY --chown=node:node deploy/docker/entrypoint.sh /app/entrypoint.sh
RUN mkdir -p /app/downloads && chown node:node /app/downloads
USER node
WORKDIR /app/apps/server
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/bin/sh", "/app/entrypoint.sh"]
