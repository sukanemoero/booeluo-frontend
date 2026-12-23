# Verification

## Four-service mesh integration candidate (2026-12-22)

- **Branch:** `integration/four-service-mesh`
- **Reconciled baseline:** `origin/dev` (`4216e32a0d186d6abf91950f007133ffba9af2ec7d19efa7322411bef49012a0`)
- **Baseline remediation commit:** `b30bf489f44119ca82edf5bb226ca7af9c4df4c88fe3c061d08bb38c8f65182d` (`fix(baseline): remediate E2E regressions and broken Makefile targets`)
- **Host environment:** Linux, Node.js `v22.23.4` (below pinned `26.15.0` in `.node-version` / `package.json`), Corepack `0.37.0`, Yarn `4.19.0`, Podman `5.8.11` (rootless), Playwright Chromium `143.0.7499.4`, OpenSSL `3.5.9`.
- **Container build & runtime environment:** Rootless Podman `5.8.11` running pinned `docker.io/library/node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818` (`node v26.15.0`, `age v1.4.0`, UID `1000`, `--read-only`, `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--pids-limit=256`, `--memory=512m`, `--network=none`, owner-private Unix socket).

### Executed verification commands and outcomes

| Check | Environment | Result |
|---|---|---|
| `corepack yarn typecheck:core` | Host (`node v22.23.4`) | PASS |
| `corepack yarn check` (`config:check`, `boundaries` 242 files, full strict `tsc`, `test`, Vite build) | Host (`node v22.23.4`) | PASS (`310/310` unit & security/integration tests, `0` failed, `0` skipped) |
| `corepack yarn test:build-privacy` | Host (`node v22.23.4`) | PASS (`23` browser artifacts checked) |
| `corepack yarn release:check` | Host (`node v22.23.4`) | PASS |
| `make quadlet-check` | Host (`node v22.23.4`) | PASS |
| Playwright E2E (`browser`, `content-rating`, `inspector`, `inspector-layout`, `operations`, `search`, `upload-confirmation`, `frontend-ux`) | Host (`node v22.23.4`, Chromium `143.0.7499.4`) | PASS (`8/8` suites, `0` failed, `0` skipped) |
| `podman build -f deploy/frontend/Containerfile -t localhost/booeluo/frontend:four-service-mesh .` | Rootless Podman `5.8.11` (pinned `node v26.15.0`, `corepack 0.37.0`, `yarn 4.19.0`) | PASS (`3d9ab8039168e2158baff799110eb624d17b96e4416fd43ccac171adc49042af`) |
| Hardened Rootless Podman Unix-socket runtime acceptance (`--read-only`, `--cap-drop=ALL`, UID `1000`) | Rootless Podman `5.8.11` (`node v26.15.0`) | PASS (`healthz`, `runtime-config-no-leak`, `spa-html-csp`, `forbidden-env-404`, `auth-session-safe`, `security-outage-blocks-login-503`, `independent-readiness`, `core-write-501`, `host-validation-403`) |

### Security and negative coverage verified

- **OIDC / JWT / Session (`tests/unit/bff-oidc-security.test.ts`):** Authorization Code + PKCE S256 (`code_challenge_method=S256`), single-use `state` + `HttpOnly` login binding cookie (anti-replay, anti-login-CSRF), RFC 9207 `iss` enforcement, RS256 JWKS verification rejecting `alg=none`, unknown `kid`, wrong `nonce`, ID tokens used as API tokens, multi-audience tokens, wrong audience, and expiry; session ID regeneration on login (anti-fixation); `X-CSRF-Token` + exact `Origin`/`Host` enforcement on state-changing requests; single-flight refresh token rotation; RFC 7009 logout revocation; idle timeout expiry; zero raw token/secret exposure in `/auth/session`; Security outage blocking `/auth/login` with `503`.
- **Audience isolation & partial outages (`tests/unit/bff-oidc-security.test.ts`, `tests/unit/bff-multiservice-core.test.ts`):** Core-only (`aud=core-api`) token is forwarded only to allowlisted Core OpenAPI 1.1.0 read routes and is structurally never forwarded to Backend (`503 backend_audience_unavailable`); Core `core.registry.use` scope enforcement; Core BrowserSession-only writes fail closed (`501 core_bearer_write_not_supported`); Backend workload `POST /core/v1/execution-snapshot` rejected (`404`); Backend outage preserves Core Registry reads and independent degraded readiness (`core: online`, `backend: offline`).
- **Transport & Rootless Podman/Quadlet (`tests/unit/quadlet-deployment.test.ts`):** Custom CA bundle + workload mTLS client certificate handshake (missing client cert rejected); explicit HTTP `CONNECT` egress proxy tunnel without silent direct bypass (`403` proxy rejection fails closed); Quadlet hardening validation (`ReadOnly=true`, `DropCapability=ALL`, `NoNewPrivileges=true`, `User=1000:1000`, no `Network=host`, no engine sockets); rejection of Docker Engine and host networking (`compose.host.yaml` removed).

