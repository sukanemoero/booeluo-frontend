# Repository instructions

Read [README](README.md), [Decisions](docs/decisions.md),
[Architecture](docs/architecture.md), [Configuration](docs/configuration.md),
[API contracts](docs/api-contracts.md), [Security](SECURITY.md) and
[Verification](docs/verification.md) before changing code. Recheck the actual
branch, backend OpenAPI and implementation before extending an integration.

## Current authority and scope

The standalone frontend retains independently runnable Offline Mode and an
explicit local Live Mode. The API completion and later UX integration work
cover processing, native library operations, multidimensional analysis/search,
review and managed AI. The current UI optimization candidate includes the
shared motion system. Do not infer live or release acceptance from source
changes or earlier branch verification.

Keep the parent project's Go/Moebooru ownership, Fishbone architecture, required
upload-security gateway and no-private-egress rules. Historical reference
Markdown is design evidence, not a declaration of implementation. The parent
integrated P0-P3 roadmap is not replaced by the frontend patch sequence.

Do not create remote repositories, push, merge, deploy production, install
global tools, expose public services or change the backend without explicit
authorization. Work only in this repository unless separately authorized.
Do not claim a test passed unless its actual command completed successfully
against the relevant source. Keep current decisions, proposals, implementation
and verification distinct.

## Fishbone modularity

- App composes dependencies and configuration; domain behavior belongs to the responsible feature.
- Feature ports and types live at documented feature boundaries; adapters implement those contracts. Existing separate live and reserved extension ports must not be confused.
- Cross-feature imports use a documented `index.ts` or `ui.ts`. Never import private components, stores or adapters. No dependency cycles.
- Core does not import features. Shared UI does not access business adapters. Infrastructure owns low-level mechanisms, not feature orchestration.
- Navigation uses the injected `NavigationPort`. Real browser history is a replaceable infrastructure implementation; tests may inject memory navigation.
- Keep lifecycle objects scoped once per bootstrap. Do not instantiate controllers during render or introduce singleton queues. Preserve StrictMode-safe subscriptions, abort handling and cleanup.
- Add abstractions only for real boundaries or replaceable capabilities. Avoid generic CRUD frameworks, empty base services, speculative modules and unneeded dependencies.

## Frontend motion

- Use `src/core/motion.ts` as the source for visual switches, delays, durations,
  easing and limits. Keep CSS and TypeScript consumers consistent. Do not add
  unrelated per-component timing constants for new visual effects.
- Global and per-effect switches default to true. Retain explicit component
  opt-outs and system reduced motion. Turning motion off settles the visual
  state and releases animation-specific guards; it does not grant permission
  or release in-flight business operation protection. No Settings controls
  or persisted motion preferences are in scope.
- Guarded motion is local to a disclosure, upload row, image-focus or floating information-pane toggle: accept the first
  action immediately and ignore repeated local gestures during the bounded
  transition. Visual-only motion is interruptible and never queues obsolete
  selections. Preserve the viewer's explicit modal close lifecycle.
- Keep keyboard focus and direct pointer manipulation immediate. Use the
  shared theme-aware focus markers; do not replace a visible keyboard focus
  indicator with an unmarked control. Preserve forced-colors accessibility.
  The active image detail route handles Left/Right while form controls and
  modals retain their own keyboard interaction. Thumbnail collections use
  the shared thumbnail focus navigation and frame interaction styles; focus
  is not selection. Keep Enter activation native for cards and controls.
  The viewer's neutral Enter shortcut opens only its confirmed current
  detail, including during pane motion; never queue an activation from key
  repeat or pending reads. Space toggles the information pane/focus mode on
  the presentation surface. Both pane toggles use a single guarded layout
  transition with retained image-space zoom and center; guard conflicting
  zoom/drag and repeated toggles, plus previous/next in the floating viewer,
  not detail entry or close. Ordinary detail tabs retain zoom; restoring
  Subjects/Related annotation mode requires Fit. Previous/next keeps the
  old authorized stage's transform until the decoded swap; the new image
  starts at Fit without per-image zoom history. Cancel obsolete work on
  route/image invalidation. Keep zoom controls left-anchored and shared;
  detail has an exact 100–1000% slider. Standalone floating Fit remains
  visual-only and interruptible. Reuse existing mediaViewport and workspace
  timing; never delay authorization.
  Neutral dialog/toolbar focus must not draw an outer window outline;
  keyboard-operable controls retain their own focus indicators.
