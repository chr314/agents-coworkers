# The same Bun as packageManager in package.json (a test checks), pinned to the exact image;
# Dependabot updates the digests.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
WORKDIR /app

COPY package.json bun.lock ./
COPY packages/protocol/package.json packages/protocol/
COPY packages/engine/package.json packages/engine/
COPY packages/core/package.json packages/core/
COPY packages/cli/package.json packages/cli/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
# The pages under /docs are made from these.
COPY docs docs
RUN bun run build \
 && bun build apps/server/src/index.ts --target bun --outfile out/server.js \
 && bun build apps/server/src/cli.ts --target bun --outfile out/cli.js

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
WORKDIR /app
# The bundles cannot find these next to their sources, so they are named here.
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    WEB_DIST=/app/web \
    PACKS_DIR=/app/packs \
    MIGRATIONS_DIR=/app/drizzle

COPY --from=build /app/out/server.js /app/out/cli.js ./
COPY --from=build /app/apps/web/dist ./web
COPY --from=build /app/apps/server/drizzle ./drizzle
COPY packs ./packs

# The database, uploaded pictures and an office's own packs live here: mount a volume on /data.
RUN mkdir -p /data && chown bun:bun /data
USER bun
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bun", "server.js"]
