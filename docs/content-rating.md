# Content rating integration (patch 04)

Frontend base: `7d034761065b529edcf6647b2a49e7b4652e3e62f3ebfde50b5fcb4f925e8549` (`dev`).
Backend contract reviewed: `775116446ce5183c4be549e8ab07e83e611c700c7a069469b5c50f18cbd121cf` (`feat/nsfw-metadata`).

## Behavior and boundaries

- Decode optional `processing.metadata.nsfw` (schema version 1) into a separate typed `Post.nsfw`; native Booru `rating`, tag edit payloads, authorization and media paths are unchanged. Legacy servers and malformed/future metadata remain readable. Never infer a completed General result from missing data, a processing link or native rating.
- Show an AI grade/status badge on gallery and pool cards and the post Image Inspector. No categories, scores, or identities are inferred. A failed detail stage does not erase a successful rating.
- Show all authorized previews by default. The user may conceal high-rated previews or additionally conceal absent/incomplete ratings. Concealment keeps each card visible in its original order; the post inspector omits the original-media link and controls when concealed. Changing this preference does not send another request or alter pagination.
- Display preference is memory-only and shared across library routes until reload. It is not a security boundary, parental control, or moderation enforcement. Search results, asset detail, analysis crops, and upload previews have separate contracts and are not covered by this library preference. No localStorage/sessionStorage writes, new dependencies, gateway changes, automatic provider calls or native rating changes.
- Backend Content Rating remains opt-in. Selective Vision reprocessing in the frontend is not enabled by this read/display patch. The existing refresh allowlist and consent checks are not broadened.

## Verification checklist

From the complete frontend checkout, with the pinned Node/Yarn dependencies:

```sh
corepack yarn install --immutable
corepack yarn check
corepack yarn test:build-privacy
```

The post inspector has an explicit read-only reload control; it does not schedule analysis. The UX refactor's gallery sizing, tag grouping and lazy analysis remain intact. Existing snapshot tag views continue to distinguish accepted, candidate and suppressed evidence from canonical tags.

The focused synthetic parser and native post mapper tests are in `tests/unit/content-rating.test.ts`. Verify browser behavior with an isolated authorized fixture backend: old backend/no metadata, not_started General, failed General, successful General/Sensitive/Questionable/Explicit, failed detail, pool response without Processing metadata, and quarantined or hidden posts. Confirm all authorized images still display by default; after opting in, verify concealed cards remain in place and do not mount media elements or provide an overview original-media link. Confirm preference survives library navigation and resets on reload, while native rating edits and list ordering are unaffected. Use synthetic non-sensitive fixtures; never test with a real private collection or send it to a model. The isolated Playwright scenario in `tests/e2e/content-rating.mjs` exercises the gallery and post inspector with synthetic responses. Run against a built Offline Mode preview using `corepack yarn node tests/e2e/content-rating.mjs` (set `BOOELUO_E2E_BASE_URL` for a different loopback port). Full pinned typecheck/build, browser and real-backend acceptance must be reported separately.

## Patch 05: cross-contract acceptance

Frontend base: `23a5b3d81e9039b5a6dcbe4042bfaef847beebd21ae4ed8ee8c914773287aaf0`.
The new unit case in `tests/unit/content-rating-contract.test.ts` uses the real
library adapter and checks identical list/detail/pool projection, native rating
independence, pagination and one request per read. The expanded isolated browser
fixture covers all four grades, absent/failed/future metadata, restricted media,
stable card order, and explicit reload of a changed backend snapshot. No real
model, private image or backend mutation is involved. The fixture also checks
that opening a concealed post does not request its sample/original, that a
restricted post never requests media, and that browsing does not read analysis
until the analysis tab is opened. Existing non-library media scopes remain out
of scope; this is not a site-wide safety filter.

From the full checkout run `corepack yarn install --immutable`,
`corepack yarn check` and `corepack yarn test:build-privacy`. In a separate
terminal start the built Offline Mode preview as described in [Testing](testing.md).
Then run the existing offline browser suite and the dedicated rating fixture:

