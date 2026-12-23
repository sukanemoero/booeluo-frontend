# Decision record

## Source precedence

Latest explicit owner decisions and mandatory project safety/ownership rules
come first, followed by the frontend-first plan and historical project sources.
Actual implementation and verified contracts determine what is implemented;
historical verification is not current release evidence. The parent integrated
P0-P3 roadmap remains separate from the three frontend integration patches.

## Current decisions

| Area | Decision |
|---|---|
| Repository and toolchain | Independent `booeluo-frontend`, React/TypeScript/Vite, committed lockfile and pinned Yarn through Corepack |
| Documentation and installation | Main is the normal installation and integrated alpha evaluation branch; dev is for development only; preserve historical branch names in dated evidence, not active setup instructions; copy and edit ignored local .env and YAML before launching; use a separate copied offline fixture for tests |
| Configuration | Default offline; explicit `--live` launch flag for dev/preview/config:check; source YAML mode no longer selects runtime mode (valid legacy values accepted); absolute or checkout-relative external token files; private backend block never serialized to the browser |
| Access | Fixed private-Unix-socket Gateway, default loopback Web publishing, opt-in trusted private IPv4 Web binding with exact browser Host; no login or Internet-safe public exposure; narrow admin writes remain opt-in |
| Health | Shared observed health, independently loaded operational panels; distinguish unavailable, disabled and unknown; readiness is not inference proof |
| Upload | Bounded raw JPEG/PNG to backend safety gateway; catalog-intersected v2 storage and v3/v4/v5 semantic plans; fixed consent and writeback opt-out, receipt reconciliation, verified preview only |
| Jobs | Backend snapshots and fenced step/event evidence; preserve dynamic fan-out, partial outcomes, capacity waits, request diagnostics and failure history |
| Library | Native Booru semantics and capability-gated tag-delta/source/rating edits; no replacement tag writer or invented edit history |
| Search | Registered spaces and backend ranking; explicit single/multi/adaptive/local/stored-image/hybrid queries and text rerank; no automatic inference, probability inference or cross-space distance comparison |
| Analysis | Revision-bound observations/snapshots, subjects/regions/comparisons; explicit v3/v4/v5 refresh and asset-wide approval management, not selective Vision reanalysis |
| Operations | Read provider usage, budgets, workers, messaging, storage and writeback; only reviewed operations, review, evidence and managed AI mutations through the allowlist and explicit local opt-in (see [API contracts](api-contracts.md)) |
| Managed AI | Versioned registry and credential management, explicit validation/publication/rollback and approved synthetic tests on a matching backend; no credential readback, direct provider transport or automatic inference; live acceptance pending |
| Image workstation | Compact viewport-filling Post/Asset workspace on wide desktop; resizable split, fixed tab strip, icon-only focus mode and Space pane toggles, left-anchored zoom, 100–1000% detail slider and interruptible standalone preview Fit and single guarded layout with retained image-space zoom, analysis-only Fit lock and original-quality detail with decoded fallback, native auto-scrollbars, bounded coordinated reveal and stable sections; narrow layouts stack, no additional media grants or persisted preferences |
| Frontend motion | Global and per-effect code-level switches default to true; one timing/easing source, local guarded disclosures/rows/image-focus and floating information-pane toggles and interruptible visual-only transitions; no Settings UI or persisted preference; reduced motion and business guards preserved |
| Ownership | Moebooru owns canonical library data; Go owns processing, authorization, safety, durable jobs, provider budget and guarded writeback |

Do not broaden a gateway permission merely because an API exists. Do not relax
upstream guards, privacy or authorization to complete a frontend test. The
writeback freshness read is not an atomic compare-and-swap on endpoints without
an expected revision. Backend policy remains authoritative.

## Deferred

- Interactive login, registration, account identity mapping, dynamic RBAC and personal favorites. Existing authentication, authorization, owner scope and media protections are not deferred.
- Atlas cluster computation (not supported by the backend). Graph/Atlas and explicit entity review/merge/split are integrated in the parity candidate, pending acceptance.
- Complete per-asset representation status, complete served-role catalog,
  selective whole-image Vision reprocessing, arbitrary raw-image and region-origin query uploads, and calibration configuration UI.
- Human entity-candidate input and evidence correction beyond the reviewed tag/caption and explicit snapshot-rebuild workflows; full native edit history, personal collection writes and unsupported tag/pool mutations.
- Unrestricted provider/credential management outside the reviewed managed AI contracts, arbitrary private-collection tests, forced maintenance, hard delete, lifecycle confirmation, UI container control and public deployment.

These are explicit scope limits, not proof that the backend has no corresponding
API. Do not classify a planned feature as a bug solely because it is not yet
implemented. See the [deferred account scope](reference/13-account-identity-rbac-and-favorites.md).

## Evidence

The three earlier implementation patches were committed on
`feat/frontend-api-completion`. The integrated frontend UX work and later
motion implementation are recorded in [Verification](verification.md).
Main is the normal installation entry point; dev changes are not released
until included in the selected revision. No release approval or live
deployment is inferred from a merge. [Verification](verification.md) records the reviewed source and separates
historical and outstanding tests. [Live acceptance](live-stabilization.md)
contains the current checklist and historical stabilization evidence. The
historical `SOURCE-MANIFEST.sha256` is not a checksum manifest of the current
candidate. Original Project knowledge remains unchanged.

The parity candidate extends reviewed administrator operations with explicit lifecycle scan, writeback plan/run/reconcile and bounded JSON export. Production acceptance is pending. CSV export and operator lifecycle confirmation remain deferred.


### Managed local connection candidate (2026-12-15)

