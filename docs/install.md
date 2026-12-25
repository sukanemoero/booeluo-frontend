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

# Tell the renderer to mount these directories (keep them set for step 3)
export BOOELUO_TLS_DIR="$XDG_RUNTIME_DIR/booeluo-frontend/tls"
export BOOELUO_SECRETS_DIR="$XDG_RUNTIME_DIR/booeluo-frontend/keys"
export BOOELUO_GATEWAY_SOCKET_DIR="$XDG_RUNTIME_DIR/booeluo-frontend/gateway"
```

Put the OIDC client secret in `$BOOELUO_SECRETS_DIR/oidc-client-secret` (mode
`0600`). `$XDG_RUNTIME_DIR` is a tmpfs: provision these directories again after
a reboot. Without the exports, the renderer uses `~/.config/booeluo/tls`,
`~/.config/booeluo/secrets` and `$XDG_RUNTIME_DIR/booeluo-gateway`.

| Variable | Default | Notes |
| --- | --- | --- |
| `BOOELUO_BFF_LISTEN_MODE` | `socket` (`https` in template) | `https` for standalone loopback TLS; `socket` for future `booeluo` Main Caddy |
| `BOOELUO_BFF_LISTEN_HOST` | `0.0.0.0` in the container | Container-side bind. Keep `0.0.0.0` with Quadlet: the unit publishes the port on host `127.0.0.1` only |
| `BOOELUO_BFF_LISTEN_PORT` | `18446` | Standalone HTTPS port. Run `make quadlet-render` again after changing the listen mode or port |
| `BOOELUO_PUBLIC_ORIGIN` | `https://127.0.0.1:18446` | Must match `BOOELUO_OIDC_REDIRECT_URI` origin |
| `BOOELUO_OIDC_CLIENT_ID` | `frontend-gateway` | Confidential PKCE `S256` client |
| `BOOELUO_OIDC_CLIENT_SECRET_FILE` | `/run/booeluo-keys/oidc-client-secret` | `0600` file, never committed |
| `BOOELUO_OIDC_CORE_AUDIENCE` | `core-api` | Single audience for Core API calls |
| `BOOELUO_OIDC_BACKEND_AUDIENCE` | `backend-api` | Separate single audience for Backend API calls |

## 2. TLS Certificates
Place cert files in `$BOOELUO_TLS_DIR` (owned by your user, mounted read-only, private keys `0600`):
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

In `https` mode, `make quadlet-render` reports `https listener on 127.0.0.1:18446`.
If it reports a socket listener, check that the environment file from step 1
exists and sets `BOOELUO_BFF_LISTEN_MODE=https`.

## 4. Verify
```bash
curl --fail --cacert /path/to/ca.crt https://127.0.0.1:18446/healthz
curl --fail --cacert /path/to/ca.crt https://127.0.0.1:18446/v1/frontend/readiness
```
Expected: HTTP `200` with `{"status":"ok","scope":"gateway-https-standalone"}` and live peer readiness JSON for `security`, `core`, and `backend`.

## 5. Connect to Peer Services
Inside the Frontend container, `127.0.0.1` is the container itself, so it cannot
reach peer ports published on the host's loopback. Attach Frontend to a Podman
network shared with the peers by setting `BOOELUO_QUADLET_NETWORK=<network>`
before `make quadlet-render`. Then use names that resolve on that network and
appear in each peer's certificate SAN.

| Peer | Variable(s) | Example |
| --- | --- | --- |
| Security (OIDC) | `BOOELUO_SECURITY_ISSUER`, `BOOELUO_OIDC_CLIENT_ID` | `https://localhost:18443/realms/booeluo`, `frontend-gateway` |
| Core (v1.2) | `BOOELUO_CORE_URL` | `https://<core-name>:8443` |
| Backend | `BOOELUO_BACKEND_URL` | `https://<backend-name>:<port>` |

`BOOELUO_SECURITY_ISSUER` must equal the `iss` value Security issues, which is
`https://localhost:18443/realms/booeluo` by default. The container cannot reach
that address, so also set all of these:
- `BOOELUO_SECURITY_AUTH_URL` and `BOOELUO_SECURITY_END_SESSION_URL`: opened by
  the browser, on the issuer's host.
- `BOOELUO_SECURITY_TOKEN_URL`, `BOOELUO_SECURITY_JWKS_URL` and
  `BOOELUO_SECURITY_REVOCATION_URL`: called by Frontend, on the shared network.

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
