# Serviqo API (Express + Socket.IO). The Python AI service has its own image:
# ai_service/Dockerfile.
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=5000
WORKDIR /usr/src/app

COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --chown=node:node . .
RUN mkdir -p public/uploads auth_info_baileys && chown -R node:node public auth_info_baileys

USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

CMD ["node", "app.js"]
