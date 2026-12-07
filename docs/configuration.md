# Configuration

## Launch settings: root .env

The root `.env` is optional and ignored by Git. `node scripts/init.mjs` creates it exclusively when absent. Defaults match `.env.example` and Compose.

| Variable | Default | Validation |
|---|---|---|
| COMPOSE_PROJECT_NAME | booeluo-frontend | This isolated namespace, optionally followed by a lowercase suffix |
| BOOELUO_WEB_IMAGE_TAG | 0.3.0-offline | Bounded plain image tag |
| BOOELUO_WEB_BIND_HOST | 127.0.0.1 | Loopback only in supported launchers |
| BOOELUO_WEB_HOST_PORT | 3000 | Integer 1024..65535 |
| BOOELUO_WEB_DEV_PORT | 5173 | Integer 1024..65535; Vite strict port |
| BOOELUO_WEB_CONFIG_FILE | ./conf/frontend.json | Existing readable regular JSON file, at most 64 KiB; symlinks rejected |

Only the exact allowlisted keys are read. Shell values override file values, which override defaults. Duplicate/unknown file keys, expansion, shell quotes, command syntax and empty values reject. This is a literal-only subset, not a shell script. File paths are relative to the repository root unless absolute. A specifically selected missing file fails; there is no fallback.

Ports affect launch, not browser behavior. No blanket container `env_file` is used. The Compose wrapper anchors the file/project directory, constrains the project name, strips ambient `COMPOSE_*` overrides, selects an explicit empty env file, and passes only resolved deployment values. `CONTAINER_ENGINE` is a separately allowlisted shell choice (`docker` or `podman`), not an arbitrary command.

## Public runtime JSON

`conf/frontend.json` is a complete baseline. For local changes, copy it to `conf/frontend.local.json` and select that path in `.env`. There is no deep merge, alternate per-feature environment system or hot reload.

Required schema:

- `schemaVersion: 1`.
- `app`: bounded display name; locale currently **zh-TW only**; theme light/dark/system; enabled allowed initial route.
- `dataSource.mode`: `offline` (default) or `live`. `mock`, `real`, `api`, `http` and arbitrary URLs reject.
- `modules.library`: mandatory pageSize and thumbnailSize defaults for future data-backed views.
- `modules.upload`: enabled, maximum concurrent-transfer bound, per-selection count, total metadata queue count, per-file byte hint and PNG/JPEG extension allowlist.
- `modules.search`, `analysis`, `jobs`: explicit optional flags and relevant UI bounds.
- `modules.system`: bounded status timeout; no disable switch.

Inspect each feature's `config.ts` for exact bounds. Unknown/missing keys, invalid values, unsupported extensions, inconsistent bounds and disabled initial routes reject. JSON values are recursively frozen. Configuration controls modules, not authorization.

Jobs navigation can be hidden while upload remains enabled: its required status contract is still composed. Turning AI off does not disable Library. System status and configuration/error handling remain mandatory.

## Serving and reload

Only the validated selected document is returned at exact `/runtime-config.json`, with JSON MIME and `Cache-Control: no-store`. Vite serves a validated startup snapshot. The static container mounts only the public JSON file outside its document root. The browser fetch has a deadline, redirect rejection, status/MIME checks and a bounded response body before validation.

Vite `.env` discovery is disabled (`envDir: false`, `envPrefix: []`). The development filesystem allowlist/denylist and middleware block configuration, scripts, deployment files, knowledge, credentials and backend paths. Development source modules necessarily remain accessible to Vite; it is not a production server.

Restart Vite or the preview process after changing its config snapshot. For Compose, recreate the frontend container when changing the selected path **or editing/replacing the mounted file**, because atomic editor replacement can leave an old bind-mounted inode. Supported `up` always uses `--force-recreate`. Refresh the browser afterwards. The same built bundle accepts valid public configurations; static Compose is offline-only. Live Mode requires the host gateway.

Missing/invalid public configuration is a bootstrap failure, not an offline-backend screen. Backend failures are recoverable feature states after valid startup. `/healthz` proves only frontend HTTP liveness, never backend availability, scanning readiness or login.

## Live gateway environment

See [README: Local API integration](../README.md#local-api-integration-live-mode) for launch commands. The host gateway reads `BOOELUO_API_URL`, `BOOELUO_API_CLIENT_TOKEN_FILE` (required) and `BOOELUO_API_ADMIN_TOKEN_FILE` (optional) from process.env, not root .env. Upstream must be explicit HTTP numeric loopback with a port distinct from the frontend port. Token files must be readable regular non-symlink files outside the checkout, specified by absolute paths. Admin credentials are scoped to allowlisted monitoring reads. Restart after changes. Live acceptance is pending.

## Secrets

Everything in runtime JSON is public. `.env` being ignored does not make it a credential store. Do not add `VITE_API_KEY`, admin tokens, private paths, DB/NATS credentials, certificates, external provider endpoints or secret values to these files. The build-privacy test passed using a fake sentinel in an isolated temporary build.

Only a versioned theme preference may enter browser storage. Module flags, mode, limits, credentials and file metadata cannot be overridden by localStorage.
