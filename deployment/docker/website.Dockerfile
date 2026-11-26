# FlagMesh marketing/docs site: type-check, build, verify internal links, serve statically.
FROM node:22-alpine AS build
WORKDIR /srv/website
COPY website/package.json website/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY website ./
RUN npm run build && npm run check:links

FROM nginx:1.27-alpine AS runtime
COPY deployment/docker/website.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /srv/website/dist /usr/share/nginx/html
EXPOSE 80
