# Architecture

## Ownership and dependency boundaries

Moebooru owns originals and canonical posts, tags and pools. The independent Go
backend owns processing data, durable jobs, evidence, vector retrieval, storage
verification, authorization, provider admission and the writeback ledger.
The frontend composes these capabilities; it is not a second processing engine.

`src/app/config.ts` assembles feature validators; `src/app/composition.ts`
creates one app scope and injects offline/live ports. Core owns shared identities,
errors and contracts and imports no features. Infrastructure owns approved
HTTP/XHR/event transports and navigation/preferences. Feature `index.ts` and
`ui.ts` files are public boundaries. Shared UI does not directly access business
adapters. Cross-feature imports must preserve these boundaries.

```mermaid
flowchart TD
    L[Launcher: private configuration] --> G[Local gateway]
    L --> C[Validated public runtime config]
    C --> A[App composition and scope]
    A --> F[Library / Upload / Jobs / Search / Analysis / System]
    F --> T[Infrastructure: HTTP / XHR / SSE]
    T --> G
    G --> B[Go API: public / client / admin routes]
    B --> M[Moebooru]
    B --> P[Processing data and job runtime]
    P --> R[Configured providers through backend policy]
```

In Offline Mode no live transport is instantiated for backend operations.
In Live Mode the gateway uses a fixed upstream, a route/method allowlist,
bounded requests and local-origin checks. Client and admin credentials remain
server-side. Specific admin mutations require a separate opt-in; see
[Security](../SECURITY.md). No direct browser connection to the backend
infrastructure, arbitrary forwarding or deployment-management layer is added.

## Feature boundaries

| Feature | Responsibility in the current candidate |
|---|---|
| Library | Native search, sorting, posts, tags, pool pagination, authorized media, metadata delta and receipt history |
| Upload | Immutable plan/consent/writeback intent, bounded raw transfer, receipt reconciliation and security-gated preview |
| Jobs | Authoritative snapshots, SSE invalidation/replay, step diagnostics, failure history and explicit retry/cancel |
| Search | Registered query spaces/profiles, single/multi/adaptive/local/stored-image/hybrid search, candidate sets and explicit text rerank |
| Analysis | Revision-bound asset/evidence reads, subject/region/comparison views, approval and explicit refresh |
| System | Shared health controller, capability catalog and separate on-demand operations adapter for AI, usage, budget, storage, workers and writeback |

Existing reserved extension interfaces are not automatically implemented ports.
The live search and analysis adapters supply their own reviewed boundaries.
`OperationsAPI` is injected through app scope; its tabs load details only when
selected. The shared health controller remains independent of these requests.
Neither an unavailable optional admin read nor an unavailable provider should
turn a confirmed API connection into an invented global outage.

## State and lifecycle

One app-scoped `StatusController` owns health snapshots, bounded reads and
last-request-wins. Live refresh is periodic and triggered on focus/reconnection;
the shell, System and Upload share it. Browser online state only triggers a
probe. Offline mode does not probe the backend.

`LiveUploadQueue` owns transient file references and bounded transfer concurrency.
After durable acceptance, it follows actual job snapshots with bounded concurrent
reads and stale-cursor guards. Job detail uses a snapshot-first SSE monitor;
new events invalidate the view and resume by cursor instead of synthesizing
state. Capacity waits, failed attempts, partial outcomes and dynamic fan-out
remain distinct. Clearing UI state is not durable cancellation. Reload discards
local file references; accepted work is recovered from receipts and Jobs.

Library, search catalogs and analysis use cancellable reads. Search and
mutations are explicit actions, not effects of navigation. Aborting a browser
request is not proof that backend work stopped. Metadata, transfer approval,
refresh and writeback operations re-read relevant state as appropriate. Reconcile
ambiguous outcomes instead of automatically replaying mutations. Analysis
separates observations, snapshots, regions, comparisons and writeback provenance;
coordinates and scores are evidence, not verified identity or probability.

Navigation is injected; theme is the only persisted browser preference. React
effects clean up subscriptions/timers. No new UI/state/animation dependency,
workflow engine or second job runner is introduced by API completion.

## Scope and limitations

Default Offline Mode and explicit local Live Mode remain supported. The local
bearer gateway is not an interactive login, multi-user RBAC or public hosting
solution. Personal favorites, full account integration, Graph/Atlas, complete
per-asset representation inventory, arbitrary selective Vision reprocessing,
raw-image query upload and UI container control remain deferred. See
[Decisions](decisions.md) for scope and [Verification](verification.md) for
acceptance; do not infer readiness from this architecture description.