### Remaining live integration blockers (not claimed verified)

Fixture and mock-peer tests do **not** constitute live four-service mesh or
production acceptance. The following remain blocked pending peer freezes
documented in [Peer contract proposals](peer-contracts.md):

1. `booeluo-security`: Dedicated `frontend-gateway` confidential BFF client registration and approved distinct Backend API audience / delegation mechanism.
2. `booeluo-core`: Bearer `AccessToken` support for Core Registry writes, Core native Library/Favorites/Account JSON APIs, and upload handoff alignment.
3. `booeluo-backend`: Frozen separated OpenAPI, Backend JWT audience validation, and route retirement boundary for `/v1/booru/*` and `/v1/ai/*`.
4. `booeluo` (Main): End-to-end live Quadlet + Main Caddy HTTPS ingress + Kuma/Envoy mesh integration acceptance against live peer services.

## Connection workspace build regression (2026-12-15)

The owner reported a failed Web image TypeScript build at b0d2799: the
pinned Node type definitions reject autoSelectFamily in HTTP RequestOptions,
and ProfileEditorDialog omitted its Icon import. Remove the redundant
option (explicit family 4 and the checked IPv4 lookup remain), and add the
missing import. No dependency, trust policy, vault or Compose changes are
needed. The fixes are source-only; rebuild and tests have not been run here.

## Connection workspace redesign (candidate)

The global live banner is concise and links directly to connection settings.
The workspace places the selected/active profile above saved profiles and
collapsible vault/recovery panels. Native blocking confirm calls are removed
from this feature; shared styled native dialogs preserve keyboard focus,
explicit consent, mutation deduplication and generation/revision checks.
Observed transport stages are displayed separately from untested stages and
configured credentials. Browser, accessibility, motion and build checks are
pending at the owner's request.

## Endpoint transport and network selection (candidate)

Managed profiles accept canonical HTTP loopback or HTTPS origins; the old
explicit API alias is retained. All proxy and explicit probe traffic uses
the same IPv4 pinned lookup and TLS checks. The Compose launcher separates
bridge, explicit local host and offline network modes. Existing vault rows
are decoded without destructive migration. Endpoint/CA/network tests are
added but not executed. Custom CA, DNS, TLS, Docker and Podman live
acceptance remain pending.

## Docker initial-build regression (2026-12-15)

The owner reported a successful pinned Gateway image build on Docker, then
an initialization failure reading /app/package.json as UID 1000, and a
Web build failure TS2322 at RegionCrop.tsx. These are actual owner-reported
failures at 657a5a9, not successful runtime acceptance. Normalize shipped
application/static-file modes during image construction; check Gateway
entrypoint readability as its runtime UID. Keep secret and database
volumes private and unchanged. Parameterize the inspector crop motion
ref with the concrete div element type. The quick-start stops on failed
initialization. The fixes have not been rebuilt or tested in the editing
environment; Docker retry, Podman and Live Mode acceptance remain pending.

## Compose-first gateway and Caddy (candidate)

Independent Caddy and Node gateway images use pinned upstream digests, a
private Unix socket and separate data/key volumes. Only the
explicit dedicated backend API alias is permitted for container requests.
The Node, Caddy, Corepack and age version pins are recorded in versions.lock.json.
No container engine or npm registry was available in the editing environment.
Docker and Podman acceptance, image builds and dependency upgrades remain pending.

