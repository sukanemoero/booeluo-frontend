# booeluo frontend

`booeluo-frontend` is a standalone React and TypeScript frontend for a Booru-oriented application. It runs without a backend and reports backend-dependent capabilities as unavailable instead of fabricating posts, uploads, scans, AI results, or service health.

## Status

This repository currently ships an **offline-only frontend with API abstractions**. The application starts in offline mode; starting a backend does not enable live integration because no live adapter or backend URL setting is included.

The committed lockfile installs immutably with Yarn 4.19.0. The current checkout passes configuration validation, boundary checks, strict typechecking, 92 unit/contract tests, the Vite 7.3.8 production build, and the build-privacy check. URL-based Playwright E2E, `release:check`, and Docker/Podman acceptance have not been run, so release acceptance is not complete. See the [verification report](docs/verification.md) for dated evidence from 2026-12-07.

## Features

- Responsive application shell with desktop and mobile navigation, browser history support, accessible labels, dialogs, and light/dark/system themes.
- Library, post detail, tags, pools, favorites, history, upload, search, jobs, system status, and preferences views.
- Explicit loading, unavailable, empty, and error states for backend-dependent features.
- App-scoped, cross-route upload queue containing bounded primitive file metadata only.
- Feature-owned API contracts and offline adapters with cancellation, timeout, cleanup, and stale-response handling.
- Strict public runtime configuration and module boundary checks.

## Safety boundaries

- No fake database, successful upload, malware scan, receipt, stored post, AI result, or healthy backend state.
- Selected file bytes are not read, decoded, previewed, hashed, uploaded, or persisted.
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

The current checkout passed `check` and `test:build-privacy`. Vite reported non-failing warnings because `upload/ui.ts` and `system/ui.ts` are both dynamically and statically imported, so those modules remain in their existing chunks. See [Testing](docs/testing.md) for command details and [Verification](docs/verification.md) for dated evidence, historical compatibility results, and remaining gates.

## Configuration

| Layer | Owner | Scope |
|---|---|---|
| `.env` | Launcher | Ports, loopback bind, Compose name, image tag, and selected JSON path |
| `conf/frontend.json` | Public runtime configuration | Application identity, modules, UI limits, and offline mode |
| Browser preferences | User | Versioned theme preference only |
| API data | Future backend | Never fabricated or persisted by this frontend |

Allowlisted shell variables override root `.env` values, which override launcher defaults. Public runtime configuration is loaded once from exact `/runtime-config.json`; invalid or missing configuration stops startup rather than silently changing modes.

`dataSource.mode` accepts only `offline`. Runtime configuration has no API token, backend base URL, login, native Booru URL, provider endpoint, or remote image field. Unknown keys are rejected. See [Configuration](docs/configuration.md) for the schema and launch behavior.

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

After a successful immutable install and production verification:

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
