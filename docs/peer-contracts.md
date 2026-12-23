# Peer contract proposals (four-service mesh)

This document records the pinned peer revisions inspected for the
`integration/four-service-mesh` work and lists concise contract proposals for
every unresolved peer integration. Frontend does not invent or mock missing
peer endpoints as live functionality; each pending integration stays behind an
explicit capability or fail-closed BFF boundary until its owning repository
freezes and publishes the contract.

## Pinned peer revisions inspected

| Peer | Repository | Revision inspected | Primary contracts inspected |
|---|---|---|---|
| Core | `sukanemoero/booeluo-core` | `f73a7716c9021d024eee17ece14d021d39dcf2ab` | `docs/core/contracts.md`, `docs/core/openapi.yml` (1.1.0), `docs/core/operations.md`, `deploy/core/core.env.example` |
| Security | `sukanemoero/booeluo-security` | `b5a4b44693b4409b721bcfd007b7790fc054bb62` | `docs/contracts.md`, `docs/operations.md`, `docs/acceptance.md`, `deploy/keycloak/realm.json` |
| Backend | `sukanemoero/booeluo-backend` | `e44f1816f941c3a219ee4ee5ba5f20e34d6641bee481ce426282f06dcb5de18e` | `api/openapi.yaml`, `README.md` (`integration/four-service-mesh` not yet frozen remotely) |

---

## Proposal 1 — Dedicated Frontend BFF OIDC client registration

- **Owning repository:** `booeluo-security`
- **Current gap:** `deploy/keycloak/realm.json` registers `core-api-client` while Core's `deploy/core/core.env.example` references `CORE_OIDC_API_CLIENTS=frontend-gateway`. No dedicated `frontend-gateway` confidential client exists in `realm.json`.
- **Required endpoint / resource:** Keycloak realm `booeluo` client definition `frontend-gateway` (Authorization Code + PKCE S256, RFC 9207 `iss`, RFC 7009 revocation, RFC 8962 back-channel logout).
- **Authentication:** Confidential client (`client_secret` mounted server-side via file) using `client_secret_basic`; PKCE `S256` mandatory; `standard.token.exchange.enabled=false` preserved.
- **Request / response schema:**
  - Redirect URI: `<public-origin>/auth/callback` (exact match, no wildcards)
  - Post-logout redirect URI: `<public-origin>/posts`
  - ID Token: RS256, `iss`, `aud=["frontend-gateway"]`, `sub`, `nonce`, `acr`, `auth_time`, `sid`, optional `preferred_username`/`name`
  - Core Access Token: RFC 9068 `typ: "at+jwt"`, RS256, exact single `aud: "core-api"`, `client_id: "frontend-gateway"`, `jti`, `sub`, `acr`, `scope` (`core.registry.read`, `core.registry.use`, plus approved library scopes once frozen), lifespan `<= 300s`, rotating refresh token (`revokeRefreshToken=true`, `refreshTokenMaxReuse=0`)
- **Failure behavior:** Missing/mismatched `code_verifier`, `redirect_uri`, `client_secret`, or reused refresh token MUST return standard OAuth2 `400`/`401` (`invalid_grant`/`invalid_client`) and revoke the active refresh family.
- **Frontend status:** Client ID, secret file, redirect URI, scopes, and audiences are configurable (`BOOELUO_OIDC_*`).

## Proposal 2 — Distinct Backend API audience, scopes, and token acquisition mechanism

- **Owning repositories:** `booeluo-security` (token issuance) and `booeluo-backend` (resource server validation)
- **Current gap:** Security currently registers only `core-api` and `core-execution` audiences; RFC 8693 generic token exchange is intentionally disabled. Frontend BFF structurally refuses to forward a Core-only (`aud=core-api`) token to Backend.
- **Required endpoint / resource:** Approved non-RFC-8693 Backend token acquisition flow (either a dedicated confidential OIDC client / separate token request or a narrow scoped custom Security grant analogous to `execution-delegation`) producing a distinct Backend audience (for example `aud: "backend-api"`).
- **Authentication:** Confidential BFF client credentials + active user session/grant; never reuses a `core-api`-only token as a Backend credential.
- **Request / response schema:**
  - Issued Backend Access Token: RFC 9068 `typ: "at+jwt"`, RS256, exact single `aud: "<backend-audience>"` (strictly `!= "core-api"`), `sub`, `jti`, `client_id`, `acr`, `exp <= 300s`, explicit Backend scopes (for example `backend.uploads.write`, `backend.jobs.read`, `backend.jobs.write`, `backend.search.read`, `backend.analysis.read`, `backend.graph.read`, `backend.admin.read`, `backend.admin.write`).
- **Failure behavior:** Backend MUST reject missing, expired, wrong-audience (`aud != "<backend-audience>"`), multi-audience, or ID tokens with `401` (`unauthenticated`) and missing scopes/roles with `403` (`forbidden`).
- **Frontend status:** Multi-service BFF fails closed with `503 backend_audience_unavailable` when `BOOELUO_OIDC_BACKEND_AUDIENCE` is unset, or `401 backend_token_unavailable` when unset on the session.

## Proposal 3 — Core Bearer-authenticated Resource Registry write endpoints

- **Owning repository:** `booeluo-core`
- **Current gap:** Core OpenAPI 1.1.0 accepts Bearer `AccessToken` (`aud=core-api`) for registry reads (`GET /core/v1/resources*`), but restricts registry writes (`POST /core/v1/resources`, `POST /core/v1/resources/{id}/revisions`, `POST /core/v1/resources/{id}/activation`) to Core `BrowserSession` + CSRF only.
- **Required endpoints:**
  - `POST /core/v1/resources`
  - `POST /core/v1/resources/{id}/revisions`
  - `POST /core/v1/resources/{id}/activation`
