# booeluo frontend

A standalone browser interface for [booeluo](https://github.com/sukanemoero/booeluo)
and its Moebooru image collection. Browse images, organize native metadata,
follow processing jobs, and explore AI-assisted search through the Go API.

> **Status: Alpha (`v0.1.0-alpha.1` release baseline).** `main` remains the
> reviewed release baseline for private evaluation. The three-part API
> completion work on `feat/frontend-api-completion` is a development candidate,
> not a new release. Full live-backend, browser and container acceptance is
> pending. The feature descriptions below refer to that development candidate;
> see [Verification](docs/verification.md) for the exact reviewed commits.

## Features

- **Library.** Native Booru tag search, sorting, pagination, tag suggestions,
  pools, authorized image viewing and capability-gated metadata edits.
- **Upload and processing.** Bounded JPEG/PNG transfers, storage-only or
  semantic v3/v4/v5 plans, receipt recovery, job progress and failure diagnostics.
  The backend remains responsible for the upload security gateway.
- **Image analysis.** Revision-bound observations, snapshot provenance,
  multidimensional vision, subjects, regions, comparison evidence and explicit
  analysis refresh. Asset-wide transfer approval can be granted or revoked.
- **Search.** Single-space, multi-space, Adaptive, local tag/structured,
  stored-image and hybrid queries, region document scopes, candidate evidence
  and explicit text reranking. Registered profiles do not prove that vectors
  exist or that a provider is currently available.
- **Operations.** Health, AI capabilities, provider usage and budgets, workers,
  messaging, storage/integrity and writeback. Administrator writes are disabled
  by default and limited to specific writeback operations when enabled.

AI is optional. Storage and native library reads do not require a model account.
External model requests require the applicable explicit approval and backend
policy. Graph/Atlas and knowledge review are integrated in the parity candidate, pending acceptance. Personal accounts and favorites, raw-image query upload,
selective Vision reprocessing and public deployment remain deferred.

## Getting started

Requirements: Node.js `>=22.12.0 <27`, Corepack and the pinned Yarn `4.19.0`
([package.json](package.json)). Use `main` for alpha evaluation; see Branches
below for the development candidate. Do not introduce a second package manager
or regenerate the lockfile for an ordinary install.

```bash
git clone -b main https://github.com/sukanemoero/booeluo-frontend.git
cd booeluo-frontend
corepack yarn install --immutable
corepack yarn config:check
corepack yarn dev
```

Open `http://127.0.0.1:5173`. The default `conf/frontend.yaml` selects Offline
Mode, which makes no backend probes or upload requests. Optional
`corepack yarn init:env` creates `.env` only if missing. Existing local settings
are not overwritten; legacy public JSON settings remain supported.

### Local Live Mode

Install and verify the backend separately. Follow
[Backend integration](docs/backend-integration.md), including the migration
requirements when upgrading an older backend. Then copy the configuration if a
local copy does not already exist:

```bash
cp -n conf/frontend.yaml conf/frontend.local.yaml
```

Use `vi conf/frontend.local.yaml` to retain all existing UI/module settings,
select `dataSource.mode: live`, and add the private `backend` mapping described
in [Configuration](docs/configuration.md). Set the actual numeric-loopback API
address and absolute token-file paths outside the checkout. Never put token
values into YAML or browser configuration.

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml
corepack yarn config:check
corepack yarn dev
```

Use the configured frontend port. Configuration validation is not a connectivity
or model-inference test. The optional admin token enables allowlisted monitoring
reads. For the development candidate, a separate shell-only opt-in enables
allowlisted operational and managed AI mutations; see [Configuration](docs/configuration.md#explicit-local-admin-writes-optional).
This is a trusted, single-operator, loopback-only workspace, not a remotely
accessible administration console. Restart after configuration or credential
changes. A built local preview uses `corepack yarn build` and
`corepack yarn preview` (default port 3000).

Use approved synthetic fixtures until live upload-security acceptance completes.
Only byte transfer has a measured percentage. A preview requires an observed
passed security verdict and verified storage, plus backend media authorization.
Reload discards transient file references; recover accepted work through History
and Jobs. Clearing a queue row does not delete a stored image. See
[Live acceptance](docs/live-stabilization.md) for the complete workflow checks.

## Containers

Static Nginx/Compose is offline-only. Use `corepack yarn compose:config`,
`corepack yarn up` and `corepack yarn down`. The launcher generates a validated
public JSON snapshot for a read-only, non-root, loopback-bound container; never
mount private YAML or credentials into that static web server. Live Mode needs
the host gateway. Container acceptance remains separate and pending; see
[Configuration](docs/configuration.md) and [Testing](docs/testing.md).

## Documentation

| Guide | What you will find |
|---|---|
| [Backend integration](docs/backend-integration.md) | Prerequisites, safe upgrades, local diagnostics |
| [Configuration](docs/configuration.md) | Offline/Live Mode, local settings and credentials |
| [API contracts](docs/api-contracts.md) | Supported routes, plans, evidence and authorization |
| [Security](SECURITY.md) | Upload boundary, image privacy, gateway trust model |
| [Architecture](docs/architecture.md) | Feature ownership and runtime boundaries |
| [Decisions](docs/decisions.md) | Current decisions and deferred scope |
| [Testing](docs/testing.md) | Development checks and acceptance procedure |
| [Verification](docs/verification.md) | Dated evidence and outstanding gates |
| [Live acceptance](docs/live-stabilization.md) | Integration checklist and historical stabilization evidence |
| [Repository instructions](AGENTS.md) | Development constraints and documentation policy |

## Development and verification

```bash
corepack yarn check
corepack yarn test:build-privacy
```

Use the complete checkout and pinned toolchain. Run the offline Playwright
suite against a built offline preview, then perform live and container acceptance
separately as described in [Testing](docs/testing.md). Passing local checks is
not proof of successful provider calls or production security. All maintained
repository documentation is written in English; archived project references
retain their original wording for traceability.

## Branches

- `main`: Reviewed alpha release baseline; default for installation/evaluation.
- `dev`: Active development and integration.
- `feat/frontend-api-completion`: Three-part API completion candidate under
  review; not assumed merged, deployed or release-approved.

The package is private and marked `UNLICENSED` in `package.json`.


## Managed AI configuration candidate

The System > AI Configuration workspace supports versioned Connection, Model,
Profile and fixed-primary Strategy definitions, write-only credential
management, candidate bindings/defaults, validation, resolver preview,
publication/rollback, explicit fixture tests, runtime observations and native
budget usage. Use the matching backend feature branch; legacy deployments
continue to support the existing library, upload and operations views.
This branch is an unverified implementation candidate, not a release.
See [Managed-mode local integration](docs/backend-integration.md#managed-mode-local-integration-candidate)
for setup and limitations.
