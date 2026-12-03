# Production image for Cloud Run. Build: gcloud run deploy --source . (see scripts/deploy.sh)
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# VITE_* values are baked into the browser bundle at build time (read from .env.production if present).
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
# Read by the Marketing Brain (server/marketing.ts) to build the brand kit.
COPY --from=build /app/CHANGELOG.md ./CHANGELOG.md
COPY --from=build /app/docs/FEATURES.md ./docs/FEATURES.md
CMD ["node", "dist/server.cjs"]
