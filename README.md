# booeluo frontend

`booeluo-frontend` is a standalone React and TypeScript frontend for a Booru-oriented application. It runs without a backend and reports backend-dependent capabilities as unavailable instead of fabricating posts, uploads, scans, AI results, or service health.

## Status

The `dev` branch includes experimental local Live Mode and default Offline Mode. Library, System, Upload and Jobs/SSE adapters are present; Search and Analysis remain offline. Capability ports are reserved; UI gating is pending. Live integration has not completed acceptance.

Historical offline baseline checks passed (92 unit tests, build, typecheck and privacy checks). These results do not validate current dev. See [verification](docs/verification.md).

## Features

- Responsive application shell with desktop and mobile navigation, browser history support, accessible labels, dialogs, and light/dark/system themes.
- Library, post detail, tags, pools, favorites, history, upload, search, jobs, system status, and preferences views.
- Explicit loading, unavailable, empty, and error states for backend-dependent features.
- App-scoped offline metadata queue and experimental live transfer scheduler with receipt lookup.
- Feature-owned API contracts and offline adapters with cancellation, timeout, cleanup, and stale-response handling.
- Strict public runtime configuration and module boundary checks.

## Safety boundaries

- No fake database, successful upload, malware scan, receipt, stored post, AI result, or healthy backend state.
- Offline mode never transfers files. Experimental live upload sends raw files to the backend security gateway, without local decoding, preview, hashing or persistence. Use approved synthetic fixtures only until security acceptance; external AI transfer requires explicit approval.
- Upload attempts are blocked offline; they never become staged, scanned, or stored.
- Frontend availability is separate from backend health. Unobserved services remain unknown rather than being reported as healthy or down.
- No direct Moebooru mutation or browser access to databases, NATS, scanners, storage, or external providers.
- No API credentials or other secrets belong in source, public configuration, browser storage, logs, or build artifacts.
- Theme is the only browser-persisted preference.

## Requirements

- Node.js `>=22.12.0 <27`
- Corepack
- Yarn `4.19.0`, pinned by `package.json`

Do not install Yarn Classic globally.

## Quick start

```bash
corepack yarn install --immutable
corepack yarn config:check
corepack yarn dev
```

Open `http://127.0.0.1:5173`. The application is expected to display **OFFLINE**.

The root `.env` is optional because launcher defaults are defined. To create it only when absent:

```bash
corepack yarn init:env
```

## Local API integration (Live Mode)

Start the backend separately. From the frontend checkout:

```bash
git switch dev
git pull --ff-only origin dev
corepack yarn install --immutable
cp -n conf/frontend.json conf/frontend.local.json
```

Edit the existing `dataSource.mode` in `conf/frontend.local.json` to `live`, retaining all other fields. The local file is ignored by Git.

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.json
export BOOELUO_API_URL=http://127.0.0.1:46273
export BOOELUO_API_CLIENT_TOKEN_FILE=/absolute/path/to/api_client_token
# Optional: read-only administrator monitoring
export BOOELUO_API_ADMIN_TOKEN_FILE=/absolute/path/to/api_admin_token
corepack yarn config:check
corepack yarn dev
```

Replace the example port and token paths with actual backend settings. Omit the optional admin export if unavailable (unset any previous value). The three API variables must be exported in the launching shell, not added to root .env: its strict allowlist rejects them. Token files must be readable regular non-symlink files outside the frontend checkout, with absolute paths. Never put tokens or paths in public JSON.

Open http://127.0.0.1:5173. Use numeric loopback, not localhost. The gateway accepts only explicit HTTP loopback upstreams with a port distinct from the frontend port. It attaches bearer credentials server-side to allowed same-origin routes. No interactive login; never expose this gateway publicly.

For built Node preview, use the same exports and run `corepack yarn build` followed by `corepack yarn preview` (http://127.0.0.1:3000). Restart after configuration or token changes. Static Nginx/Compose remains offline-only.

### Diagnostics

```bash
curl -i http://127.0.0.1:5173/healthz
curl -i http://127.0.0.1:5173/health/live
curl -sS -o /dev/null -w 'Library HTTP %{http_code}\n' 'http://127.0.0.1:5173/v1/booru/posts?page=1&limit=1'
```

The first checks frontend HTTP only; the others exercise the backend gateway. 403 may indicate origin or credential restrictions; 502/504 may indicate upstream failure or timeout. Config validation does not prove connectivity. Some UI labels still say Offline in Live Mode. Full live acceptance remains pending.

To return to offline mode, stop the process, export `BOOELUO_WEB_CONFIG_FILE=./conf/frontend.json`, and restart.

## Verification

Run the consolidated source checks and build with:

```bash
corepack yarn check
corepack yarn test:build-privacy
```

For browser acceptance, install Chromium, start the production preview, and run the browser checks in another terminal:

```bash
corepack yarn test:browser:install
corepack yarn preview
```

```bash
corepack yarn test:e2e
corepack yarn release:check
```

Preview serves `dist/` at `http://127.0.0.1:3000`; run a successful build first. Opening `index.html` through `file://` is not supported. Browser installation may require an authorized operating-system setup and does not automatically install global tools or OS packages.

