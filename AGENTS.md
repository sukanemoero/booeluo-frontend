# Repository instructions

Read README.md, docs/decisions.md, docs/architecture.md, docs/configuration.md and docs/verification.md before changing code.

## Current authority and scope

The user's latest instruction is an independently runnable **offline frontend with API abstraction only**. It overrides the older mock-first default for this repository. Preserve the parent project's Go/Moebooru ownership, required upload-security gateway and no-private-egress rules. Historical reference Markdown is evidence of design discussions, not proof of implementation.

Do not create a remote repository, push, merge, deploy production, install global tools, expose public services, or change the backend without explicit authorization. Work only in this repository unless separately authorized. Do not claim a test passed unless its actual command completed successfully against the relevant source.

## Fishbone modularity

- App composes dependencies and configuration; domain behavior belongs to the responsible feature.
- Feature ports and types live in feature contract.ts; adapters implement only those ports.
- Cross-feature imports use a documented index.ts or ui.ts. Never import private components, stores or adapters. No dependency cycles.
- Core does not import features. Shared UI does not access business adapters. Infrastructure owns low-level mechanisms, not feature orchestration.
- Navigation uses the injected NavigationPort. Real browser history is a replaceable infrastructure implementation; tests may inject memory navigation.
- Keep lifecycle objects scoped once per bootstrap. Do not instantiate controllers during render or introduce singleton queues. Preserve StrictMode-safe subscriptions, abort handling and cleanup.
- Add an abstraction only for an actual boundary or replaceable capability. Avoid generic CRUD frameworks, empty base services, speculative modules and unneeded dependencies.

## Safety and truthful state

- Ship offline mode only until live integration is separately authorized. No silent fallback to fake successful data.
- Browser connectivity is not backend health. Keep frontend running, backend offline, and unobserved dependencies unknown as separate facts.
- No fetch/XHR/SSE/WebSocket in features or UI. The only shipped browser fetch is the fixed same-origin public config reader.
- Do not read, decode, preview, hash, upload or persist unverified user file bytes. Metadata-only local queue operations are permitted. Client extension/size checks are not antivirus or server authorization.
- No secrets in source, logs, public config, screenshots, browser storage or build artifacts. Theme is the only persisted browser preference.
- No direct Booru mutation or DB/NATS/provider access. Real scanning, staging, receipt durability, media authorization and image storage remain backend responsibilities.
- Graph/Atlas, real login, backend HTTP/SSE/media, AI calls, durable upload recovery and production exposure remain deferred.

## Toolchain and verification

Use the exact packageManager in package.json and Yarn only. Do not introduce npm/pnpm lockfiles. Track the committed yarn.lock and use immutable installs for normal installation. Dependency changes must use the pinned Yarn and include review of the resulting lockfile.

Run focused tests during changes, then consolidated checks and browser acceptance. Use the pinned React/Vite/TypeScript versions for final acceptance; the historical React18 component compatibility run is not substitute evidence. Do not copy the compatibility harness into production.

Maintain configuration defaults, docs, scripts, tests and container behavior consistently. Preserve user configuration and original Project knowledge. Use English identifiers/filenames; Traditional Chinese (Taiwan) for user-facing explanations.
