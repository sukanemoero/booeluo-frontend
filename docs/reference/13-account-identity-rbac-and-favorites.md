# Account integration, RBAC and personal Booru features

> English scope summary of Project Knowledge `13-account-identity-rbac-and-favorites.md`,
> v0.1 (2026-12-07). The full source remains in the Project; this summary is not
> a complete translation, a new specification or an implementation authorization.

## Decision status

| Area | Status |
|---|---|
| Delivery priority | Confirmed deferred; full accounts are not a prerequisite for the current P0-P3 scope or frontend integration |
| Account ownership | Confirmed direction: Moebooru owns account lifecycle, credentials and native authentication |
| Authorization | Confirmed direction: booeluo defines its own roles and permissions rather than equating native account levels with product permissions |
| API integration | Confirmed future requirement: Go obtains authorized native user/favorite information and provides actor-scoped operations |
| Favorites | Target: Moebooru remains the canonical source of native favorites; no separate writable favorites database |
| Identity bridge, RBAC, API and UI | Proposed, subject to source review, security research and explicit implementation authorization |
| Registration, visibility, credential transport and existing ownership | Open decisions |

Deferring complete accounts does not defer authentication/authorization,
existing owner scope, CSRF for cookie-authenticated writes, media protection or
upload safety. Keep the existing client/admin token model and protected API
routes. Do not enable public registration or start an account implementation
without separate approval.

## Proposed direction and boundaries

The source proposes stable external identity keys `(booru_instance_id,
external_user_id)` rather than usernames or email addresses, and independent
local roles/permissions. Go would enforce the intersection of local grants,
resource policy, upstream permission and current account status. UI hiding is
not access control; a shared service account cannot impersonate a user. Keep
native account and favorite data in Moebooru and use authorized APIs rather than
direct database access. Do not store a second password/hash database or serialize
native credentials into durable jobs. Preserve distinct human, machine and
service-account principals and upload attribution.

The research baseline in the original source was backend `dev` commit
`0fe4002904654220ea7dd7889c800afae6b4cfbc335acf7e5e1e1301e5d2c269` and pinned
Moebooru commit `fc5b4e2810d799075cfc28b350d6a819ea8f3100`. It reported existing
bearer principals, an API-process-local session mechanism and a guarded account
creation flow. Post-scoped favorite readers do not provide a personal favorites
list or personal mutation authority; native favorites use the native vote
model. These are dated source observations, not current live acceptance. Recheck
all relevant versions before selecting an authentication or actor bridge.

## Open decisions before future implementation

- Registration policy and controlled bootstrap; keep the existing signup guard until approved.
- Safe upstream authentication and actor credential transport, including legacy password hashing, session revocation, persistence and password reset.
- Default roles, optional groups, upstream permission intersection and native entry-point restrictions.
- Personal favorite visibility and native vote semantics, including removal behavior.
- Explicit migration of legacy token ownership and attribution; never infer ownership from matching usernames.
- Final API/UI contract, acceptance matrix and implementation timing.

A future multi-user or multi-tenant deployment needs a separate privacy and
security review. The current loopback gateway is not that deployment. No change
to the existing roadmap, upload security, writeback policy or delivery authority
is made by this summary.
