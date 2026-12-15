FROM node:24-alpine AS build
WORKDIR /site
COPY . .
ARG PUBLIC_GATEWAY
ARG PUBLIC_MODE=preview
RUN node build.mjs
FROM caddy:2-alpine
COPY --from=build /site/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
