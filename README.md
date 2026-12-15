# booeluo frontend

Standalone browser workspace for [booeluo](https://github.com/sukanemoero/booeluo)
and Moebooru. Browse, upload, organize and search images; follow processing
jobs and manage backend capabilities.

> **Alpha.** Use main for normal installation; dev and feature branches are
> integration candidates. Follow the instructions for your checked-out revision.

## Requirements and installation

- [Node.js 24.18.0](https://nodejs.org/download/release/v24.18.0/) (pinned).
- [Corepack](https://github.com/nodejs/corepack) and Yarn 4.19.0 (project-pinned).
- A compatible [booeluo backend](https://github.com/sukanemoero/booeluo) for Live Mode only.
- Optional: age, Secret Service, or Docker/Podman with Compose.

If Corepack is missing, install it with npm from your selected Node toolchain:

```bash
npm install --global corepack
```

Then enable its shim and install the project dependencies from the repository root:

```bash
corepack enable
corepack yarn --version
corepack yarn install --immutable
```

Expect Yarn 4.19.0. Do not install a separate global Yarn or change the lockfile.
React, Vite and TypeScript are installed automatically.

### Install encryption tools (optional)

Encrypted Vault requires matching **age and age-keygen 1.3.2 or 1.4.0**.
For Linux desktop automatic unlock, install the Secret Service CLI too.

| System | Install |
|---|---|
| Fedora | `sudo dnf install age libsecret` |
| Debian / Ubuntu | `sudo apt install age libsecret-tools` |
| Arch | `sudo pacman -S age libsecret` |
| macOS | `brew install age` (manual unlock) |

Check `age --version` and `age-keygen --version`. If the packaged version is
not supported, use the matching [upstream release](https://github.com/FiloSottile/age/releases).
A working, unlocked Secret Service keyring is required for automatic desktop
unlock; the CLI alone is not enough. Native Windows vault support is absent.
See [platform notes](docs/configuration.md#toolchain-and-platform-installation).

## Quick start

```bash
corepack yarn dev
```

Open the printed URL (default http://127.0.0.1:5173).
Offline Mode does not require a backend, token or encryption tools.

## Live Mode: encrypted connections

### Linux desktop (automatic unlock)

Run once for a **new** vault from the repository root:

```bash
umask 077
mkdir -m 700 .vault
unset BOOELUO_WEB_VAULT_DIR BOOELUO_WEB_VAULT_IDENTITY_FILE
export BOOELUO_WEB_VAULT_KEY_PROVIDER=secret-service
corepack yarn vault:maintenance init-keyring
```

Stop if any command fails. If a vault already exists, do not initialize it
again; see [migration and recovery](docs/configuration.md#copy-an-existing-vault-to-the-repository).

For this and later launches:

```bash
export BOOELUO_WEB_VAULT_KEY_PROVIDER=secret-service
corepack yarn dev --live
```

Open **Server Status → gear → Connection Settings**, initialize the vault if
needed, add your backend URL and Client Token (optional Admin Token), test,
and select **Apply & reconnect**. The current page reloads without restarting
the server. Finish pending uploads and reconcile uncertain writes first.

The default `.vault/credentials.age` and `.vault/keyring.json` are local,
Git-ignored files excluded from the static server and container build.
The private key stays in the system keyring. An explicit
`BOOELUO_WEB_VAULT_DIR` still overrides the default directory.
Keep an independent encrypted identity backup and ciphertext backup.

Other modes: [manual unlock](docs/configuration.md#initialize-a-disposable-vault-manual-unlock),
[headless secret file](docs/configuration.md#automatic-unlock-protected-secret-file--headless-preparation),
or [legacy YAML + external token files](docs/configuration.md#configure-live-mode).
The vault uses hybrid ML-KEM-768 + X25519 encryption at rest.

## Other commands

| Command | Purpose |
|---|---|
| `corepack yarn config:check --live` | Validate configuration |
| `corepack yarn build && corepack yarn preview --live` | Built local preview |
| `corepack yarn up` / `corepack yarn down` | Static offline container |
| `corepack yarn check` | Development checks |

The static Docker/Podman deployment is offline only; see
[container setup](docs/configuration.md#serving-and-container-behavior).
The live gateway is local and loopback-only. Never expose it publicly or
commit credentials. Admin writes require a separate explicit shell opt-in.

## Documentation

[Configuration](docs/configuration.md) ·
[Backend integration](docs/backend-integration.md) ·
[Architecture](docs/architecture.md) ·
[API contracts](docs/api-contracts.md) ·
[Security](SECURITY.md) ·
[Testing](docs/testing.md) ·
[Verification](docs/verification.md) ·
[Decisions](docs/decisions.md)

The package is private and marked UNLICENSED.
