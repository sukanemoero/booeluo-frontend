# API and domain contracts

UI ports and wire DTOs are distinct. The following local Live Mode mappings use the reviewed backend API contract (see [backend integration](backend-integration.md)). Offline adapters remain explicit failures rather than fake results.

| Feature | Current live contract |
|---|---|
| Library | Booru posts, native tag search, tag suggestions, pool detail, authorized media, capability-gated metadata edits and upload receipt history; personal favorites and full edit history deferred |
| System | `/health/live`, `/health/ready`, `/v1/system/health`, `/v1/system/ai`, `/v1/system/messaging`, Booru read probe; provider usage, worker leases, storage/integrity and writeback operations |
| Local gateway diagnostics | `/v1/frontend/diagnostics` returns configured numeric-loopback upstream and local admin-write opt-in status; admin credential required |
| Upload | `/v1/uploads` submit/receipt/list; bounded raw JPEG/PNG transfers with stable idempotency key and explicit external approval for semantic v3/v4/v5; per-upload writeback opt-out |
| Jobs | `/v1/jobs`, job detail, explicit retry/cancel, failure-history read and SSE; upload follows accepted job snapshots through injected read port |
| Search | Catalog `/v1/search/spaces`; single/multi/adaptive text, local tags/structured predicates, stored-image/hybrid queries, candidate-set reads and explicit text rerank |
| Analysis | Resolve PostRef or AssetRef; revision-bound evidence, snapshots, region sets/crops, comparison runs, asset-scoped external approval read/grant/revoke and explicit v3/v4/v5 analysis refresh |

PostRef is `{instanceId, postId}` and independent of an asset. Candidate sets preserve asset/revision identity rather than fabricating a PostRef. IDs, job, content revision, profile, space and event identities are distinct. Scores preserve raw metric/evidence meaning; no probability or human confirmation is inferred.

Reads accept abort signals. Cancellation of a read is not durable cancellation. An upload timeout is not proof of non-acceptance; lookup the receipt before replaying the same intent and key. No file read/decode/hash/preview/persistence outside the approved backend safety path. Security, ingestion and AI state are independent of byte transfer. A job snapshot supplies actual step states and `dimensions.security.preview_available`; only passed, stored, observed assets may request a verified preview. Backend authorization still controls every media request.

The UI shows partial/unknown/disabled states rather than a made-up aggregate percentage. Provider readiness reports capability availability, not live inference success. No credentials, raw provider config or arbitrary URLs are accepted as public runtime state.

## Core and processing integration (phase 1)

Reviewed backend: `booeluo/feature/multidimensional-vision` at
`e7f98f8ee90a4efa21f8170b8d5d72f35657a4593bd9bf7242312e8d3da63235`.
The frontend uses the plan catalog returned by `/v1/system/ai`, intersected with
its reviewed permanent-storage allowlist (`p1-storage-v2`, `p2-semantic-v3`,
`p2-semantic-v4`, `p2-semantic-v5`). Unknown plans, legacy non-gated plans and
mock plans are not admitted. If the catalog cannot be read, only a storage
attempt is offered; the backend remains the admission authority. Provider
plans need explicit batch transfer approval. Plan, approval and optional
`writeback=false` are fixed in the queued intent and retained across receipt
recovery/retry; the default inherits global writeback policy rather than
asserting that writeback will occur. No global writeback mutation is exposed.

Job detail projects outcome, terminal/known step counts, branch expansion,
AI capabilities, step IDs, attempt/generation, latest observed execution phase,
provider request diagnostics and paginated failure history. The snapshot is
read before SSE subscription; `Last-Event-ID` resumes after its cursor.
`step.phase_changed` invalidates the snapshot like other job events. Events are
not used to infer model progress, provider delivery, or writeback completion.
Missing additive fields remain unknown. Stale attempt/cursor observations are
ignored, and local batch counts do not represent overall model progress.

HTTP error handling retains bounded machine codes and request IDs, not arbitrary
upstream messages. Mutation transport supports query parameters, PATCH, DELETE
and explicit idempotency keys; this does not expand gateway authorization.
Administrator mutations and remaining library/search/analysis/system features
are outside this phase. No new dependency or backend configuration is required
by the frontend patch itself. Run `corepack yarn check` in a complete checkout and verify
live v4/v5 admission, polling/SSE recovery and security-gated previews against
an appropriately configured backend before deployment.

## Library and multidimensional search integration (phase 2)

