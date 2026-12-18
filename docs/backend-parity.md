# Backend parity — first increment

Development branch: feat/frontend-backend-parity. Backend baseline: 3dfedd9b84de75709d7cd27efef1869e47ce39410e6d4a3e7c248c15853ac048.

This increment implements explicit Graph neighborhood reads, existing Atlas projection reads and admin review item reads/decisions. It does not enable graph rebuild, projection creation, entity merge/split, lifecycle, or other maintenance routes. Those require their own confirmation and readback workflow. Graph is currently a bounded node/edge evidence browser; the Atlas uses the backend coordinates without computing clusters. Node and projection IDs are explicit inputs, not fabricated or inferred asset IDs. The review mutation is only available after an authorized list and local admin-write opt-in; an uncertain result stops further decisions for the mounted workspace. Backend authorization remains authoritative.

Offline mode does not call these APIs. The gateway uses exact path patterns and bounded read query parameters, with existing same-origin and loopback checks. Hard delete, account/RBAC and personal favorites remain deferred. No backend changes or production deployment are included.

Full pinned-toolchain checks, live role/owner authorization, unknown/forbidden responses, review readback, and browser acceptance are pending; source inspection is not test evidence.

## Knowledge operations

Atlas creation and directed similarity rebuild now have catalog-backed, explicitly confirmed admin workflows. The gateway uses the existing admin-write opt-in and bounded JSON. Projection readback uses the client principal. Unknown outcomes lock the mounted workflow. No clustering or automatic model calls are added. The focused tests below are source additions, not executed verification.

## Job recovery and entity operations

Adds graph-evidence-based entity merge and edge split, job metadata refresh and storage reconciliation. A split is limited to selected visible edges (20 per request); alias migration UI is not included. Metadata refresh is bodyless with an explicit idempotency key. Storage reconciliation is separate from ordinary retry; canceled jobs never qualify and duplicate risk must be acknowledged. Administrator writes use the existing opt-in, authorization and bounded request policy. The UI blocks uncertain mutation replay for the mounted workflow. Tests are committed but execution is pending.

Lifecycle, writeback plan/send/reconcile/export, standalone region/comparison detail and other uncovered routes remain pending. Personal favorites and hard delete remain unsupported.

## Operations completion

System Storage now exposes lifecycle overview, asset lifecycle observations/events and explicit watchdog scan. System Writeback exposes asset-bound planning, bounded send/reconcile (1–50), and bounded JSON export (100, no CSV). Run verifies the current reported sending permission; other mutations use the existing admin opt-in. Watchdog can change integrity and derived visibility but never mutates Booru. Operator lifecycle confirmation, deletion-intent cancellation and hard delete remain outside the allowlist. JSON export is a deliberate local download of admin-visible proposal data. Focused tests are added, not executed.

## Evidence corrections and favorite-member reads

The asset management panel adds human tag assert/reject and caption evidence, and explicit snapshot rebuild with writeback=false. It checks current stored revision/generation/snapshot before mutation. A stored correction with incomplete rebuild remains distinct from a rebuilt snapshot. Human entity-candidate input is not yet exposed. Post detail adds bounded read-only Booru favorited-by names, not personal favorites. Updated legacy route tests to the reviewed contracts and restored public image-recovery feature boundaries. Tests added but not executed.


## Managed AI candidate

The standalone frontend adds resource CRUD, credential status/set/revoke,
exact revisions/dependencies, configuration editing and publication,
resolver preview, durable synthetic test submission/history/cancel,
runtime/readiness/client aggregates and native budget-account pagination.
Upload batches use backend plan pinning; search and job views retain physical
execution provenance. The matching backend feature branch is required.
The complete integration has not been built or live-verified. Per-client
pool rows, pre-dispatch exact cost estimates and job configuration revision
exposure are backend limitations, not simulated frontend behavior. Initial
legacy registry import/publication is now a backend operator lifecycle command,
not a browser route.