Historical offline checks passed; current dev build and E2E acceptance remain pending.

## Configuration

| Layer | Owner | Scope |
|---|---|---|
| `.env` | Launcher | Ports, loopback bind, Compose name, image tag, and selected JSON path |
| `conf/frontend.json` | Public runtime configuration | Application identity, modules, UI limits, and offline mode |
| Browser preferences | User | Versioned theme preference only |
| API data | Future backend | Never fabricated or persisted by this frontend |

Allowlisted shell variables override root `.env` values, which override launcher defaults. Public runtime configuration is loaded once from exact `/runtime-config.json`; invalid or missing configuration stops startup rather than silently changing modes.

`dataSource.mode` accepts `offline` (default) or `live`. Runtime configuration has no API token, backend base URL, login, native Booru URL, provider endpoint, or remote image field. Unknown keys are rejected. See [Configuration](docs/configuration.md) for the schema and launch behavior.

## Architecture

The application creates one static scope at bootstrap and injects narrow, feature-owned ports into its UI. Core imports no features, shared UI has no backend knowledge, and infrastructure owns only low-level mechanisms such as fixed configuration loading, browser history, and cosmetic theme storage.

Features expose documented `index.ts` or `ui.ts` boundaries and do not import another feature's private implementation. Navigation uses an injected `NavigationPort`; business state is not stored in a global service container. See [Architecture](docs/architecture.md) and [API contracts](docs/api-contracts.md).

## Repository layout

```text
conf/                  Public JSON baseline
src/app/               Configuration, composition, shell, and routes
src/core/              Shared identities, errors, navigation, and schema primitives
src/features/          Feature-owned contracts, offline adapters, state, and UI
src/infrastructure/    Config loading, browser history, and theme storage
src/shared/            Data-agnostic UI and cancellable request utilities
scripts/               Launch, serving, boundary, privacy, and release checks
tests/                 Node tests and Playwright browser acceptance
deploy/                Static Nginx configuration; no backend services
docs/                  Architecture, configuration, integration, and evidence
```

## Containers

Static containers require Offline Mode. After a successful immutable install and production verification:

```bash
corepack yarn compose:config
corepack yarn up
# http://127.0.0.1:3000
corepack yarn down
```

Set `CONTAINER_ENGINE=podman` to select Podman explicitly. The templates run static Nginx as a non-root user with a read-only filesystem and loopback-only host binding. They do not include a backend, database, NATS, originals, secrets, or a container socket. Container execution requires separate acceptance and is not established by host HTTP checks.

## Documentation

- [Architecture](docs/architecture.md)
- [Configuration](docs/configuration.md)
- [API contracts](docs/api-contracts.md)
- [Backend integration boundary](docs/backend-integration.md)
- [Testing](docs/testing.md)
- [Dated verification report](docs/verification.md)

## License

The package is private and currently marked `UNLICENSED` in `package.json`.
