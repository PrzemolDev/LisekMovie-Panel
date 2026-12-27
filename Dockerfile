# LisekMovie Panel for a server (VPS). See docs/DEPLOY-VPS.md.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data PANEL_DOCKER=1
WORKDIR /app
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/scripts/backup.mjs ./scripts/backup.mjs
# The way back in when nobody can sign in: docker compose exec panel node scripts/rescue.mjs
COPY --from=build /app/scripts/rescue.mjs ./scripts/rescue.mjs
COPY --from=build /app/src/lib ./src/lib
# ssh: the "Maszyna" tab talks to the server machine over SSH (docs/HOST-MONITOR.md)
RUN apk add --no-cache openssh-client
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/ready >/dev/null || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "build/index.js"]
