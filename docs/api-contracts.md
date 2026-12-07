# API and domain contracts

These are UI-facing TypeScript ports, not claims about backend endpoints. No HTTP path, generated wire client, bearer token, EventSource or live media implementation is included.

| Contract | Source | Behavior today |
|---|---|---|
| LibraryAPI | features/library/contract.ts | Read/edit/favorite intents reject typed offline errors |
| UploadAPI | features/upload/contract.ts | Submission/receipt/retry/cancel abstractions; no bytes sent |
| SearchAPI | features/search/contract.ts | Explicit compatible vector spaces and query variants; offline |
| AnalysisAPI | features/analysis/contract.ts | Evidence/provenance and reprocessing intent; offline |
| JobsAPI / JobEvents | features/jobs/contract.ts | Snapshots and intents; event source reports offline, no timers |
| SystemAPI | features/system/contract.ts | Observed health contract; offline adapter rejects |
| MediaAPI | core/contracts.ts | Authorized verified-media abstraction only; no implementation |

PostRef is `{ instanceId, postId }`, independent of whether a Processing asset exists. External IDs are opaque; never coerce large IDs to unsafe JavaScript numbers. Asset content revision/generation, job, upload, profile, space and event identities are distinct. Wire DTOs need an explicit future adapter mapping.

Reads accept RequestContext with AbortSignal. Canceling a read is not a durable cancellation of an upload or job. Offline adapters reject with a safe typed AppError; they do not return empty collections, fake capabilities or confirmed mutations. Unknown underlying exceptions are reduced to a safe generic error rather than exposing stack traces or credentials.

Pages are bounded, using opaque optional cursors. Concrete cursor stability and server sorting must be agreed with the actual backend before real integration. Current views use bounded first-page queries and unavailable states; complete live cursor pagination, alias management, media viewing and collection editing are not claimed.

Mutations describe specific intent and confirmed/ambiguous outcomes. An acceptance timeout is not proof the server did nothing. Stable per-item idempotency is not proof of ownership or exactly-once delivery. Future accepted uploads must use receipt lookup/reconciliation before unsafe retry. `duplicate` is not semantic similarity.

Upload state dimensions are separately modeled: transfer, durable acceptance, security, ingestion and AI. The shipped queue never leaves the local/unaccepted side of those contracts. A filename extension is a UI hint, not validated image content. No mock scanner assigns passed/rejected security results to user files.

Job events expose a callback and unsubscribe function, not a guessed transport. The event policy uses explicit revisions/generations, ignores duplicates/older events and requests snapshot resync on gaps or incompatible generations. It does not compare opaque event IDs lexically. Real replay, retention, authentication and snapshot consistency are deferred.

Search contracts retain profile/space identity, modality, metric and evidence. Similarity is not probability, AI observations are not human-confirmed tags, and image/region queries must reference authorized validated assets. Current controls without required capabilities remain disabled rather than sending synthetic searches.

## Contract acceptance today

The Node tests exercise offline failures, cancellation, mutation failure, event cleanup/order classification, status-controller failure/timeout/reordering, and local upload invariants. They do not certify a remote API or security gateway. Replace an offline adapter only after the integration checklist is satisfied.
