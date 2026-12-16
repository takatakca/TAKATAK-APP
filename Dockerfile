# syntax=docker/dockerfile:1
# Image de production TAKATAK-APP (Next.js standalone, Node 22).
# Au démarrage : migrations PostgreSQL (verrou consultatif, idempotentes), puis le serveur.
# Aucun secret dans l'image : toutes les valeurs viennent des variables du serveur (Coolify).

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Coolify : « Include Source Commit in Build » fournit SOURCE_COMMIT (identifiant de version public).
ARG SOURCE_COMMIT=unknown
ENV SOURCE_COMMIT=${SOURCE_COMMIT}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS run
WORKDIR /app
ARG SOURCE_COMMIT=unknown
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    SOURCE_COMMIT=${SOURCE_COMMIT}
RUN groupadd --system --gid 1001 takatak && useradd --system --uid 1001 --gid takatak --no-create-home takatak
COPY --from=build --chown=takatak:takatak /app/.next/standalone ./
COPY --from=build --chown=takatak:takatak /app/.next/static ./.next/static
COPY --chown=takatak:takatak db ./db
COPY --chown=takatak:takatak scripts/migrate.mjs ./scripts/migrate.mjs
USER takatak
EXPOSE 3000
# Vivacité seulement (le processus répond). La préparation complète est GET /api/health (503 tant qu'il manque une pièce).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node server.js"]
