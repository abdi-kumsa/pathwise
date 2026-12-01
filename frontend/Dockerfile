# PathWise frontend for AletCloud app hosting: static Vite build served by
# nginx on $PORT (default 8080), with the SPA fallback and the same security
# headers as docker/nginx/security-headers.inc.template.
#
# Build context is frontend/ (the app's root directory on the platform), so
# this file is self-contained. The API origin comes from .env.production,
# which vite build reads on its own.
#
#   docker build -t pathwise-web frontend
#   docker run --rm -p 8080:8080 pathwise-web

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --include=dev
COPY . .
ARG VITE_BUILD_SHA=dev
ENV VITE_BUILD_SHA=$VITE_BUILD_SHA
RUN npx vite build

FROM nginxinc/nginx-unprivileged:1.27-alpine
ENV PORT=8080
ENV API_ORIGIN=https://api.pathwise-et.com
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY nginx-security-headers.inc.template /etc/nginx/templates/security-headers.inc.template
EXPOSE 8080