## SQLite vault and persistence port (candidate)

The encrypted registry now uses the SQLite adapter with a schema version,
transactional revision CAS and an exclusive database session. The original
age ciphertext is retained during explicit migration. Native OS locks replace
PID files for new sessions. Build, typecheck, migration, contention and crash
recovery checks are pending at the owner's request.

## Managed runtime media path regression (candidate)

Correct the authorized-original check and region crop artifact links to use
the same generation-scoped API path as the media adapter. Retain current
revision, active lifecycle, stored-original and geometry checks. Added a
focused managed-namespace regression test; execution and live validation
remain pending at the owner's request.

## Managed connection runtime reload (candidate)

The feature branch adds controlled in-process gateway apply, generation
fencing, local upload/deletion guards and an encrypted-vault quick start.
The owner requested local validation instead of running tests during editing.
Build, typecheck, unit, browser and live/container acceptance are pending.

## Media quality and Processing thumbnails - 2026-12-15

Based on `e242519f012f`. The selected floating viewer now consumes advertised
original URLs, upgrades after decoding, and falls back through available
sample/preview sources. The thumbnail lifecycle uses bounded retries and
same-revision authorization. Detail media supports preview fallback after
sample failure. Optional viewer AI metadata is bounded separately; unknown
ratings still follow concealment policy. Added focused source-selection and authorization tests and
synthetic browser coverage in `inspector.mjs` and `operations.mjs`.
The pinned full typecheck, build, unit suite and browser acceptance have not
been executed for this change; live backend media fidelity remains unverified.

## Launch mode and token paths - 2026-12-15

The `dev` launch-mode change is based on `0876e77a8383`. It adds regression
coverage for explicit `--live`, offline default even with legacy live YAML,
public/private configuration separation, relative and absolute token paths,
and rejection of checkout paths and unsafe symlinks. Source changes and added
tests are not evidence of a completed pinned-toolchain check. Run `corepack
yarn check`, `corepack yarn test:build-privacy`, and the offline/live launch
checks in [Configuration](configuration.md) before claiming acceptance. Live
backend, browser and container acceptance remain separate.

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

## Frontend UX integration — 2026-12-13

All four frontend work packages were merged, in order, into the local
`integration/frontend-ux` branch from
`7da3c41e4df385834431a350a57aaf31abc02f75f1c85f70753d54d8bcf5b5b5`.
Each feature branch contained the same Foundation commit. The merges did not
conflict. No branch was pushed or advanced during this verification.

| Work package | Source tip | Merge |
|---|---|---|
| Foundation | `c30d99e4ddddb2e885f570f8a34ca84ca0c5f6839028d88d8772dcfcc91797ec` | `356c5e913221aa5c5d69b4d7195e95efc03cc5d69936305007e6aa94180d9865` |
| Processing | `69ba5afcb1f23ec9764bf2f28b9b7eb302ea42c25e0351a582ab10bd09ecf472` | `8fbeba5b7916d6d1e4e5b6e25a3c97cf0a46ba8b3da80660e1d7e11f6c100b41` |
| Monitor | `1eefc53da87a7bebbd2b922918d7f301fb76f2a7b0a6a8f50687a40c1f60cb84` | `d4d8f41db14921610c57d611962a0a25bb592ba2d6f4ecfa6a05af6119ebf0d2` |
| Managed AI | `8db61d05c4e529a1926956e2cc0a348c43b819155bb0127058290db39bfeeb80` | `69b1bd4146af200ad5da6c6f2531780e91bca12ec89845f1d0f3fa46a532860e` |

Tested source:
`3c90fade6fb5bbd13962f551ab79b7a51d3ea1c7b648b3d14952930fdc3eb652`.
The subsequent verification commit changes documentation only.
Integration fixes covered 320px header overflow, Viewer history restoration,
Graph/Atlas/Review deep links, the upload selector label and redundant queue
shortcut, and health probe cancellation while the app is hidden or the browser
is offline. Initial failures from older search and workspace fixtures were
corrected without weakening consent or permission checks.

