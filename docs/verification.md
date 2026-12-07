# Verification report - 2026-12-07

## Scope of evidence

The results below describe the historical offline baseline (`452a0eb1`), not the subsequent Live Mode and capability commits on dev. Current dev build, security, backend and browser acceptance have not been rerun. No new test result is claimed by this documentation update.

## Historical offline verdict

The offline frontend passes immutable dependency installation and the current source, type, unit, production-build and build-privacy checks. **Release acceptance is not complete:** URL-based Playwright E2E, `release:check`, and Docker/Podman container acceptance have not been run.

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

The following narrower checks predate the current pinned-toolchain run and remain useful as supplemental evidence. They do not replace URL-based E2E or container acceptance.

| Check | Historical result | Scope / version |
|---|---|---|
| Browser component compatibility | **9 scenarios passed** | Genuine production React18.2 / ReactDOM18.2; Chromium 144.0.7559.96; memory navigation, no URL loading |
| Node preview and host Nginx HTTP checks | **60 passed** | Real server/config behavior; Nginx1.26.3 with isolated paths/port; temporary compatibility assets |

The browser component run mounted the StrictMode wrapper (development-only effect replay was not validated) and exercised all feature pages, 100 synthetic selections (90 offline-blocked, 10 client-rejected), no local-file reading, cross-route queue retention, new-scope reset, manual offline status, unknown dependencies, 390px mobile layout, dialog Escape, dark-theme interaction with unavailable storage, disabled routes and zero uncaught browser exceptions.

Native browser-history behavior was separately unit-tested through the same injected port implementation. The component test's memory navigation does not prove browser back/forward/deep-link behavior against the production site. HTTP route delivery was tested independently; do not combine these into a false full-E2E claim.

Host HTTP checks covered all application/deep routes, exact config JSON/no-store, frontend-only health, HEAD responses, and rejection of env/config/source/git/backend/media/missing-asset paths. This is not proof of container user/volume/SELinux behavior.

## Gates not yet run

- URL-based Playwright E2E against the production preview.
- `corepack yarn release:check` and its combined evidence gate.
- Docker/Podman build/run, exact Node/Nginx image availability, rootless bind/read-only behavior and SELinux.
- Other browsers/platforms, actual backend/auth/media, malware scanning, storage durability/recovery, AI quality, throughput/performance and production security.

The earlier component compatibility run used an actual installed upstream React18 runtime, not a handcrafted replacement. It remains supplemental UI evidence; the current React19 typecheck and Vite build do not turn that memory-navigation run into URL-based E2E.

## Remaining acceptance commands

```bash
corepack yarn test:browser:install
corepack yarn preview
# In another terminal:
corepack yarn test:e2e
corepack yarn release:check
```

Run container acceptance separately before using the deployment templates. Record actual tool versions and final source/commit hash. Do not claim release acceptance until the remaining gates complete successfully.

Historical scope-aware evidence: [report](verification/report.json), [component compatibility](verification/component-compatibility.json), [HTTP checks](verification/http-checks.json). Verification did not modify the backend.
