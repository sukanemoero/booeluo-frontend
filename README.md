# booeluo frontend

Standalone React/TypeScript frontend for the booeluo Processing API and Moebooru collection. Default Offline Mode remains independently runnable. Local Live Mode uses a narrowly allowlisted same-origin gateway with server-side bearer credentials; interactive login and public deployment are not part of this MVP.

> **Status: Alpha (`v0.1.0-alpha.1` release baseline).** This standalone frontend is an early development preview for private evaluation. Full real-backend, browser and container acceptance is pending. See the [Booeluo backend](https://github.com/sukanemoero/booeluo/tree/main) for the matching backend release baseline.

## Quick start

Requirements: Node.js `>=22.12.0 <27`, Corepack, pinned Yarn `4.19.0` (`package.json`). Use `main` for alpha evaluation; `dev` is for development integration. The package's internal version is separate from the project release version. Do not introduce another package manager or change the lockfile.

```bash
git clone -b main https://github.com/sukanemoero/booeluo-frontend.git
cd booeluo-frontend
corepack yarn install --immutable
corepack yarn config:check
corepack yarn dev
```

Open `http://127.0.0.1:5173`. The default `conf/frontend.yaml` selects Offline Mode. Optional `corepack yarn init:env` creates `.env` only if missing. Existing `.env` and local configuration are not overwritten. JSON settings remain supported for migration.

## Local Live Mode

Start the backend separately, enable its Booru BFF, and mount the service API key as described in [backend integration](docs/backend-integration.md). Do not replace the backend configuration or regenerate existing credentials. Then:

```bash
cp -n conf/frontend.yaml conf/frontend.local.yaml
```

Edit `conf/frontend.local.yaml`: keep all UI/module settings, select `dataSource.mode: live`, and add the server-only `backend` block. Example (replace paths and port):

```yaml
dataSource:
  mode: live
backend:
  url: http://127.0.0.1:46273
  clientTokenFile: /absolute/path/to/api_client_token
  adminTokenFile: /absolute/path/to/api_admin_token
```

The optional administrator token is used only for narrow monitoring reads. Omit that field if not available. This configuration is local-only: no interactive login and no public exposure. Token files must be regular non-symlink files outside the frontend checkout. Do not put token values into YAML. Environment overrides `BOOELUO_API_URL`, `BOOELUO_API_CLIENT_TOKEN_FILE`, and `BOOELUO_API_ADMIN_TOKEN_FILE` are still supported; stale shell exports override YAML, so unset them when switching to YAML-only configuration.

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml
corepack yarn config:check
corepack yarn dev
```

The config check verifies syntax, mode, loopback address and token file constraints, not network connectivity. Use numeric loopback and the actual frontend port. For a built preview, run `corepack yarn build` then `corepack yarn preview` with the same configuration (default port 3000). Restart after configuration or credential changes.

## Health and upload behavior

System status is refreshed periodically and shared with the shell and upload options. Click service cards to view available diagnostics. AI disabled, unavailable, and not observed are distinct. A capability snapshot is not proof of a successful model inference. The frontend does not directly access any provider, scanner, database or NATS server.

Upload is experimental: use approved synthetic fixtures until the real backend safety acceptance is complete. Transfer, durable acceptance, scanner verdict, storage and AI are separate status tracks. The second track row reflects actual backend job steps. Only byte transfer has a percentage. No pre-validation browser decoding, preview, hashing or file persistence. An authorized backend preview may replace the placeholder after verified storage; an unavailable preview remains a placeholder. The queue and in-memory file references do not survive reload. Recover accepted jobs through receipts and Jobs. Clearing a UI row never deletes a stored image.

Text search requires explicit user approval before the submitted text can reach configured model services. Existing analysis evidence is read-only. Image/region/hybrid search, reranking UI, reprocessing, Graph/Atlas, interactive login, accounts and personal favorites remain deferred. The legacy capability extension ports remain reserved; the live text/evidence adapters are narrow separate read/query boundaries.

## Verification

```bash
corepack yarn check
corepack yarn test:build-privacy
```

Run offline browser checks against a built offline preview with `corepack yarn test:browser:install`, `corepack yarn preview`, and in another terminal `corepack yarn test:e2e` / `corepack yarn release:check`. These historical E2E tests are not a substitute for real Live Mode acceptance. See [verification](docs/verification.md) and [patch acceptance](docs/live-stabilization.md).

## Containers

Static Nginx/Compose remains offline-only. The supported launcher validates YAML/JSON and mounts a generated public JSON snapshot, never the private YAML or backend credentials. Use `corepack yarn compose:config`, `corepack yarn up` and `corepack yarn down` rather than direct Compose with a YAML bind mount. The container is non-root, read-only, and bound to loopback. Container acceptance remains pending. See [configuration](docs/configuration.md).

## Architecture and documentation

App scope owns configuration, composition and lifecycle; features own domain contracts and adapters. Core imports no features. Infrastructure owns transport mechanisms. Shared UI has no business-adapter access. No fake successful backend operation or fallback to mock data.

- [Architecture](docs/architecture.md)
- [Configuration](docs/configuration.md)
- [API contracts](docs/api-contracts.md)
- [Backend integration](docs/backend-integration.md)
- [Testing](docs/testing.md)
- [Dated verification report](docs/verification.md)
- [Live stabilization and acceptance](docs/live-stabilization.md)

## Branches

- `main`: Reviewed release baseline, currently alpha; use this branch for installation and evaluation.
- `dev`: Active development and integration.

The package is private and marked `UNLICENSED` in `package.json`.
