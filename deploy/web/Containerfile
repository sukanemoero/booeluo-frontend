FROM docker.io/library/node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS build
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
RUN npm install --global corepack@0.37.0 && corepack yarn install --immutable
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY scripts ./scripts
COPY packages ./packages
COPY conf/frontend.json conf/frontend.yaml ./conf/
COPY public ./public
RUN corepack yarn build

FROM docker.io/library/caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY deploy/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
ENV XDG_CONFIG_HOME=/tmp/config XDG_DATA_HOME=/tmp/data
USER root
# The runtime must not depend on the checkout's file modes.
RUN chmod 0755 /etc/caddy \
    && chmod 0444 /etc/caddy/Caddyfile \
    && chown -R 0:0 /srv \
    && find /srv -type d -exec chmod 0555 {} + \
    && find /srv -type f -exec chmod 0444 {} +
RUN mkdir -p /run/booeluo-gateway && chown 1000:1000 /run/booeluo-gateway && chmod 0700 /run/booeluo-gateway && touch /run/booeluo-gateway/.volume && chown 1000:1000 /run/booeluo-gateway/.volume
USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["caddy","run","--config","/etc/caddy/Caddyfile","--adapter","caddyfile"]
CMD []
