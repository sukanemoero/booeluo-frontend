# Security boundary

This frontend is a local evaluation workspace. It is neither the backend upload
security gateway nor a production-ready authentication or authorization service.
See [Configuration](docs/configuration.md) and
[Backend integration](docs/backend-integration.md) before enabling Live Mode.

## Local exposure and credentials

Offline Mode makes no backend API requests. Explicit Live Mode uses a fixed
same-origin gateway bound to numeric loopback; the gateway contacts a configured
numeric-loopback HTTP API upstream using server-side bearer credentials. It
checks the local Host, Origin and fetch-site headers, constrains methods, paths,
request sizes and applicable query parameters, and rejects arbitrary forwarding,
redirects and browser-supplied credentials. Backend authorization and owner scope
remain mandatory. The gateway is not a substitute for HTTPS, login or per-user
access control on a network deployment.

| Access | Gateway boundary |
|---|---|
| Public | Backend liveness/readiness; frontend-only health and runtime config are separate |
| Client | Allowlisted library, media, uploads, jobs, search, analysis and asset transfer approval |
| Admin read | Allowlisted health, worker, messaging, provider, storage and writeback diagnostics |
| Admin write | Only writeback settings, proposal decisions and incident resolution; disabled by default |

Admin mutations require `BOOELUO_WEB_ADMIN_WRITES=1`, an admin token and a direct
loopback peer, in addition to the same-origin mutation checks. The flag is
server-side only. Explicit confirmation and a freshness read in the UI do not
provide authentication or an atomic compare-and-swap for endpoints without a
precondition. A non-browser local process can supply request headers; loopback
and Origin checks do not isolate mutually untrusted local users. Do not expose
this gateway through port forwarding, a reverse proxy or a shared host service.

Token files must be regular non-symlink files outside the checkout. Keep the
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
