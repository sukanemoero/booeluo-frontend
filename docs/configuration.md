# Configuration

## Launch mode

Use the same local configuration for both modes. Commands in this guide
require the launcher in this revision; for earlier checkouts, follow the
configuration guide at that revision.

| Command | Mode |
|---|---|
| `corepack yarn dev` | Offline (default) |
| `corepack yarn dev --live` | Live |
| `corepack yarn config:check` | Offline configuration validation |
| `corepack yarn config:check --live` | Live configuration and token-file validation |
| `corepack yarn preview` | Built offline preview |
| `corepack yarn preview --live` | Built live preview |

The exact flag `--live` is the sole mode opt-in for these commands. Do not
use values such as `--live=true` or pass duplicate or other flags. Select
ports and files through the existing launch settings below. Restart to change
modes; a live failure never falls back to offline data. Without the flag, no
gateway is created and no token files are read. Static Compose remains offline
only and rejects extra launch arguments.

Remove `dataSource` from source YAML. Legacy YAML/JSON containing a valid
`dataSource.mode` is still accepted without rewriting the file, but the saved
value does not enable or disable Live Mode. The launcher generates the existing
public runtime `dataSource.mode` from the command. Invalid legacy values or
unknown keys still fail validation. The tracked public JSON remains a valid
offline runtime fixture.

## YAML configuration (preferred)

### Local files

