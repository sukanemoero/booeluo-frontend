# Frontend UX — Processing handoff

Base: `refactor/frontend-ux-foundation` at `c30d99e4ddddb2e885f570f8a34ca84ca0c5f6839028d88d8772dcfcc91797ec`.
Target: `refactor/frontend-ux-processing`. Backend contract inspected: `sukanemoero/booeluo` dev at `c29fd1d3fb28a9ebd55768ccb60b23e98d373552a82bfb93395910fb58313165`.

## Source changes

- Upload Center: compact file selection and plan/consent action area; single visible queue with local and paged receipt rows, identity-based deduplication, shared filters, separate transport/security/storage/AI evidence, existing confirmation and cancellation paths. Local-only selection/clear/retry controls remain separate from read-only historical receipts. Historical receipt-only jobs link to Jobs for authorized job actions.
- Job Manager: current-page groups by Asset ID and exact content revision, original backend cursor and state filter, optional Asset ID filter, bounded concurrent snapshot enrichment, explicit states and timestamps, security/stored/current-revision-gated media, shared viewer, technical IDs and step diagnostics. The backend summary list lacks detailed storage/step data; never claim missing fields are successful or group across unloaded pages. No new backend endpoint or provider request.
- Review Center: selected candidate comparison, explicitly loaded bounded graph evidence, actual review asset/revision source image when readable, original evidence in disclosure, separate entity-management view. Confirm exact open item/evidence with a new read before deciding. Unknown mutation outcomes remain locked until an explicit terminal readback; no automatic resend. Node IDs without a content revision are not guessed into media URLs.
- App composition: passes existing asset viewer, content rating and deletion visibility to the affected routes. No gateway, backend, dependency, global CSS or shared Foundation edits in this work package.

## Validation handoff

Tests were **not executed** in this delivery, by request. Added `tests/unit/frontend-ux-processing.test.ts` for the pure presentation/identity rules. This is source-level implementation, not a passed build or live-acceptance report.

Use the pinned Yarn toolchain on the integrated candidate:

```bash
corepack yarn install --immutable
corepack yarn check
corepack yarn test:build-privacy
```

Then run isolated browser/fixture and live acceptance. In particular:
- Upload: selection without reading bytes, missing consent focus, plan unavailable/changed, exact batch confirmation, pause/resume, cancellation/receipt races, failed clear, receipt-only history pagination, deduplication and stale-read/preview failure. Update existing E2E selectors for the unified receipt UI and filter controls; preserve all original behavioral assertions.
- Jobs: page/filter changes, same asset with different revisions, concurrent read bound, unavailable or forbidden details, old cursor, missing timestamps, safe image eligibility, concealment and deletion, viewer open/close/back and keyboard navigation, retry/cancel/readback, SSE, failure history and maintenance. Ensure no model call from any read.
- Review: partial/forbidden graph evidence, unknown or changed candidates, exact note bounds, admin-write opt-in and recheck, approve/reject once, ambiguous outcomes, terminal readback, merge/split, missing revisions and concealed media.
- Verify mobile, dark/light, keyboard/focus and zero unintended mutations. Review source and live endpoint compatibility; do not substitute mocked success for deployment verification.

Merge order: common Foundation into the integration candidate first, then Processing and Monitor. Do not merge or deploy before the authorized integration review. This document deliberately lives in a separate path to avoid documentation merge conflicts.

### Core Profile apply

The linked stored-asset Processing workspace now exposes an explicit Profile picker only when Backend reports `core_profile_apply` and eligible capabilities. Visible active Profiles are paginated through the existing Core Registry client. Resolution verifies recursive use permission; a changed active revision is rejected rather than silently substituted. Confirmation shows the exact Profile revision and targeted capability. The BFF injects the separate Core delegation token from the verified session, requires Backend write/Core use scopes and CSRF, and never forwards browser-supplied tokens. The existing Recovery intent reconciliation retains the exact selection and key after ambiguous acceptance. No new browser persistence or dependencies. Native Core posts now use the separate identity/processing contract below. Region/Compare Apply and pinned repair remain outside this slice; the personal default is described below.

### Native Core media identity link

For a visible Core post without a Processing asset, the Overview panel queries the owner-scoped Backend link state. GET only revalidates; explicit POST registers an immutable identity, with no upload body and no job. The BFF uses the same verified human session's Core library-read and Backend jobs scopes; write requires CSRF. No browser-provided media descriptor or delegation token is accepted. The panel intentionally keeps `Post.asset` separate from the native link. Native Processing is shown only when `analysis_ready` is true, with explicit per-asset transfer consent, and the owner-scoped response may include a stored analysis snapshot. Native link readiness is not evidence that a particular model is healthy or that a job succeeded. Repeated link attempts are idempotent. No original bytes are sent in either link request, and snapshot display does not automatically write Core tags.

### Personal default analysis Profile

Settings persists a single per-account exact active Profile revision in Core. It is an analysis convenience only; not a global provider selection, a Search Profile, automatic upload processing or a transfer grant. Profile Apply preselects a verified ready default and still requires capability selection, explicit confirmation, live graph resolution, job-scoped redemption, consent and budget checks. A stale or unavailable default is not silently upgraded or replaced. The API uses generation compare-and-set and the current account from the verified session; no account selector or browser persistence. The BFF requires `core.registry.use` and CSRF for writes. Clearing removes the selection, retains its generation, and does not change registry resources or existing jobs.

### Revision-scoped Provider runtime status

Active Connections, Models, Profiles and Strategies now expose separate Registry and Runtime status. Detail reads current authorized dependency configuration, exact credential version metadata, budget presence and caller-only recent observed inference; list rows fetch on demand. Only explicit Connection transport probe can open an operator-listed socket, with no HTTP, credentials, media or inference. A stale/missing revision or lost permission fails closed. The BFF supplies matching Core-use and Backend read/write audiences from its session and requires CSRF for probe; direct browser access to Core's internal runtime-context contract stays denied. Runtime status is not a deployment readiness guarantee, and no provider model discovery or periodic inference is implied.

### Native stored-vector similarity

The native image Overview offers an explicit similarity action with the exact active Profile revision and semantic/affective/full-image role. It uses an existing origin vector, verifies current source access through Backend/Core and displays only verified post links and distances. No provider inference, consent creation or budget reservation; results may be explicitly incomplete at the verification bound. The BFF allows only a bounded JSON POST with matching human audiences, Core library-read and registry-use scopes and Backend jobs-read/write, with CSRF. The internal Core source batch remains denied to the browser. Cross-owner search, text-query inference, rerank, Atlas and global graph integration are separate work.

Native similarity also supports the full-image embedding role, and does not depend on a semantic snapshot. The native Processing Apply targets come from the Backend; whole-image indexing uses the separate owner-verified direct index rather than the legacy global graph.