Frontend base: `ce33721c1ca0ee9d563c432b3455103c84a7b1076fc2733f49672cec5cb70630`.
Reviewed backend: `booeluo/feature/multidimensional-vision` at
`49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28`.
The backend adds provider capacity deferrals and retry-budget counters; a step
waiting for provider capacity is not necessarily a failed provider attempt.
Keep the existing job state enum; show the backend reason, deferral count,
retry budget used and blocked timestamp separately. Missing fields are unknown.

Native Booru pagination and tag queries retain upstream semantics. Metadata
edits are per-operation capability-gated, check the observed `expected_change`,
and send tag deltas rather than a replacement tag list. The server remains
the concurrency and authorization authority. Re-read after conflicts or
ambiguous mutations; never automatically replay them. History is upload receipt
history, not an invented record of upstream edits.

Search uses registered spaces and query profiles. Multi-space fusion is limited
to 2–4 distinct compatible spaces; Adaptive uses backend-defined roles,
strategies, subject constraints and scores. Tags/structured-only searches omit
query text and need no provider catalog. Text-based search and text-only rerank
require separate explicit transfer confirmation. Image-origin queries use an
existing authorized asset revision and compatible stored vector, not raw files.
Preserve backend candidate order, all components, evidence coverage, constraints
and missing signals. Never infer probability, compare raw distances across
spaces, or turn a subject reference into a verified identity.

Asset detail keeps storage, observations, snapshot adoption, technical tags,
writeback, region and comparison evidence separate. Coordinate diagrams are
not overlaid on an unrelated resized image; current media is not an archive
of historical revisions. Refresh is explicit, checks current stored revision
and active external approval, sends an idempotency key, and does not grant
approval or silently retry. Reconcile ambiguous refresh against asset jobs.
The backend may reject an unavailable plan, stale asset or exhausted budget.

Full per-asset representation inventory, selective whole-image reanalysis,
raw-image search, graph/atlas, personal favorites, full upstream edit history
and admin operations are not supplied by this patch. No dependency changes,
backend migration or deployment configuration changes are performed here.
Run `corepack yarn check` in a complete checkout; live integration and browser
acceptance require a configured backend.

## System operations and workspace integration (phase 3)

Frontend base: `18dc16d71dfa1990d4ce3b7ee7e1d12112dc6ad998dfc8efe917cabbec68aaef`.
Reviewed backend: `booeluo/feature/multidimensional-vision` at
`49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28`.

System keeps the existing health overview and loads AI/Providers,
Storage/Integrity and Writeback sections only when selected. `/v1/system/ai`
and `/v1/search/spaces` are client reads; admin usage `/v1/system/providers`
(window `1h`, `24h`, `7d`, `30d`), `/v1/system/storage`, `/v1/workers`, and
writeback status/proposal/incident reads require the existing admin credential.
Render settled, estimated and unresolved costs independently; keep decimal USD
strings without floating-point aggregation. A profile/capability or vector
space declaration is not evidence of successful inference or current asset vectors.
Only explicitly projected operational fields are rendered, never raw provider
config, credentials or arbitrary upstream endpoint addresses.

Writeback exposes a global enabled flag, separate effective status and guard,
proposal and incident state counts, paged proposals and bounded incident reads.
The only new admin mutations are `PATCH /v1/writeback/settings`, proposal
approve/reject and incident resolve. They require `BOOELUO_WEB_ADMIN_WRITES=1`,
a configured admin credential, a direct loopback connection and same-origin
mutation checks. This is a trusted single-operator workspace, not multi-user
RBAC. The flag is shell-only, disabled by default and never persisted in
browser runtime settings. Backend authorization and policy remain authoritative.

Mutations require explicit confirmation and re-read the displayed record before
submission. This is a freshness check, not an atomic CAS for endpoints that do
not accept an expected revision. Unknown results require a new read, never an
automatic retry. Disabling writeback invalidates unsent work; enabling does not
revive it. Rejecting an add proposal records suppression. Approval is not
actual Booru delivery; resolving an incident does not restore missing tags.
No generic admin proxy, bulk transfer grant, writeback send/reconcile, forced
watchdog scan or deletion mutation is exposed.

Asset-scoped transfer approval uses client credentials and server owner scope.
Grant requires a current stored revision and explicit confirmation of asset-wide
`external_model` scope; revoke is a separate action, not a recall of past or
in-flight transfers. Neither grants permission for arbitrary providers nor
starts a refresh. Re-read after an ambiguous result.

Unsupported personal favorites remain excluded from navigation; existing route
compatibility is retained. Full account/RBAC, Graph/Atlas, complete per-asset
representation status and selective Vision reprocessing remain deferred. No
new third-party dependencies or backend migrations are introduced. Run
`corepack yarn check` in a complete checkout; browser, live provider and
admin-operation acceptance require a configured test backend.
