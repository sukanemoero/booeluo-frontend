# API and domain contracts

The standalone frontend is a consumer of the Go API, not a second API or
processing runtime. This reference describes the three-part integration
candidate at frontend `1db229d124b6e220dadbfa4ffc570d5d1cbb859d176a06be8877201f8254f532`,
reviewed against backend `feature/multidimensional-vision` commit
`49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28`.
The full backend schema is in
[OpenAPI](https://github.com/sukanemoero/booeluo/blob/49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28/api/openapi.yaml).
Check the actual deployed version, configuration and permission before use.
Source integration is not live acceptance.

## Multi-service BFF routes (four-service mesh)

When configured with Security, Core, and/or Backend peers, the BFF exposes the
following additional allowlisted routes strictly matching pinned peer contracts
(see [Peer contract proposals](peer-contracts.md) for unresolved peer items):

| Method | Path | Target / Auth | Purpose |
|---|---|---|---|
| GET | `/auth/session` | BFF (session cookie) | Safe non-secret session, CSRF token, and audience availability summary |
| GET | `/auth/login` | BFF -> Security | Initiate OIDC Authorization Code + PKCE S256 login (fails closed `503` if Security is unavailable) |
| GET | `/auth/callback` | BFF -> Security | Verify `state`, binding cookie, RFC 9207 `iss`, RS256 ID/access tokens, regenerate session ID |
| POST | `/auth/refresh` | BFF -> Security (CSRF) | Single-flight refresh token rotation for Core audience |
| POST | `/auth/logout` | BFF -> Security (CSRF) | Terminate local session, clear cookie, best-effort RFC 7009 revocation |
| GET | `/v1/frontend/readiness` | BFF (public) | Independent Security, Core (with capabilities), and Backend readiness aggregation |
| GET | `/core/v1/capabilities`, `/core/v1/readiness` | Core (public) | Core feature flags and readiness |
| GET | `/core/v1/resources`, `/core/v1/resources/{id}`, `/core/v1/resources/{id}/revisions`, `/core/v1/resources/{id}/revisions/{rev}`, `/core/v1/resources/{id}/dependencies` | Core (`aud=core-api`, `core.registry.read`) | Read-only Core Resource Registry inspection |
| GET | `/core/v1/resources/{id}/resolution`, `/core/v1/resources/{id}/snapshot` | Core (`aud=core-api`, `core.registry.use`) | Active revision resolution and non-secret snapshot read |
| POST | `/core/v1/resources*` | Rejected (`501`) | BrowserSession+CSRF-only in Core 1.1.0; pending Core Bearer write contract |

Backend routes (`/v1/*`) in integrated OIDC mode require a verified
Backend-audience token strictly distinct from `core-api` plus CSRF protection on
mutations. Core-only tokens are never forwarded to Backend.

## Access and transport

All live API requests use the same-origin local gateway; no direct browser
access to Booru, databases, NATS, scanners or providers. The launcher keeps
credentials server-side. Offline adapters fail explicitly rather than return
invented successful data. See [Security](../SECURITY.md) and
[Configuration](configuration.md#explicit-local-admin-writes-optional).

The following table describes supported frontend routes, not the entire
backend API. Path placeholders denote validated numeric post/pool IDs or UUIDs
as appropriate. The gateway also classifies HEAD for allowlisted reads except
SSE; this is not a promise that every upstream route implements HEAD.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health/live`, `/health/ready` | Public | Backend liveness/readiness |
| GET | `/v1/booru`, `/v1/booru/posts`, `/v1/booru/posts/{post_id}` | Client | Capabilities, native collection and post detail |
| GET | `/v1/booru/tags`, `/v1/booru/pools`, `/v1/booru/pools/{pool_id}` | Client | Tags and pools |
| PATCH | `/v1/booru/posts/{post_id}` | Client | Capability-gated metadata delta |
| GET | `/v1/booru/posts/{post_id}/media/{variant}`, `/v1/assets/{id}/media/{variant}` | Client | Authorized original/sample/preview media only |
| POST | `/v1/uploads` | Client | Bounded raw image transfer, plan and stable idempotency key |
| GET | `/v1/uploads` | Client | Receipt lookup by `idempotency_key` and paginated history |
| GET | `/v1/jobs`, `/v1/jobs/{id}`, `/v1/jobs/{id}/failures` | Client | Jobs, detail and attempt failure history |
| GET | `/v1/jobs/{id}/events` | Client | SSE with cursor resume |
| POST | `/v1/jobs/{id}/retry`, `/v1/jobs/{id}/cancel` | Client | Explicit durable job action |
| GET | `/v1/search/spaces`, `/v1/search/sets/{id}` | Client | Registered search spaces and candidate sets |
| POST | `/v1/search/text` | Client | Single/multi/adaptive/local structured retrieval |
| POST | `/v1/search/image`, `/v1/search/hybrid` | Client | Stored-vector origin and text/image hybrid |
| POST | `/v1/search/sets/{id}/rerank` | Client | Explicit text-only rerank |
| GET | `/v1/assets/{id}`, `/v1/assets/{id}/observations`, `/v1/assets/{id}/snapshot` | Client | Revision-bound asset and evidence |
| GET | `/v1/assets/{id}/regions`, `/v1/assets/{id}/comparisons`, `/v1/regions/{id}/crop` | Client | Region sets, comparison evidence and authorized crop |
| POST | `/v1/assets/{id}/analysis/refresh` | Client | Explicit supported refresh plan, idempotency key |
| GET, POST, DELETE | `/v1/assets/{id}/transfer-approval` | Client | Read, grant and revoke asset-wide external transfer approval |
| GET | `/v1/system/ai` | Client | AI capability/plan/search/budget report |
| GET | `/v1/system/health`, `/v1/system/messaging`, `/v1/workers` | Admin | Role readiness, outbox/broker observations and worker leases |
| GET | `/v1/system/providers`, `/v1/system/storage` | Admin | Usage and storage/integrity summaries |
| GET | `/v1/frontend/diagnostics` | Admin | Local gateway endpoint and admin-write opt-in flag (not an upstream API) |
| GET | `/v1/writeback/status`, `/v1/writeback/proposals`, `/v1/writeback/proposals/{id}`, `/v1/writeback/incidents` | Admin | Writeback status, paged proposals and bounded incidents |
| PATCH | `/v1/writeback/settings` | Admin + opt-in | Global automatic writeback switch |
| POST | `/v1/writeback/proposals/{id}/approve`, `/v1/writeback/proposals/{id}/reject` | Admin + opt-in | Explicit proposal decision |
| POST | `/v1/writeback/incidents/{id}/resolve` | Admin + opt-in | Resolve an inspected incident |

Frontend-only `/runtime-config.json` and `/healthz` remain distinct from
backend routes. The gateway rejects arbitrary URLs and methods; it bounds raw
upload bodies to 16 MiB, JSON bodies to 32 KiB and admin-write/transfer JSON
bodies to 2 KiB. Backend validation remains authoritative. UI confirmation
and local request checks do not replace backend authentication, owner scope,
transfer approval, budget admission or guard checks. Admin mutations require
`BOOELUO_WEB_ADMIN_WRITES=1`, an admin credential and a direct loopback peer
in addition to same-origin mutation checks. Admin reads remain available without
that opt-in when authorized.

## Identity, errors and evidence

`PostRef` is `{instanceId, postId}`; a processing asset/revision is a different
identity. Candidate sets retain their asset/revision identity and never invent
a native PostRef. Job, step, attempt, dispatch generation, profile, space,
observation and event identities are distinct. Reads accept abort signals;
stopping a browser wait does not establish durable cancellation. Mutation
transport supports bounded query parameters, PATCH/DELETE and explicit
idempotency keys without expanding the allowlist. Keep bounded machine error
codes and request IDs rather than arbitrary upstream messages. Re-read after
conflicts and ambiguous writes; never silently replay a mutation.

## Library and upload

Native Booru pagination and tag queries retain upstream semantics. Metadata
writes check the observed `expected_change`, send tag deltas (`add_tags`,
`remove_tags`) and only requested source/rating fields. Each operation is gated
by backend capability. The server owns concurrency and authorization. The
History view is upload receipt history, not complete native edit history.

The optional `processing.metadata.nsfw` on Booru post reads is a derived AI
summary, independent of native `rating`. The frontend recognizes schema 1
with four grades (General, Sensitive, Questionable, Explicit) and validates
analysis/detail states together. General with `not_started` or `failed` is a
fallback, not a completed classification. Missing, invalid, or unsupported
metadata stays unavailable and does not fail a native read. The same adapter
handles list, detail and any pool post projection carrying this metadata.

The in-memory library display preference defaults to showing all authorized
media. The two explicit concealment choices cover completed Questionable /
Explicit results, or those results plus absent/incomplete ratings. They keep
post cards, order, counts and pagination unchanged and do not mount concealed
preview/original media. The preference applies to the gallery, pool and post
overview, not search, asset detail, analysis crops or an access-control rule.
It resets on page reload; theme remains the only persisted preference. No
additional endpoint, gateway permission, provider call or metadata mutation
is introduced. See [Content rating integration](content-rating.md).

Upload admission intersects `/v1/system/ai` with the reviewed safe plan allowlist:

| Plan | Purpose |
|---|---|
| `p1-storage-v2` | Verified permanent storage and source metadata |
| `p2-semantic-v3` | Semantic processing with region/comparison branches where available |
| `p2-semantic-v4` | v3 plus semantic and affective snapshot representations |
| `p2-semantic-v5` | v4 plus subject, region and enriched representations |

Unknown/legacy plans are not automatically admitted. If the catalog is absent,
only a storage attempt is offered; backend admission still applies. AI plans
require explicit batch transfer approval (`external_transfer=approve`). A queued
intent fixes the plan, external approval and optional `writeback=false` across
receipt recovery/retry. Default writeback inherits global policy; opting out
is not permission to override a disabled global switch. An upload timeout is
not proof of non-acceptance; look up the receipt before replaying the same
intent and idempotency key. No pre-validation local decoding, hashing, preview
or file persistence. Transfer, acceptance, security, storage and AI remain
independent. A preview requires observed passed security and stored status;
backend media authorization applies to every request. Prefer the reported
asset preview, then the authorized stored-post preview. If preview loading fails,
try authorized asset and stored-post sample variants; never fall back to original.
The existing security, concealment and lifecycle gates apply to every candidate.

## Jobs and runtime observations

Job detail projects outcome, terminal/known step counts, branch expansion,
AI capabilities, step IDs, attempt/generation, the last observed execution
phase, provider request diagnostics and paginated failure history. Completed
counts include terminal failures; known counts may increase with fan-out.
`outcome=partial` can describe a succeeded job with missing optional evidence,
not a failed permanent-storage operation.

Job detail reads the snapshot before subscribing to SSE and resumes by cursor
(`Last-Event-ID`). `step.phase_changed` and `step.capacity_deferred` invalidate
observations like other job events. Do not infer provider completion or model
progress from the stream. Checkpoints are the last observed phase of the exact
attempt, not necessarily a phase-start time. Provider routing is requested
routing, not proof of the upstream selected or even of remote inference.
Local measured work items are not overall model progress. Missing fields
remain unknown; stale attempt/cursor observations must not overwrite new ones.

Capacity waiting retains the backend `retry_wait` state with
`blocked.reason=waiting_for_provider_capacity`, `blocked.since` and no ordinary
failure record for the deferral. `attempt` is a physical claim count and
`retry_budget_used = attempt - capacity_deferrals` is the charged retry count.
`due_at` is an eligibility check, not a dispatch ETA. Reconcile unresolved
reservations from actual backend evidence. Migration 0031 requires a coordinated
backend upgrade; see [Backend integration](backend-integration.md).

The Jobs workspace uses the existing state, Asset ID and cursor filters.
It groups only the returned page by exact Asset and content revision. It
preserves reported creation, update and completion times when present; missing
time, filename or preview data remains unknown. Preview eligibility requires
observed security and storage success and matching current media authorization.

Review uses the existing admin item list and explicit decision routes. It
compares the bounded Graph neighborhood and reads source media only for
evidence with an authorized, exact Asset revision. A failed or ambiguous write
is not retried automatically. Terminal readback must match the original item.

Ping Monitor samples the existing health reads. JSON latency includes browser
and gateway overhead and is distinct from readiness or worker health.
Missing permissions and failed reads retain their own states, with no latency
value on failure. The Resource view exposes reported staging and artifact
storage capacity; host CPU, memory, GPU and I/O are unavailable.

## Search and multidimensional analysis

Use registered spaces, compatible query profiles and permitted document scopes.
Multi-space text search supports 2-4 distinct compatible spaces; region scope
is excluded from that mode. Single-space search can include region documents.
Stored-image retrieval uses an existing asset revision with a compatible
`full` or `enriched` origin vector, not raw file bytes or an arbitrary region
origin. Hybrid combines single-space text and stored-image retrieval. Adaptive
uses backend-defined roles, intent, strategies, weights and structured subject
and tag constraints. Explicitly selected unavailable roles are not silently
substituted. The catalog does not establish all currently served role bindings
or a complete inventory of vectors for an asset.

Local `tags`/`structured` intents omit provider query text and do not require
a successful provider catalog read. Text-based search and explicit text-only
rerank require separate user confirmations; never send unauthorized content.
Rerank may involve candidate text evidence, not image bytes in this UI. An
explicit search can incur costs; navigation does not execute model requests.
Preserve backend candidate order, raw component metrics, evidence coverage,
constraints and missing signals. Do not compare raw distances across spaces,
treat coverage or a ranking score as probability, or turn a subject reference
into a confirmed persistent identity. Calibration configuration is not exposed.

### Search workspace and recall depth

The standalone workspace uses the existing Adaptive `candidate_window` wire
field. Fast uses `top_k`, Balanced uses `min(128, max(2 * top_k, 40))`
(the backend default), and Deep uses 128 per recall branch. The configured
result limit stays unchanged. The backend recalls a bounded candidate union,
checks explicit constraints and recomputes distances in selected spaces.
Depth does not change intent, select unserved roles, authorize additional
providers or trigger a rerank. Comprehensive intent remains an explicit
choice of available roles. Single-space, multi-space, image and hybrid keep
their existing request contracts. The native library picker reads at most
24 posts per page and selects only a reported Asset/revision link; actual
vector readiness remains a backend check. No raw-image query upload is added.

The default gallery presents the visible backend order and, only for Adaptive
retrieval with a reported bounded score, its rounded 0–100 conservative
ranking index. Other result types (including reranked results) show order only;
raw distance, score kind, fusion, rank, missing evidence, constraints and rerank
scores remain in the evidence inspector. There is no per-result-set min/max
rescaling, calibrated probability, frontend re-fusion or score-based filtering.
Scores may tie. More recall work does not guarantee larger score gaps or higher
relevance; compare Recall@K, NDCG/MRR, latency and cost on labelled data before
changing fusion defaults or supplying a fitted space/profile-bound calibration.

Advanced conditions retain explicit state while mounted and remain summarized
when collapsed. A new explicit query or rerank retains the last successful set
until another successful response arrives; a stopped wait is not cancellation.
Candidate Set links prefill an ID for explicit read without model execution.
Search and rerank consent remain separate, and query text, approval and result
state are not persisted by the frontend. No new routes or gateway permissions.

Run `corepack yarn check` and `corepack yarn test:build-privacy` with the pinned
checkout. Against an isolated built Offline Mode preview, run
`corepack yarn node tests/e2e/search.mjs` for the intercepted live-search fixture
(no real backend or provider). It covers candidate windows, local query privacy,
consent, stored-image selection, rank/score display, narrow layouts and failure
retention. The fixture does not establish live retrieval quality or release
acceptance.

Asset detail separates storage, observations, snapshot adoption, technical
tags, writeback provenance, region sets, subject associations and comparison
judgments. The image inspector projects the revision-bound `snapshot.content`
caption, classifications, tag lists and entity mentions from the existing
snapshot read; it does not select the newest raw observation as the adopted
caption or combine local subject IDs across classifications. Missing snapshot
content or facets remain unavailable, not absent. Snapshot adoption is distinct
from canonical Booru tags and writeback delivery. Raw scores remain in evidence
views; impressions have no confidence display, and comparison verdicts are not
identity confirmation. Historical revisions never display current asset media
as their own archived images. The native post retains its media while switching
inspector sections; opening AI analysis is an explicit read, not inference. Reads are bounded (up to 200 observations and 20 region/comparison
sets per request); they are not an exhaustive historical evidence inventory.
Region coordinate diagrams and subject proposals are not identity verification;
no unverified bounding-box transform is overlaid on an unrelated image. Current
media is not an archive of historical revisions.

Region previews use the authorized, backend-advertised current stored original
and `source_width` / `source_height` / `box` from the revision-scoped regions
read. Boxes already use EXIF-oriented source pixels. The browser decodes one
original per mounted gallery and requires exact oriented dimensions and an
in-bounds box; it does not guess transforms from a sample or preview. Display
limits are 64 million source pixels, 16,384 pixels per source side and 384 /
1280 pixels per thumbnail / expanded canvas edge. No crop output or embedding
is needed for display. The backing canvases are released when no longer visible
or mounted; the source is released on gallery unmount. No application-level
persistence, upload or provider call is introduced. Browser/OS caching remains
outside this guarantee. The current original URL is not an immutable revision
URL: a concurrent replacement with identical dimensions cannot be detected by
the frontend contract alone. Historical or unavailable originals do not render
local crops. The existing authorized `/v1/regions/{id}/crop` link is offered
only as an explicit backend artifact view, not automatically fetched or treated
as equivalent to the display preview.

Refresh is explicit, checks
the current stored revision and active external approval, and sends an
idempotency key with `p2-semantic-v3-refresh`, `p2-semantic-v4-refresh` or
`p2-semantic-v5-refresh`. It does not grant approval or implement arbitrary
Vision reruns. Reconcile uncertain refresh against asset jobs.

Asset-wide `external_model` transfer approval uses client credentials and
server owner scope. Grant requires the current stored revision and explicit
confirmation. The UI re-reads the current revision and approval before changing
either grant or revocation. Revocation is not recall of past/in-flight
transfers. Neither approval operation starts a refresh or authorizes arbitrary
providers. Re-read after uncertainty.

## Processing workspace

The job detail separates flow, failures, event notifications and technical
diagnostics. Step groups use observed state and recorded fan-out parent IDs,
not inferred DAG dependencies or execution order. Counts include terminal
failures and cancellations and are not a success percentage or ETA. Failure
history loads on selection. The event view keeps at most 40 notifications in
page memory (sequence, kind and browser receive time); SSE still invalidates
the authoritative job snapshot, rather than providing an execution log.
Retry and cancel require confirmation against the currently displayed snapshot;
a changed cursor requires another confirmation. This is not a backend CAS.
Uncertain storage prevents retry, and cancellation is not image deletion.

## System, costs and writeback

The shared health overview remains; other System panels load on selection.
Workers and Messaging have a separate panel; Messaging reuses the existing
health probe and retains the backend/stream/consumer hierarchy, truncation and
unknown values. Summary counts describe the returned services or instances.
Provider usage accepts `window=1h|24h|7d|30d`. Readiness and registered model
profiles are not live inference tests. Operational adapters project only selected
fields; raw provider config is not rendered, but the gateway forwards upstream
response bodies and relies on backend redaction.

| Field | Meaning |
|---|---|
| `actual_usd` | Sum of reported request costs |
| `estimated_usd` | Pre-send estimates for sent requests lacking reported costs |
| `unknown_cost_requests` | Count of sent requests with unknown billing; not free |
| `cap_usd`, `remaining_usd` | Budget cap and backend-reported remaining amount |
| `settled_usd` | Known settled spending in the budget ledger |
| `reserved_usd` | Amount held by open reservations |
| `unresolved_usd` | Amount still held for unresolved outcomes |

Keep decimal USD strings and separate measures; do not add usage totals to
budget balances or fill unknown fields with zero. Worker/lease, messaging,
staging, artifacts and integrity summaries reflect reported backend observations.
No direct broker query, filesystem access or forced repair is introduced.

Writeback exposes the global `enabled` flag, separate effective status and guard,
request/proposal counts, paged proposals (50 per page) and bounded incident
reads (100). The administrator switch sends `{ "enabled": true }` or false.
Proposal decisions and incident resolution use explicit confirmation and a
bounded single-line note (required by the UI for incident resolution). The UI
re-reads the displayed record before submission; this freshness check is not
an atomic CAS for endpoints without an expected revision. The backend owns the
transition. Disabling invalidates older unsent work; enabling never revives it.
Rejecting an add records suppression. Approval is not delivery; resolving an
incident does not restore lost tags. See the backend's
[writeback guide](https://github.com/sukanemoero/booeluo/blob/49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28/docs/writeback.md).
No bulk transfer grant, forced send/reconcile, watchdog scan, destructive
mutation or generic admin proxy is exposed.

## Scope and acceptance

Personal favorites are excluded from navigation; route compatibility remains.
Full account/RBAC, Graph/Atlas, complete representation status, selective Vision
reprocessing, raw-image queries, human corrections and broader maintenance
controls remain outside the current integration. No dependency changes or
backend migrations are introduced by the frontend patches themselves. Run
[Testing](testing.md) in a complete checkout and perform live backend/provider
and browser acceptance separately. See [Verification](verification.md) for
what has and has not been established.

## Frontend UX and queue management (development branch)

- Upload: local drafts have an awaiting-confirmation state; the selected reviewed plan, external-transfer approval and writeback opt-out are frozen per file only when the exact draft set is confirmed. The batch-scoped AI consent control sits directly beside Confirm & submit in a dedicated responsive action bar; unavailable consent is disabled until eligible drafts exist. Clicking submit with missing consent retains drafts and focuses the consent control. Storage-only plans omit the external-transfer checkbox. The accepted-upload queue uses the same row, preview and stage tracks as local uploads. Receipt filename and optional input size are shown without inventing missing values. Existing local observations are reused; historical receipts read matching job/asset/revision/plan snapshots with bounded concurrency and refresh nonterminal observations only while expanded. Receipt-only rows have read/navigation controls, not local upload mutations. Resume starts confirmed local work only. Cancel uses the original receipt key and, after verified acceptance and job eligibility, the existing bodyless POST /v1/jobs/{id}/cancel. A 202 is pending, not terminal. Local Remove and Clear Finished/Failed share an eligibility policy. A definitively rejected transfer (`transfer_failed` with `not_accepted`), blocked local upload, local rejection, cancellation or settled terminal job can be dismissed without a backend mutation or resend. Unsent drafts and undispatched confirmed items can be removed individually, not bulk-cleared. Unknown acceptance, unresolved storage, pending cancellation and active work remain visible with a reason. Clear is local only; receipts and stored media are unchanged. Failed accepted jobs use the existing Jobs retry interface, not another upload.
- Viewer: existing authorized Post/Asset reads and revision-scoped snapshots; existing candidate sets are reused without rerunning search. The floating viewer uses opacity-only opening and closing and a guarded grid-track/opacity transition for its information panel. It does not fade the entire image area between selections. A 150 ms latest-selection dwell defers candidate reads; superseded selections do not mount sample images. The last still-authorized displayed image is marked as the previous selection and made inert until the newest authorized sample decodes. The pending image and candidate inspector are hidden and inert until decoding and coordinated preparation complete (80 ms settle, at most 300 ms additional wait for secondary reads). The displayed inspector remains in place until the image swap. Secondary reads that are still pending use their normal unconfirmed state and update in place. When both sources remain authorized, the previous inert image fades over the fully opaque new image (20 ms delay, 180 ms duration by default); rapid navigation cancels the outgoing layer. A failed, deleted, concealed or invalidated source is not retained. Disabling viewer motion or using reduced motion skips visual transitions but retains the request-coalescing dwell. Full detail navigation retains at most two inert source routes in memory, associated with exact opaque history entry keys; browser Back and the contextual return button restore the current candidate, expanded page set and panel preference. Fresh media authorization is read on reopening; no viewer state or image metadata is persisted in browser history. Neighbor previews are bounded and read after checking concealment. Random sort is restricted to the current loaded page; other collections use existing page cursors with a bounded expansion.
- Soft delete: POST /v1/assets/{id}/deletion-intent for bound assets, then DELETE /v1/booru/posts/{post_id}?reason=...; require current edit.delete permission, explicit local admin-write opt-in and the same client identity. Verify returned Post status. Unknown mutation results are readback-only. No client call to lifecycle/confirm-deletion, no permanent delete or automatic cancellation of an intent. Confirmed removal from displayed collections is not evidence that backend derived data or files are purged.
- Motion: the shared code-level configuration controls presentation only. Ordinary route and tab actions remain immediate; the viewer retains its explicit close-before-navigation lifecycle. Closing, concealing or invalidating media does not grant permission to reuse an old preview. See [Architecture](architecture.md#shared-frontend-motion).
- Status: source-level integration; full deployed and browser acceptance remains outstanding. No new backend endpoints are proposed by this implementation.

## Parity candidate (pending acceptance)

- Client: GET graph neighborhood (bounded hops/nodes/edges and relations), GET Atlas projection, POST job metadata refresh (bodyless, idempotency key).
- Admin reads: GET review items (bounded state/limit).
- Admin-write opt-in: POST review approve/reject, entity merge/split, Atlas projection creation, similarity rebuild, storage reconcile. JSON size remains bounded to 2048 bytes. Storage reconcile requires duplicate-risk acknowledgment. Backend independently validates authorization and resource eligibility.
- Graph/Atlas use registered spaces and existing coordinates, not inferred identity; entity split is limited to selected visible edges. Unknown mutation outcomes require readback, not automatic replay.

### Parity operations extension

Admin reads: GET lifecycle status, asset lifecycle, JSON-only writeback export (explicit state, max 100). Admin writes: bodyless lifecycle scan and asset writeback plan, bounded JSON writeback run/reconcile (UI limit 1–50). The UI rechecks current writeback policy and sending permission. Scan reports preserve aborted/failed states. No direct Booru mutation, lifecycle confirmation or hard-delete endpoint is exposed.

Admin evidence operations: POST asset observations (tag/caption, explicit revision) and bodyless POST snapshot rebuild with mandatory revision and writeback=false. Client GET post favorites is read-only and checked against the authorized Post instance. Personal favorites and hard delete remain unavailable.


## Dynamic AI provider management

Source baseline: backend `sukanemoero/booeluo`, branch
`feat/dynamic-ai-provider-management`, commit
`090e7147d4cd8ab445f4c2da981de72dfebd605476e055168750164e2bf71ed4`.
Checked against `api/openapi.yaml`, `internal/core/airegistry`,
`internal/modules/api/ai_*.go` and the managed admission/search handlers.
This is a source-level contract; deployment and runtime acceptance are pending.

All `/v1/ai/` routes below are admin routes through the same-origin gateway.
POST/PATCH/PUT/DELETE require the existing local admin-write opt-in, including
offline validation/resolve POSTs. GET requires the optional admin credential
but does not require write opt-in. Unknown paths, methods, queries, duplicate
parameters and unbounded bodies are rejected.

| Method | Route | Request / evidence |
|---|---|---|
| GET/POST | `/v1/ai/{connections,models,profiles,strategies}` | after/limit; create {id,definition} |
| GET/PATCH/DELETE | `/v1/ai/{kind}/{id}` | revision; replace definition with expected_revision; delete with expected_revision query and HTTP 204 |
| GET | `/v1/ai/{kind}/{id}/revisions`, `/dependencies` | before/limit; dependency report and advisory deletable state |
| GET/PUT/DELETE | `/v1/ai/connections/{id}/credential` | exact revision, write-only api_key and expected_generation, or revoke with revision/generation query |
| POST | `/v1/ai/{kind}/{id}/test`, `/v1/ai/connections/{id}/discover` | exact expected_revision, mode, explicit external/paid consent, fixture and optional test_profile; Idempotency-Key |
| GET | `/v1/ai/tests`, `/v1/ai/tests/{id}` | before/limit; durable status and settlement |
| POST | `/v1/ai/tests/{id}/cancel` | no body; read actual resulting status |
| GET/PATCH | `/v1/ai/bindings`, `/v1/ai/defaults` | canonical candidate snapshot; expected_revision; full candidate arrays or bindings-only |
| POST | `/v1/ai/configurations/validate`, `/v1/ai/resolve` | draft_revision; revision/requirement/requested, no provider calls |
| GET | `/v1/ai/configurations/history`, `/v1/ai/configurations/active` | history before/limit (max 20); active configuration and role observations |
| POST | `/v1/ai/configurations/activate`, `/v1/ai/configurations/rollback` | source_revision and expected_active_revision; new release |
| GET | `/v1/ai/readiness`, `/v1/ai/runtime`, `/v1/ai/runtime/clients`, `/v1/ai/usage` | local readiness, observed release, instance aggregates and native budget accounts (after/limit) |

No credential readback, client-side resolver, private-collection inference
fixture, second budget ledger, or direct provider transport is introduced.
Gateway management JSON uses route-specific limits (8 KiB test/credential,
32 KiB ordinary definitions, 128 KiB bindings/defaults) and bounded 2 MiB
response field projections. Upstream messages and unknown fields are dropped.
Malformed mutation responses are ambiguous, not automatic retry permission.

A confirmed upload group sends one immutable UUID batch via the existing
`batch` query parameter; per-file idempotency keys and receipt lookup are
unchanged. The managed backend pins the exact plan document on first admission,
not at browser confirmation. Search retains registered spaces and exact
physical query profiles; the compatible server-reported default is preferred
only when no explicit selection exists. The candidate set's own spaces and
fingerprints are retained. Registered catalog entries are not readiness proof.
The current job wire snapshot does not expose its stored configuration_revision;
the UI only displays this field if an actual later response provides it.
Resolver output does not return contract/space/scope, and history does not
identify which candidate revisions were published; the UI does not fabricate
those fields. Backend authorization and publication checks remain authoritative.

### Legacy provider import compatibility

Backend commits `7ee945a1a560` and `4ea1a19ad273` implement an operator-only
initial import and publication flow. `make ai-import` validates and publishes
only the initial release; optional preview/review ID and draft-only mode
remain available. The backend ignores the old `BOOELUO_AI_IMPORT_ON_INIT` dotenv
setting. Pass `IMPORT_AI` to Make for one invocation. With Managed AI enabled,
`make install` and `make ai-up` default to `auto` for a present provider YAML.
Use `0` to skip or `1` to require the initial import when pending. Ordinary
`make up` needs explicit `IMPORT_AI=1` for import. Active releases are retained.
No browser import route, credential readback or provider YAML proxy is added.
Connection transport limits and the typed profile `adapter` options are
explicitly projected by the local gateway. The editor displays and preserves
these imported options when creating another revision of the same binding;
advanced option editing is not yet exposed. Vision max_output_tokens can be
up to 65536, subject to actual backend adapter checks. Default import can publish the initial release through the existing normal
backend CAS and runtime gate. Subsequent UI edits remain explicitly validated
and activated. Normal container rebuilds retain the database Registry.


### Processing navigation and repair UX

Photo viewers and Post/Asset detail expose only a compact Processing status and link (no job progress bar, attempts, history, or retry controls). /jobs/asset/{asset_id}?revision={revision} is a frontend route, not a new API. Current-stage readback uses GET /v1/assets/{id}/processing; history uses the existing asset/revision-filtered jobs list. Unknown, inactive, and mismatched revisions do not enable mutation. Recorded execution success does not prove all derived evidence is available. Image content, tags and read-only relationships stay in the library.

Job Detail surfaces partial completion and direct step repair using the exact current stage's source Job/Step and server-declared retry eligibility. Ordinary whole-job retry remains restricted to failed jobs. Repair uses POST /v1/jobs/{id}/steps/{step_id}/retry with a stable Idempotency-Key; reprocess uses POST /v1/assets/{id}/reprocess. A user-confirmed batch freezes eligible failed steps, deduplicates alias rows, runs one repair at a time, observes the accepted job's terminal success, and revalidates revision, generation and eligibility before the next. Unknown outcomes, busy/stale assets, failed repairs, timeouts, and unmount stop later submissions. This is not an atomic batch or a new backend API. Retain the original key for an uncertain submission. No background submission on page close.

The consolidated image UI restores the six original content sections as one
flat tab strip (overview, structure/subjects, mood, tags, related, evidence
and details); unlinked/native-only Posts omit unavailable analysis sections.
Post and Asset URLs retain their separate authoritative identities. Overview
shows the adopted description and classification summary; facets, subjects,
impressions, supporting cues, tags, metadata and region results are directly
visible on their respective tabs. Only provenance, raw observation detail and
low-frequency mutation/diagnostic controls use disclosures. The current
linked Post's metadata editor is shared, while historical Asset revisions
remain read-only. Expensive observations and region/comparison reads are
deferred until their respective tabs. The photo
viewer has no task-management tabs. Processing exposes only current status
and job history tabs; transfer approval and refresh are explicit advanced
controls. Job detail uses one shared view for the drawer and deep URL;
diagnostic/history disclosures replace nested job tabs. Storage reconciliation
and other advanced maintenance remain available on the complete Job page.
The progress bar uses validated Job progress/state_counts only; unknown
classification is neutral and historical job results are separate from current
asset capability state. No new backend endpoint or direct provider access.

Image inspector interaction: the current route is interactive immediately;
retained history sources remain hidden/inert, and the floating viewer closes
its native modal before navigation. Read-only raw tag/Observation evidence
mounts only on disclosure, with bounded incremental lists. Main image
analysis tabs and their direct presentation remain unchanged. This avoids
building large hidden evidence trees during ordinary tab switches.

### Subject and region image inspection
Image Detail now uses seven flat tabs; Structure contains only whole-image facets, Subjects contains direct subject facets/relations, and Related contains region/cross-image results. Subject proposals with model whole-image input artifact provenance are mapped from normalized edges to verified current oriented-original dimensions. Region boxes already use original pixels. Both share the active-tab HTML overlay and bounded transient crop canvas. No projection onto sample derivatives, historical/current mismatches, unverified or concealed media. Invalid/unmapped proposals keep their text and no image marker. Original coordinates, source evidence and backend crop artifact links remain distinct. The detail inspector keeps its single-axis flex layout.

Related images and comparison candidates use the existing revision-checked asset viewer read, with three concurrent lookups per list, aborted on obsolete page/route, and no invented media URLs. Local deletion and display preferences apply to every thumbnail and fresh viewer read. Click opens the existing floating viewer where authorized; otherwise the deep detail URL remains available. No new API, external fetch, or automatic crop artifact retrieval.

### Tag category presentation
Snapshot adopted, candidate and suppressed tag lists group by the exact backend namespace and display readable tag names without repeating namespace prefixes. Qualified canonical names remain available in chip tooltips and the raw source/evidence lists. Unknown namespaces keep their names and a neutral color. Native tag types share the visual palette, but native search, selection, mutation, candidate state and backend policy remain unchanged. The visible tag cap and deferred evidence behavior are preserved.

### Main inspector facet visibility
Structure and subject tabs show only present facets with non-blank tags. Absent, unknown, not-applicable and empty dimensions are omitted from the main presentation; an entirely empty subject facet list renders no placeholder rows. Diagnostic Observation views retain every original state, tag and missing-dimension explanation. This is a read-only presentation filter, not a change to Snapshot fusion, evidence, taxonomy or processing.

### Focus inspector and thresholded relationships
Subject/Region coordinates are small inline read-only metadata under the title:
normalized model edges (0–1000) versus oriented-original pixel boxes. Empty
region sets, entity groups and comparison lists are omitted; failures and
actual evidence remain accessible. The main picture shades to 40% after a
150ms visual settle delay; then boxes scale .9–1 and fade in over 100ms
with 60ms staggering capped at 240ms. These are the current shared motion
defaults. Selection and tab changes are immediate.
Only verified same-source geometry may briefly fade out; stale/invalidated
media never remains interactive. Reduced motion or disabling annotation motion
skips entry/exit animations. Nonessential crop decoding uses an independent
150ms dwell and is canceled before launch on rapid tab changes; it is not a
visual delay.
The backend retains its original Top-K generation, UUID paging and evidence
contract. The frontend reads raw scores and the existing GET /v1/search/spaces
catalog when the metric is absent. A provisional display-only cosine cutoff
of 0.30 filters each returned page before metadata/thumbnail reads; distances
are sorted within each space on that page. Fingerprint relations are untouched.
Unknown metrics or unavailable catalog data do not acquire an invented
cutoff; L2 and inner product have no automatic threshold without a verified
normalization contract. Pages can be shorter or empty after filtering; the
original next cursor remains usable. No backend policy or API changes.

### Detail view slide and crop zoom
Tab selection and its active indicator update immediately. Only the active
content makes a short 8px directional slide (150ms delay, 180ms duration),
with the content visible and usable throughout. Changing tabs cancels the
previous pending/running animation, without keeping old views mounted.
Left/Right select the adjacent visible detail tab anywhere in the active
image detail route, including before a tab receives focus. Home/End are
limited to the focused tab strip. Open dialogs, other routes, text inputs,
sliders and other arrow-key widgets retain their normal keyboard behavior.
A focused related thumbnail owns its arrows rather than switching detail
tabs. Thumbnail collections navigate native focus by rendered geometry and
activate the existing link/button with Enter. The floating viewer accepts a
fresh Enter from neutral viewer focus to open the confirmed current image's
detail, not a pending or previous selection. A focused modal control keeps
its native Enter activation. Space toggles the floating information pane or
the detail workspace focus mode from neutral focus and their presentation
controls; unrelated form/management controls retain native keys. During the
floating pane layout transition, previous/next buttons, arrow navigation
and swipe are guarded locally.
Enter may still open the confirmed current detail, with the requested
pane state retained for return. Escape/close cancels the unfinished work.
No new endpoint or selection mutation is involved.
The image viewport keeps its authorized base sample mounted while decoding
an alternate source for the same image. The overlay is enabled only on the
verified matching source; switching back to the base sample does not require
a blank fade. Concealment or revision/authorization loss removes the pixels.
Both subject and region cards use the same expandable crop row. Expand/collapse
changes its real layout immediately and animates the existing crop preview
between its previous and new visual bounds (20ms delay, 200ms duration)
with uniform scaling. Rapid toggles retarget from the current visual rect;
no animated layout dimensions, duplicated canvas, or extra media request.
Both animations use the shared motion configuration, respect their individual
switches and reduced motion, and cancel when their views unmount.

The detail workstation adds an icon-only image-focus toggle, independent of
tabs, original-pixel sizing and original-file access. It changes only the
presentation layout and analysis overlay lock; the current authorized media is
fitted to the available workspace. A local guarded transition ignores repeated
toggle events until settled. The selected tab, annotations and inspector
scroll position are restored on exit. Ordinary pane changes and detail
tabs retain relative zoom and the normalized image-space center, clamped
only to the actual fitted pixels. Explicit 1:1 retains actual-pixel scale.
Entering Subjects or Related annotation mode (including restoring its
inspector from full-image mode) requires Fit. Both viewers use left-aligned
compact zoom controls, with a 100–1000% integer slider in detail and 100–400%
in the floating preview. Wheel zoom uses the pointer position. Pane layout
starts directly under the single workspace guard. A standalone floating
Fit remains visual-only and interruptible from the rendered transform.
Previous/next selection preserves the authorized old image's current
transform until the normal decoded swap; the new stage starts at Fit
without remembering old zoom. Image/route changes cancel obsolete work.
Neutral dialog focus has no outer ring; child controls retain focus cues.
Dragging remains available. Detail prefers the advertised authorized original
even in Fit, keeping its sample/preview fallback until decode succeeds or
when original is unavailable. Original-pixel sizing and opening the original
in a separate tab remain explicit actions. Analysis still verifies source
dimensions, and historical/concealed/deleted media cannot gain access.
The floating viewer does not automatically request original media. Native scrollbars reserve their gutter
and change visibility without changing the API or layout authority.


## Local connection management (candidate)

The managed runtime serves GET and POST /v1/frontend/connection beneath
its generated /connection-runtime/{runtimeId} namespace. It is a local
gateway endpoint, not a Go API route. The read response contains bounded
profile metadata, selected/running IDs, revision, key provider, apply
state, active write count and uncertain-write flag; no credential values,
private identity paths or keyring locators are returned.

POST accepts exact action-specific fields and expectedRevision. The apply
action has id (saved profile UUID or null to disconnect) and reconciled
(boolean acknowledgement of verified uncertain writes). It is rejected
while admitted writes or connection tests remain active, when the observed
revision is stale, or when required reconciliation has not been acknowledged.
Successful apply atomically persists the selection and changes the runtime
namespace, even when applying a previously selected profile with changed
credentials. The response is delivered to the initiating document; its old
namespace is then unusable for subsequent requests. No backend job is canceled
or resubmitted by this action.

## Container transport boundary (candidate)

The browser-facing API paths and runtime namespace remain unchanged. Caddy
forwards the exact reviewed paths through a private Unix socket. The
Gateway validates the original Host/Origin and only contacts the explicitly
enabled legacy alias or explicitly selected HTTPS/host-loopback origin. Backend authorization and route semantics remain unchanged. The local connection profile endpoint accepts canonical origins and optional per-profile CA trust;
only the transport appropriate to the selected launch may be contacted.

The Connection Manager summary includes networkMode (native, host, bridge, none) and profile privateCA boolean, never certificate bytes. Save supports caMode system/private and caPem; private/null retains the same CA only for unchanged origin, system/null selects system trust. Legacy save payloads remain accepted. Test reports health/client/admin and bounded policy/DNS/TCP/TLS observations with a stable reason code. Credentials are tested only after public health succeeds. Backend route permissions are unchanged.

### Branded presentation and rating-aware gallery

Presentation-only changes: primary pages use Semantic Relay, compact
subpages use Living Monogram, and floating viewer selection/loading uses
Visual Focus. The existing `src/core/motion.ts` flags/timing/CSS token
source controls the 400ms floor for both page sizes and viewer selection,
120ms loader entry and 180ms loader exit, loader loops, and bounded gallery
reveal. The incoming route mounts/reads immediately; explicitly marked
primary fallbacks retain the same overlay if their read exceeds the floor.
The decorative exit never gates actual ready content or replays an obsolete
route; gallery begins its gray/reveal sequence after that exit.
Existing viewer decode, identity, permission and metadata gates remain
authoritative. Query-only gallery filters do not restart a page floor.

Posts/Favorites/Pool use a gray placeholder with 50ms initial hold, then
a 120ms transition to a 10% verified grade tint. Images keep a 5px inset,
fade in after actual load, and reserve 60ms ready-time slots (240ms cap)
per gallery. Unknown or unsuccessful rating analysis remains neutral.
No change to API shape, backend scheduling, media authorization, native
Booru tags, security concealment, or upload receipt state. Static grade
colors and inset remain with motion disabled. Full browser verification
is pending.