Complete [Getting started](../README.md#getting-started) before launching.
The tracked `conf/frontend.yaml` is a template and the launcher fallback
for unconfigured or automated offline use, not a file to customize.

From the repository root, create local files only if missing:

```bash
if [ ! -e conf/frontend.local.yaml ] && [ ! -L conf/frontend.local.yaml ]; then
  cp conf/frontend.yaml conf/frontend.local.yaml
fi
corepack yarn init:env
```

Stop on failure and check that both local files are regular, non-symlink
files. Edit them with `vi .env` and `vi conf/frontend.local.yaml`.
Set `BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml` in the existing
`.env` key. Clear a stale shell override with
`unset BOOELUO_WEB_CONFIG_FILE` when using this dotenv selection.
Do not edit tracked templates or overwrite an existing local file. An existing
JSON configuration stays selected until explicitly changed; preserve its
settings when migrating to a local YAML. JSON remains a public-config format,
and the optional private `backend` block is YAML-only.

### Configure Live Mode

In the local YAML, retain all app and module settings and uncomment or add
the backend mapping below. Use actual API and token paths from your backend
installation. The backend mapping is not needed for offline use.

The supported YAML subset is deliberately bounded: indentation-based mappings, scalar lists, booleans, integers, strings (plain or quoted), null, comments, and JSON-compatible scalar flow lists. Duplicate keys, anchors, aliases, tags, merge keys, directives, multiline scalars, tab indentation, invalid indentation and non-schema keys reject. It is not a general YAML processor. The file must be a regular non-symlink file of at most 64 KiB. The existing strict module validators and schemaVersion 1 are unchanged.

```yaml
# Within the full local configuration; retain all other fields.
backend:
  url: http://127.0.0.1:46273
  clientTokenFile: ../booeluo/deploy/secrets/api_client_token
  # Optional administrator credential (read-only by default):
  # adminTokenFile: /absolute/path/to/api_admin_token
```

The launcher separates the private backend block from the public configuration before validating and serving the browser snapshot. `backend.url` must be explicit HTTP numeric loopback with a non-recursive port. Token-file paths may be absolute or relative to the frontend checkout root (not the YAML directory or the shell working directory). The same rule applies to shell API overrides. Files must be regular and non-symlink; both the resolved path and its real filesystem location must be outside the frontend checkout. No inline tokens are accepted. The example filenames are illustrative; use your existing backend token files. The optional admin token is scoped to allowlisted diagnostics and operational reads by default. The gateway is for a trusted local operator, not a multi-user login or remotely exposed administrator console. Do not share local configuration files.

Existing shell API variables override the matching YAML fields: `BOOELUO_API_URL`, `BOOELUO_API_CLIENT_TOKEN_FILE`, `BOOELUO_API_ADMIN_TOKEN_FILE`. Unset stale exports to use YAML exclusively. These API variables are not accepted in the root `.env` literal allowlist. The shell-only admin-write flag below is separate from them. `config:check --live` verifies configuration and configured token files without contacting the backend; `/health/live` and service endpoints verify connectivity independently.

Run `corepack yarn config:check --live` with the intended local file selected.
Only after it reports `mode=live`, start `corepack yarn dev --live`.
For offline use, omit `--live` from both commands.

### Explicit local admin writes (optional)

With a configured admin token and a trusted, direct loopback Live Mode launch,
set `BOOELUO_WEB_ADMIN_WRITES=1` in the launch command environment to enable
only the explicitly allowlisted operational and managed AI mutations. Unset it or set `0` to restore read-only administration.
Other values fail validation. This setting is shell-only, not a root `.env`
key, YAML field or browser configuration field. Restart the gateway after
changing it. The diagnostic response exposes only an opt-in boolean and the
already allowed loopback backend address; it does not establish user identity.
Never expose an enabled gateway to untrusted local processes or remote users.
Backend authorization, writeback guards and policy still apply. Client-scoped
metadata, job and asset transfer approval actions have separate backend
permission checks and do not become admin writes.

Stop the read-only gateway first. With the intended local Live Mode file
selected and its admin token configured, validate the write-enabled launch:

```bash
BOOELUO_WEB_ADMIN_WRITES=1 corepack yarn config:check --live
```

After validation succeeds and reports `mode=live`, run in the same terminal:

```bash
BOOELUO_WEB_ADMIN_WRITES=1 corepack yarn dev --live
```

To return to read-only administration, stop the gateway and restart with
an explicit disabled value, even if a previous shell export is still set:

```bash
BOOELUO_WEB_ADMIN_WRITES=0 corepack yarn dev --live
```

The same server-side opt-in applies to the built local preview. Keep it disabled
for ordinary browsing and monitoring. Check the authorized
`/v1/frontend/diagnostics` response for `admin_writes_enabled`; it indicates
local admission configuration, not backend permission or user identity. See
[Security](../SECURITY.md) for the trust boundary.

## Launch settings: root .env

| Variable | Default |
|---|---|
| COMPOSE_PROJECT_NAME | booeluo-frontend |
| BOOELUO_WEB_IMAGE_TAG | 0.3.0-offline |
| BOOELUO_WEB_BIND_HOST | 127.0.0.1 |
| BOOELUO_WEB_HOST_PORT | 3000 |
| BOOELUO_WEB_DEV_PORT | 5173 |
| BOOELUO_WEB_CONFIG_FILE | ./conf/frontend.yaml |

Only these exact keys are accepted. Literal nonempty values, no expansions/commands/duplicates; shell values override `.env`, then launcher defaults. For normal installation, set `BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml` in `.env`; the shell override is intended for deliberate one-off selections. The fallback shown in the table is a tracked template, not the recommended local configuration. Relative paths resolve from the repository root. An explicitly selected missing file fails closed. Ports must be 1024..65535; the Compose project uses the isolated frontend namespace. `CONTAINER_ENGINE` is a shell-only `docker`/`podman` choice. The wrapper strips ambient Compose overrides and uses its explicit empty env file.

## Public runtime settings

The validated public schema keeps `schemaVersion`, `app` (name, zh-TW locale, theme, initial route), `dataSource.mode` (`offline` or `live`), and the existing library, upload, search, analysis, jobs and mandatory system module bounds. See `src/features/*/config.ts` for exact validators. No module flag implies authorization. Only theme may be persisted in browser storage. Configuration is frozen; changing it requires restart, not a browser preference override.

## Frontend motion

Motion is a source-level interface configuration, not a YAML, JSON or
environment setting. All effects are enabled in this branch. The operating
system's reduced-motion preference takes precedence without any additional
Settings control.

For development or local evaluation, open `src/core/motion.ts`:

```bash
vi src/core/motion.ts
```

| Setting | Purpose |
|---|---|
| `motionFlags.enabled` | Enable/disable all visual motion. |
| `motionFlags.effects` | Enable/disable individual effects independently. |
| `motionTiming` | Delays, durations, local guard windows and effect-specific timing (milliseconds). The inspector slide distance is in pixels. |
| `motionEasing` | Shared easing curves. |
| `motionLimits` | Queue list reflow bounds (rows and pixels). |
| `motionPolicy` | Documents the implemented guarded/visual-only classification; not a runtime policy selector. |

For example, set `motionFlags.enabled` to `false` to disable all motion,
or set only `motionFlags.effects.tabs` to `false` for the shared wrapping
tab indicators. The inspector's content slide is separately controlled by
`inspectorTab`. Similarly, ordinary page entry uses `page`, whereas the
retained viewer route uses `viewer`. Keep every other field unchanged when
testing a single switch.

Changes require a new application load and, for a built preview or container,
a rebuild. Do not put these keys in `.env` or runtime configuration. Follow
[Motion acceptance](testing.md#motion-acceptance) for a safe off/on comparison.
The workstation adds `workspace` (guarded image-focus and floating information-pane layout), `overlayControl`
(preview button visibility), `scrollbar` (native thumb visibility transition),
`reveal` (bounded presentation batching and fade) and `resize` (section
height motion). The standalone floating Fit reset reuses the `mediaViewport`
transform and delay; either the `viewer` or `mediaViewport` off switch skips
this visual-only animation. Both pane toggles now start layout immediately,
preserving the image-space zoom and center; no preliminary Fit timing
or overlap parameter is used. The single workspace guard covers layout
only. The `mediaViewport` off switch does not affect enabled layout motion.
The workspace switch does not disable the focus feature;
it only removes its transition and local visual guard. The floating pane also
respects the `viewer` switch. Both pane transitions reuse the workspace delay,
layout duration, panel fade and cooldown; the floating guard excludes detail
navigation and close. Disabling reveal
removes its batching delay, not image decoding or access checks. The scrollbar
switch removes its visual transition while retaining native scrolling and the
visibility hint.

These switches do not alter request coalescing, write protection, backend
permissions or upload/processing state. Theme remains the only persisted
browser preference.

## Serving and container behavior

`/runtime-config.json` remains a fixed same-origin JSON API with no-store; the browser never parses YAML or sees `backend` configuration or token paths. Private config directories, YAML files, local JSON and generated snapshot directories are denied as static paths. Vite dotenv discovery remains disabled. The built bundle does not require a selected runtime config at build time.

Use the provided Compose wrapper (`corepack yarn up`); it validates Offline Mode, writes a unique public JSON snapshot beneath ignored `.artifacts/runtime-config-*`, and mounts that snapshot read-only in the static Nginx container. Do not mount the source YAML directly. Recreate the container after changes. Generated snapshots contain public data only; remove obsolete ones manually only after their containers are down. Live Mode requires the loopback host gateway; static container mode is not a substitute. `/healthz` indicates frontend HTTP liveness only.

Never place credential values, private provider endpoints or token-file paths in browser configuration, logs, browser storage, screenshots, or build artifacts.

The parity and managed AI candidates reuse the existing admin-write opt-in
for reviewed knowledge, storage, lifecycle, writeback and management mutations.
No new environment flags or default-on writes are introduced.


## Managed AI management

No new frontend configuration key or provider credential environment variable
is needed. Use the existing Live Mode private backend block and optional
adminTokenFile. The existing shell-only `BOOELUO_WEB_ADMIN_WRITES=1` also
permits the enumerated managed AI mutations (including credential PUT,
configuration and test POSTs) when the backend supports them. With no flag,
admin reads remain available and mutation controls are disabled.
Master key, destination allowlist, native budget policy and runtime enablement
are backend deployment settings; they are never added to public frontend
runtime configuration. Provider API keys are submitted only to the explicit
write-only credential endpoint and are not stored in the browser.


## Managed connection vault (unverified candidate)

The dedicated `/system/connection` page is opened using the gear at the right
of the **Server Status** page title. The existing top-bar status link still opens
the system workspace. Offline Mode and legacy YAML Live Mode remain supported;
the gear shows setup instructions when managed mode is not enabled.

Managed Live Mode is explicit: on a trusted POSIX host, select a key provider
in the shell, then launch with `--live`. The default vault directory is the
repository root's `.vault/` (create it with mode 0700 before provisioning).
`BOOELUO_WEB_VAULT_DIR` optionally overrides it with a canonical external path.
Only that designated directory may reside inside the checkout; other local
paths, symlink aliases and private identity files remain prohibited. `BOOELUO_WEB_VAULT_KEY_PROVIDER` selects `passphrase` (the backward-compatible default),
`secret-service`, or `secret-file`. The file providers also require
`BOOELUO_WEB_VAULT_IDENTITY_FILE`. These are not dotenv or browser settings. The
vault is independent of the backend's own Managed AI credential registry.
It stores at most 16 named connection profiles (URL, Client Token, optional
Admin Token), including the selected profile, in a versioned encrypted
file. All profile edits require the observed vault revision. No token is
returned by the management API. The backend URL remains numeric loopback
HTTP; this is not remote HTTPS support or multi-user authentication.

### Initialize a disposable vault (manual unlock)

Use matching age and age-keygen **v1.3.2 or v1.4.0** from a trusted
installation. See [Toolchain and platform installation](#toolchain-and-platform-installation)
for Linux distribution and macOS installation options, pinned upstream
binaries, and platform limitations. Verify both reported versions before
continuing.
Upstream age 1.3 introduced native hybrid ML-KEM-768 + X25519 keys, but
requires explicit `-pq` at key generation; 1.4 defaults to PQ. Use `-pq`
on both versions. See the [upstream releases](https://github.com/FiloSottile/age/releases).
The launcher rejects other tool versions, mismatched versions, and non-PQ
identities/recipients. In 1.4 it also requests the upstream PQ-only policy;
that environment setting was not available in 1.3.2.
For a fresh vault, create `.vault` in the repository and keep the identity and
its recovery files outside the checkout. In Bash or Zsh, run:

```bash
age --version
age-keygen --version
umask 077
set -o pipefail
VAULT_ROOT="$(mktemp -d "$HOME/.booeluo-vault-test.XXXXXX")"
mkdir -m 700 .vault "$VAULT_ROOT/keys" "$VAULT_ROOT/backups"
age-keygen -pq | age -p -o "$VAULT_ROOT/keys/identity.age"
export BOOELUO_WEB_VAULT_KEY_PROVIDER=passphrase
unset BOOELUO_WEB_VAULT_DIR
export BOOELUO_WEB_VAULT_IDENTITY_FILE="$VAULT_ROOT/keys/identity.age"
```

Stop if any command fails. Choose a strong, unique passphrase and keep it
recoverable independently of the encrypted files. No plaintext identity file
is intentionally written. The generated identity must stay outside the checkout and the vault. All vault
and identity paths must be canonical, operator-owned, non-symlink and private
(files 0600, directories 0700). Only the designated `.vault` directory and its
approved ciphertext/locator/lock files may reside inside the checkout. Do not overwrite an existing identity
or regenerate one to recover an existing vault. Record the two private paths
locally so the same vault can be reopened. Keep a protected, independent
backup of the identity. The passphrase-encrypted identity is protected by
age's symmetric password-based encryption, while the profile ciphertext
uses the native hybrid PQ recipient.

Keep the existing local frontend configuration and environment selection.
Start in the same trusted interactive terminal:

```bash
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn config:check --live
corepack yarn dev --live
```

The managed config check only checks paths and tool versions, not decryption
or connectivity. For manual unlock, enter the identity passphrase into age in the
terminal. Open the printed numeric-loopback URL and go to System → the gear
at the right of Server Status (or `/system/connection`). Initialize Vault,
then add a connection with the actual Processing API URL and Client Token.
Optionally supply the Admin Token. If the launcher already has the legacy
backend URL and external Client Token file, the explicit import action can
copy that fixed configuration instead; it never deletes the original files.

Save the profile, explicitly test its connection if desired, then choose
**Apply & reconnect**. The probe uses only the fixed liveness/jobs/workers
read endpoints and returns bounded status observations. It does not verify
inference or grant permission. No provider calls or uploads are made.

The Apply & reconnect action is a controlled in-process gateway reload,
not a process restart. The already-unlocked registry is used; no private
identity or passphrase is requested again. The manager validates the new
fixed upstream and saves the selected profile atomically before publishing
a new public runtime namespace. A full reload of the initiating browser
document creates a fresh app scope. Other tabs remain on the old namespace,
which rejects API, upload, media and event requests. Old read streams close.

The initiating tab must settle its upload queue and uncertain deletion
operations before applying. The gateway rejects apply while any admitted
write request (including uploads or POST queries) or connection probe is in
flight. If a write was disconnected before completion or returned a server
error, explicitly reconcile it against the original backend before
acknowledging the uncertainty. The gateway cannot observe unsent files or
unresolved business state in other tabs; the operator must check those
before confirming. Never reload another tab automatically or replay an
old request on the new target. If apply has an uncertain result, inspect the
saved state in a fresh document instead of blindly submitting again.

Replacing or removing the running profile's credentials stops new proxied
requests until an explicit apply; it cannot recall already dispatched
requests or revoke tokens at the backend. Disconnect uses the same guarded
apply action with no active profile. Locking clears the manager's references
to the unlocked registry and stops new proxied requests; restart in a trusted
environment to unlock again. In-flight writes and JavaScript heap copies
are not guaranteed to be erased by lock.

The ordinary client/admin route allowlists and backend authorization still
apply. The same separate shell admin-write opt-in is required for backend
admin mutations; adding an Admin Token does not enable it. To return to
legacy Live Mode, stop and unset all three vault variables (`BOOELUO_WEB_VAULT_DIR`, `BOOELUO_WEB_VAULT_KEY_PROVIDER`, `BOOELUO_WEB_VAULT_IDENTITY_FILE`). Do not delete the vault
or identity. Offline Mode never opens either private path.

### Automatic Unlock (desktop Secret Service)

Automatic unlock is optional. It stores the native PQ identity in the
current user's system keyring using libsecret/Secret Service; there is no
separate vault passphrase to enter on every start. The desktop keyring
must be available and unlocked, and may itself prompt through its normal
UI. It is not protection against software running as that logged-in user.

Install matching age tools and the Secret Service CLI for your distribution
using [Toolchain and platform installation](#toolchain-and-platform-installation).
For example, Fedora packages the CLI in libsecret, Debian/Ubuntu in
libsecret-tools, and Arch in libsecret. Verify `command -v secret-tool` and
that your logged-in desktop session has a working Secret Service provider.
Use manual unlock if no desktop keyring is available; native macOS Keychain
and Windows Credential Manager are not implemented.

Use a fresh private directory; do not point initialization at an existing
manual vault. In the same logged-in desktop session, run:

```bash
umask 077
mkdir -m 700 .vault
unset BOOELUO_WEB_VAULT_DIR
unset BOOELUO_WEB_VAULT_IDENTITY_FILE
export BOOELUO_WEB_VAULT_KEY_PROVIDER=secret-service
corepack yarn vault:maintenance init-keyring
corepack yarn config:check --live
corepack yarn dev --live
```

Stop on error. The explicit init command generates a native hybrid PQ key
and stores it under a fresh random item identifier; the private
keyring.json file contains only the locator and a public recipient digest,
not a key or password. Initialization refuses an existing locator or vault
ciphertext. An interrupted setup may leave an unused keyring item; inspect
the keyring before any manual removal. No startup or lookup failure creates
or substitutes a key, and no missing desktop service falls back to a raw
identity file. Keep the selected provider environment for later launches (and the directory
variable only if overriding `.vault`); subsequent starts do not run
init-keyring again.

In the Connection Settings workspace the selected unlock mode is displayed.
Use Initialize Vault, add or import profiles, and choose Apply & reconnect.
The current page reloads on a successful apply. The system keyring remains responsible for unlocking
its own collection.

Before relying on the vault, stop the gateway and create a separate encrypted
recovery copy of the private identity in a new protected directory outside
the vault and checkout. Choose a strong unique recovery passphrase when
age prompts. This passphrase is for recovery, not normal desktop startup.

```bash
mkdir -p -m 700 "$HOME/.config/booeluo-frontend/recovery"
corepack yarn vault:maintenance export-identity "$HOME/.config/booeluo-frontend/recovery/identity.age"
```

Back up the ciphertext independently. If the keyring is lost, select the
recovery identity with the passphrase provider and restore the ciphertext
to a fresh directory. A ciphertext backup by itself is not enough.

To migrate an existing manual vault, first initialize a separate fresh
keyring vault as above (do not initialize its ciphertext through the UI).
Then select the **old** vault directory and its original key provider and
identity environment, and run:

```bash
corepack yarn vault:maintenance rotate-keyring /absolute/new-keyring-vault
```

The new directory must already have keyring.json and must not contain
credentials.age. This re-encrypts the original registry for the new native
PQ key. Stop all vault users first. Verify the new launch and recovery backup
before retiring the old encrypted identity or vault. Never delete the only
recoverable key.

### Copy an existing vault to the repository

Stop all processes using the original vault, preserve its current key-provider
and directory exports, and run from the repository root:

```bash
corepack yarn vault:maintenance copy-to-repo
unset BOOELUO_WEB_VAULT_DIR
corepack yarn dev --live
```

Run the last two commands only after a successful copy. The destination
`.vault` must not exist. This verifies the original encrypted registry and
copies only ciphertext and, for Secret Service, its locator metadata. It does
not copy a private key or the writer lock, generate a replacement identity,
or delete the original. Preserve the original until the new location is
verified, and keep an independent recovery backup. If the copy fails or leaves
a partial destination, inspect it before launching; no existing destination
is automatically replaced.

The repository directory is ignored by Git, excluded from the Docker build
context, and denied by the static HTTP policies and Vite filesystem rules.
Do not force-add it, copy it into public or dist, or mount it into static
Nginx. The explicit external directory override remains supported. Offline and
legacy launches do not automatically opt in just because the directory exists.

### Automatic Unlock (protected secret file / headless preparation)

The separate secret-file provider reads one native PQ identity from an
operator-supplied file; it does not require a desktop session or TTY. A
future Docker/Podman live deployment can mount that identity as a read-only
secret, owned by the process user with mode 0400 or 0600. It must be a
bounded regular non-symlink file outside the frontend checkout and outside
the writable vault directory. A public/readable-by-group secret or a
symbolic-link mount is rejected. Do not put raw identities into environment
values, the image, repository, Compose YAML, or writable vault volume.

For a new headless vault, provision a fresh native identity in a trusted
external secret location using restrictive permissions; the operator owns
the secret distribution and backup:

```bash
umask 077
age-keygen -pq -o /absolute/private-secrets/booeluo.identity
export BOOELUO_WEB_VAULT_KEY_PROVIDER=secret-file
export BOOELUO_WEB_VAULT_IDENTITY_FILE=/absolute/private-secrets/booeluo.identity
export BOOELUO_WEB_VAULT_DIR=/absolute/private-vault
corepack yarn config:check --live
corepack yarn dev --live
```

Create the two private directories first, substitute actual canonical paths,
and stop on error. For a previously populated vault, select the original
provider and rotate to a fresh directory and a separately provisioned
native secret file:

```bash
corepack yarn vault:maintenance rotate-secret-file /absolute/new-vault /absolute/new-secret
```

This prepares a noninteractive key provider only. The existing static
Compose/Nginx deployment remains offline; no new container listener, gateway
exposure, network policy, or live Compose service is introduced here.
Do not mount the host user's session D-Bus socket into a container. Do not
share a writable vault across containers, PID namespaces, hosts, or
concurrent processes. Stale-lock recovery must run in the same PID
namespace as the original writer after all vault users are stopped.

### Backup, restore and rotate

Stop all processes using the vault before maintenance. With the same vault
environment, create a new encrypted backup file in a separate private
directory:

```bash
corepack yarn vault:maintenance backup "$VAULT_ROOT/backups/credentials.age"
```

The backup contains the existing ciphertext, not plaintext. Restore to a
fresh empty private vault directory with a matching identity. Use the
passphrase provider and matching encrypted recovery identity, or a matching
protected native secret file; set `BOOELUO_WEB_VAULT_DIR` to the fresh directory
first. The keyring-backed original locator is not copied automatically.

```bash
corepack yarn vault:maintenance restore "$VAULT_ROOT/backups/credentials.age"
```

To rotate, create a new passphrase-protected native PQ identity and a fresh
private vault directory. Leave the current vault and identity selected in
the environment, then run:

```bash
corepack yarn vault:maintenance rotate /absolute/new-vault-directory /absolute/new-identity.age
```

Substitute actual canonical paths. Rotation decrypts the old vault and
writes new ciphertext using the new identity; neither old file is removed.
Verify the restored/rotated launch before changing the selected paths or
retiring old backups.

### Interrupted terminal or writer lock

An interrupted passphrase prompt should not create a new writer lock:
the launcher acquires it only after validating the decrypted identity,
before reading the vault. A process interrupted after acquisition can still
leave a stale lock. Stop all frontend and maintenance processes using this
vault, inspect the recorded PID, and explicitly recover only a dead writer:

```bash
cat "${BOOELUO_WEB_VAULT_DIR:-$PWD/.vault}/.writer.lock"
ps -p "$(cat "${BOOELUO_WEB_VAULT_DIR:-$PWD/.vault}/.writer.lock")" -o pid,stat,comm
corepack yarn vault:maintenance recover-lock
```

The recovery command refuses a live/reused PID or ambiguous metadata. It
never decrypts, deletes or replaces the vault or identity. Do not run
recovery concurrently with other launches or recovery processes.

If the password prompt exits unexpectedly when launched through Yarn,
try a direct terminal invocation from the repository root (after installing
the pinned dependencies). First check identity decryption without exposing
the plaintext:

```bash
age -d "$BOOELUO_WEB_VAULT_IDENTITY_FILE" > /dev/null
```

If that succeeds, run the same development entrypoint directly to avoid
the package-script shell while troubleshooting terminal job control:

```bash
node --experimental-strip-types scripts/dev.ts --live
```

Do not use an environment variable, shell argument, log or clipboard to
supply the passphrase. If direct age decryption fails, fix that issue before
retrying the frontend; never regenerate the identity as a fallback.

The encrypted file is not a signature proving who wrote it: local filesystem
ownership and protection remain required. Do not use this candidate on an
untrusted shared host. No Windows, container Live Mode, remote listener, or PQ TLS transport is added. Desktop Secret Service and protected secret-file providers are explicit local options.

### Acceptance status

This implementation, including the new key providers, has not been built,
typechecked, unit-tested, or browser/live-tested at delivery. The owner requested local testing rather
than test execution in the editing session. Use disposable profiles and
synthetic data first, and verify guarded apply, active/uncertain-write refusal, lock/restart, wrong-passphrase failure,
no credential readback, stale-tab rejection, old YAML compatibility,
backup/restore and actual backend health before relying on it.


## Toolchain and platform installation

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