```sh
corepack yarn test:e2e
corepack yarn test:e2e:content-rating
```

`test:e2e:content-rating` is an explicit supplemental fixture gate, not a change
in the existing release gate or a claim that real-backend testing passed.
Record exact backend/frontend commits and whether each command passed, failed,
was skipped or was blocked. For the real backend enable the opt-in profile and
run the single authorized-fixture workflow in its `docs/content-rating-patch.md`.
Compare the same post's native rating, revision and optional NSFW metadata
before/after refresh. Use the post inspector's read-only reload; the frontend
still does not expose the new selective Vision refresh command. Do not merge as
release-ready based on a successful push alone.

## Patch 09: independent rating integration

Frontend base: `c0799542907e78489b6c9a9684d61da5957ff1d692c4d019aaae4923c7789fb9`.
Backend reviewed: `62789a65a31da066073f185afe9b29a560eb7ffe8833f20db7cc2f6c89e11033` (patches 07/08).
The earlier read-only patches remain historical. Both the native post projection
and revision-bound Snapshot now share one parser for optional `nsfw.categories`.
Only the five supported broad labels are accepted; malformed category lists
are ignored without losing a valid grade. Missing categories may reflect old
snapshots or suppression and do not imply analysis failure. Ordinary tags
(including ecchi) remain separate. Categories are read-only evidence, not
native tags, permissions or verified facts. The analysis inspector preserves
category provenance when present, including historical observations; only the
Snapshot/metadata is used to display the current projected classification.

The upload picker and Gateway accept `p2-semantic-v6` only with the existing
catalog and transfer-consent checks. Use that plan when the backend advertises
it as available. The Analysis Refresh selector also offers
`p2-content-rating-refresh-v2` (NSFW independent refresh), using the existing
current stored revision, approval, explicit confirmation and idempotency
checks. No new route, automatic submission, or broader access is introduced.
Older servers may refuse this new plan; backend admission remains authoritative.
Refresh acceptance is not completion. Follow the Job, then reload the relevant
Snapshot and post. Neither upgrade retroactively rewrites stored snapshots.
The library concealment scope and default display preference remain unchanged.

Run the pinned `corepack yarn check`, `corepack yarn test:build-privacy` and
`corepack yarn test:e2e:content-rating` against the built Offline Mode preview.
The new unit fixture exercises category validation, snapshot and observation
provenance, v6 admission and no-body refresh with current revision/approval
checks and receipt verification. Browser fixture includes the dedicated
category section and reload. For real-backend acceptance enable the independent
profile as documented in the backend; use a small authorized non-private test
asset, confirm the `content_rating` step and compare the resulting metadata.
Report actual outcomes separately; no test here calls a real model.

## UI consolidation: browsing preference placement

The full adult-content display preference now lives in Settings (介面設定).
Gallery, Favorites and Pool collection toolbars provide a compact shortcut to
the same in-memory state; individual Post/Asset detail and the floating viewer
do not offer the preference selector. They continue to display their actual
AI classification and apply the existing concealment rules. Settings' reset
also restores the default show-all mode. A browser reload still resets the
preference; no new persistence, API, native rating mutation or automatic
analysis is introduced. The three modes and server authorization behavior are
unchanged. This setting is not a site-wide security boundary.

The current browser fixture verifies the Settings-to-library navigation,
absence of the selector from image detail, shared gallery shortcut, reload
and reset behavior, media omission and unchanged native grading. The compact
image detail reads may include lightweight status and snapshot requests;
Observation, region and comparison reads remain deferred. These placement
changes supersede the earlier fixture assumptions about the standalone
post inspector toolbar.

The restored flat image-detail tabs show the actual AI rating and its read-only
category tags in the Tags section without an additional metadata disclosure.
The Evidence and Details section keeps native rating and asset metadata visible;
raw observation detail stays separately expandable. The Settings placement,
concealment modes and authorization boundary are unchanged.
