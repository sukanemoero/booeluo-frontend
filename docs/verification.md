# Verification

## API completion candidate - 2026-12-09

| Repository | Reviewed branch | Commit |
|---|---|---|
| Frontend | `feat/frontend-api-completion` | `1db229d124b6e220dadbfa4ffc570d5d1cbb859d176a06be8877201f8254f532` |
| Backend | `feature/multidimensional-vision` | `49aee7a297be113cace8e7d24a4c9b44be23771715a3293ec591ffeab9668b28` |

The three implementation commits are present on the frontend branch. The owner
reported pushing each part, including a correction to the phase-two
`MetadataEditor.tsx` type-narrowing error. A successful push is not test evidence.
The patch-authoring runs used reconstructed partial worktrees and targeted tests;
they were not complete pinned-toolchain or live acceptance runs. The following
status is limited to evidence available at the documentation review:

| Check | Status |
|---|---|
| Three-part implementation | Commits confirmed on the remote feature branch |
| Documentation source/contract review | Reviewed against the two commits above |
| Complete pinned `corepack yarn check` | Final command logs not supplied; owner reported pushing the completed changes |
| Current build-privacy report | Not supplied |
| Offline URL-based browser and release gate | Not supplied |
| Live backend, real provider and upload-security acceptance | Pending evidence |
| Container acceptance | Pending evidence |

The documentation update itself does not rerun the application tests, mutate
the backend or certify a release. Run [Testing](testing.md) and
[Live acceptance](live-stabilization.md) against the final reviewed checkout.
Record actual results, including failures, blocked/skipped tests and the tested
source commit. The historical `SOURCE-MANIFEST.sha256` and JSON verification
reports refer to the earlier baseline; do not regenerate them as current test
evidence without a new, scoped verification run.

## Historical offline baseline - 2026-12-07

The results below describe the earlier offline baseline (`452a0eb1`), not
subsequent Live Mode or API completion commits. They are retained as dated
historical evidence, not as results of the documentation review.

## Historical offline verdict

The historical offline baseline passed immutable dependency installation, source, type, unit, production-build and build-privacy checks. **Release acceptance is not complete:** URL-based Playwright E2E, `release:check`, and Docker/Podman container acceptance have not been run.

The committed `yarn.lock` installed successfully with Yarn 4.19.0. The pinned React19.2.8, TypeScript5.9.3 and Vite7.3.8 dependencies were used for the historical full typecheck and production build.

## Offline baseline: actual completed checks

| Check | Actual result | Scope / version |
|---|---|---|
| Immutable install | Pass | Yarn4.19.0; committed `yarn.lock` |
| Config checker | Pass | Strict public offline baseline |
| Module boundary checker | Pass | 60 authored source files; no cycles/private cross-feature imports/forbidden transports |
| Strict full TypeScript | Pass | Pinned React19.2.8 and TypeScript5.9.3 dependencies |
| Node unit / contract tests | **92 passed, 0 failed** | Config, launch, queue, health, events, ports, paths, theme and navigation |
| Production build | Pass | Vite7.3.8; 86 modules transformed |
| Build privacy | Pass | 9 browser artifacts checked in an isolated sentinel build |

`corepack yarn check` completed configuration validation, boundary checks, strict typechecking, all 92 tests and the production build. `corepack yarn test:build-privacy` also completed successfully. Both Vite builds emitted non-failing warnings that `upload/ui.ts` and `system/ui.ts` are both dynamically and statically imported, so those modules are not split into separate chunks.

## Historical evidence

The following narrower checks predate the historical pinned-toolchain run and remain useful as supplemental evidence. They do not replace URL-based E2E or container acceptance.

| Check | Historical result | Scope / version |
|---|---|---|
| Browser component compatibility | **9 scenarios passed** | Genuine production React18.2 / ReactDOM18.2; Chromium 144.0.7559.96; memory navigation, no URL loading |
| Node preview and host Nginx HTTP checks | **60 passed** | Real server/config behavior; Nginx1.26.3 with isolated paths/port; temporary compatibility assets |

The browser component run mounted the StrictMode wrapper (development-only effect replay was not validated) and exercised all feature pages, 100 synthetic selections (90 offline-blocked, 10 client-rejected), no local-file reading, cross-route queue retention, new-scope reset, manual offline status, unknown dependencies, 390px mobile layout, dialog Escape, dark-theme interaction with unavailable storage, disabled routes and zero uncaught browser exceptions.

Native browser-history behavior was separately unit-tested through the same injected port implementation. The component test's memory navigation does not prove browser back/forward/deep-link behavior against the production site. HTTP route delivery was tested independently; do not combine these into a false full-E2E claim.

Host HTTP checks covered all application/deep routes, exact config JSON/no-store, frontend-only health, HEAD responses, and rejection of env/config/source/git/backend/media/missing-asset paths. This is not proof of container user/volume/SELinux behavior.

## Historical gates not run

- URL-based Playwright E2E against the production preview.
- `corepack yarn release:check` and its combined evidence gate.
- Docker/Podman build/run, exact Node/Nginx image availability, rootless bind/read-only behavior and SELinux.
- Other browsers/platforms, actual backend/auth/media, malware scanning, storage durability/recovery, AI quality, throughput/performance and production security.

