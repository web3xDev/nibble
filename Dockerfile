# Runs the website and the live testnet demo as one service.
FROM node:22-slim AS build
WORKDIR /nibble
COPY . .
RUN npm ci --no-audit --no-fund && npm run build -w @nibble/web
# The website is built, so only the packages that the demo runs on are kept.
RUN npm ci --omit=dev --no-audit --no-fund -w examples -w packages/core -w packages/agent -w packages/merchant -w services/prices

FROM node:22-slim
WORKDIR /nibble
ENV NODE_ENV=production HOST=0.0.0.0 NIBBLE_LIVE_DIR=/data
COPY --from=build /nibble .
# Mount a disk at /data. It keeps the demo's accounts, vault and payments between restarts.
CMD ["node", "--disable-warning=ExperimentalWarning", "examples/live.ts"]
