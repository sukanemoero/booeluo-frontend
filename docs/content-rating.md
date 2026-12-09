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
