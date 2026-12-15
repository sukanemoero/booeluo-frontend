# booeluo frontend

Standalone browser workspace for [booeluo](https://github.com/sukanemoero/booeluo)
and its Moebooru image collection. Browse, upload, organize and search images;
follow processing jobs and manage supported backend capabilities.

> **Alpha.** Use main for normal installation; dev and feature branches are
> integration candidates. Follow the instructions for your checked-out
> revision. See [verification](docs/verification.md) for acceptance limits.

## Requirements and installation

Install only the tools required for the mode you intend to use.

| Dependency | Required for | Version / purpose |
|---|---|---|
| Git | All modes (source checkout) | Clone and update the repository |
| Node.js | All modes (local launcher/build) | 24.18.0 pinned; package engine >=22.12.0 and <27 |
| Corepack | All modes | Runs the project-pinned Yarn 4.19.0 |
| booeluo backend | Live Mode only | Compatible Processing API and existing Client Token |
| age + age-keygen | Encrypted Vault only | Matching 1.3.2 or 1.4.0; native hybrid PQ keys |
| secret-tool + Secret Service | Linux desktop automatic unlock only | libsecret CLI and a working user-session keyring |
| Docker or Podman + Compose | Optional static container deployment | Offline Mode only |

React, TypeScript, Vite and other JavaScript dependencies are installed by
Yarn from the committed lockfile. You do not need Go, a database, a model
account, age or Docker just to run the offline frontend.

### Install Git and Node.js

Choose the row for your system. Install Git if it is not already available.

| System | Git installation |
|---|---|
| Fedora | `sudo dnf install git` |
| Debian / Ubuntu / Linux Mint | `sudo apt update && sudo apt install git` |
| Arch / Manjaro | `sudo pacman -S git` (keep your system updated normally) |
| macOS | `xcode-select --install` or `brew install git` with [Homebrew](https://brew.sh/) |
| Windows | [Git for Windows](https://git-scm.com/install/windows) or use WSL 2 below |

For other distributions, see [Git installation](https://git-scm.com/install/).

Install Node.js **24.18.0** using the
[official versioned downloads](https://nodejs.org/download/release/v24.18.0/)
for your OS/CPU, or a version manager such as [nvm](https://github.com/nvm-sh/nvm)
on Linux/macOS/WSL. If nvm is already installed:

```bash
nvm install 24.18.0
nvm use 24.18.0
```

On macOS the official .pkg installer is available; on Windows use the
matching .msi installer. On Linux the official archive or a version manager
avoids relying on a distribution's potentially different Node.js version.
Verify downloaded distributions using the upstream checksums/signatures.

Node.js 24's official distribution includes Corepack, but some distribution
packages omit it. If `corepack --version` fails, install it using npm from
your selected Node installation (prefer a user-owned toolchain):

```bash
npm install --global corepack
```

See [Corepack installation](https://github.com/nodejs/corepack#how-to-install)
for installation-specific conflicts. Enable its Yarn shim, used by nested
project scripts:

```bash
corepack enable
git --version
node --version
corepack --version
```

After cloning, `corepack yarn --version` should report 4.19.0; Corepack
obtains the pinned Yarn version from package.json. Do not install a separate
global Yarn or replace the lockfile. Stop on failed commands or unexpected
versions.

### Install encryption tools (optional)

Skip this section for Offline Mode or legacy YAML Live Mode.

| System | age + age-keygen | Desktop automatic unlock |
|---|---|---|
| Fedora | `sudo dnf install age` | `sudo dnf install libsecret` |
| Debian / Ubuntu / Linux Mint | `sudo apt update && sudo apt install age` | `sudo apt install libsecret-tools` |
| Arch / Manjaro | `sudo pacman -S age` | `sudo pacman -S libsecret` |
| macOS | `brew install age` or upstream binaries | Not implemented for macOS Keychain; use manual unlock |
| Windows | Use Linux under WSL 2 for Managed Vault | Native Windows vault/keyring is not implemented |

A Linux desktop must also have an active Secret Service implementation,
such as GNOME Keyring or a compatible KDE/KWallet or KeePassXC setup.
Installing the CLI alone does not provide an unlocked keyring. If the
session has no working Secret Service, select manual unlock instead.

**Check age versions before configuring the vault:**

```bash
age --version
age-keygen --version
```

Both must report the same admitted version (1.3.2 or 1.4.0). A distro
package can be older or newer than the admitted versions; do not bypass
the check. If unavailable, download a matching OS/CPU archive from
[age 1.3.2](https://github.com/FiloSottile/age/releases/tag/v1.3.2) or
[age 1.4.0](https://github.com/FiloSottile/age/releases/tag/v1.4.0).
Verify the archive against the upstream release checksum/proof, extract it,
and place the included age and age-keygen executables in a trusted directory
on PATH (for example ~/.local/bin on Linux/macOS). Ensure both resolve to
the intended installation, not a mixed pair of binaries. For automatic
unlock, also run `command -v secret-tool`.

### Windows and platform limits

Offline/legacy use on native Windows is not covered by current acceptance.
The Managed Vault launcher explicitly requires POSIX filesystem ownership
and permissions; native Windows vault support is absent. For a Linux-based
evaluation on Windows, install [WSL 2](https://learn.microsoft.com/en-us/windows/wsl/install)
from an administrator PowerShell with `wsl --install`, then follow the
chosen Linux distribution's instructions inside WSL. Keep the repository
and vault on the Linux filesystem, not a Windows-mounted drive. The
backend must be reachable at numeric loopback from the actual launcher
environment. WSL and macOS vault integration have not been acceptance-tested;
the provider table describes intended modes, not verified platform support.

For optional container evaluation, install
[Docker Engine/Desktop with Compose](https://docs.docker.com/compose/install/)
or [Podman](https://podman.io/docs/installation) with a working Compose
provider. See [Containers](#containers).

## Quick start

After installing the required tools:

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

### Encrypted Vault (Linux desktop automatic unlock)

The vault encrypts connection profiles and both tokens using age's hybrid
ML-KEM-768 + X25519 recipient. Use matching age and age-keygen 1.3.2 or 1.4.0.
The system keyring holds the private key; no separate password is required
after the keyring is unlocked.

**1. Configure the key source**

Install the age and Secret Service tools for your distribution as described
in [Requirements and installation](#requirements-and-installation), then run
these commands from a trusted logged-in desktop terminal:

```bash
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

### Encrypted Vault (manual unlock)

For Linux without Secret Service, macOS evaluation, or a terminal-only
installation, use the passphrase provider. Install matching age tools first.
In Bash or Zsh, create a fresh private directory and a password-encrypted
native PQ identity:

```bash
umask 077
set -o pipefail
VAULT_ROOT="$(mktemp -d "$HOME/.booeluo-vault.XXXXXX")"
mkdir -m 700 "$VAULT_ROOT/vault" "$VAULT_ROOT/keys"
age-keygen -pq | age -p -o "$VAULT_ROOT/keys/identity.age"
```

Choose and securely record a strong passphrase. Stop on any failure; never
overwrite an existing identity or reuse a new key for existing ciphertext.

```bash
export BOOELUO_WEB_VAULT_DIR="$VAULT_ROOT/vault"
export BOOELUO_WEB_VAULT_KEY_PROVIDER=passphrase
export BOOELUO_WEB_VAULT_IDENTITY_FILE="$VAULT_ROOT/keys/identity.age"
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn dev --live
```

Enter the passphrase in the terminal, then follow the same Connection
Settings workflow. Save the non-secret directory and identity paths for
later starts. Do not regenerate the key. The protected secret-file provider
is also available for noninteractive use; see
[headless setup](docs/configuration.md#automatic-unlock-protected-secret-file--headless-preparation).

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

Complete the local configuration-file setup in the Legacy Live Mode section first; no backend mapping or token files are required for the offline container. For a separate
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
