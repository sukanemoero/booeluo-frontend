# Testing and acceptance

## Dependency-free development checks

Use the pinned Node version where possible. Node 22.16 or the pinned Node 24 supports these repository tests with the supplied flags:

```bash
node --experimental-strip-types scripts/config-check.ts
node scripts/check-boundaries.mjs
node scripts/test.mjs
```

`test.mjs` runs the TypeScript unit files using Node's built-in test runner and type stripping. **Type stripping does not perform TypeScript typechecking.** The separate `tsc` commands are mandatory for that.

The architecture checker enforces selected import/network/persistence rules; it is not ESLint, a complete semantic linter or a security certification.

## Full repository checks

```bash
corepack yarn install --immutable
corepack yarn typecheck:core
corepack yarn check
corepack yarn test:build-privacy
```

`check` runs configuration validation, boundary checks, strict full typechecking, unit tests and the production build. `test:build-privacy` creates an isolated temporary build with fake `.env`/shell secrets, verifies build independence from a missing selected runtime config, and scans emitted files for the sentinel. It never overwrites a checkout .env.

## Browser acceptance

Use a built Offline Mode preview for the existing browser suite. Select the
repository's offline configuration explicitly instead of relying on an existing
local Live Mode `.env` or shell override. In the first terminal:

```bash
export BOOELUO_WEB_CONFIG_FILE=./conf/frontend.yaml
corepack yarn build
corepack yarn test:browser:install
corepack yarn preview
# A second terminal:
corepack yarn test:e2e
corepack yarn test:e2e:content-rating
corepack yarn node tests/e2e/inspector.mjs
corepack yarn node tests/e2e/operations.mjs
corepack yarn node tests/e2e/search.mjs
corepack yarn node tests/e2e/upload-confirmation.mjs
corepack yarn node tests/e2e/frontend-ux.mjs
```

Playwright launches Chromium against the loopback preview server. The script covers pages/deep links, offline rendering, unknown counts, 100 mixed local selections, no file reading/preview, cross-route queue retention and reload loss, manual status checks, protected routes, config/health headers, mobile navigation, theme persistence, disabled routes, invalid mode, browser exceptions and outbound requests.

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

Container acceptance remains separate: validate actual image tags/digests, non-root/read-only startup, file binds and recreation, Docker/Podman provider compatibility, health, deep links, CSP/private-path behavior and loopback publication. Host Nginx testing cannot substitute for that.


## Managed AI acceptance (deferred by owner)

The managed AI branch is an implementation candidate. When the owner resumes
verification, use the pinned Yarn commands above and a disposable matching
backend. Verify exact route/method/parameter bounds, admin read/write
separation, 204 and PUT handling, credential response redaction, version
conflicts and ambiguous readback, candidate/active/rollback distinction,
test idempotency and consent, stale test and cancellation, empty registry
storage-only behavior, immutable upload batches, registered versus executable
search spaces, and historical job provenance. No production collection or
unapproved paid test is part of this acceptance. These checks have not been
executed in this round.
