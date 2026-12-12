FROM node:24-bookworm-slim

WORKDIR /app

ENV CI=true
ENV WORKER_HOST=0.0.0.0
ENV WORKER_PORT=3001
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

COPY package.json package-lock.json ./

COPY apps/execution-engine/package.json apps/execution-engine/
COPY apps/execution-worker/package.json apps/execution-worker/
COPY apps/dashboard-api/package.json apps/dashboard-api/
COPY apps/dashboard-web/package.json apps/dashboard-web/
COPY packages/database/package.json packages/database/

RUN npm ci \
    --workspace=@testorchestra/execution-engine \
    --workspace=@testorchestra/execution-worker \
    --workspace=@testorchestra/database \
    --include-workspace-root

RUN npx playwright install --with-deps chromium

COPY apps/execution-engine/ apps/execution-engine/
COPY apps/execution-worker/ apps/execution-worker/
COPY packages/database/ packages/database/
COPY scenarios/ scenarios/
COPY resources/ resources/

RUN npm run build:database
RUN npm run build --workspace=@testorchestra/execution-worker

USER node

EXPOSE 3001

CMD ["node", "apps/execution-worker/dist/server.js"]
