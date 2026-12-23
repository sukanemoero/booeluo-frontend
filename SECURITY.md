# Security boundary

This frontend provides a browser workspace and multi-service BFF. It is not the
backend upload security gateway or an identity authority. See
[Configuration](docs/configuration.md),
[Peer contract proposals](docs/peer-contracts.md) and
[Backend integration](docs/backend-integration.md) before enabling Live Mode.

## Multi-service BFF, OIDC sessions and audience isolation

When configured with Security (`BOOELUO_SECURITY_ISSUER`), Core
(`BOOELUO_CORE_URL`), and/or Backend (`BOOELUO_BACKEND_URL`), the Node.js
Gateway operates as a multi-service BFF:

- **OIDC Authorization Code + PKCE S256:** `/auth/login` verifies live Security
  availability before redirecting (failing closed with `503` during a Security
  outage). `/auth/callback` validates single-use `state` bound to a short-lived
  `HttpOnly` login cookie, RFC 9207 `iss`, RS256 JWKS signatures (rejecting
  `alg=none`, embedded keys, and unknown `kid`), ID token `nonce`, and RFC 9068
  `at+jwt` Core access tokens (`aud=core-api`).
- **Server-side token storage and session cookies:** OIDC access, ID, and
  refresh tokens remain strictly server-side and never appear in
  `/auth/session`, `/runtime-config.json`, error bodies, or browser storage.
  Browser sessions use an opaque random cookie (`__Host-booeluo_sid` with
  `Secure; HttpOnly; SameSite=Lax; Path=/` on HTTPS origins; `booeluo_sid` on
  explicit loopback HTTP), regenerate session IDs on login (anti-fixation),
  enforce idle (15m) and absolute (2h) expiry, and require a per-session
  `X-CSRF-Token` plus exact `Origin` and `Host` checks on all state-changing
  requests.
- **Strict audience isolation:** Core and Backend token slots are segregated
  server-side and must have distinct audiences. Generic RFC 8693 token exchange
  is never assumed, and a Core-only (`aud=core-api`) token is never forwarded
  to Backend. Until Security and Backend freeze the Backend audience contract,
  authenticated Backend routes fail closed (`503 backend_audience_unavailable`).
- **TLS, mTLS and explicit proxy transport:** Remote peers require HTTPS with
  strict certificate verification (`rejectUnauthorized: true`), optional
  multi-certificate PEM CA trust bundles, optional workload mTLS client
  certificate/key files loaded server-side only, and optional explicit HTTP
  CONNECT egress proxy tunneling with zero silent direct bypass.
- **Rootless Podman and trusted proxy boundary:** Docker Engine and host
  networking (`network_mode: host`) are removed from the supported target
  architecture. Integrated deployment runs read-only, non-root (`UID 1000`),
  `cap_drop=ALL`, `no-new-privileges`, over an owner-private Unix socket behind
  Main `booeluo` Caddy ingress without trusting arbitrary `X-Forwarded-*`
  headers.

## Local exposure and credentials

Offline Mode makes no backend API requests. Explicit Live Mode uses a fixed
same-origin gateway bound to numeric loopback; the gateway contacts a configured
operator-selected managed HTTP loopback or HTTPS origin using server-side bearer credentials. Legacy YAML remains numeric-loopback-only; the optional dedicated HTTP alias is a narrow compatibility exception. It
checks the local Host, Origin and fetch-site headers, constrains methods, paths,
request sizes and applicable query parameters, and rejects arbitrary forwarding,
redirects and browser-supplied credentials. Backend authorization and owner scope
remain mandatory. The gateway is not a substitute for HTTPS, login or per-user
access control on a network deployment.

| Access | Gateway boundary |
|---|---|
| Public | Backend liveness/readiness; frontend-only health and runtime config are separate |
| Client | Allowlisted library, media, uploads, jobs, search, analysis and asset transfer approval |
| Admin read | Allowlisted health, worker, messaging, provider, storage, writeback and managed AI diagnostics/registry metadata |
| Admin write | Writeback settings, proposal decisions, incident resolution, knowledge review/merge/split, Atlas creation, similarity rebuild, storage reconciliation, bounded lifecycle scan and writeback plan/run/reconcile and explicit managed AI resource/credential/configuration/test mutations; disabled by default |
| Guarded soft delete | Client identity, explicit admin-write opt-in and current Post delete capability; only Booru soft delete and bound Asset deletion-intent |

Admin mutations require `BOOELUO_WEB_ADMIN_WRITES=1`, an admin token and a direct
loopback peer, in addition to the same-origin mutation checks. The flag is
server-side only. Explicit confirmation and a freshness read in the UI do not
provide authentication or an atomic compare-and-swap for endpoints without a
precondition. A non-browser local process can supply request headers; loopback
and Origin checks do not isolate mutually untrusted local users. Do not expose
this gateway through port forwarding, a reverse proxy or a shared host service.

