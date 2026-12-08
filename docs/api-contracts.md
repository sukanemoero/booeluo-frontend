# API and domain contracts

UI ports and wire DTOs are distinct. The following local Live Mode mappings use the reviewed backend API contract (see [backend integration](backend-integration.md)). Offline adapters remain explicit failures rather than fake results.

| Feature | Current live contract |
|---|---|
| Library | Booru posts, tags, pools, authorized same-origin media; edits, history and personal favorites deferred |
| System | `/health/live`, `/health/ready`, `/v1/system/health`, `/v1/system/ai`, `/v1/system/messaging`, Booru read probe |
| Local gateway diagnostics | `/v1/frontend/diagnostics` returns only configured numeric-loopback upstream; admin monitoring credential required |
| Upload | `/v1/uploads` submit/receipt/list; bounded raw JPEG/PNG transfers with stable idempotency key and explicit external approval for semantic plan |
| Jobs | `/v1/jobs`, job detail, explicit retry/cancel and SSE; upload follows accepted job snapshots through injected read port |
| Search | Narrow live text adapter: catalog `/v1/search/spaces`, explicit POST `/v1/search/text`, immutable candidate set read; broader extension ports reserved |
| Analysis | Resolve post processing link, read `/v1/assets/{id}/observations` and `/snapshot` for that revision; no mutation or reprocessing |

PostRef is `{instanceId, postId}` and independent of an asset. Candidate sets preserve asset/revision identity rather than fabricating a PostRef. IDs, job, content revision, profile, space and event identities are distinct. Scores preserve raw metric/evidence meaning; no probability or human confirmation is inferred.

Reads accept abort signals. Cancellation of a read is not durable cancellation. An upload timeout is not proof of non-acceptance; lookup the receipt before replaying the same intent and key. No file read/decode/hash/preview/persistence outside the approved backend safety path. Security, ingestion and AI state are independent of byte transfer. A job snapshot supplies actual step states and `dimensions.security.preview_available`; only passed, stored, observed assets may request a verified preview. Backend authorization still controls every media request.

The UI shows partial/unknown/disabled states rather than a made-up aggregate percentage. Provider readiness reports capability availability, not live inference success. No credentials, raw provider config or arbitrary URLs are accepted as public runtime state.
