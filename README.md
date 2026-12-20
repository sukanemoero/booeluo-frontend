# booeluo frontend

A standalone local browser workspace for [booeluo](https://github.com/sukanemoero/booeluo)
and Moebooru. This Compose-first architecture is an **unverified integration
candidate**. Use the instructions for the checked-out revision.

## Requirements

- [Podman](https://podman.io/docs/installation) with `podman-compose` (or
  standalone `docker-compose` as the provider), or
  [Docker Engine/Desktop with Compose](https://docs.docker.com/compose/install/).
- A POSIX shell (Linux, macOS or WSL with a working container engine).
- A compatible booeluo Backend for Live Mode.

For example, on Fedora: `sudo dnf install podman podman-compose`.
No host Node.js, Yarn, SQLite or age installation is needed for Compose.

## Quick start

From the repository root, choose one engine:

```bash
./booeluo init podman
# Or: ./booeluo init docker
```

Review the generated, ignored `.env` (see `.env.example`). Live Mode, a
local named volume, SQLite and age are the defaults. Build from source
until actual digest-pinned GHCR releases are published.

For a **new** deployment:

```bash
./booeluo vault init && ./booeluo up
```

If migrating an existing vault, use [recovery and import](docs/configuration.md#compose-vault-migration-and-recovery)
instead of initializing a new identity. Stop if any command fails.

Open **http://127.0.0.1:3000/system/connection**. Initialize the encrypted
registry, add the Backend URL and token, test and Apply & reconnect.
For a Backend bound to the same Linux host's loopback, explicitly opt in once with `./booeluo network host` and `./booeluo up`. Host mode reduces Gateway network isolation; Web remains loopback-published by default and Gateway has no TCP listener. With the default bridge, use a reachable HTTPS origin or the legacy dedicated API alias. Enter the URL and credentials in Connection Settings; ordinary profile switches do not recreate containers. See [Backend connection](docs/configuration.md#compose-backend-network).
For offline use, set `BOOELUO_DEPLOY_MODE=offline` and skip vault initialization.

To publish Compose Web on a trusted private network, configure `.env`:

```dotenv
BOOELUO_WEB_BIND_HOST=0.0.0.0
BOOELUO_WEB_PUBLIC_HOST=192.168.1.55
BOOELUO_WEB_HOST_PORT=3000
```

Use your actual server LAN address as the public host. Run `./booeluo config`
then `./booeluo sync`; browse `http://192.168.1.55:3000/`.
The default is still loopback, and Gateway still has no TCP listener.
**Non-loopback access is for firewall-isolated, trusted private networks only:**
no interactive user authentication or HTTPS is provided. See
[network binding](docs/configuration.md#compose-web-listener-and-browser-host).

## Operations

| Command | Purpose |
|---|---|
| `./booeluo config` | Validate/render Compose settings |
| `./booeluo up` | Build or pull and start |
| `./booeluo status` | Show containers |
| `./booeluo logs` | Follow service logs |
| `./booeluo down` | Stop, retaining volumes |
| `./booeluo sync` | Rebuild or pull selected immutable images and recreate |
| `./booeluo vault backup /absolute/private-dir` | Save encrypted registry |
| `./booeluo vault export-identity /absolute/private-dir` | Export independently passphrase-protected recovery identity |

Stop all services before backup, import or key maintenance. Never delete
the only key or volume, or place credentials in `.env`.
Direct Compose invocations, rootless volume permissions and installation
alternatives are documented in [Configuration](docs/configuration.md).

## Development

Use Node.js **26.15.0**, Corepack **0.37.0**, Yarn **4.19.0** and the
committed lockfile:

```bash
npm install --global corepack@0.37.0
corepack yarn install --immutable
corepack yarn dev
```

Native development defaults to offline; use `dev --live` for the original
local gateway with an explicitly configured key provider. See
[Configuration](docs/configuration.md). Upgrade existing host vaults with
`corepack yarn vault:maintenance migrate-sqlite` before reopening.

[Architecture](docs/architecture.md) · [Security](SECURITY.md) ·
[API contracts](docs/api-contracts.md) · [Verification](docs/verification.md) ·
[Versions](versions.lock.json)

## License

booeluo-frontend is licensed under the [MIT License](LICENSE).
Third-party components retain their respective licenses. See [third-party notices](THIRD_PARTY_NOTICES.md) for distribution details.