- **Authentication:** Bearer `AccessToken` (`typ: "at+jwt"`, `aud: "core-api"`, RS256, explicit write scope such as `core.registry.write`, optional `acr: "aal2"` step-up requirement for activation/credential-ref mutations).
- **Request / response schema:** Existing Core OpenAPI 1.1.0 JSON request/response schemas (`RevisionInput`, `generation` CAS, `Draft`, `Resource`), withholding secret material on readback.
- **Failure behavior:** `401` invalid/expired token, `403` insufficient scope or LoA/ACR, `409` generation conflict, `422` validation error, structured `{ error: { code, message } }`.
- **Frontend status:** BFF returns `501 core_bearer_write_not_supported` and UI marks `core.registry.write` disabled.

## Proposal 4 — Core Bearer-authenticated Library, Favorites, Account, and Upload APIs

- **Owning repository:** `booeluo-core` (with upload security-gate handoff coordinated with `booeluo-backend`)
- **Current gap:** Core OpenAPI 1.1.0 currently defines `/core/v1/capabilities`, `/core/v1/readiness`, `/core/v1/resources*`, `/core/v1/execution-snapshot`, and BrowserSession-only `POST /post/create.json` (1 MiB Puma limit). Core does not yet expose Bearer-authenticated JSON endpoints for Library browsing, metadata delta edits, soft-delete, Personal Favorites, or Account/Permissions summary.
- **Required endpoints:**
  - `GET /core/v1/me` — authenticated user profile and effective Core capability flags (`{ sub, display_name, roles, capabilities: { library_write, soft_delete, favorites_write, registry_write } }`)
  - `GET /core/v1/posts`, `GET /core/v1/posts/{id}`, `PATCH /core/v1/posts/{id}`, `DELETE /core/v1/posts/{id}?reason=...`
  - `GET /core/v1/posts/{id}/media/{preview|sample|original}` (authorized media stream; strict `Content-Type` and `Cache-Control: private, no-cache`)
  - `GET /core/v1/tags`, `GET /core/v1/pools`, `GET /core/v1/pools/{id}`
  - `GET /core/v1/favorites`, `POST /core/v1/favorites/{post_id}`, `DELETE /core/v1/favorites/{post_id}`
  - Upload handoff: either Core Bearer-authenticated bounded upload (`<= 16 MiB` matching Frontend/Backend security gate) or frozen Backend-to-Core upload security-gate ingress contract with stable `Idempotency-Key` receipt lookup.
- **Authentication:** Bearer `AccessToken` (`aud: "core-api"`, RS256, `at+jwt`) with explicit least-privilege scopes (`core.library.read`, `core.library.write`, `core.favorites.read`, `core.favorites.write`, `core.upload.write`).
- **Failure behavior:** `401` unauthenticated, `403` forbidden/insufficient scope, `404` missing or unauthorized post, `409` `expected_change` or idempotency conflict, `413`/`415` upload bounds, `422` validation error.
- **Frontend status:** `core.library.native` and `core.favorites.native` are explicitly disabled in `CapabilityCatalog`; existing Backend-proxied `/v1/booru/*` and `/v1/uploads` contracts remain preserved until Backend separation freezes.

## Proposal 5 — Separated Backend OpenAPI and route retirement boundary

- **Owning repository:** `booeluo-backend`
- **Current gap:** Backend separation on `integration/four-service-mesh` is concurrent; the baseline `api/openapi.yaml` still carries `/v1/booru/*`, `/v1/ai/*`, and static client/admin tokens.
- **Required contract:**
  - Frozen OpenAPI for Backend-owned domains (`/health/live`, `/health/ready`, `/v1/uploads`, `/v1/jobs/*`, `/v1/assets/*`, `/v1/search/*`, `/v1/graph/*`, `/v1/atlas/*`, `/v1/review/*`, `/v1/writeback/*`, `/v1/lifecycle/*`, `/v1/system/*`).
  - Migration cutover date/version for retiring `/v1/booru/*` and `/v1/ai/*` in favor of Core-owned endpoints.
  - Confirmation of Backend JWT principal/scope validation against Security JWKS (`aud: "<backend-audience>"`) replacing static bearer token files in integrated mesh mode.
- **Failure behavior:** Consistent `{ error: { code, request_id } }` JSON error envelope on `401`, `403`, `404`, `409`, `422`, `429`, `503`.

## Proposal 6 — Main platform ingress, mesh, TLS, and runtime bundle handoff

- **Owning repository:** `booeluo` (Main platform distribution)
- **Current gap:** Main `booeluo` owns public Caddy HTTPS ingress, Kuma/Envoy mesh configuration, cross-service Podman network names, and mounted workload TLS/secret paths.
- **Required handoff contract:**
  - Public Caddy reverse-proxy route to Frontend's owner-private Unix socket (`/run/booeluo-gateway/gateway.sock`, mode `0700` dir, UID `1000`) preserving exact public `Host` and `Origin` headers without trusting untrusted client `X-Forwarded-*` headers.
  - Mounted read-only TLS directory (`/run/booeluo-tls:ro,Z`) containing `ca-bundle.pem` and optional workload mTLS client cert/key (`frontend-client.crt`, `frontend-client.key`), plus read-only secrets directory (`/run/booeluo-keys:ro,Z`) containing `oidc-client-secret`.
  - Optional explicit mesh egress proxy address (`BOOELUO_EGRESS_PROXY_URL`) if outbound service traffic traverses a local Envoy/Kuma egress proxy.
- **Frontend status:** Implemented via `deploy/frontend/Containerfile`, `deploy/quadlet/*`, `scripts/quadlet.ts`, `scripts/bff/config.ts`, and `packages/transport/{endpoint,http}.ts`.