- Keep the active image workstation within the available desktop height;
  use a compact header, fixed tab strip and independently scrolling body.
  Preserve native scrolling and stable scrollbar gutters. Focus mode is
  presentation only: preserve analysis state and media authorization.
- Use bounded coordinated reveal for actual registered read readiness; never
  block on all optional data or replay obsolete candidates. Animate bounded
  section-height changes without delaying concealment or mutation gates.
- Keep thumbnail geometry in the outer preview container, not in the image.
  Retain only same-scope, still-authorized display data during refresh or
  decoding; label previous snapshots, gate writes, and clear invalidated
  data. Live Job/Processing snapshots must not replay page-entry motion.
- Clean up
  timers, observers and animations on interruption or unmount. Do not delay
  authorization changes, remove unavailable states, fake progress or retain
  deleted/concealed/unauthorized media for exit animation.
- Keep request coalescing and operation locks independent from animation.
  Extend `tests/unit/motion.test.ts` and relevant browser coverage when
  changing the motion contract. See [Architecture](docs/architecture.md#shared-frontend-motion)
  and [Testing](docs/testing.md#motion-acceptance).

## Safety and truthful state

- Compose defaults to Live Mode with an explicitly provisioned encrypted vault, private Unix socket gateway, default bridge or explicitly authorized native-Linux host networking, optional dedicated API network and loopback-default Web port, with an explicit trusted-private-network IPv4 bind and separately validated browser Host. Native development stays loopback-only; --live selects its local gateway. No silent fallback to fake successful data.
- Browser connectivity is not backend health. Distinguish disabled, unavailable, unobserved and healthy states. Missing admin permission is not a stopped backend.
- No direct fetch/XHR/SSE/WebSocket in features or UI. Only the fixed public config reader and reviewed infrastructure transports may make same-origin requests. Never expand the gateway to generic forwarding or pass browser credentials upstream. Managed endpoints normalize one origin; HTTP is restricted to explicit loopback or the legacy dedicated alias. Shared probe/proxy transport validates and pins IPv4 DNS results and verifies HTTPS. No redirects, TLS bypass or UI-controlled deployment changes; endpoint/trust changes require replacement credentials.
- Do not read, decode, preview, hash or persist unverified user file bytes. Offline selection is metadata-only. Live raw JPEG/PNG transport is permitted only through the approved upload path. Preserve the backend security gate, bounded transfer, idempotency, receipt reconciliation and verified media authorization. Client validation is not antivirus.
- No secrets in source, logs, public config, screenshots, browser storage or build artifacts. Theme is the only persisted browser preference. Do not expose raw provider config or infer that UI field filtering sanitizes gateway responses.
- No direct Booru mutation or DB/NATS/provider access. Backend scanning, storage, ownership, durable jobs, budgets, writeback and media authorization remain authoritative. Native metadata edits use capability gates and tag deltas; do not bypass guarded preconditions.
- Separate upload consent, asset-wide external transfer approval and explicit text/rerank approval. Never send private or unauthorized data. Do not trigger model calls on navigation or enable an unavailable plan silently. Local-only tag/structured queries must not transmit query text to a provider.
- Preserve job state, step identity, attempt/generation, event cursor and observed provider diagnostics. Capacity deferral is not a failed provider call. Never infer model-internal percentages, ETA, selected upstream or successful writeback from readiness or progress.
- Preserve the distinction between registered spaces, served capabilities and actual vectors for a revision. Retain score kind, component distances, evidence and backend order; do not infer identity or calibrated probabilities.
- Admin reads use the optional admin token. Only the reviewed writeback settings, proposal decisions, incident resolution, explicit review decisions, Atlas projection creation, similarity generation rebuild, explicit entity merge/split, storage reconciliation, bounded lifecycle scan, writeback plan/run/reconcile, human tag/caption corrections snapshot rebuild, and explicitly reviewed managed AI resource/credential/configuration/test routes may use the admin credential for writes. The reviewed Booru soft-delete and associated Asset deletion-intent routes use the existing client identity, which must independently have the applicable backend permission. All these mutations require the server-side admin-write opt-in, trusted local ingress (direct loopback or private Caddy Unix socket) and same-origin checks. Hard delete and lifecycle confirmation remain outside the allowlist. UI confirmation does not replace backend authorization. Re-read after an uncertain mutation; never automatically retry it.
- Interactive login, accounts/RBAC, personal favorites, raw-image query upload, forced maintenance and public deployment remain deferred. Graph/Atlas reads, explicit Atlas creation and similarity rebuild, review decisions and entity merge/split are local workflows. Job metadata refresh uses the existing client principal and idempotency key. Other unreviewed mutations remain disabled. Do not treat reserved ports as authorization to expose unsupported features.

## Toolchain and verification

Use the exact `packageManager` in `package.json` through `corepack yarn`.
Do not introduce npm/pnpm lockfiles. Track the committed `yarn.lock` and use
immutable installs for normal installation. Dependency changes must use the
pinned Yarn and include review of the resulting lockfile.

```bash
corepack yarn install --immutable
corepack yarn check
corepack yarn test:build-privacy
```

Run focused tests during changes, then consolidated checks and browser
acceptance. Use the pinned React/Vite/TypeScript versions for final acceptance;
Node type stripping, syntax transpilation and temporary type declarations are
not substitutes for full typechecking. Historical React18 component compatibility
is supplemental evidence only. Do not copy the compatibility harness into
production. Test live operations using isolated infrastructure, never a real
private image collection. Record exact commits and actual test outcomes.

## Documentation

Write all maintained repository Markdown in English, including README, guides,
decision records, handoffs and agent instructions. The README and operational
and technical guides are written for human readers, not as prompts for coding
agents. Follow each document's existing concise, task-oriented style. Explain
what a person can do, what they need first, where to run commands, what success
looks like, and what to do when a step fails. Keep agent-specific requirements
in AGENTS.md and durable decisions in the decision record. Put detailed setup
and operational instructions under `docs/` without duplicating them across
guides. Use `vi` for terminal editing examples. Preserve historical source files under `docs/reference/` and clearly
label any English summary or translation rather than silently rewriting them.

Installation and user guides target `main` even while authored on `dev`.
Mention `dev` only as the development alternative; keep old feature branch
names and pinned commits in historical verification or contract evidence, not
active setup commands. Commands must match the selected revision's pinned
toolchain, tracked scripts and configuration schema; flag unreleased launcher
changes rather than instructing users of older main revisions to run them.
For Compose first launch, initialize the ignored `.env` without overwriting existing settings and explicitly provision or import the vault. Native development may copy the local YAML template and validate it. Keep tracked templates unchanged for
local use; use a separate copied local fixture for deterministic manual tests. Use Compose Live Mode for normal deployment with explicit vault provisioning; select Offline Mode for fixture tests. Native Live Mode and admin writes remain separate opt-ins. Preserve existing local files, credentials, volumes and
lockfiles. Never suggest destructive cleanup, automatic secret regeneration,
forced upgrades or an insecure fallback. Separate commands that require user
choices, and stop on failure rather than proceeding to startup or mutation.
Validate changed examples in a disposable clean checkout where possible;
record exact execution evidence or explicitly mark the procedure unverified.
Do not promise successful installation on an untested environment.

Maintain configuration defaults, docs, scripts, tests and container behavior
consistently. Preserve user configuration and original Project knowledge. Use
English identifiers and filenames; keep existing Traditional Chinese (Taiwan)
UI localization. A documentation update does not authorize a UI language change.

The managed AI integration adds the control-plane contracts documented in docs/api-contracts.md. Never widen the route table to arbitrary upstream forwarding, store provider secrets, or equate a revision or readiness observation with verified inference. Preserve exact upload batch pins and historical execution provenance.

Detail media quality is independent of Fit and 1:1 sizing: prefer the
advertised authorized original, keep a decoded fallback while loading,
and retain verified quality across layout changes. Do not broaden media
permissions or automatically preload originals in thumbnail or floating
preview collections.
