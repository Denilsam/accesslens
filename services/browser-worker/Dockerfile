FROM node:24.21.0-bookworm-slim

ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    HOME=/tmp

WORKDIR /app

COPY services/browser-worker/package.json ./package.json
COPY services/browser-worker/package-lock.json ./package-lock.json
RUN npm ci --omit=dev --ignore-scripts \
    && npx playwright install --with-deps chromium \
    && useradd --uid 10001 --create-home --shell /usr/sbin/nologin accesslens \
    && chmod -R a+rX /ms-playwright \
    && rm -rf /var/lib/apt/lists/*

COPY --chown=10001:10001 services/browser-worker/server.mjs ./services/browser-worker/server.mjs
COPY --chown=10001:10001 services/shared/security.mjs ./services/shared/security.mjs

USER 10001:10001
EXPOSE 3102
CMD ["node", "services/browser-worker/server.mjs"]
