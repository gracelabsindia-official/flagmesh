# FlagMesh product UI (Next.js standalone output).
FROM node:22-alpine AS deps
WORKDIR /srv/frontend
COPY app/frontend/package.json app/frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-alpine AS build
WORKDIR /srv/frontend
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /srv/frontend/node_modules ./node_modules
COPY app/frontend ./
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /srv/frontend
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
RUN addgroup -S -g 10001 flagmesh && adduser -S -u 10001 -G flagmesh flagmesh
COPY --from=build --chown=flagmesh:flagmesh /srv/frontend/.next/standalone ./
COPY --from=build --chown=flagmesh:flagmesh /srv/frontend/.next/static ./.next/static
COPY --from=build --chown=flagmesh:flagmesh /srv/frontend/public ./public
USER flagmesh
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/login || exit 1
CMD ["node", "server.js"]
