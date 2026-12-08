# API and domain contracts

UI ports and wire DTOs are distinct. The following local Live Mode mappings use the reviewed backend API contract (see [backend integration](backend-integration.md)). Offline adapters remain explicit failures rather than fake results.

| Feature | Current live contract |
|---|---|
| Library | Booru posts, tags, pools, authorized same-origin media; edits, history and personal favorites deferred |
| System | `/health/live`, `/health/ready`, `/v1/system/health`, `/v1/system/ai`, `/v1/system/messaging`, Booru read probe |
| Local gateway diagnostics | `/v1/frontend/diagnostics` returns only configured numeric-loopback upstream; admin monitoring credential required |
| Upload | `/v1/uploads` submit/receipt/list; bounded raw JPEG/PNG transfers with stable idempotency key and explicit external approval for semantic v3/v4/v5; per-upload writeback opt-out |
| Jobs | `/v1/jobs`, job detail, explicit retry/cancel, failure-history read and SSE; upload follows accepted job snapshots through injected read port |
| Search | Narrow live text adapter: catalog `/v1/search/spaces`, explicit POST `/v1/search/text`, immutable candidate set read; broader extension ports reserved |
| Analysis | Resolve post processing link, read `/v1/assets/{id}/observations` and `/snapshot` for that revision; no mutation or reprocessing |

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
by the frontend patch itself. Run `yarn check` in a complete checkout and verify
live v4/v5 admission, polling/SSE recovery and security-gated previews against
an appropriately configured backend before deployment.
