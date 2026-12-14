# Configuration

## YAML configuration (preferred)

The launcher defaults to `conf/frontend.yaml`. Copy it to `conf/frontend.local.yaml` and edit the copy. An existing `.env` that selects JSON continues to select it until explicitly changed. Existing JSON files are accepted for public runtime settings; the optional private `backend` block is YAML-only. There is no automatic migration or overwrite of user configuration.

The supported YAML subset is deliberately bounded: indentation-based mappings, scalar lists, booleans, integers, strings (plain or quoted), null, comments, and JSON-compatible scalar flow lists. Duplicate keys, anchors, aliases, tags, merge keys, directives, multiline scalars, tab indentation, invalid indentation and non-schema keys reject. It is not a general YAML processor. The file must be a regular non-symlink file of at most 64 KiB. The existing strict module validators and schemaVersion 1 are unchanged.

```yaml
# Within the full local configuration; retain all other fields.
dataSource:
  mode: live
backend:
  url: http://127.0.0.1:46273
  clientTokenFile: /absolute/path/to/api_client_token
  # Optional administrator credential (read-only by default):
  adminTokenFile: /absolute/path/to/api_admin_token
```

The launcher separates the private backend block from the public configuration before validating and serving the browser snapshot. `backend.url` must be explicit HTTP numeric loopback with a non-recursive port. Token files are regular, non-symlink, absolute paths outside the frontend checkout; no inline tokens are accepted. The optional admin token is scoped to allowlisted diagnostics and operational reads by default. The gateway is for a trusted local operator, not a multi-user login or remotely exposed administrator console. Do not share local configuration files.

Existing shell API variables override the matching YAML fields: `BOOELUO_API_URL`, `BOOELUO_API_CLIENT_TOKEN_FILE`, `BOOELUO_API_ADMIN_TOKEN_FILE`. Unset stale exports to use YAML exclusively. These API variables are not accepted in the root `.env` literal allowlist. The shell-only admin-write flag below is separate from them. `config:check` verifies configuration and configured token files without contacting the backend; `/health/live` and service endpoints verify connectivity independently.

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
BOOELUO_WEB_ADMIN_WRITES=1 corepack yarn config:check
```

After validation succeeds and reports `mode=live`, run in the same terminal:

```bash
BOOELUO_WEB_ADMIN_WRITES=1 corepack yarn dev
```

To return to read-only administration, stop the gateway and restart with
an explicit disabled value, even if a previous shell export is still set:

```bash
BOOELUO_WEB_ADMIN_WRITES=0 corepack yarn dev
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

Only these exact keys are accepted. Literal nonempty values, no expansions/commands/duplicates; shell values override `.env`, then launcher defaults. Use `BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml` in `.env` or export it. Relative paths resolve from the repository root. An explicitly selected missing file fails closed. Ports must be 1024..65535; the Compose project uses the isolated frontend namespace. `CONTAINER_ENGINE` is a shell-only `docker`/`podman` choice. The wrapper strips ambient Compose overrides and uses its explicit empty env file.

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
this visual-only animation. For both pane toggles, any required Fit animation
starts in the old geometry and overlaps the layout by the final
`motionTiming.workspace.fitOverlap` (40ms by default). The controller
accounts for the existing layout delay and follows the animation clock.
The guard spans both phases; no new motion switch is needed.
An already fitted image starts layout immediately. The `mediaViewport` off
switch skips Fit preparation while leaving enabled layout motion intact.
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
