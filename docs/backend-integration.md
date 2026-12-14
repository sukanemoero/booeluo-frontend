# Local backend integration

This is the separate `booeluo-frontend` workstream. The backend is independently deployed; Moebooru owns original images/posts/tags, and Go owns durable processing, safety, media authorization, provider policy and credentials. The frontend integration does not modify the backend, its database, deployment or secrets.

## Backend prerequisites

The development candidate was reviewed against backend
`feature/multidimensional-vision` commit
`49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28`.
Use a separate test installation and the backend's own installation and upgrade
procedures. Do not assume that `main`, an older image or an existing custom YAML
contains the reviewed contract.

### Upgrade an existing backend

If upgrading from a version before migration 0031, follow
[Provider capacity waiting](https://github.com/sukanemoero/booeluo/blob/49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28/docs/provider-capacity-wait.md).
Stop and drain all older processing roles before applying that additive
migration. Mixed old/new processing roles are unsupported. Rebuild the complete
role set with the backend's documented `make compose-up` procedure, preserving
the actual installation's Compose files, profiles, project and secrets; recreate
separately started ingestion and metadata workers as well. Preserve provider
profile IDs and existing budget and database history. Do not reset the database
or budget, or apply an API-only restart as a version upgrade. The documentation
patch does not execute any of these backend operations.

### Enable or verify the Booru API

The reviewed Compose YAML enables the authenticated read-only Booru BFF by default; deploying Booru itself remains opt-in. Verify the BFF in the **effective backend YAML**. Existing custom settings may still disable it. Merge these fields into the relevant sections rather than replacing the file; the example preserves read-only native metadata policy:

```yaml
api:
  booru:
    enabled: true
    edits: "off"
booru:
  enabled: true
  adapter: moebooru
  # Preserve actual instance_id, endpoint and service username.
  auth:
    api_key_file: /run/secrets/moebooru_service_api_key
```

The Booru client also needs the existing `booru.instance_id`, `booru.endpoint` and `booru.auth.username` appropriate to this installation. Verify that the API role has the existing Moebooru service account key mounted as a Compose secret; if missing, merge the following into the **existing backend Compose override**:

```yaml
services:
  api:
    secrets:
      - moebooru_service_api_key
```

This references a secret defined by the backend Compose stack. Verify the existing definition, selected secrets directory and service account provisioning using the backend's `docs/booru.md`, `docs/installation.md`, `docs/operations.md` and `deploy/compose.library.example.yaml`. Do not blindly copy the full library template: it configures the backend's own built UI and TLS, not this separate HTTP loopback gateway. Preserve existing TLS deployments; this frontend does not currently proxy HTTPS upstreams. Do not disable TLS for a non-loopback deployment. For a configuration-only BFF change on an already compatible backend version, recreate the API using the same Compose files/profiles/project after reviewing the plan. This advice does not apply to a backend version or migration upgrade. Do not use `down -v`, reset databases or regenerate keys to fix a frontend configuration problem.

Use existing `api_client_token` and optional `api_admin_token` host files from the backend's selected secret directory. No interactive login or session API is needed. Never mount or expose these tokens in the browser. Use the actual loopback-published API address, not the Moebooru native web address.

## Frontend launch and diagnostics

Follow [README](../README.md) and [configuration](configuration.md). At the default frontend dev port:

```bash
curl -i http://127.0.0.1:5173/healthz
curl -i http://127.0.0.1:5173/health/live
curl -i http://127.0.0.1:5173/health/ready
curl -i 'http://127.0.0.1:5173/v1/booru/posts?page=1&limit=1'
curl -i http://127.0.0.1:5173/v1/system/ai
curl -i http://127.0.0.1:5173/v1/system/health
curl -i http://127.0.0.1:5173/v1/system/messaging
curl -i 'http://127.0.0.1:5173/v1/system/providers?window=24h'
curl -i http://127.0.0.1:5173/v1/system/storage
curl -i http://127.0.0.1:5173/v1/writeback/status
```

Only the first checks frontend liveness. 401/403 means an auth or gateway-policy problem, 404 may indicate an unsupported route/version, 502/504 may indicate unavailable upstream or timeout. Admin monitoring requires an optional admin token. A capability report is not an actual provider inference probe. Scanner health comes from current ingestion instance heartbeat check `malware_scanner`; require actual per-file safety and verified storage before preview.

## Implemented scope and limits

Live reads exist for Library, System, Jobs and receipt recovery. Upload uses bounded raw transfers to the backend security gateway and backend job snapshots for progress. Search supports registered single/multi-space text, adaptive/local structured, stored-image and hybrid queries and explicit text rerank. Candidate results retain asset revision, component metrics and evidence. Analysis reads revision-bound evidence, snapshots, regions and comparisons, and exposes explicit refresh plus asset-scoped transfer approval management. Neither area triggers model inference automatically on navigation. Metadata edits are capability-gated. The read-only example above leaves them disabled. To test writes, use an isolated installation with the reviewed guarded edit mode and compatible upstream guard; do not enable unguarded edits or weaken production policy merely to pass frontend acceptance.

The gateway forwards fixed routes with server-side client/admin credentials. No arbitrary forwarding, direct database/Booru/provider operations, direct scanner access, interactive login, account management, production exposure or unverified preview. Ordinary AI status omits private provider configuration; the managed admin workspace exposes reviewed Connection definitions, never credentials. Details report unknown when an actual field is not provided. Explicit managed test/discovery requests use backend synthetic-fixture and policy gates; there is no direct provider transport or container-control API.

System includes provider usage, budget, workers, storage/integrity and
writeback. Admin reads need the optional administrator credential. Writeback
settings, proposal decisions and incident resolution additionally require the
shell-only `BOOELUO_WEB_ADMIN_WRITES=1` opt-in (see configuration). Do not use
that mode for a shared or remotely reachable deployment. No bulk writes,
deletion or forced repairs are available in this workspace. Check the current
backend policy and reconcile uncertain operations by reading again, not by
replaying mutations.

## Verification

Use [Testing](testing.md) for full local checks and [Live acceptance](live-stabilization.md)
for the integration matrix. For paid-capacity contention use an authorized
isolated backend and its documented capacity-test configuration. Observe
`retry_budget_used`, `capacity_deferrals` and `blocked.reason`; a safe
pre-reservation capacity deferral is not an ordinary failure. A provider
readiness report is not a successful inference or a payment guarantee.

Use non-private synthetic fixtures, explicitly authorized provider transfers
and a bounded budget. Keep writeback disabled or use `writeback=false` for
semantic fixtures unless testing writeback itself on an isolated collection.
Never execute admin mutation examples on a real collection just to obtain a
passing test. Keep live integration and upload-security acceptance distinct
from offline UI regression testing.


## Managed-mode local integration candidate

Use a disposable backend stack on its `feat/dynamic-ai-provider-management`
branch, not the backend's embedded web directory. Retain your existing
Podman/Docker settings, volume paths and secret-file configuration.

Backend setup follows the backend's
[managed-mode implementation record](https://github.com/sukanemoero/booeluo/blob/feat/dynamic-ai-provider-management/docs/dynamic-ai-provider-management.md).
On the disposable stack, use `BOOELUO_AI_ENABLED=true`,
`BOOELUO_AI_MODE=managed`, and
`BOOELUO_API_UPLOADS_DEFAULT_PLAN=p1-storage-v2` in deploy/.env. Configure
`providers.managed.destinations` and native budget_accounts in the selected
backend YAML. Authenticated providers need the protected master key
(`make ai-managed-key-init` and the documented
`BOOELUO_AI_MASTER_KEY_FILE`). Do not regenerate an existing key. The backend
documents `make up` for the complete existing library or `make ai-up` for
AI-only startup; both include the static precheck. Optional
`BOOELUO_AI_IMPORT_ON_INIT=true` imports and publishes the first legacy YAML
configuration after role startup. Direct `make ai-import` does the same on a
running managed stack; no review ID is required by default. Existing active
releases bypass legacy files. See the backend lifecycle guide; apply only
after reviewing the selected config, migrations and backup.
Do not switch a production collection or unfinished legacy jobs blindly.

For the current integrated frontend candidate, use
`feat/ui-ux-optimization` from the independent frontend repository. The earlier
frontend managed AI branch is a separate implementation baseline. Follow
[Getting started](../README.md#getting-started) to create a separate checkout,
verify the pinned toolchain and complete the immutable install. Do not switch
an existing checkout with uncommitted work or replace its local configuration.
The matching backend managed AI feature branch is still required.

Select the existing local Live Mode YAML (or copy the example to a local file
if none exists). It must contain the actual loopback Processing API URL and
absolute or checkout-relative client/admin token-file paths outside the frontend checkout.
For example, with your existing `conf/frontend.local.yaml`:

```bash
unset BOOELUO_API_URL BOOELUO_API_CLIENT_TOKEN_FILE BOOELUO_API_ADMIN_TOKEN_FILE
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn config:check --live
```

After successful validation reporting `mode=live`, run `corepack yarn dev --live`
in the same terminal. Open the
loopback URL printed by Vite (default 127.0.0.1:5173).
Inspect System > AI Configuration > Configurations / Runtime / Usage & Budget
in read-only mode first. If the backend is unavailable or the routes are
unsupported, stop and investigate the matching backend setup.

For a successfully imported initial release, inspect and use the backend
reported state; no additional UI activation or credential entry is needed.
Only when you intend to make a reviewed administrative change on the isolated
stack, stop the read-only server with Ctrl+C and run:

```bash
BOOELUO_WEB_ADMIN_WRITES=1 corepack yarn config:check --live
```

After successful validation reporting `mode=live`, run:

```bash
BOOELUO_WEB_ADMIN_WRITES=1 corepack yarn dev --live
```

For a manually configured empty registry or later edits, go to Connections /
Models / Profiles / Strategies. Create a Connection permitted by the backend allowlist, set its exact-revision
credential if needed, create and validate exact resource revisions, build the
candidate under Defaults & Bindings, validate and explicitly activate in
Configurations. Check Runtime and Usage & Budget, then use Testing Center
only with its approved synthetic fixtures. Do not enable billable requests
unless explicitly intended. Verify storage-only upload before an AI plan.
After the task, stop the gateway and restart it with
`BOOELUO_WEB_ADMIN_WRITES=0`. Do not leave an administrator write session
running for ordinary browsing.

The static frontend Nginx container remains Offline Mode only; the local
Live Mode gateway is necessary for admin credentials. The latest frontend
motion candidate has not passed full typecheck/build acceptance; backend
deployment and paid inference acceptance remain pending. See
[Verification](verification.md) for the exact historical test results.
A missing backend route or failed policy/read remains an unavailable feature;
do not force a mutation to discover support.
