# booeluo frontend

A standalone browser interface for [booeluo](https://github.com/sukanemoero/booeluo)
and its Moebooru image collection. Browse images, organize native metadata,
follow processing jobs, and explore AI-assisted search through the Go API.

> **Status: Alpha.** Use `main` for normal installation and integrated
> alpha evaluation. `dev` is for development and integration testing only.
> Features and launch commands depend on the checked-out revision. A merge
> does not imply full live, browser or container acceptance, or a new release.
> See [Verification](docs/verification.md) for reviewed commits and test limits.

## Features

- **Library.** Native Booru tag search, sorting, pagination, tag suggestions,
  pools, an authorized floating image viewer, image detail and capability-gated
  metadata edits.
- **Upload and processing.** Bounded JPEG/PNG transfers, storage-only or
  semantic v3/v4/v5 plans, a unified queue, receipt recovery, job progress and
  failure diagnostics. The backend owns the upload security gateway.
- **Image analysis.** Revision-bound observations, snapshot provenance,
  multidimensional vision, subjects, regions, comparison evidence and explicit
  analysis refresh. Asset-wide transfer approval can be granted or revoked.
- **Search.** Single-space, multi-space, Adaptive, local tag/structured,
  stored-image and hybrid queries, region document scopes, candidate evidence
  and explicit text reranking. Registered profiles do not prove that vectors
  exist or that a provider is currently available.
- **Operations.** Health, AI capabilities, provider usage and budgets, workers,
  messaging, storage/integrity and writeback, with reviewed recovery and managed
  AI workflows. Administrator writes are disabled by default; the explicit
  local opt-in does not replace backend authorization.
- **Interface.** Shared, interruptible transitions for navigation, tabs, previews
  and progress; local input guards for expandable rows and image focus.
  The detail workstation has a resizable split, independent inspector scroll,
  icon-only full-image mode with retained zoom and bounded coordinated data reveal. Motion is enabled by
  default and respects the operating system's reduced-motion preference.

AI is optional. Storage and native library reads do not require a model account.
External model requests require the applicable explicit approval and backend
policy. Graph/Atlas and knowledge review are integrated in the parity candidate, pending acceptance. Personal accounts and favorites, raw-image query upload,
selective Vision reprocessing and public deployment remain deferred.

## Getting started

Start in Offline Mode. It does not require a backend, an account, credentials
or a model subscription. The following commands use a POSIX-compatible shell
on a local development machine.

Requirements: Git, Node.js `24.18.0` (see [.node-version](.node-version)),
and Corepack with Yarn `4.19.0` (see [package.json](package.json)). The
package declares Node.js `>=22.12.0 <27`; use the pinned version for
reproducible acceptance. Corepack must already be available. If it is missing,
provision it through your trusted Node/toolchain installation before continuing.
The first immutable install needs access to the pinned package distributions
or a populated local cache. Do not use another package manager or change the
lockfile to work around a failed install.

### 1. Clone the repository

For a new installation:

```bash
git clone -b main https://github.com/sukanemoero/booeluo-frontend.git
cd booeluo-frontend
```

For development only, choose `dev` instead of `main` in the clone command.
If you already have a checkout, do not clone over it. Run `git status` and
check the branch, preserve local edits, then use `git pull --ff-only` on
the intended branch. Follow the README and pinned toolchain **from that
checkout**.

This guide describes the launcher with the `--live` option. If you are
reading it on `dev` while installing a `main` revision that does not yet
contain this launcher, follow the
[README on main](https://github.com/sukanemoero/booeluo-frontend/blob/main/README.md)
instead. Do not mix commands from different revisions.

### 2. Install dependencies

Check the versions before installing:

```bash
node --version
corepack yarn --version
```

Expect `v24.18.0` and `4.19.0` for the pinned setup. Stop if either
command fails or the versions do not match.

```bash
corepack yarn install --immutable
```

### 3. Create and edit local configuration

From the frontend repository root, copy the tracked template only if the
local configuration does not already exist, and initialize the local dotenv:

```bash
if [ ! -e conf/frontend.local.yaml ] && [ ! -L conf/frontend.local.yaml ]; then
  cp conf/frontend.yaml conf/frontend.local.yaml
fi
corepack yarn init:env
```

Stop if either creation fails. Confirm both `.env` and
`conf/frontend.local.yaml` are regular, non-symlink files. Existing local
files must not be overwritten. Edit the local files:

```bash
vi .env
vi conf/frontend.local.yaml
```

In `.env`, set the following existing keys (do not add duplicate keys):

```dotenv
BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml
BOOELUO_WEB_BIND_HOST=127.0.0.1
BOOELUO_WEB_DEV_PORT=5173
BOOELUO_WEB_HOST_PORT=3000
```

Preserve the other existing launch settings and select unused ports. In
`conf/frontend.local.yaml`, review the app and module settings. For Offline
Mode, the backend mapping can remain absent or commented out. See
[Configuration](docs/configuration.md) for the schema and Live Mode setup.
Never edit the tracked `conf/frontend.yaml` or `.env.example` for a local
installation, and never put token values in either local file. Both local
files are ignored by Git.

Shell variables override `.env`. In a shell intended to use these local
files, clear an old configuration-file override (if present) and keep admin
writes disabled:

```bash
unset BOOELUO_WEB_CONFIG_FILE
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn config:check
```

### 4. Start Offline Mode

Continue only after a successful install and a configuration check reporting
`mode=offline`. For development changes, complete the
[full repository checks](docs/testing.md#full-repository-checks) before
relying on the build. Start the server:

```bash
corepack yarn dev
```

Open the loopback URL printed by the server (default `http://127.0.0.1:5173`).
The interface should show Offline Mode; it must not make backend probes or
upload requests. Stop the server with Ctrl+C. If the port is occupied, select
another unused loopback port with `BOOELUO_WEB_DEV_PORT` and use that URL.
Do not stop an unrelated service.

If validation fails, review the selected local file and launch variables using
[Configuration](docs/configuration.md), rather than deleting settings or
bypassing validation. Keep the same local configuration for both modes.

### Local Live Mode

Install and verify the backend separately. Use its
[installation guide on main](https://github.com/sukanemoero/booeluo/blob/main/docs/installation.md)
and [Backend integration](docs/backend-integration.md) for compatibility and
upgrade requirements. Stop the Offline Mode server. Complete step 3 above if
you have not yet created local files.

Edit the existing local configuration:

```bash
vi conf/frontend.local.yaml
```

Uncomment or add the `backend` mapping at the top level, retaining all other
app and module settings. Use your actual numeric-loopback Processing API
address and existing token files. For example, with sibling frontend/backend
checkouts:

```yaml
backend:
  url: http://127.0.0.1:46273
  clientTokenFile: ../booeluo/deploy/secrets/api_client_token
  # Optional admin monitoring credential:
  # adminTokenFile: ../booeluo/deploy/secrets/api_admin_token
```

The address and paths are examples, not discovered installation settings.
Absolute paths also work. The paths must resolve outside the frontend
checkout. Do not copy tokens into the frontend or regenerate existing keys.
Remove the old `dataSource` block if present; the launch flag selects the
mode. Confirm that `.env` still selects `./conf/frontend.local.yaml`.

```bash
unset BOOELUO_WEB_CONFIG_FILE BOOELUO_API_URL BOOELUO_API_CLIENT_TOKEN_FILE BOOELUO_API_ADMIN_TOKEN_FILE
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn config:check --live
```

These commands use the local YAML rather than inherited shell overrides.
After successful validation reporting `mode=live`, run:

```bash
corepack yarn dev --live
```

Without `--live`, the same local file starts in Offline Mode and no backend
credentials are read. Restart to change modes.

Use the loopback URL printed by Vite. If validation or startup fails, stop
and correct the reported problem. Configuration validation is not a
connectivity or model-inference test. The optional admin token enables allowlisted monitoring
reads. A separate shell-only opt-in enables
allowlisted operational and managed AI mutations; see [Configuration](docs/configuration.md#explicit-local-admin-writes-optional).
This is a trusted, single-operator, loopback-only workspace, not a remotely
accessible administration console. Restart after configuration or credential
changes. For a built local preview, stop the dev server and run
`corepack yarn build && corepack yarn preview --live` with the intended launch settings
(default preview port 3000). The build is not a backend connectivity check.

Use approved synthetic fixtures until live upload-security acceptance completes.
Only byte transfer has a measured percentage. A preview requires an observed
passed security verdict and verified storage, plus backend media authorization.
Reload discards transient file references; recover accepted work through History
and Jobs. Clearing a queue row does not delete a stored image. See
[Live acceptance](docs/live-stabilization.md) for the complete workflow checks.

## Containers

Static Nginx/Compose is Offline Mode only. A local Docker or Podman installation
with a working Compose provider is required, in addition to the Node/Corepack
toolchain above. The wrapper validates the configuration and generates a
public JSON snapshot for the read-only, non-root, loopback-bound container.
Never mount private YAML or credentials into this static web server.

Complete the local configuration setup in step 3 first. For a separate
evaluation, choose an unused frontend project name, local
image tag and host port. The example uses `booeluo-frontend-eval`,
`0.3.0-ui-eval` and port 3000. Check that these are unused before running it;
use different values if you already have a frontend deployment. The wrapper
rebuilds the selected image and recreates the selected frontend service:

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml
export BOOELUO_WEB_ADMIN_WRITES=0
export COMPOSE_PROJECT_NAME=booeluo-frontend-eval
export BOOELUO_WEB_IMAGE_TAG=0.3.0-ui-eval
export BOOELUO_WEB_HOST_PORT=3000
export BOOELUO_WEB_BIND_HOST=127.0.0.1
export CONTAINER_ENGINE=docker
corepack yarn compose:config && corepack yarn up
```

Use `CONTAINER_ENGINE=podman` instead if that is your installed engine and
its Compose provider is available. Stop on a failed command. On successful
startup, open `http://127.0.0.1:3000` and check Offline Mode and
`/healthz` (frontend HTTP liveness only). With the same project name and
engine selected, `corepack yarn down` stops this evaluation stack. Do not
reuse another installation's project name or run raw Compose commands that
bypass the wrapper. Live Mode requires the host gateway. Container acceptance
remains separate and pending; see [Configuration](docs/configuration.md) and
[Testing](docs/testing.md).

## Documentation

| Guide | What you will find |
|---|---|
| [Backend integration](docs/backend-integration.md) | Prerequisites, safe upgrades, local diagnostics |
| [Configuration](docs/configuration.md) | Offline/Live Mode, local settings, credentials and motion |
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

- `main`: Default for installation and integrated alpha evaluation.
- `dev`: Active development and integration testing.

Historical feature branches and reviewed commits are recorded in
[Verification](docs/verification.md), not installation instructions.

The package is private and marked `UNLICENSED` in `package.json`.


## Managed AI configuration

The System > AI Configuration workspace supports versioned Connection, Model,
Profile and fixed-primary Strategy definitions, write-only credential
management, candidate bindings/defaults, validation, resolver preview,
publication/rollback, explicit fixture tests, runtime observations and native
budget usage. Use a compatible backend installed from its `main` documentation.
Older deployments may expose only a subset of routes. Live functionality
requires the matching backend contracts and authorization; full acceptance
remains pending.
See [Managed-mode local integration](docs/backend-integration.md#managed-mode-local-integration-candidate)
for setup and limitations.
