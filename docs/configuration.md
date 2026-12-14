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
