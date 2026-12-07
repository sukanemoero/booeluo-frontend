# Testing and acceptance

## Dependency-free checks available now

Node 22.16 or the pinned Node 24 supports these repository tests with the supplied flags:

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

```bash
corepack yarn test:browser:install
corepack yarn preview
# A second terminal:
corepack yarn test:e2e
```

Playwright launches Chromium against the loopback preview server. The script covers pages/deep links, offline rendering, unknown counts, 100 mixed local selections, no file reading/preview, cross-route queue retention and reload loss, manual status checks, protected routes, config/health headers, mobile navigation, theme persistence, disabled routes, invalid mode, browser exceptions and outbound requests.

Optional environment variables:
- `BOOELUO_E2E_BASE_URL`: explicit local HTTP origin, e.g. `http://127.0.0.1:3001`.
- `BOOELUO_BROWSER_EXECUTABLE`: an explicitly selected installed Chromium executable.

A URL blocked by administrator/browser policy is a blocked test, not a pass. Do not disable organizational controls to obtain a green result. The authoring environment allowed component injection into a blank page but prohibited URL navigation; see verification.md for the narrowly scoped compatibility run.

## Unit coverage

Configuration shape/version/limits/module relationships; literal env parsing/precedence and missing/symlink config; privacy/error redaction; safe paths and routes; aborted and stale status checks; unknown health; 100-item queue isolation, bounds, immutable identity, pause/cancel/removal and no byte retention; API offline contracts; job event revisions; cosmetic storage; injected native browser-history adapter behavior.

## Release gate

```bash
corepack yarn release:check
```

The prerequisite gate deliberately fails without a generated lockfile, production output, successful browser report and successful privacy-build report. It checks local evidence prerequisites, not production security or a cryptographic proof that no file changed afterwards. Run checks on the final reviewed source and record its commit/hash. Do not reuse stale reports after code or dependency changes.

Container acceptance remains separate: validate actual image tags/digests, non-root/read-only startup, file binds and recreation, Docker/Podman provider compatibility, health, deep links, CSP/private-path behavior and loopback publication. Host Nginx testing cannot substitute for that.
