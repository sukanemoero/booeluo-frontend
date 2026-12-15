# booeluo frontend

Standalone browser workspace for [booeluo](https://github.com/sukanemoero/booeluo)
and its Moebooru image collection. Browse, upload, organize and search images;
follow processing jobs and manage supported backend capabilities.

> **Alpha.** Use main for normal installation; dev and feature branches are
> integration candidates. Follow the instructions for your checked-out
> revision. See [verification](docs/verification.md) for acceptance limits.

## Quick start

**Requirements:** Git, Node.js 24.18.0, Corepack and Yarn 4.19.0.
Use the pinned toolchain in [.node-version](.node-version) and
[package.json](package.json).

```bash
git clone -b main https://github.com/sukanemoero/booeluo-frontend.git
cd booeluo-frontend
node --version
corepack yarn --version
corepack yarn install --immutable
corepack yarn dev
```

For an existing checkout, keep your local settings, check the branch and use
git pull --ff-only instead of cloning again. For development, use dev or the
intended feature branch; the README on main may describe an earlier version.

Open the printed URL (default http://127.0.0.1:5173). This starts **Offline
Mode**: no backend, credentials, model account or network probes are needed.

| Mode | Command | Purpose |
|---|---|---|
| Offline | `corepack yarn dev` | Browse the independent UI |
| Live | `corepack yarn dev --live` | Connect to a local Processing API |
| Configuration check | `corepack yarn config:check --live` | Validate launch settings (not connectivity) |
| Built preview | `corepack yarn build && corepack yarn preview --live` | Run the built UI with the local gateway |

## Connect to a backend

Install the [backend](https://github.com/sukanemoero/booeluo/blob/main/docs/installation.md)
separately. Use its actual API address and Client Token; an Admin Token is
optional for additional monitoring.

Choose one connection configuration method. **Encrypted Vault** is recommended
for desktop use. Legacy YAML remains available for existing installations.

### Encrypted Vault (Fedora / Linux desktop)

The vault encrypts connection profiles and both tokens using age's hybrid
ML-KEM-768 + X25519 recipient. Use matching age and age-keygen 1.3.2 or 1.4.0.
The system keyring holds the private key; no separate password is required
after the keyring is unlocked.

**1. Install tools and configure the key source**

```bash
sudo dnf install age libsecret
umask 077
export BOOELUO_WEB_VAULT_DIR="$HOME/.config/booeluo-frontend/keyring-vault"
export BOOELUO_WEB_VAULT_KEY_PROVIDER=secret-service
unset BOOELUO_WEB_VAULT_IDENTITY_FILE
mkdir -p -m 700 "$BOOELUO_WEB_VAULT_DIR"
```

**2. Initialize once**

For a fresh directory only:

```bash
corepack yarn vault:maintenance init-keyring
```

Skip this command if the vault already exists. Never replace an existing key
or delete the ciphertext to recover from a startup error.

**3. Start Live Mode**

```bash
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn dev --live
```

In **Server Status → gear → Connection Settings**, initialize the vault if
needed, add a named profile with the Backend URL and Client Token (optional
Admin Token), save it, test the connection, then choose **Apply & reconnect**.
The current browser page reloads automatically after a successful apply;
there is no need to stop and restart the server.

Finish or cancel pending uploads and reconcile uncertain writes before
switching. Other tabs are not reloaded automatically and cannot send stale
requests to the new backend.

For later starts, keep the same vault environment and run only the Live
command. You may save the non-secret directory and provider exports in your
local shell configuration. Do not store private keys, passwords or tokens
there. On Zsh, use `nocorrect corepack yarn ...` if spelling correction
interferes.

Before relying on the vault, back up both the encrypted ciphertext and an
independent passphrase-encrypted recovery identity. See
[Automatic Unlock and recovery](docs/configuration.md#automatic-unlock-desktop-secret-service).

| Key provider | Unlock | Use |
|---|---|---|
| `secret-service` | Automatic, desktop keyring | Linux desktop |
| `passphrase` | Manual, age-encrypted identity | Interactive terminal |
| `secret-file` | Automatic, protected native identity file | Headless / future container |

See [Configuration](docs/configuration.md#managed-connection-vault-unverified-candidate)
for manual encryption, migration, backup, key rotation and secret-file setup.
Do not expose the frontend listener or mount the desktop session bus into a
container. The static Compose deployment is still offline only.

### Legacy Live Mode (YAML + token files)

Create local configuration only if missing:

```bash
if [ ! -e conf/frontend.local.yaml ] && [ ! -L conf/frontend.local.yaml ]; then
  cp conf/frontend.yaml conf/frontend.local.yaml
fi
corepack yarn init:env
```

In the existing local .env, set
`BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml`. Keep the loopback bind
host and choose unused frontend ports. In the local YAML, retain all module
settings and add the backend mapping, for example:

```yaml
backend:
  url: http://127.0.0.1:46273
  clientTokenFile: ../booeluo/deploy/secrets/api_client_token
  # adminTokenFile: ../booeluo/deploy/secrets/api_admin_token
```

Use your actual API address and external regular token files. Do not put
token values in YAML or dotenv. Clear inherited overrides when selecting
the YAML and keep administrator writes disabled unless explicitly needed:

```bash
unset BOOELUO_WEB_VAULT_DIR BOOELUO_WEB_VAULT_KEY_PROVIDER BOOELUO_WEB_VAULT_IDENTITY_FILE
unset BOOELUO_WEB_CONFIG_FILE BOOELUO_API_URL BOOELUO_API_CLIENT_TOKEN_FILE BOOELUO_API_ADMIN_TOKEN_FILE
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn config:check --live
corepack yarn dev --live
```

Restart to change legacy launch settings or switch Offline/Live Mode.
For more details, see [Configuration](docs/configuration.md) and
[Backend integration](docs/backend-integration.md).

## Security and limits

- Local single-operator, numeric-loopback HTTP gateway only. Remote direct
  endpoints and public deployment are not supported.
- Backend authorization, upload scanning and storage verification remain
  mandatory. Optional admin writes still need the shell-only opt-in.
- Credentials stay server-side; neither provider keys nor tokens are
  returned by the connection manager. PQC protects encrypted data at rest,
  not an already compromised desktop session or network transport.
- Use synthetic images until live acceptance is complete. A transfer
  percentage is not proof of safety or storage. Reconcile receipts before
  retrying uncertain uploads.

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

## Containers

Static Nginx/Compose is Offline Mode only. A local Docker or Podman installation
with a working Compose provider is required, in addition to the Node/Corepack
toolchain above. The wrapper validates the configuration and generates a
public JSON snapshot for the read-only, non-root, loopback-bound container.
Never mount private YAML or credentials into this static web server.

Complete the local configuration setup in the Legacy Live Mode section first. For a separate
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
