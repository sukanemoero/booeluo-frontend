# Local backend integration

This is the separate `booeluo-frontend` workstream. The backend is independently deployed; Moebooru owns original images/posts/tags, and Go owns durable processing, safety, media authorization, provider policy and credentials. This patch changes no backend code, deployment, database or secrets.

## Backend prerequisites

Against the reviewed backend `booeluo` dev commit `1e3284a5e5b2725b607b69b81343f753fefac82978a7ee8d55f99f796c21e86e`, enable the existing API Booru BFF in the **effective backend YAML**, merging these fields into existing sections rather than replacing the file:

```yaml
api:
  booru:
    enabled: true
    edits: "off"
booru:
  enabled: true
  adapter: moebooru
  # Preserve actual instance_id, endpoint and service username.
  auth:
    api_key_file: /run/secrets/moebooru_service_api_key
```

The Booru client also needs the existing `booru.instance_id`, `booru.endpoint` and `booru.auth.username` appropriate to this installation. Verify that the API role has the existing Moebooru service account key mounted as a Compose secret; if missing, merge the following into the **existing backend Compose override**:

```yaml
services:
  api:
    secrets:
      - moebooru_service_api_key
```

This references a secret defined by the backend Compose stack. Verify the existing definition, selected secrets directory and service account provisioning using the backend's `docs/booru.md`, `docs/installation.md`, `docs/operations.md` and `deploy/compose.library.example.yaml`. Do not blindly copy the full library template: it configures the backend's own built UI and TLS, not this separate HTTP loopback gateway. Preserve existing TLS deployments; this frontend does not currently proxy HTTPS upstreams. Do not disable TLS for a non-loopback deployment. Recreate only the API using the same Compose files/profiles/project as the existing stack after reviewing the plan. Do not use `down -v`, reset databases or regenerate keys to fix a frontend configuration problem.

Use existing `api_client_token` and optional `api_admin_token` host files from the backend's selected secret directory. No interactive login or session API is needed. Never mount or expose these tokens in the browser. Use the actual loopback-published API address, not the Moebooru native web address.

## Frontend launch and diagnostics

Follow [README](../README.md) and [configuration](configuration.md). At the default frontend dev port:

```bash
curl -i http://127.0.0.1:5173/healthz
curl -i http://127.0.0.1:5173/health/live
curl -i http://127.0.0.1:5173/health/ready
curl -i 'http://127.0.0.1:5173/v1/booru/posts?page=1&limit=1'
curl -i http://127.0.0.1:5173/v1/system/ai
curl -i http://127.0.0.1:5173/v1/system/health
curl -i http://127.0.0.1:5173/v1/system/messaging
```

Only the first checks frontend liveness. 401/403 means an auth or gateway-policy problem, 404 may indicate an unsupported route/version, 502/504 may indicate unavailable upstream or timeout. Admin monitoring requires an optional admin token. A capability report is not an actual provider inference probe. Scanner health comes from current ingestion instance heartbeat check `malware_scanner`; require actual per-file safety and verified storage before preview.

## Implemented scope and limits

Live reads exist for Library, System, Jobs and receipt recovery. Upload uses bounded raw transfers to the backend security gateway and backend job snapshots for progress. Text search uses registered text-capable query profiles and an explicit user action/approval; candidate results retain asset identity and raw distance. Analysis reads revision-bound evidence and snapshot metadata only. Neither area triggers model inference automatically on navigation.

The gateway forwards fixed routes with server-side client/admin credentials. No arbitrary forwarding, direct database/Booru/provider operations, direct scanner access, interactive login, account management, production exposure or unverified preview. Provider endpoint URLs are intentionally absent from the current non-secret AI API. Details report unknown when an actual field is not provided. This frontend does not add backend endpoint discovery, external provider test calls or container-control APIs.

Keep live integration and upload-security acceptance distinct from offline UI regression testing. See [live stabilization](live-stabilization.md).
