# Testing and acceptance

## Direct development checks

Run commands from the selected repository checkout. Use the pinned Node
version in `.node-version` (26.15.0). The config and boundary checks can run
without installing frontend packages. The unit suite also imports application
modules that use React; install the pinned dependencies before running it.
Create a separate local fixture from the tracked template in a disposable
test checkout. Do not overwrite your normal local settings:

```bash
if [ ! -e conf/frontend.test.local.yaml ] && [ ! -L conf/frontend.test.local.yaml ]; then
  cp conf/frontend.yaml conf/frontend.test.local.yaml
fi
```

Stop if creation fails. Confirm the fixture is a regular non-symlink file
and retains the default app/module settings with no backend mapping. If an
existing fixture differs, review it or choose another disposable checkout;
do not overwrite it. Explicitly select the ignored test fixture and Offline
Mode before running configuration checks:

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.test.local.yaml
export BOOELUO_WEB_ADMIN_WRITES=0
node --experimental-strip-types scripts/config-check.ts && node scripts/check-boundaries.mjs
```

After a successful immutable install, run the unit suite directly if needed:

```bash
node scripts/test.mjs
```

`test.mjs` runs the TypeScript unit files using Node's built-in test runner and type stripping. **Type stripping does not perform TypeScript typechecking.** The separate `tsc` commands are mandatory for that.

The architecture checker enforces selected import/network/persistence rules; it is not ESLint, a complete semantic linter or a security certification.

## Full repository checks

Use the pinned toolchain and prerequisites in [Getting started](../README.md#getting-started).
Prepare the separate local test fixture described above before running these commands.
Do not continue to the next stage after a failed command. Use Offline Mode
for these checks, regardless of an existing local Live Mode configuration.

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.test.local.yaml
export BOOELUO_WEB_ADMIN_WRITES=0
corepack yarn install --immutable
```

After installation succeeds, run `corepack yarn config:check` and confirm
that it reports `mode=offline`. Then run:

```bash
corepack yarn typecheck:core && corepack yarn check && corepack yarn test:build-privacy
```

`check` runs configuration validation, boundary checks, strict full typechecking, unit tests and the production build. `test:build-privacy` creates an isolated temporary build with fake `.env`/shell secrets, verifies build independence from a missing selected runtime config, and scans emitted files for the sentinel. It never overwrites a checkout .env.

## Browser acceptance

