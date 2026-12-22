# booeluo frontend

Browser workspace and multi-service Node.js BFF for
[booeluo](https://github.com/sukanemoero/booeluo). This revision is on the
four-service mesh integration track and retains independently runnable Offline
Mode, standalone local Live Mode, and integrated Rootless Podman + Quadlet
deployment behind Main `booeluo` public ingress. Use the instructions for the
checked-out revision.

## Requirements

- **Container deployment:** [Rootless Podman](https://podman.io/docs/installation)
  with systemd user Quadlets (integrated mode) or `podman-compose` (standalone
  local mode). Docker Engine and host networking (`network_mode: host`) are not
  supported.
- **Local development / baseline testing:** Node.js **26.15.0**, Corepack
  **0.37.0**, Yarn **4.19.0** with the committed `yarn.lock`.
- **Live peers:** Configured Security (OIDC), Core, and/or Backend services
  depending on deployment mode.

For example, on Fedora: `sudo dnf install podman podman-compose`.

## Deployment modes

### 1. Standalone / Integrated four-service mode (Rootless Podman + Quadlet)

For concise standalone Rootless Podman installation (both standalone loopback
`https` mode without Caddy and `socket` mode for future Main `booeluo` Caddy),
see [docs/install.md](docs/install.md).

Frontend provides a single hardened SPA + multi-service BFF image
(`deploy/frontend/Containerfile`, Node `26.15.0`, no duplicate Caddy):

```bash
# Build the integrated SPA + BFF image with Rootless Podman
make image-build

# Copy and edit the non-secret runtime environment template outside the checkout
mkdir -p ~/.config/booeluo && chmod 700 ~/.config/booeluo
cp deploy/quadlet/frontend.env.example ~/.config/booeluo/frontend.env
chmod 600 ~/.config/booeluo/frontend.env
vi ~/.config/booeluo/frontend.env

# Validate and render systemd user Quadlet units
make quadlet-check
make quadlet-render

# Manage lifecycle via systemd --user (Quadlet is the default DEPLOY_DRIVER)
make up
make status
make logs
make restart
make down
```

### 2. Standalone local Podman Compose evaluation

For independent local evaluation with a local Caddy frontend container and
isolated bridge network:

```bash
./booeluo init
./booeluo config
# For a new standalone local vault:
./booeluo vault init && DEPLOY_DRIVER=compose make up
```

Existing `.env` files are never overwritten. If upgrading from an older local
`.env` that specified `BOOELUO_CONTAINER_ENGINE=docker` or
`BOOELUO_GATEWAY_NETWORK_MODE=host`, update those keys to `podman` and `bridge`
before running `./booeluo up` (see [Configuration](docs/configuration.md)).
For offline container use, set `BOOELUO_DEPLOY_MODE=offline` and skip vault
initialization.

## Operations

| Command | Purpose |
|---|---|
| `make build` | Build SPA static assets (`corepack yarn build`) |
| `make image-build` | Build integrated SPA+BFF Rootless Podman image |
| `make quadlet-check` | Validate Quadlet unit security invariants |
| `make quadlet-render` | Render Rootless Podman Quadlet unit(s) |
| `make up` / `make down` / `make restart` | Start, stop, or restart Frontend service (`DEPLOY_DRIVER=quadlet` or `compose`) |
| `make status` / `make logs` | Inspect service status and logs |
| `make test` | Run `corepack yarn check` and `corepack yarn test:build-privacy` |
| `./booeluo vault backup /absolute/private-dir` | Save encrypted local vault registry (standalone mode) |
| `./booeluo vault export-identity /absolute/private-dir` | Export independently passphrase-protected recovery identity |

Stop all services before backup, import or key maintenance. Never delete
the only key or volume, or place secrets in `.env` or source files.

## Development

Use Node.js **26.15.0**, Corepack **0.37.0**, Yarn **4.19.0** and the
committed lockfile:

```bash
npm install --global corepack@0.37.0
corepack yarn install --immutable
corepack yarn dev
```

Native development defaults to Offline Mode; use `corepack yarn dev --live` for
loopback Live Mode. Run `corepack yarn check` and `corepack yarn test:build-privacy`
before committing changes.

[Architecture](docs/architecture.md) · [Security](SECURITY.md) ·
[API contracts](docs/api-contracts.md) · [Peer contract proposals](docs/peer-contracts.md) ·
[Configuration](docs/configuration.md) · [Verification](docs/verification.md) ·
[Versions](versions.lock.json)

## License

booeluo-frontend is licensed under the [MIT License](LICENSE).
Third-party components retain their respective licenses. See [third-party notices](THIRD_PARTY_NOTICES.md) for distribution details.
