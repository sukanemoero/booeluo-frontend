# Generate and commit yarn.lock with the pinned Yarn before building this image.
FROM node:24.18.0-alpine AS build
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
RUN corepack yarn install --immutable
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY scripts ./scripts
COPY tests ./tests
COPY conf/frontend.json conf/frontend.yaml ./conf/
COPY public ./public
RUN corepack yarn check

FROM nginxinc/nginx-unprivileged:1.28.0-alpine AS runtime
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/security-headers.conf /etc/nginx/security-headers.conf
COPY deploy/runtime-config.required.json /etc/booeluo-web/runtime-config.json
COPY --from=build /app/dist /usr/share/nginx/html
# Only a public runtime config file is mounted here. Never mount backend secrets.
USER 101:101
EXPOSE 8080
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
