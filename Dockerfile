# Base image pinned by digest (multi-arch index of node:24-alpine, read 2026-12-04);
# the digest is updated through the dependency check.
ARG NODE_IMAGE=node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c

# ---------------------------------------------------------------------------
# Stage 1: builder — full install, build every workspace, then deploy the
# server's production dependencies into a folder of their own
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS builder

# Corepack reads `packageManager` from package.json, so the pnpm version is
# typed in one place only.
RUN corepack enable

WORKDIR /app

# Manifests first so the install layer caches independently of the sources.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json ./server/
COPY client/package.json ./client/
# The shared workspace is copied whole: its `prepare` hook builds it during
# install, so its sources have to be present already.
COPY packages/ ./packages/

RUN pnpm install --frozen-lockfile

COPY server/ ./server/
COPY client/ ./client/

RUN pnpm --filter @cocktail/shared build
RUN pnpm --filter cocktail-client build
RUN pnpm --filter cocktail-server build

# The server's production dependencies only (better-sqlite3 with its prebuilt
# binaries, @cocktail/shared with its built dist), without the dev tools or the other
# workspaces' dependencies.
RUN pnpm --filter cocktail-server deploy --prod /deploy

# better-sqlite3 ships a prebuilt binary per platform; the runner is Alpine (musl), so
# drop the glibc, macOS and Windows ones. Both musl architectures stay.
RUN find /deploy/node_modules/better-sqlite3/prebuilds -name '*.node' ! -name 'linuxmusl-*' -delete

# ---------------------------------------------------------------------------
# Stage 2: runner — production dependencies only, no dev tools
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runner

WORKDIR /app

ENV NODE_ENV=production
# The app writes its SQLite database here; the volume below is mounted at the
# same path so data survives container replacement even without an explicit
# DATA_DIR being passed in.
ENV DATA_DIR=/data

COPY --from=builder /deploy/node_modules ./server/node_modules
COPY --from=builder /app/server/package.json ./server/
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

# The runtime starts `node` directly and never needs a package manager. The npm that ships in the
# base image carries its own copies of undici and brace-expansion, which Trivy flags (6 HIGH, none
# of them in the app); removing it removes the findings instead of accepting them.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /usr/local/bin/yarn /usr/local/bin/yarnpkg

# The database directory must be writable by the unprivileged runtime user.
# The code under /app stays root-owned on purpose: the runtime user can read it but not change it.
RUN mkdir -p /data && chown node:node /data

USER node

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/dist/index.js"]
