# Future backend integration: not implemented

This repository contains no production/live HTTP adapter, SSE transport, login, token storage, signed media delivery or real file transfer. It does not assume that all planned Gallery, Tags, Pools or Favorites APIs already exist.

The supplied project documents and earlier read-only review describe an existing processing API for jobs, uploads, events, retries, cancellation, storage reconciliation, metadata refresh, workers and health, with bearer principals. That historical inspection is not a claim about today's backend HEAD. Reinspect the authorized backend repository and actual OpenAPI before integration; do not invent routes or change the backend automatically.

1. Import a pinned/versioned released API contract as a reviewed artifact, not a relative path into a sibling checkout. Add wire validation and explicit domain mapping within each feature adapter.
2. Review authentication and same-origin gateway design. Never bundle backend secret-file bearer principals. Native EventSource does not provide an arbitrary Authorization-header option; choose a reviewed session or authenticated streaming transport with correct replay. Never place tokens in URLs.
3. Define authorized media retrieval independently of metadata access. Resolve only verified images; reject arbitrary remote URLs, private paths and native Booru mutation bypasses. Keep unsynced/no-asset posts browsable when permitted.
4. Establish server capabilities and safe failure classes. A hidden page is not authorization. Add a read-only health adapter; preserve frontend liveness when backend health checks fail, time out or return invalid responses.
5. Implement actual upload transport only after backend durable receipt, isolated staging, malware scanning, bounded decode, immutable content binding and safe-preview contracts pass. Distinguish sent bytes, accepted bytes, safety approval, stored image and AI completion. Unknown outcomes require lookup/reconciliation.
6. Keep backend jobs durable and browser queues transient. Do not reupload to retry AI, infer cancellation of an external write, or equate clearing the UI with deleting a post. Do not persist File objects/private filenames as a shortcut to resumable upload.
7. Bind queries to compatible vector spaces and preserve evidence/provenance/human corrections. Do not add graph prerequisites to ordinary similar-image search.
8. Add authorized non-private fixture integration tests, real failure/replay/recovery tests, content/privacy validation, auth/media isolation and live-adapter acceptance before enabling mode changes. No automatic real-to-mock fallback.

The current source is a separate frontend workstream. Completing its offline checks does not close parent P1 security/storage acceptance or P2 live UI/AI integration. Moebooru remains the owner of permanent posts/images/tags; Go owns durable processing and API security. Existing backend code, deployment, data and branches were not modified.