| Gate | Outcome |
|---|---|
| `corepack yarn install --immutable` | Passed; lockfile unchanged |
| `corepack yarn typecheck:core`, `corepack yarn check` | Passed; config, boundaries, complete typecheck, 223 unit tests and build |
| `corepack yarn test:build-privacy` | Passed; 20 emitted browser files checked |
| `corepack yarn test:browser:install` | Passed using Playwright's Linux fallback build |
| `corepack yarn test:e2e`, `corepack yarn test:e2e:content-rating` | Passed against explicit Offline Mode preview |
| `corepack yarn node tests/e2e/{inspector,operations,search,upload-confirmation,frontend-ux}.mjs` (run individually) | All five passed using intercepted synthetic responses |
| `corepack yarn release:check` | Passed; local evidence prerequisites only |

Toolchain: Node 24.18.0, Yarn 4.19.0, React/React DOM 19.2.8, TypeScript
5.9.3, Vite 7.3.8, Playwright 1.57.0, Chromium 143.0.7499.4. Vite reported
that Upload's UI entry has both static and dynamic imports; the warning did
not prevent build or privacy checks. Screenshots were reviewed from the local,
untracked `.artifacts/frontend-ux/` directory. See [Testing](testing.md) to
reproduce the fixtures.

Source cross-checks used the backend's OpenAPI and handlers on backend
`dev` at `c29fd1d3fb28a9ebd55768ccb60b23e98d373552a82bfb93395910fb58313165`
for jobs, health and Review, and `feat/dynamic-ai-provider-management` at
`e0f4d80188e4ee01a05653e92d627f58e15a469bacf5c3ed9f8cec0be59b6b65` for
managed releases and usage. Backend `dev` does not have those managed AI
routes. A disposable matching backend was not started; Live Mode,
provider inference, real admin actions and container acceptance were not run.


### Expandable upload rows — dual progress tracks

The compact queue retains both the five observed upload-stage segments and a
thin segment for each observed backend step (or an empty, labeled track when
step evidence is absent). Expanding the same row enlarges the existing
permission-checked preview and both tracks, labels the stages, opens the step
list by default, and retains the other technical disclosure groups. No new
media route, upload or job mutation behavior is introduced. The intercepted
upload browser regression now checks both tracks, expansion/collapse geometry,
preview identity, default step visibility and rejection placeholders. These
changes and the updated regression have not been built or executed against the
new checkout in the authoring environment (GitHub DNS unavailable for local
Git checkout); prior integration results do not certify this revision.

### Upload row navigation refinement

An icon-only, keyboard-accessible disclosure control now sits immediately to
the left of the preview in both local and recovered rows (right chevron when
collapsed, down when expanded). A visible authorized thumbnail uses the same
existing Post/Asset detail destination as the previous image action. The
redundant image button is removed when that thumbnail is available; otherwise
the existing image action, if present, remains available. Placeholders are
not clickable media. The same safety, rating, deletion and navigation guards
remain in place. The existing intercepted upload regression additionally
checks arrow placement, preview links, and navigation. Build and browser
execution remain pending in this authoring environment.

### Upload row expansion motion

The upload feature now measures the before/after intrinsic row layouts and
animates the actual height (280ms opening, 240ms closing). The existing
thumbnail and progress graphics interpolate visually, the detail area fades
in after 60ms and fades out while inert on collapse, and adjacent rows move
in normal flow. The per-row 320ms synchronous lock ignores repeated input
rather than delaying the first activation or queuing a reversal. Reduced
motion settles immediately; content resize cancels stale visual geometry;
unmount cleans up the animation, observer, and timer. No media cloning,
transport, mutation, new dependency, or persisted state is introduced.
The intercepted browser fixture now includes an intermediate-height and
sibling-motion assertion, independent row locking, rapid reversal rejection,
closing inertness, and reduced-motion settling. The authoring environment
cannot resolve github.com for a local checkout, so these checks, build and
browser acceptance remain unexecuted for this commit.

### Upload row selection rail