The owner selected an icon-only gear at the far right of the Server Status
page header, opening a separate Connection Settings workspace. The top-bar
status link, sidebar and general UI preferences remain unchanged. The
managed connection implementation adds an explicit, local age v1.3.2/v1.4.0
hybrid-PQ vault mode for connection profiles; default Offline Mode and
legacy Live Mode are preserved. Each managed runtime generation pins one
connection. Explicit apply recreates the local gateway and rotates the API/media
namespace; the initiating document reloads into a new scope. In-flight writes
block apply and uncertain writes require reconciliation. No process restart
is required for an unlocked managed vault.
The private identity is separately passphrase-protected. The vault is not
an authentication service or part of the backend provider registry.
Remote direct endpoints, concurrent active connections, public hosting,
container Live Mode, and PQ TLS remain outside this delivery. Implementation
and all acceptance results remain unverified. See Configuration.


The local key-provider boundary supports the backward-compatible manual
passphrase identity, an explicit Linux Secret Service identity, and an
operator-supplied protected native identity file for headless use. Automatic
unlock is shell-selected and never creates or replaces a key at startup.
Fresh keyring provisioning, independent encrypted identity export and
non-destructive rotation are local CLI operations. The UI displays the
actual selected provider, not a remote keyring-management API. Existing
static Compose remains offline. See Configuration; acceptance is pending.

The owner selected `.vault/` at the repository root as the default local
ciphertext and locator location. It is ignored by Git and excluded from static
serving and container builds. Existing explicit external paths remain valid;
keys and recovery backups stay separate. Copying an existing vault requires an
explicit verified maintenance command with a fresh destination; no automatic
migration or key replacement occurs. README keeps the pinned toolchain,
optional encryption dependencies and quick-start commands; detailed platform
and recovery instructions live in Configuration.

### Compose-first deployment and local storage (2026-12-15)

The owner selected the existing feature branch, default Live Mode for
Compose, Caddy rather than Nginx, separate Web and Gateway images, and a
replaceable SQLite adapter with independent age PQ encryption. The .env
launcher selects Docker or Podman, source/registry images, mode, storage
and the dedicated Backend API network. Source build is the default until
verified release digests exist. Native development remains explicit Live
Mode or offline. Gateway uses an owner-private Unix socket instead of a
TCP listener. Private key and ciphertext storage are separate volumes;
legacy ciphertext migration and encrypted recovery import are add-only.
The existing root package and generated yarn.lock are retained because
registry access was unavailable. Major dependency upgrades, a physical
Yarn workspace move and async remote adapter support remain pending.
No release, container or live acceptance is implied.

### Four-service mesh integration (2026-12-22)

On branch `integration/four-service-mesh` (branched from reconciled `origin/dev`
baseline `4216e32a0d186d6abf91950f007133ffba9af2ec7d19efa7322411bef49012a0`),
the owner authorized the following architectural and deployment decisions:

- Retain React, TypeScript, Vite, Yarn (via Corepack), and the Node.js Gateway;
  refactor the Gateway into a multi-service BFF (`packages/auth/`,
  `scripts/bff/`) while preserving Offline Mode, local development fixtures,
  and SQLite + `age` for justified local vault settings.
- Use Security (`booeluo-security` @ `b5a4b44693b4`) as OIDC authority with
  Authorization Code + PKCE S256, RFC 9207 `iss`, RS256 JWKS verification,
  server-side token storage, secure browser session cookies, session
  regeneration on login, CSRF protection, and single-flight refresh rotation.
- Route Core operations directly to Core (`booeluo-core` @ `f73a7716c902`,
  OpenAPI 1.1.0) using verified `aud=core-api` tokens and mTLS/CA trust; route
  processing, jobs, graph, and semantic-search operations to Backend with a
  strictly distinct Backend audience. Never assume RFC 8693 token exchange and
  never forward a Core-only token to Backend.
- Track Security, Core, and Backend readiness independently via
  `GET /v1/frontend/readiness` so Backend outages preserve available Core
  workflows and Security outages fail closed on new login/refresh.
- Standardize target container deployment on Rootless Podman and systemd user
  Quadlets (`deploy/frontend/Containerfile`, `deploy/quadlet/`,
  `scripts/quadlet.ts`, `Makefile`), removing Docker Engine and host networking
  (`compose.host.yaml`, `network_mode: host`) from the supported target
  architecture. Main `booeluo` owns public Caddy ingress, Kuma/Envoy mesh
  configuration, cross-service networks, and platform orchestration.
- Record unresolved peer requirements as concise contract proposals in
  [Peer contract proposals](peer-contracts.md) rather than inventing endpoints
  or presenting fixtures as live integration evidence.

### Configurable private-network Web bind (2026-12-20 candidate)

The owner selected an explicitly configurable IPv4 Web bind, including
`0.0.0.0`, or a specific local interface, while retaining loopback defaults.
The browser Host is separately validated and must be explicit for wildcard
binding. Caddy and Gateway retain exact Host and Origin gates, one Web
published port and the private Unix socket Gateway. This is not account
authentication, remote administrative authorization, HTTPS or public
deployment approval. Docker/Podman, network, browser and live acceptance
are pending. Backend Caddy and Backend API are unchanged.

### Managed Backend endpoint and connection workspace

The owner selected independent deployments, intuitive UI configuration, compact connection navigation and styled modal confirmation. Keep Caddy/Unix-socket ingress, encrypted SQLite/age, route allowlists and mutation fences. Default bridge preserves isolation; host or auto requires explicit opt-in on supported native Linux engines. Managed origins support HTTP loopback, verified HTTPS and the configured legacy alias. Shared IPv4 transport and optional bounded CA trust replace engine-specific request logic. IPv6 and VM host access remain deferred. No UI engine access or automatic topology changes.
