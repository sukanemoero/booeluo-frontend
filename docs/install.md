# Booeluo Frontend — Standalone Installation (Rootless Podman)

## Prerequisites
- Linux with Rootless Podman (`podman info --format '{{.Host.Security.Rootless}}'` -> `true`)
- `podman` >= 5.x, `systemd --user` (Quadlet), `make`, `curl`
- Node.js `26.15.0` (`>=24.18.0 <27`, used inside `deploy/frontend/Containerfile`) if running host tests

## 1. Configure
```bash
mkdir -p -m 0700 "$HOME/.config/booeluo" "$XDG_RUNTIME_DIR/booeluo-frontend"/{keys,tls,gateway}
cp deploy/quadlet/frontend.env.example "$HOME/.config/booeluo/frontend.env"
chmod 0600 "$HOME/.config/booeluo/frontend.env"
```

| Variable | Default | Notes |
| --- | --- | --- |
| `BOOELUO_BFF_LISTEN_MODE` | `socket` (`https` in template) | `https` for standalone loopback TLS; `socket` for future `booeluo` Main Caddy |
| `BOOELUO_BFF_LISTEN_HOST` | `127.0.0.1` | Loopback only (`127.0.0.1` or `::1`) |
| `BOOELUO_BFF_LISTEN_PORT` | `18446` | Standalone HTTPS port |
| `BOOELUO_PUBLIC_ORIGIN` | `https://127.0.0.1:18446` | Must match `BOOELUO_OIDC_REDIRECT_URI` origin |
| `BOOELUO_OIDC_CLIENT_ID` | `frontend-gateway` | Confidential PKCE `S256` client |
| `BOOELUO_OIDC_CLIENT_SECRET_FILE` | `/run/booeluo-keys/oidc-client-secret` | `0600` file, never committed |
| `BOOELUO_OIDC_CORE_AUDIENCE` | `core-api` | Single audience for Core API calls |
| `BOOELUO_OIDC_BACKEND_AUDIENCE` | `backend-api` | Separate single audience for Backend API calls |

## 2. TLS Certificates
Place cert files (read-only mount, private keys `0600`):
- `ca.crt` — trusted Root CA bundle (`BOOELUO_TLS_CA_FILE`)
- `frontend-server.crt` / `frontend-server.key` — standalone HTTPS server cert (SAN: `127.0.0.1`, `localhost`, `frontend.local`)
- `frontend-client.crt` / `frontend-client.key` — outbound mTLS client cert (`URI:spiffe://security.example.internal/workload/frontend`)

## 3. Install & Start
```bash
# 1) Build integrated SPA + BFF image (Node 26.15.0, Rootless Podman, no Caddy)
make image-build

# 2) Validate config and Quadlet units
make quadlet-check
make quadlet-render

# 3) Start Frontend BFF
make up
```

## 4. Verify
```bash
curl --fail --cacert /path/to/ca.crt https://127.0.0.1:18446/healthz
curl --fail --cacert /path/to/ca.crt https://127.0.0.1:18446/v1/frontend/readiness
```
Expected: HTTP `200` with `{"status":"ok","scope":"gateway-https-standalone"}` and live peer readiness JSON for `security`, `core`, and `backend`.

## 5. Connect to Peer Services
| Peer | Variable(s) | Example |
| --- | --- | --- |
| Security (OIDC) | `BOOELUO_SECURITY_ISSUER`, `BOOELUO_OIDC_CLIENT_ID` | `https://127.0.0.1:18443/realms/booeluo`, `frontend-gateway` |
| Core (v1.2) | `BOOELUO_CORE_URL` | `https://127.0.0.1:18444` |
| Backend | `BOOELUO_BACKEND_URL` | `https://127.0.0.1:18445` |

## 6. Lifecycle
```bash
make status    # Unit status and readiness
make restart   # Restart without deleting config
make down      # Stop service
```

## More Details
- Peer contracts: [docs/peer-contracts.md](peer-contracts.md)
- Configuration reference: [docs/configuration.md](configuration.md)
- Verification & E2E: [docs/verification.md](verification.md)
