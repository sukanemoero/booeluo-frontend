# Live integration and acceptance

Use this checklist after [Backend integration](backend-integration.md) and the
local checks in [Testing](testing.md). It describes acceptance to perform, not
results already obtained. See [Verification](verification.md) for the reviewed
commits and current evidence. Use a disposable, version-compatible backend,
approved non-private synthetic fixtures and a bounded provider budget. Keep
ordinary metadata and writeback mutations disabled until a specific isolated
write test requires them. Never use a real image collection for acceptance.

## 1. Start and verify the workspace

Complete [Getting started](../README.md#getting-started) to create ignored
local files, then edit `conf/frontend.local.yaml` to configure the actual
backend address and token paths as described in
[Configuration](configuration.md#configure-live-mode). Preserve existing
private settings; never modify the tracked template. Verify the backend
with the documented read probes, then start the frontend:

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.local.yaml
corepack yarn config:check --live
corepack yarn dev --live
```

Confirm the effective API address, service health, required role heartbeats,
scanner readiness and reported AI plans. Missing administrator credentials
must not be displayed as a stopped backend. Stop/restart only the isolated
test API for reconnect testing. Check recovery, deep links, desktop/mobile
navigation, dark/light theme and contained gallery thumbnails. Verify offline
mode separately; it must not initiate live API requests.

## 2. Upload and durable processing

- With AI disabled, exercise `p1-storage-v2`. Verify actual acceptance,
  scan/validation, permanent storage and receipt/job recovery after reload.
- For each available semantic v3/v4/v5 plan, explicitly approve non-private
  fixtures and their derivatives. Use per-upload writeback opt-out unless
  testing writeback. Verify that unavailable plans are not silently substituted.
- Separate measured transfer bytes, receipt acceptance, security, storage and AI.
  Job progress reports terminal/known steps, branch expansion and observed
  execution phases, never fabricated model-internal percentage or ETA.
- The queue preview is not a browser decode of a selected file. Only after an
  observed passed security verdict and verified permanent storage may an
  authorized backend preview replace the placeholder. Verify failed scans,
  denied media and unavailable previews do not expose unverified images.
- Exercise interruption, ambiguous upload acceptance and receipt reconciliation
  using the same key/intent. Verify retry/cancel, fan-out, optional partial
  outcomes, duplicate step names with distinct identities and failure-history
  pagination. Disconnect/reconnect SSE and verify snapshot/cursor recovery
  without duplicating or regressing steps. Do not create another job on timeout.
- Test paid-capacity contention only with the backend's documented isolated
  capacity configuration. Check `retry_wait`, `waiting_for_provider_capacity`,
  `capacity_deferrals` and `retry_budget_used`. Safe capacity deferrals must not
  consume ordinary failure retry budget. Real failures still do. `due_at` is an
  eligibility check, not a dispatch promise. Check cancellation and restart.

## 3. Library, analysis and search

| Scenario | Expected observation |
|---|---|
| Native library | Native tag syntax, sorting, pagination, tags and pool detail retain upstream semantics; authorized media only |
| Metadata edits | With a compatible guarded test backend, capability gating, delta writes, stale `expected_change` rejection and re-read after uncertainty; disabled edits stay unavailable |
| History | Actual upload receipts link to accepted jobs, not a fabricated upstream edit log |
| Analysis | Correct asset/revision, separate observation and snapshot provenance, subject/region/comparison evidence, authorized crops and honest missing/partial evidence |
| Transfer approval | Read current grant, explicitly grant/revoke `external_model` for an authorized asset; owner scope enforced; no automatic refresh or recall claim |
| Refresh | Available v3/v4/v5 refresh, current stored revision, active grant and stable key; inspect asset jobs after an uncertain result |
| Local search | Tags/structured intents omit provider query text; missing strict evidence does not count as a match |
| Text search | Explicit confirmation for each query; compatible single/multi-space and Adaptive roles/scopes; unavailable or invalid selection rejected |
| Stored-image/hybrid | Existing authorized vectors only; no raw file upload; region document scopes are not arbitrary region origins |
| Candidate evidence | Backend order, components, fusion, coverage, missing signals and subject constraints retained; no probability/identity inference |
| Rerank | Separate text-only confirmation, configured profile and returned ranking/fallback state; no implicit image transfer |

Check authorization with a denied or missing resource in the isolated installation.
Do not turn unavailable or skipped provider capabilities into passing test cases.

## 4. System operations and writeback

Verify Overview, AI/Providers, Storage/Integrity and Writeback separately.
Optional operations requests load only when selected; disabled/unavailable
operations must not fabricate successful data. Check provider usage windows,
actual/estimated/unknown cost distinction, exact budget/reservation values,
vector registration versus live availability, worker leases, messaging,
storage and integrity counts. Missing fields must not be presented as measured
zero. Do not interpret readiness as a successful inference or billing result.

First verify that the admin token without the opt-in permits only allowlisted
reads and rejects admin mutations. With an isolated trusted loopback gateway,
restart explicitly with:

```bash
BOOELUO_WEB_ADMIN_WRITES=1 corepack yarn dev --live
```

Verify same-origin enforcement, explicit confirmation, record freshness checks
and backend authorization. Test the global writeback switch, proposal decisions
and incident resolution only on disposable records. Disabling invalidates older
unsent work; enabling does not replay it. Guard and policy still decide actual
delivery. Rejecting an add records suppression, and resolution never restores
lost tags automatically. A freshness read is not atomic CAS for endpoints with
no expected revision. Stop and re-read after uncertain operations; never retry
a mutation blindly. After testing, stop the server, unset the opt-in and restart
read-only. Do not enable forced send/reconcile, bulk approval, destructive
maintenance or public access.

## 5. Privacy and evidence

Run the build privacy check on the final checkout. Verify that public runtime
configuration, browser storage, built assets and sanitized diagnostics do not
contain credentials, private YAML, secret paths or forbidden provider payloads.
Confirm no provider calls on navigation, no browser access to infrastructure and
no unapproved external transfer. The frontend projections are not a JSON
redaction proxy; inspect the backend response contract as well. Complete the
backend's upload security, provider and migration acceptance independently.

Record the exact frontend/backend commits, configuration (without credentials),
tool versions, scenarios and results in the verification record. Mark failures,
blocked, skipped and not-applicable scenarios explicitly. Do not combine an
offline UI pass with an unrun live workflow into a release-ready claim.

## Historical stabilization evidence

The original overlay used frontend `dev` commit
`2bdd262baf1aa9585d40985a8079b0db996147992b9433e59bbe55583b94f37c` and
reviewed backend `dev` commit
`1e3284a5e5b2725b607b69b81343f753fefac82978a7ee8d55f99f796c21e86e`.
It was delivered as replacement files, not a complete checkout. That extraction
procedure is historical and does not apply to the committed three-part
integration. Preserve existing `.env` and local configuration.

The historical run reported 28 focused Node tests on Node 22.16.0 in a
reconstructed harness, a focused non-UI strict check using TypeScript 5.8.3
(rather than pinned 5.9.3), syntax transpilation and CSS parsing. It did not run
the pinned immutable install, full repository typecheck/build/boundary/privacy
suite, React rendering, URL-based E2E, containers, a real backend, actual provider
calls or live upload-security acceptance. These results apply only to that
historical overlay. The original source manifest and reports are not current
release evidence.