Local upload rows now place the native, capability-guarded batch-selection
checkbox at the far right. The indicator is 4px wide (6px when selected or
hovered), while its transparent click target is 40px wide on desktop and
44px on narrow screens, extending along the full actual row height. Receipt
rows reserve exactly the same gutter but render no checkbox or indicator.
Disabled local selection retains the existing cancellation guard without a
visible selection bar. Selection updates the batch count and never triggers
row disclosure or image navigation. The left chevron has a transparent,
preview-height hit area, and the shared row layout uses tighter spacing.
The existing row animation and motion preference remain intact. Added
intercepted regression assertions cover aligned columns, rail geometry,
transparent-area selection, keyboard toggling, and receipt exclusion.
Build and browser execution have not been performed in this authoring
environment; visual acceptance remains pending.


### Upload disclosure and filter motion

The upload detail and plan disclosure sections opt into the shared intrinsic
height animation: 280ms open, 240ms close, 160ms chevron rotation, delayed
detail reveal and a 320ms per-disclosure input guard. Closing content is inert;
the reduced-motion path remains immediate. The later shared-motion migration makes the shared components animated by default,
while preserving their explicit opt-out and reduced-motion paths.

Upload filter tabs opt into a single noninteractive sliding selection frame
(200ms transition with 40ms visual-only delay). Selection and enabled tab
activation remain urgent and interruptible: there is no click cooldown, timer
or queued navigation. A memoized list boundary uses React's deferred filter
value to let newer clicks preempt obsolete list renders; live queue snapshots,
selection permissions and receipt queries are unchanged. The list reports
pending reconciliation of the visual filter via aria-busy, without delaying
or disabling user input. Reduced motion snaps the frame to the selected tab.

Extended the intercepted browser fixture for rapid tab changes, frame
alignment, inner disclosure interpolation and lock/inert behavior. Full
repository build and browser execution remain pending because github.com
cannot be resolved for a local checkout in the authoring environment.


## Global motion migration — 2026-12-14

Reviewed frontend: `feat/ui-ux-optimization`, commit
`cef963c2ad67e58461bd041fbe5eee26b7b70a95cc3159a8d8f553f84de5736f`.
The four motion commits are present on this branch. The source and current
launch/test commands were inspected; this is not a new build or acceptance run.

The shared motion flags and timings in `src/core/motion.ts` now apply to
existing CSS transitions, inspector, annotations, viewer, queue row FLIP and
disclosure guards. Shared tab indicators, route entry, dialog/drawer entry,
authorized image reveal, bounded queue reflow, controls, tooltips and progress
use the same configuration. All effect flags default to true; no Settings UI
or dependency was added. Global or individual off switches disable the
corresponding visual waits and animation-specific guards, without removing
nonvisual request coalescing or
mutation protection. Reduced motion is an overriding system preference.

The unit fixture `tests/unit/motion.test.ts` covers default flags/policies,
global off, independent off, guard bounds and CSS token references. The
existing browser fixtures continue to exercise rapid input, disclosure,
viewer, inspector and upload workflows. This migration has not been built,
typechecked or browser-tested by the author; the owner will perform acceptance.

| Gate | Outcome for the reviewed motion commit |
|---|---|
| Source and documentation consistency | Reviewed; implementation committed |
| Immutable install, full typecheck, unit tests and production build | Not executed for this commit |
| Browser motion, responsive and accessibility acceptance | Pending owner verification |
| Live backend and container acceptance | Not executed |