The earlier component compatibility run used an actual installed upstream React18 runtime, not a handcrafted replacement. It remains supplemental UI evidence; the historical React19 typecheck and Vite build do not turn that memory-navigation run into URL-based E2E.

## Historical acceptance commands

```bash
corepack yarn test:browser:install
corepack yarn preview
# In another terminal:
corepack yarn test:e2e
corepack yarn release:check
```

Run container acceptance separately before using the deployment templates. Record actual tool versions and final source/commit hash. Do not claim release acceptance until the remaining gates complete successfully.

Historical scope-aware evidence: [report](verification/report.json), [component compatibility](verification/component-compatibility.json), [HTTP checks](verification/http-checks.json). Verification did not modify the backend.

## UX and queue management candidate

The feature branch adds fixture/unit coverage for deferred batch confirmation, receipt-aware cancellation, ordered viewer navigation, rating concealment, guarded deletion, disabled mutations and ambiguous readback. The content-rating browser fixture now exercises the floating dialog before the existing detail route. These additions are not evidence of an executed full suite. Full dependency-pinned typecheck, boundary checks, build and browser verification are required before merge; do not infer deployment support from source contracts. The earlier reports above are historical.

## Backend parity candidate

Added focused unit tests in `tests/unit/knowledge-parity.test.ts` and `tests/unit/job-knowledge-recovery.test.ts` for exact routes, body and idempotency policies, admin opt-in, catalog validation and job eligibility. Execution pending; source additions are not test results.

## Upload confirmation action bar

The Live Mode batch consent is grouped directly beside Confirm & submit, with a native checkbox, theme-aware checked state, responsive wrapping and inline submission feedback. The existing deferred validation and immutable intent boundary are unchanged. An isolated intercepted browser regression scenario is available via `corepack yarn node tests/e2e/upload-confirmation.mjs` against an Offline Mode preview. It covers desktop adjacency, focus on missing consent, draft/plan reset, narrow layout and intercepted approved upload. Execution is pending; this is not a browser acceptance result.

## Accepted upload queue presentation

Accepted receipts reuse the local upload row and stage tracks. Historical rows read the existing authorized Jobs port (at most three concurrent reads per sweep), match receipt identity and revision, and withhold previews until observed safe storage. The expanded queue refreshes nonterminal observations; collapsing it aborts pending reads. Focused receipt projection and read-concurrency tests are committed; full pinned checks and browser acceptance remain pending.

## Failed upload removal

The upload row and both queue controllers share local removal eligibility. Confirmed transfer failures can be removed or bulk-cleared; unknown receipts and storage reconciliation remain protected. Focused policy and queue regression tests, plus the intercepted upload confirmation browser scenario, cover the distinction. Browser acceptance and the complete dependency-pinned checks are pending.

## Viewer fade and detail return

The floating viewer uses opacity-only transitions, latest-selection dwell, modal keyboard handling, a sectioned detail panel and a bounded source-route return pair. The browser fixture covers fast navigation without intermediate sample requests, regular navigation, full detail navigation and history Back, contextual return, focus restoration and reduced motion. Unit tests cover selection cancellation and opaque history entry identity. Five focused checks passed in an isolated Node v22.16.0 type-stripping run using the unchanged history adapter, its navigation tests and the two selection-timing cases. The pinned dependencies could not be acquired in that environment (registry DNS failure). The committed browser fixture and these focused checks do not constitute a completed browser or pinned build acceptance run.


## Dynamic AI management candidate — 2026-12-13

Backend source baseline `090e7147d4cd8ab4`, frontend dev baseline
`bf91db0e54c5`. The new local gateway, managed AI control-plane workspaces,
versioned writes, test flows, upload batch pin and search/job provenance were
committed on the dedicated feature branch. Per owner instruction, full
verification is deferred. No pinned dependency install, typecheck, unit
suite, production build, browser acceptance, backend migration/role startup,
or actual provider inference was executed in this round. Source review and
successful GitHub ref updates are not build or live acceptance evidence.
The backend itself is an unverified implementation candidate; use disposable
test data. See backend integration for remaining contract limitations.

### Local evidence and unified backend lifecycle (2026-12-13)

The user locally confirmed Managed AI startup, GET APIs, importer creating one
connection, three models, eleven profiles/bindings and credential generation 1,
and successful manual publication. This does not establish full frontend or
provider inference acceptance. Backend commit `4ea1a19ad273` adds opt-in startup
bootstrap, one-command initial import/publication and consolidated AI status.
Those new flows still require pinned build and live verification. No new
frontend API, provider transport or browser deployment control is introduced.

### Invocation-scoped initial import

Backend commit `e0f4d80188e4` moves first-release import intent to
`IMPORT_AI=1` on install-plan/install/up/ai-up (default 0). Backend
regression cases cover ignored dotenv, invalid mode/value, first startup,
active-release retention, core recovery and rejection on ordinary updates.
They were added, not executed by the editing agent. No frontend code or API
schema change is required. Check matching backend runtime and plan
availability independently after any deployment.