Live Mode requires the explicit `--live` launch flag. Token files may use absolute or checkout-relative paths, but both resolved and real paths must be outside the checkout and the file must be regular and non-symlink. Keep the
private backend mapping and credentials on the launcher side. Do not commit
secret values, private endpoints, token paths, personal images or provider
payloads, or put them in browser storage, logs, screenshots or build artifacts.
Theme is the only persisted browser preference. Public configuration and static
assets are accessible to browsers that can reach the frontend. The operational
adapters project selected fields; the gateway does not sanitize arbitrary JSON
response bodies. The backend must exclude credentials and other forbidden data
from its response contracts.

## Upload and media

The offline queue stores selection metadata only. In Live Mode the approved
upload transport sends bounded raw JPEG/PNG bodies to the backend upload API
with a stable idempotency key. Selection size and extension checks are UX
validation, not malware scanning or content authentication. Do not locally
read, decode, hash, persist or preview unverified bytes. Do not bypass the
backend's scanner, staging, immutable content binding or storage verification.

An upload timeout is not proof of non-acceptance. Reconcile the receipt before
replaying the same key and immutable intent. Never silently submit another job
or delete server data when clearing a local queue row. An upload preview requires
an observed passed safety verdict and stored image, plus the backend's current
media authorization. Unavailable media remains unavailable. No force-pass,
quarantine bypass or direct Moebooru upload is exposed.

## Model transfer and writeback

Never send private or unauthorized images, derivatives, extracted evidence or
query text to an external service. Use the backend's approved provider and
transfer policy. A semantic upload requires explicit batch approval; later
asset-wide `external_model` approval is a separate grant, not a job execution.
Revocation prevents subsequent authorized transfers but cannot recall past or
in-flight requests. Text search and text rerank need their own explicit approval;
local tag/structured queries omit provider query text. Stored-image retrieval
uses existing vectors and does not upload a new image. Do not trigger inference
on navigation. No direct provider, scanner, database or NATS connection is
permitted from the frontend.

Keep automatic additive tag writeback and metadata edits behind the backend's
own capability, policy, storage and guard checks. Per-upload `writeback=false`
is an opt-out, not a way to override global policy. Disabling global writeback
invalidates older unsent work; enabling it does not replay that work. Approval
of a proposal is not delivery. Resolving an incident does not restore missing
tags. Re-read after conflicts or uncertain writes; never automatically resend
mutations. Do not weaken a guard or enable unguarded edits to pass a test.

## Verification and reporting

Use the committed lockfile and pinned Node/Yarn/React/TypeScript/Vite toolchain.
Historical test evidence in [Verification](docs/verification.md) does not prove
that the current candidate is release-ready. Run [Testing](docs/testing.md) and
live security acceptance using disposable infrastructure and approved fixtures.
No claim of freedom from vulnerabilities is made.

Report security issues privately to the repository owner. Do not publish private
images, credentials or exploitable configuration details in issues or reports.

## Frontend deletion and cancellation

The guarded soft-delete flow requires a current Post read, the backend's own delete capability, a fixed target and an explicit UTF-8 reason of at most 200 bytes. An Asset-linked Post requires recording its deletion intent before the Booru mutation. The gateway retains the same client identity used for reads: the admin-write flag never elevates that identity. No hard-delete or operator lifecycle-confirmation endpoint is exposed. A missing/ambiguous response locks the target in memory; readback only, no replay. This local lock is not persistent or a replacement for backend lifecycle reconciliation.

Upload drafts do not dispatch until explicitly confirmed as a batch. Abort is not evidence of non-acceptance: cancellation of an uncertain transfer looks up the original receipt key and never automatically retransmits. A backend cancellation request is not a terminal cancellation or deletion of stored data. No production data or external provider tests are authorized by this feature.


## Dynamic AI management candidate