Use a built Offline Mode preview for the browser suite. Start after the full
repository checks, with an unused loopback port and no existing preview on it.
In the first terminal, from the repository root:

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.test.local.yaml
export BOOELUO_WEB_ADMIN_WRITES=0
export BOOELUO_WEB_BIND_HOST=127.0.0.1
export BOOELUO_WEB_HOST_PORT=3000
corepack yarn config:check
```

Only after validation succeeds and reports `mode=offline`, start the preview:

```bash
corepack yarn build && corepack yarn test:browser:install && corepack yarn preview
```

The preview prints its
loopback URL and mode. If port 3000 is in use, choose an unused port and
adjust the test base URL to match. Playwright must be able to launch its
pinned Chromium; install any required host libraries through your normal
approved OS setup if the browser reports missing dependencies. Do not disable
browser security or organizational policies to make tests pass.

Leave the preview running. In a second terminal, in the same checkout, run
the following suites individually and record their exit status:

```bash
export BOOELUO_E2E_BASE_URL=http://127.0.0.1:3000
corepack yarn test:e2e
corepack yarn test:e2e:content-rating
corepack yarn node tests/e2e/inspector.mjs
corepack yarn node tests/e2e/inspector-layout.mjs
corepack yarn node tests/e2e/operations.mjs
corepack yarn node tests/e2e/search.mjs
corepack yarn node tests/e2e/upload-confirmation.mjs
corepack yarn node tests/e2e/frontend-ux.mjs
```

The `test:e2e` script runs the general Offline Mode suite only; it does not
run the feature-specific fixtures above. `inspector-layout.mjs` is an isolated
layout regression, not a live backend test. Record failures before proceeding.
Stop the preview with Ctrl+C when finished.

Playwright launches Chromium against the loopback preview server. The script covers pages/deep links, offline rendering, unknown counts, 100 mixed local selections, no file reading/preview, cross-route queue retention and reload loss, manual status checks, protected routes, config/health headers, mobile navigation, theme persistence, disabled routes, invalid mode, browser exceptions and outbound requests.

The inspector regression also covers selected viewer original promotion after
an initial sample, retained zoom, and absence of original preloads in thumbnail
collections. The operations fixture checks an actual decoded Processing
thumbnail after preview failure, retention during same-revision refresh,
and removal on revision mismatch.

The inspector regression uses intercepted synthetic media, including an
EXIF-rotated four-quadrant JPEG. It checks the actual crop pixel and dimensions,
missing crop output, bounds, source failure/retry, expansion without another
source request, dimension mismatch, historical revisions and no automatic
backend crop request or provider traffic. Run it on the pinned browser and
repeat current-revision checks against an isolated live backend with approved
non-private images. The fixture does not prove immutable media identity during
a concurrent backend replacement.

The frontend UX fixtures intercept every API call. They verify the Upload
confirmation and responsive controls, exact Jobs grouping and pagination,
Ping Monitor sampling, Review read-only and ambiguous-result readback, and
Managed AI tab-scoped reads, read-only controls, exact budget amounts and nested
definition-list geometry at 320, 390, 768 and 1440 pixels. The Managed AI budget
is also checked in dark/compact mode. Local screenshots under
`.artifacts/frontend-ux/` are generated from synthetic data and are ignored by
Git. `region-crop-fixture.mjs` is imported by the inspector suite.

Optional environment variables:
- `BOOELUO_E2E_BASE_URL`: explicit local HTTP origin, e.g. `http://127.0.0.1:3001`.
- `BOOELUO_BROWSER_EXECUTABLE`: an explicitly selected installed Chromium executable.

A URL blocked by administrator/browser policy is a blocked test, not a pass. Do not disable organizational controls to obtain a green result. Historical component-only compatibility evidence is described in [Verification](verification.md); it is not URL-based browser acceptance. Do not count a skipped, blocked or unexecuted scenario as a pass.

## Motion acceptance