Follow [Testing](testing.md#motion-acceptance) for the complete procedure,
including the feature-specific browser commands, rather than assuming the
general smoke suite runs all fixtures. Use a built explicit Offline Mode
preview with intercepted or synthetic data. Check all-on, global-off and each
individual effect off (rebuild after changes), and OS reduced motion during a
transition. Check keyboard focus, rapid input, queue item add/remove/reorder,
no stale or unauthorized media, no double mutation, no stuck visual guard
and no replay of obsolete animation events. Restore all flags to true before
the final full check; temporary off settings intentionally do not satisfy the
default-enabled unit assertion. Confirm normal direct drag/zoom and
loading/failed/disabled states remain meaningful with motion off.


The documentation-only synchronization does not change the toolchain,
installation scripts, configuration schema, application code or backend.
No new installation, test or deployment result is claimed by that review.

## Detail, preview and Processing stability — 2026-12-14

This follow-up addresses reported focus-dependent detail navigation, visible
image flashes, bright outer focus rings, and Job/Processing refresh flashes.
The implementation retains stable thumbnail frames, swaps decoded authorized
media without a workspace-wide fade, and uses explicit same-scope refresh
snapshots with mutation gating. It preserves immediate concealment and
permission/identity invalidation. All shared motion flags remain enabled.

Focused regressions are added or updated in `tests/e2e/inspector.mjs`,
`content-rating.mjs`, `operations.mjs` and `upload-confirmation.mjs`.
No new dependency, installation procedure, backend contract or persisted
preference is introduced. Typecheck, build, unit tests and browser acceptance
are pending; no execution result is claimed. Follow
[Testing](testing.md#motion-acceptance) for manual acceptance.

### Viewer image transition follow-up

The previous/next image transition is restored as an opacity-only fade of
the still-authorized outgoing image over the decoded replacement, without
fading the workspace to empty. It reuses the existing viewer timing and
switch, and cancels on another selection, close or visibility invalidation.
The Processing status icon is positioned before the collection label with a
reserved icon slot. The content-rating browser fixture covers the restored
transition and reduced-motion path; execution remains pending. No installation
or backend changes are included.

## Image workstation and coordinated reveal follow-up — 2026-12-14

The Post/Asset workstation now uses a compact desktop shell, resizable split
and fixed inspector header, with an icon-only guarded image-focus mode.
Analysis overlays and input locks are suppressed only within that mode;
media authorization and selected analysis state are retained.
The floating viewer batches candidate image decoding and secondary inspector
readiness within the bounded reveal window, while both inspectors use stable
section geometry and native auto-scrollbar visibility. New shared motion
flags default to enabled. The actual backend read projection supplies the
identity label; no missing filename is fabricated.

The unit motion contract and browser fixtures for inspector, isolated layout
and viewer navigation have been updated. Full build, typecheck, unit tests and
browser acceptance remain pending owner execution. No dependency, toolchain,
installation, backend or runtime configuration schema change is included.

### Thumbnail interaction and keyboard navigation follow-up

The shared preview frame now carries hover, press and keyboard focus
feedback instead of filling the metadata area. Gallery, Favorites, Pool,
Search results, related images and the search-origin picker use explicit
native focus targets and collection geometry. A fresh Enter opens an
available floating preview, then opens the confirmed current detail from
neutral viewer focus; pending reads and key repeat do not queue navigation.
The existing picker and modal control actions remain native. Regression
cases cover directional geometry, keyboard activation and focus restoration
in the thumbnail-navigation unit fixture and content-rating, search and
inspector browser fixtures. Execution remains pending; no build or
browser acceptance result is claimed. No dependency or setup change.

### Space pane toggle and compact zoom follow-up

Space toggles the floating viewer's information pane and the detail
workstation's image-focus mode. Both reuse the existing guarded workspace
timing; the floating guard rejects previous/next input while preserving
confirmed-detail Enter and close. The information pane stays mounted with
stable geometry. Both viewers share compact zoom controls, and pane, image,
tab and route changes reset zoom/pan to Fit. Original-file and 1:1 access
remain separate. The content-rating and inspector browser fixtures cover
keyboard toggles, guarded navigation, detail entry and zoom resets.
No new dependency, installation step, motion switch or backend contract
is introduced. Typecheck, build and browser acceptance remain pending.

### Zoom geometry, Fit motion and neutral focus follow-up

The floating preview's zoom controls are left-anchored with a fixed readout;
the detail workspace restores a native 100–1000% percentage slider with
exact integer endpoints. Shared geometry clamps pan to actual fitted pixels
and wheel zoom preserves the pointer anchor. Ordinary zoom does not request
an original image. The floating preview uses the existing 20ms/220ms
mediaViewport transform timing for explicit and same-image pane Fit resets.
The visual-only animation commits its target immediately and is canceled
by direct input, source changes, reduced motion or close. It adds no work
guard. Neutral modal and toolbar focus no longer draw a window-wide ring;
actual controls retain visible focus. The existing dependency set and
installation procedure are unchanged. Unit and browser regression cases
cover geometry, range endpoints, stable alignment, focus and interruption;
execution remains pending owner acceptance.

### Fit-before-layout pane sequence follow-up

The detail and floating viewers now share a two-phase guarded pane toggle.
A visibly zoomed image returns to Fit in the old geometry before the
information pane changes size. Completion drives the layout phase, with
a bounded fallback for stalled motion; an already fitted image skips the
first phase. Standalone floating Fit remains interruptible. The compound
guard covers conflicting input without blocking confirmed-detail Enter
or close; an interrupted detail entry retains the requested pane state.
Pending and invalidated media do not gain extra visibility. Existing motion
switches and timings are reused. Inspector, content-rating and motion unit
fixtures cover phase order, geometry, guard and reduced-motion behavior.
Build, typecheck and browser execution remain pending owner acceptance.
No dependency, installation or backend change is included.

### Viewer quality and transition overlap follow-up

Detail media prefers the advertised authorized original after decoding,
retaining the sample/preview as a fallback. Fit, 1:1 and pane/tab changes
no longer select a lower-quality source. Analysis geometry still requires
verified dimensions. Floating previews retain sample/preview loading.
The shared compound guard now overlaps the final 40ms of Fit with pane
layout movement, accounting for the existing layout delay and preserving
the running effect. Regression fixtures cover decode fallback, quality
retention and both viewers' overlap. Build, typecheck, and browser tests
remain pending owner execution; no dependency or installation changes.

### Scrollbar palette follow-up

Both image inspectors retain native scrolling and stable gutters. The thumb
visibility transition now interpolates a percentage rather than the native
scrollbar-color property. Explicit Chromium/WebKit track and thumb styles
keep the normal, hover and pressed palette consistent; forced-colors mode
retains the system scrollbar. Existing timing and motion switches are reused.
An isolated local Chromium CSS probe checked the visible dark-theme thumb,
alpha fade, stable gutter, and reduced/forced-colors modes. This does not
reproduce or verify the owner's intermittent platform-specific flash. The
repository browser fixture is extended; full-suite execution remains pending.

### Image-space zoom retention follow-up

This supersedes the earlier Fit-before-layout and overlap behavior. Both
viewers retain a normalized image-space center and relative Fit multiplier
through ordinary pane changes; the single existing layout guard replaces
the compound sequence. Detail's regular tabs retain the view, and its
Subjects/Related annotation lock still requires Fit. Explicit 1:1 retains
actual-pixel sizing. Floating navigation keeps the old authorized zoomed
stage until the decoded swap, then starts the new stage at Fit, without
per-image zoom history. Standalone Fit animation remains interruptible.
Unit fixtures cover center projection and edge constraints; browser
fixtures cover ordinary tabs, pane motion, analysis locks and navigation.
No dependency, installation or backend change. Full build, typecheck and
browser acceptance remain pending owner execution.

The POSIX deployment launcher and add-only Compose import/backup operations
are source changes only. The default source build is intentional because no
published release digests were supplied. Node 26, Corepack, Caddy and age
pins are verified upstream, but not built locally. React, Vite, TypeScript
and Playwright upgrades and a physical Yarn workspace move are deferred
rather than fabricating a lockfile. No checks were executed.

A manually dispatched amd64/arm64 image build and optional GHCR publication
workflow is provided. It has not been dispatched; no images have been
built, scanned, pushed or accepted in this change.

The managed endpoint and connection workspace changes remain source candidates. Named volumes are preserved. Build, unit, Docker/Podman, TLS, browser and accessibility acceptance are unverified at the owner's request. Initial transport is IPv4-only and native-Linux host access requires explicit selection.

### Invocation-scoped initial import

Backend revision `e0f4d80188e4` introduced invocation-scoped initial import.
Its original default of 0 predates automatic first import on install and
ai-up. See [current behavior](api-contracts.md#legacy-provider-import-compatibility).
The historical regression cases cover ignored dotenv settings, invalid modes,
first startup, active-release retention and recovery. This integration did
not execute those backend cases or verify a live provider.