The explicit management route table includes admin GET and bounded,
opt-in POST/PATCH/PUT/DELETE for the reviewed resource, credential,
configuration and test contracts. It is not a generic /v1/ai/* proxy.
All calls retain the existing loopback, origin and server-side-token checks.
The management response projection runs in the gateway, not only in UI;
unknown fields and raw upstream error messages are discarded before the
browser. The write-only password input clears on submit, uses no persisted
state, and only the credential PUT carries api_key. The backend owns
encryption, revocation, exact destination policy, dispatch and budget gates.
No provider request runs on page load, refresh, or tab change. Test
cancellation does not establish recall of an already dispatched request or
charge. The implementation has not passed build/privacy or live acceptance;
do not expose it remotely or use it with production data.


## Managed local connection vault (candidate)

Explicit managed Live Mode requires a native PQ identity from the selected
key provider and a private vault directory. The repository's `.vault/` is the
only permitted in-checkout vault location; an explicit external directory is
also supported. The private identity remains outside the checkout or in the
system keyring. The local directory is Git-ignored, excluded from the Docker
build context, and denied by the development and static HTTP policies. Never
force-add it, put it in public or dist, or mount it into the Web container. Profile content,
including destination and both tokens, is encrypted together with the native
hybrid ML-KEM-768 + X25519 recipient. Matching age/age-keygen 1.3.2 and 1.4.0
are admitted; explicit native PQ identity and recipient checks remain required.
The additional upstream PQ-only environment policy applies to 1.4.0.
The process does not expose an identity
or token readback endpoint. Management is bounded, same-origin and direct
loopback only, using a fixed local route; existing backend proxy admission
and admin-write gates are unchanged. A user may explicitly enter replacement
tokens; a changed destination cannot inherit its predecessor's tokens.
The operator can apply another saved profile through the bounded local
management action. The new gateway and namespace are published synchronously
only after a revision-checked atomic save. No process, shell or Docker socket
control is exposed. Old namespaces are rejected; read streams close and only
the initiating document reloads. All admitted non-read proxy requests block
apply while active; a disconnected or server-error write requires explicit
reconciliation acknowledgement. Unsent files and unresolved receipts in
other browser tabs are not observable by the gateway. The operator must
check them before applying. Removing/replacing running credentials or
locking stops new proxied requests, but does not recall in-flight writes,
revoke backend tokens, or guarantee JavaScript heap zeroization.

The trusted local-process assumption remains: an unlocked gateway can use
the credentials and same-user malware can access memory or invoke local
operations. age provides confidentiality and ciphertext integrity, not
authenticated writer identity or rollback protection. Protect the identity,
passphrase, ciphertext and backups. Do not forward the frontend listener
or use a remote upstream without a separately reviewed design. This candidate
is not acceptance-tested; see the managed connection vault instructions.


### Automatic unlock providers

Explicit Secret Service provisioning generates a single native PQ identity
and stores it using the logged-in user's keyring. The local private locator
holds only an unpredictable item identifier and recipient digest; startup
validates the retrieved key against that digest and never regenerates it.
Keyring identities travel through subprocess pipes, not arguments, browser
APIs, environment values or plaintext temporary files. Keyring failure is
fatal to managed startup; the desktop service may prompt to unlock its
collection. The same-user and unlocked-session trust assumption applies.
The secret-file provider reads an external restrictive regular native
identity file; deployment must protect the read-only secret mount and keep
it separate from writable ciphertext. No host D-Bus mount is required.
The operator must maintain an independent encrypted identity backup and
ciphertext backup outside the checkout. The explicit copy-to-repo command
verifies the source and copies ciphertext and locator only to a new directory;
it retains the original and never copies a key or lock. SQLite now provides an exclusive OS-backed session; legacy PID recovery is only for pre-migration files. No public listener or new backend permission is authorized. All provider acceptance remains pending.

## Compose-first security boundary (candidate)

Web binds to 127.0.0.1 by default. An explicit canonical IPv4 bind can
select a private interface or 0.0.0.0 with a separate exact browser Host.
Caddy checks this Host; Gateway requires matching HTTP Origin on mutations.
This does not authenticate users or encrypt traffic. Only trusted, firewall-
isolated private LAN/VPN access is in scope; no Internet publication or
untrusted client access. Admin writes stay disabled by default. Caddy runs
non-root, with its admin API disabled and a fixed Unix socket upstream;
Gateway still has no TCP listener.
Only Gateway has Backend egress, using default bridge with an optional dedicated API network or explicit native Linux host networking. Host mode reduces network isolation and is not silently enabled. The Caddy process, the local operator and the
container engine remain trusted; this is not multi-user authentication.
The proxy does not authorize requests using forwarded peer headers. Preserve
Host/Origin checks, route allowlists, upload limits, SSE cancellation and
backend authorization. The encrypted SQLite BLOB and key are separate;
metadata and filesystem characteristics are not hidden. The key volume is
read-only during normal use, and no key is generated on missing-key startup.
Use local storage, one Gateway instance, independent recovery backups and
verified container UID/SELinux mappings. No runtime engine socket is mounted.
Unverified image CVE/compatibility and runtime acceptance remain release
blockers, not claims of completed hardening.

## Managed endpoint trust (candidate)

The trusted operator intentionally chooses an upstream data destination. HTTP is restricted to loopback or the configured dedicated alias. Other origins require verified HTTPS. The shared IPv4 lookup rejects prohibited address ranges and loopback aliases, validates all returned addresses and pins the actual socket to a validated result. No redirects, certificate bypass or generic forwarding. Optional private CA trust is a single bounded CA certificate, not a private key. Origin or trust changes require replacement credentials. Explicit tests check public health first; only then are saved tokens sent on fixed GET routes. Normal workspace requests start after applying a profile. The browser receives bounded observations, not tokens, CA bytes or DNS results. These controls do not replace operator trust, backend authorization or infrastructure egress restrictions. IPv6 and VM-specific host access remain deferred.
