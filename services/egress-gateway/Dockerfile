FROM node:24.21.0-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app/services/egress-gateway

RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin accesslens
COPY --chown=10001:10001 services/egress-gateway/server.mjs ./server.mjs
COPY --chown=10001:10001 services/shared/security.mjs /app/services/shared/security.mjs

USER 10001:10001
EXPOSE 3128
CMD ["node", "server.mjs"]
