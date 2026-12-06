# Stage 1: Build
FROM node:24-bookworm-slim AS builder

WORKDIR /app

# Workspace manifests
COPY package.json package-lock.json ./
COPY apps/execution-engine/package.json apps/execution-engine/
COPY apps/dashboard-api/package.json apps/dashboard-api/
COPY apps/dashboard-web/package.json apps/dashboard-web/
COPY packages/database/package.json packages/database/
COPY apps/execution-worker/package.json apps/execution-worker/

# Install dependencies
RUN npm ci

# Copy source code
COPY apps/dashboard-api/ apps/dashboard-api/
COPY apps/dashboard-web/ apps/dashboard-web/
COPY packages/database/ packages/database/

# Build dashboard components
RUN npm run build:database
RUN npm run build --workspace=@testorchestra/dashboard-api
RUN npm run build --workspace=@testorchestra/dashboard-web


# Stage 2: Runtime
FROM node:24-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Workspace manifests
COPY package.json package-lock.json ./
COPY apps/execution-engine/package.json apps/execution-engine/
COPY apps/dashboard-api/package.json apps/dashboard-api/
COPY apps/dashboard-web/package.json apps/dashboard-web/
COPY packages/database/package.json packages/database/
COPY apps/execution-worker/package.json apps/execution-worker/

# Install production dependencies
RUN npm ci --omit=dev \
    --workspace=@testorchestra/dashboard-api \
    --workspace=@testorchestra/database

# Copy compiled artifacts
COPY --from=builder /app/packages/database/dist packages/database/dist
COPY --from=builder /app/apps/dashboard-api/dist apps/dashboard-api/dist
COPY --from=builder /app/apps/dashboard-web/dist apps/dashboard-web/dist

USER node

EXPOSE 3000

CMD ["node", "apps/dashboard-api/dist/server.js"]