The current branch adds `tests/unit/motion.test.ts` to check the default
configuration, shared token references, guard bounds and independent switches.
The normal browser smoke suite runs with reduced motion; the Upload and
Inspector fixtures also exercise specific motion behavior. Run all relevant
feature suites under [Browser acceptance](#browser-acceptance), not just
`test:e2e`. Use intercepted or synthetic data rather than a real collection.

For a human visual review, check the default enabled state first. Toggle
the same disclosure or upload row repeatedly, then try a different row while
the first is moving. Only the original local control should be temporarily
guarded. Switch tabs and viewer selections rapidly; verify immediate selection,
no replay of obsolete input, no stuck focus and no unexpected request or
mutation. Check image entry, viewport Fit/zoom/drag, queue insert/remove/reflow,
progress, tooltips and route/dialog entry on narrow and wide layouts.
Concealment, deletion and unavailable states must not be delayed by animation.

On a directly opened Post/Asset detail page, press Left/Right before clicking
anything, then repeat from the tab strip and while a text field has focus. Verify the correct tab changes without stealing the form
control's keys. Check light/dark keyboard focus on tabs, links, controls and
thumbnail links; the focus marker must remain visible with motion disabled
and system high-contrast mode. In Gallery, Favorites, Pool, Search results and
Related, confirm that hover/press/focus affects the thumbnail frame, not a
filled metadata block, and does not change its dimensions. Use arrows to
move focus across loaded items and rows, including after changing thumbnail
size or list view. From a neutral main collection, the first arrow enters
the first item; nested strips require thumbnail focus. Press Enter to open
an available preview, then a separate Enter after the current image is
confirmed to open detail. Hold Enter to check that key repeat does not skip
the preview. Check that form controls, evidence buttons and the image-source
picker retain their own activation, and that closing the viewer restores
the opening thumbnail focus. In Related, arrows must not change detail tabs.

In the floating viewer, use Space to collapse and expand the information
pane, including after zooming and panning off-center. Both viewers should
start layout immediately with the same relative zoom and image-space center
in each direction. Verify the center returns after temporary edge clamping;
no Fit animation should be triggered by a regular pane toggle. Check that
previous/next arrows, buttons and touch swipes do not start a selection
during the single 320ms layout guard. Repeat Space and try zoom/drag during
the transition; no action should queue. A fresh Enter on the neutral
floating viewer must still open confirmed detail during layout, and returning
must restore the requested pane state. Check close, route changes, reduced
motion and motion-off paths release the guard. Check the
left-aligned zoom controls, wheel zoom around an off-center pointer,
double-click and drag in both viewers. In detail, drag the native slider
from end to end (100–1000%) and use Home/End; at 1000% the thumb must be at
the right endpoint and plus disabled. Check the readout and zoom controls
do not shift as the percentage grows or the pane changes. The floating
preview retains its compact 100–400% controls. Click its percentage or
double-click while zoomed: the image smoothly returns to Fit (20ms delay,
220ms duration). Interrupt the standalone Fit animation with a wheel or
drag; no old transform should replay. A pane toggle must not create or
wait for a new Fit reset. Check that motion-off/reduced motion settles
immediately. Navigate previous/next from a zoomed image while holding the
candidate response: the old image must retain its transform through the
decoded swap, the new image must begin at Fit, and revisiting an image must
not restore its previous zoom. Ordinary detail tabs (Overview, Structure,
Mood, Tags and Evidence) preserve zoom and center. Subjects/Related and
restoring their annotation mode from full-image mode return to Fit; new
image/revision/route and invalidation start fresh. Verify 1:1 keeps actual
pixel size across ordinary pane/tab changes. Detail automatically upgrades to its
advertised authorized original independently of zoom. Focus the modal and toolbar via
keyboard; no surrounding ring should appear, while actual controls retain
visible focus. Verify explicit 1:1 and original-file actions still follow
the existing access rules.

In detail, throttle the advertised original: a decoded sample/preview
should remain visible until the original decodes. Check that regular tab
changes, full-image mode and Fit keep the original without another source
request, and 1:1 only changes geometry. Simulate an unavailable original
and confirm the authorized fallback and visible failure reason; concealed
and historical routes must not request original media. Confirm analysis
boxes remain dimension-verified and the floating viewer does not preload
originals. Then move quickly through the floating viewer under slow media
responses. The existing authorized image remains visible until a decoded
replacement is ready. Verify the previous image fades over the opaque new
image in both navigation directions, with no blank frame or queued fade after
rapid navigation. Reduced motion and the viewer off switch skip the fade.
An unavailable or concealed image is not retained. The Processing status icon
appears before the collection label without moving the label during a read.

In Processing, observe an active job through several status reads, manually
refresh the list and asset workspace, and check the job drawer. The last
snapshot remains identifiable during the read, mutation controls stay gated,
and the thumbnail frame and existing stage rows do not disappear/reappear.
Check gallery, upload, related and review thumbnail geometry at narrow and
wide layouts, with authorized, pending, failed and concealed media. The
content-rating, inspector, operations and upload-confirmation fixtures
include focused regression cases for these paths.

For the workstation, use a wide desktop window and check that the compact
header, fixed tab strip and preview controls stay in view while the inspector
body scrolls. Drag the divider and use its keyboard arrows; confirm the
preview keeps its aspect ratio. Enter image focus from both Subjects and
Related: the same top-left icon must stay anchored, the image must fit the
expanded pane without gray annotation shading, and rapid duplicate toggles
must be ignored only during the visual guard. Exit and check the selected
item, tab, splitter width and inspector scroll position. With reduced motion,
the toggle should settle immediately. Check narrow and short viewports,
keyboard focus and touch behavior, including restoration from full mode.

Delay secondary responses in the intercepted viewer/inspector fixtures.
The previous image and information must remain stable until the bounded
presentation commits; a slow secondary response must not indefinitely hold
the image. Check the pending and failed states, image concealment, and
rapid cancellation. Hover, scroll, drag the native scrollbar and wait for
idle in both inspectors; the thumb must retain the muted theme hue without
a yellow or other platform-color flash. Visibility must not change content
width or impair native input. Check dark and light themes, reduced motion
and forced-colors mode. Check same-image reload and failed/invalidated reads
as well.

Then compare the off paths in a separate local checkout or with a clean
working tree. Stop the preview, edit only the intended switch in
`src/core/motion.ts`, and use `corepack yarn build` followed by the explicit
Offline Mode preview command above. Do not run the entire default-enabled
unit suite or expect animation-presence assertions to pass with the source
defaults temporarily changed. Check global off, representative individual
off switches, and OS reduced motion (including changing it during an
animation). For a complete switch review, repeat the individual-off check
for every effect. Other enabled effects and all request and mutation protections
must remain intact. The UI must not become invisible, inaccessible or stuck.

Restore the original all-true defaults before rerunning `corepack yarn check`
and the browser suites against a rebuilt preview. Review `git diff` to confirm
that no temporary configuration edits remain; do not discard unrelated local
changes. Record the tested commit, browser, actual results and any blocked or
unexecuted cases in [Verification](verification.md).

## Unit coverage

Configuration shape/version/limits/module relationships; literal env parsing/precedence and missing/symlink config; privacy/error redaction; safe paths and routes; aborted and stale status checks; unknown health; 100-item queue isolation, bounds, immutable identity, pause/cancel/removal and no byte retention; API offline contracts; job event revisions; cosmetic storage; injected native browser-history adapter behavior.

Additional integration-oriented unit coverage includes the upload plan catalog,
immutable intent and writeback opt-out; safe HTTP error mapping and gateway
body/route policy; receipt reconciliation; snapshot-first monitoring and
capacity-wait counters; metadata delta, revision-bound multidimensional evidence,
search requests and candidate projections; exact decimal usage and budget
values, storage/worker projections, writeback freshness checks and asset transfer
approval. The focused files include `tests/unit/core-processing.test.ts`,
`tests/unit/library-ai-search.test.ts` and `tests/unit/system-operations.test.ts`.
The latter also exercises a local HTTP gateway with a fake upstream and verifies
admin-write opt-in; it is not a real backend/provider test.

## Live integration acceptance

Run the [Live acceptance checklist](live-stabilization.md) separately from the
offline browser suite. Use an isolated, version-matched backend with disposable
storage/database and approved non-private fixtures. Never probe a production
provider, mutate a real collection or weaken safety guards to pass a test.
Record exact frontend/backend commits, role/migration configuration, test plan,
observed outcomes and tool versions. Use sanitized logs only. The checklist
includes storage-only and semantic v3/v4/v5 uploads, preview denial/recovery,
capacity waits, SSE, library edits, multidimensional search and analysis,
transfer consent and restricted admin writes. Unavailable capabilities are
blocked or not applicable, not silently passed.

## Release gate

```bash
corepack yarn release:check
```

The prerequisite gate checks for a generated lockfile, production output, a successful browser report and a successful privacy-build report. It does not validate that those artifacts correspond to the current Git commit. It checks local evidence prerequisites, not production security or a cryptographic proof that no file changed afterwards. Run checks on the final reviewed source and record its commit/hash. Do not reuse stale reports after code or dependency changes.

Container acceptance remains separate: validate actual image tags/digests, non-root/read-only startup, file binds and recreation, Docker/Podman provider compatibility, health, deep links, CSP/private-path behavior, default loopback and explicit private IPv4 publication. Host HTTP server testing cannot substitute for that.


### Configurable Web binding acceptance (pending)

Verify default loopback, chosen interface IPv4, and wildcard `0.0.0.0`
with explicit browser IP/DNS Host on both Docker and Podman. Invalid bind
and Host values, including wildcard+auto, must fail before container changes.
Check Caddy static routes and health, Gateway routing, exact Host/Origin
on GET and POST, rejection of wrong Origin/port/Host and cross-site requests,
and that Gateway has no published TCP listener. Verify firewall isolation
and no Internet reachability. On non-loopback HTTP, ensure browser startup,
navigation and upload identifiers work without secure-context-only
`crypto.randomUUID()`; the cryptographic `getRandomValues()` source must
remain mandatory. Cover Offline and Live paths with synthetic
Backend and vault only; no real credentials or private collections.
Run pinned typecheck/build/privacy, engine and browser acceptance on the
final reviewed commit; no such acceptance is claimed by this note.

## Managed AI acceptance (deferred by owner)

Managed AI live acceptance remains separate. When testing this capability,
use the pinned Yarn commands above and a disposable compatible
backend. Verify exact route/method/parameter bounds, admin read/write
separation, 204 and PUT handling, credential response redaction, version
conflicts and ambiguous readback, candidate/active/rollback distinction,
test idempotency and consent, stale test and cancellation, empty registry
storage-only behavior, immutable upload batches, registered versus executable
search spaces, and historical job provenance. No production collection or
unapproved paid test is part of this acceptance. These checks have not been
executed in this round.

## Managed connection workspace acceptance (pending)

Use synthetic loopback/HTTPS Backends and verify native Docker and Podman separately. Cover bridge, explicit host, auto and offline, old vault rows, changed origin/CA credential replacement, blocked address classes/DNS aliases, invalid certificates, redirects, upload/media/SSE and no token probe on failed health. Confirm the global settings action, responsive layout, theme/reduced motion, modal focus/ESC and cancel without requests, duplicate-submit protection, stale revision, active writes, unknown receipts and runtime-generation reload. No real metadata services or private collections in fixtures.

### Branded loading and gallery presentation acceptance

With motion enabled and a synthetic cached read, switch primary routes (02
Semantic Relay), compact/detail routes (05 Living Monogram), and floating
viewer selections (03 Visual Focus). Each successful route/selection has
a 400ms visual floor measured from the latest navigation/selection; real
requests proceed concurrently. The loading surface enters over 120ms
(included in the floor) and exits over 180ms while real content becomes
interactive. Explicit primary route fallbacks keep the same overlay
mounted after the floor until the read settles; nested/background reads
do not rearm it. Slow reads never wait a full additional floor. A fast
route has about 580ms of total visual transition. Test a held primary
read beyond 400ms, both overlay phases, and a viewer decode swap. Failed
or concealed viewer media does not wait for a decorative exit. Exercise rapid
navigation, Back/Forward, retained viewer return, failure, and toggling OS
reduced motion mid-transition. The shell/navigation remains usable and no
obsolete timer may reveal a prior selection. Existing viewer request dwell,
authorization, decoder timeout and bounded inspector reveal stay independent.

For Posts/Favorites/Pool thumbnails, verify the outer box is fixed and
neutral gray even when a grade is cached. The verified grade transitions
after 50ms gray hold, over 120ms, with a 10% tint over a neutral base (General
green, Sensitive dark green, Questionable yellow, Explicit red). Unrated,
invalid, failed or not-started analysis stays gray; a default General is
not a verified grade. Ready authorized images fade from 0 to 1 over 180ms
with collection-local 60ms slot spacing, capped at 240ms wait per ready
image. Requests are parallel, slow or failed images cannot block others,
and cached images wait until the page floor releases so the reveal is
visible. Image inset is 5px and color remains around the image. Check 100
cached tiles, out-of-order loads, filters, resize, both themes, keyboard
focus and concealed/deleted items. Off/reduced motion removes all artificial
holds and staggering but preserves the static inset and verified tint.
Background refresh does not replay gray entry. No additional media reads.
These source changes require typecheck, unit and browser acceptance.
