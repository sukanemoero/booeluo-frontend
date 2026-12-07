# booeluo Frontend-first Development Plan

> v0.2 | 2026-12-07 | Proposed implementation and acceptance plan; Yarn selected
> Target: a NEW, independent frontend repository (working name `booeluo-frontend`).
> This is a design/implementation brief, NOT authorization to create a remote repository, write application code, merge, push, deploy, or modify the existing backend.

## 0. Decision record and scope

### Confirmed by the discussion

- Use a separate new frontend repository, rather than a `web/` directory in the Go backend repository. Repository name, owner and visibility are not yet confirmed.
- Implement the frontend first, including TypeScript API abstraction, without implementing or connecting the unfinished real API. Deliver an independently usable mock-mode application.
- Fishbone-style modular architecture is mandatory, including frontend, configuration, adapters, mock behavior, testing and tooling. Prefer cohesive feature packages with explicit boundaries to a centralized god object.
- Booru-first: basic browsing and storage workflows must not depend on AI availability. Single and multiple uploads share one page, with a shared progress panel and safe previews.
- Defer Picture Relation Graph, Embedding Atlas, cluster visualization and their special dependencies. Avoid the high prerequisite cost of graph construction and visualization; build the usable product first. No new graph-only backend work is required by this frontend delivery. Preserve existing AI observations, vector search, entity data and future graph goals; similar-image search need not depend on graph construction.
- Use Yarn as the sole project package manager; commit `yarn.lock` and `.yarnrc.yml`. No first-party C/C++/Go or mandatory native compiler toolchain for this separate frontend repository. Existing backend language and requirements are unchanged.
- Existing project policies remain: Go owns durable processing and API security, Moebooru owns original posts/images/tags, and no browser access to DB, NATS, private storage paths or external AI credentials. No direct browser-to-Moebooru mutation or safety bypass.

### Recommended, not yet approved

- React + TypeScript + Vite SPA; Yarn Modern (Yarn 4 candidate), pinned version, `node_modules` linker; static composition; flat, minimal, low-color UI; root `.env` for deployment settings and `conf/` for validated public frontend configuration.
- Separate static frontend image and local-only Compose deployment. Default mock mode; no production/live adapter in this delivery. Optional features are configurable; essential safeguards are not.
- One cohesive implementation branch, `feat/frontend-first`, after the new repository is initialized and an actual base commit exists. One final review/approval. No automatic changes to backend `main`/`dev`.

### Existing backend evidence (read-only)

Repository: https://github.com/sukanemoero/booeluo . Inspected remote `dev` at `374a7332a2008085af0831eb0e06de384387fc0a931ce7fc177513d425b19979` on 2026-12-07. It contains `api/openapi.yaml`, `configs/booeluo.example.yaml`, `deploy/.env.example`, `deploy/config/`, `deploy/secrets/`, Compose and Makefile. No root frontend package was present in the inspected tree. Current documented OpenAPI includes jobs, upload, job events, retry/cancel, storage reconciliation, metadata refresh, workers and system health; it does not yet define a complete Gallery API. Current Compose config uses bearer-token principals and secret files. This is file inspection, not a claim of working integration or a complete security gateway. Do not copy backend deployment env/config/secrets or invent routes in its OpenAPI. The new frontend root is independent. Reinspect both repos before actual integration.

## 1. Delivery and non-goals

| Scope | Delivery now |
|---|---|
| Foundation | Runnable SPA, shell, navigation, theme, config, error boundaries, accessible common components |
| Library | Posts grid, tag search/filter/sort/pagination, post detail, metadata and demo editing, tags, favorites, pools, basic upload/edit history |
| Upload | Unified single/multi-file queue, per-file state, bounded parallel simulation, safe fixture thumbnails, recovery, cancel and retry flows |
| Explore | Semantic/text and image/region search UI with deterministic fixture results, related-image cards and AI detail; no actual model inference |
| Processing | Jobs, job detail/steps, optional AI evidence review and selective reprocessing simulations; writeback status read-only initially |
| System | Service health, workers/queue, effective non-secret provider configuration, integrity issue list and safe mock actions; no live metrics |
| Contract | Feature-owned interfaces, domain models, typed errors, capability states, cancellation, mock event source, mock media |
| Deployment | Root .env template, conf, optional Makefile convenience targets, static image, standalone Compose, docs and local test suite; hosted CI optional, not a delivery prerequisite |
| Deferred | Actual HTTP/SSE/media/auth adapters, Go/Booru API work, OpenAPI codegen against unfinished contract, real login, live provider configuration, actual file transfer/security scanning, actual storage, graph/atlas, production exposure |

No graph renderer, UMAP, Graphology, Sigma, deck.gl, fake placeholder routes or unused graph packages. No real DB or NATS in the frontend Compose file. No arbitrary API URL or remote image fetch. No separate backend simulator over HTTP unless later demonstrated necessary; in-process mock adapters suffice. No claim that demo security or authentication is real.

## 2. Technology selection

| Layer | Candidate | Rationale / constraint |
|---|---|---|
| UI | React, TypeScript strict, Vite | Static SPA, no SSR or production Node application server needed |
| Routing | React Router | Deep links, URL query state, lazy route chunks |
| UI design | Tailwind CSS, shadcn/ui, Lucide | Start with required components only; design tokens, keyboard/focus behavior |
| Server-style state | TanStack Query | Query keys, invalidation, stale/error states, cancellation; avoid duplicated authoritative state |
| Client state | React local state; Zustand for actual cross-route needs | Upload queue and shared selection/preferences; no global business-data dump |
| Configuration | Zod or a small typed schema validator | Strict JSON parse, bounded values, validation at runtime and build/deploy check |
| Tests | Vitest, React Testing Library, Playwright | Contract + component + browser tests; deterministic clock and fixtures |
| Toolchain | Supported Node LTS, Yarn Modern, ESLint, Prettier | Pin exact Node/Yarn versions after checking official requirements; commit yarn.lock and .yarnrc.yml; yarn install --immutable for reproducible installs |
| Future only | openapi-typescript/openapi-fetch, real SSE and XHR transport | Add after backend contract/auth review; do not implement speculative HTTP now |

### Package-manager policy

Use Yarn Modern with a pinned exact `packageManager` value in `package.json` and a pinned supported Node LTS in `.node-version`. Select actual versions after compatibility verification; do not commit a placeholder version or use floating `latest`/`stable` in reproducible builds. Use `.yarnrc.yml` with `nodeLinker: node-modules` initially (proposed for broad tooling compatibility). Generate `yarn.lock` using the selected Yarn during authorized initialization; commit it. No `package-lock.json`, `pnpm-lock.yaml`, mixed package-manager commands, Yarn Classic or Zero-Installs requirement. Changes to dependencies use `yarn add`/`yarn remove`; normal checkouts and image builds use `yarn install --immutable`. Pin and make Corepack available where used; Node distributions starting at v25 no longer bundle it, so explicitly verify/provision it in the build stage or use a reviewed pinned project-local Yarn binary. Do not automatically install global host tools, and do not use `npm install -g yarn`. A separately approved Corepack bootstrap is not the project's dependency manager. Copy package.json, yarn.lock, .yarnrc.yml and any required tracked Yarn releases/patches into the dependency build stage before source files. Keep `.env` and local overrides out of the image context; avoid including Yarn caches in the final static image. Use one package initially; feature modularity is enforced by source boundaries, not by prematurely creating Yarn workspaces.

Do not add dependencies just because they are candidates. No Next.js, Redux-for-everything, runtime plugins, microfrontends, GraphQL, PWA/service-worker cache or desktop packaging for this delivery. Use native HTML/CSS where sufficient. Keep expensive dependencies route-local.

## 3. Architecture and module boundary

```mermaid
flowchart TD
  ENTRY[Entry / load validated public config] --> APP[App composition root]
  APP --> SHELL[Shell / router / feature registration]
  APP --> ADAPTERS[Compose in-process mock adapters]
  SHELL --> LIB[Library]
  SHELL --> UP[Upload]
  SHELL --> SRCH[Search]
  SHELL --> AI[Analysis]
  SHELL --> JOB[Jobs]
  SHELL --> SYS[System]
  SHELL --> REVIEW[Optional Review]
  LIB --> CONTRACT[Feature contracts and hooks]
  UP --> CONTRACT
  SRCH --> CONTRACT
  AI --> CONTRACT
  JOB --> CONTRACT
  SYS --> CONTRACT
  REVIEW --> CONTRACT
  CONTRACT -. interfaces .-> ADAPTERS
  ADAPTERS --> WORLD[Scoped mock fixture repositories + clock]
  ADAPTERS --> EVENTS[Typed mock events]
  EVENTS --> CACHE[Query invalidation and snapshot reconciliation]
```

The diagram describes dependency/composition, not a central synchronous request router. Each feature owns its interfaces, use cases, hooks, models and UI. App injects adapters and wires routes. Core owns shared identities, errors, configuration assembly and necessary interfaces, not feature-specific behavior. Shared contains feature-agnostic UI and utilities. Infrastructure implements reusable low-level mechanisms only when used. Mock adapters may share injected fixture repositories so cross-feature operations stay consistent; do not create one monolithic fake API. Static composition is sufficient.

### Dependency rules (enforce via lint/import tests)

- `app` may import feature public entrypoints and infrastructure composition; features may not import app internals.
- A feature may depend on `core`/`shared` and on another feature's documented public contract if required. No imports from another feature's private components/stores/adapters. No cycles. Prefer a shared `PostRef` or typed event over deep coupling.
- `core` must not import features; `shared/ui` must not depend on business adapters. Keep config root assembly in `app` or a composition-level module to avoid schema import cycles.
- UI components use feature hooks/use cases, not raw fetch, mock data imports, direct singleton stores or backend route strings. HTTP transport is deliberately absent now. `fetch` for fixed public config/static fixtures is permitted in designated infrastructure.
- Do not instantiate adapters per render; composition creates one scoped instance per app/test world. React Strict Mode, route changes and test remounts must not duplicate timers or subscriptions.
- Use narrow interfaces for real operations. No empty `BaseService`, generic CRUD framework, runtime plugin loader or mandatory abstraction for every pure utility.
- Disabling an optional module removes route/nav/actions and prevents background work for that module. Hidden menu items are not authorization. Required config, identity, error handling and safety presentation cannot be disabled.

## 4. Proposed repository layout

```text
booeluo-frontend/
  .env.example              # root deployment knobs (no secrets)
  .env                      # local, ignored, created only when absent
  .gitignore
  .dockerignore
  .editorconfig
  .node-version             # pinned supported LTS chosen at implementation
  package.json
  yarn.lock                 # sole dependency lockfile
  .yarnrc.yml               # Yarn linker and project settings
  tsconfig.json
  vite.config.ts
  eslint.config.js
  index.html
  Makefile                  # optional convenience wrapper
  Dockerfile
  compose.yaml              # standalone local mock frontend
  conf/
    frontend.json           # tracked safe mock baseline
    frontend.local.json     # optional complete local config, ignored
  deploy/
    nginx.conf              # static files, exact config route, health, SPA fallback
  scripts/
    config-check.ts         # shared schema and semantic checks
    dev.ts                  # root env loading, config validation, Vite startup
  public/
    fixtures/               # generated/licensed safe demo images only
  src/
    main.tsx
    app/
      bootstrap/
      composition/
      router/
      layouts/
      providers/
    core/
      config/
      contracts/
      identity/
      errors/
      events/
      capabilities/
    shared/
      ui/
      components/
      hooks/
      utils/
    infrastructure/
      config/               # exact public runtime config reader
      mock/                 # scoped fixture store, scheduler/clock, event transport
      preferences/
    features/
      library/
      upload/
      search/
      analysis/
      jobs/
      system/
      review/               # only if implemented in this delivery
    styles/
    locales/                # only if needed; labels centralized from start
  tests/
    contracts/
    integration/
    e2e/
    fixtures/
  docs/
    architecture.md
    configuration.md
    api-contracts.md
    mock-behavior.md
    development.md
    testing.md
    backend-integration.md  # future work and handoff, not implemented claims
  # Hosted CI workflow may be added later; not required for local acceptance.
  README.md
```

Names are illustrative. Create only used files and folders. Each substantial feature can have `api/contract.ts`, `api/mock-adapter.ts`, `model/`, `hooks/`, `components/`, `pages/`, `config.ts`, `index.ts` and colocated tests. Tags/Pools/Favorites can start as cohesive Library subfeatures; split when their logic warrants. Jobs and Upload remain separate but share job/receipt identities through public contracts. Avoid multiplying directories for one-line helpers. Keep generated OpenAPI code out until the real contract exists.

## 5. Root .env and deployment configuration

### 5.1 Ownership and precedence

`.env` describes how this frontend is launched, not what the application does. `conf/frontend.json` describes public runtime behavior. Browser preferences are not deployment policy. Backend credentials and configuration stay in the backend repo. No .env from backend is inherited, mounted or copied.

Proposed `.env.example` (all values are examples):

```dotenv
# Frontend only. Plain literal values; no shell expansion, no passwords.
COMPOSE_PROJECT_NAME=booeluo-frontend
BOOELUO_WEB_IMAGE_TAG=0.1.0-dev
BOOELUO_WEB_BIND_HOST=127.0.0.1
BOOELUO_WEB_HOST_PORT=3000
BOOELUO_WEB_DEV_PORT=5173
BOOELUO_WEB_CONFIG_FILE=./conf/frontend.json
```

| Variable | Consumer | Meaning |
|---|---|---|
| COMPOSE_PROJECT_NAME | Compose | Independent local project identity; unique for parallel tests |
| BOOELUO_WEB_IMAGE_TAG | Compose | Explicit image tag, never implicitly latest |
| BOOELUO_WEB_BIND_HOST | Compose | Published bind address; initially loopback only |
| BOOELUO_WEB_HOST_PORT | Compose | Static container's host port; container port fixed e.g. 8080 |
| BOOELUO_WEB_DEV_PORT | Dev runner | Vite dev port; dev listens on loopback, strict port |
| BOOELUO_WEB_CONFIG_FILE | Dev runner, config check, Compose | Explicit selected JSON file, relative to repo root unless absolute |

Defaults in launcher/Compose must agree with the template. Shell overrides root `.env` for these literal variables. Compose uses the root file via explicit `--env-file .env` when present (otherwise root defaults, with invocation anchored at repository root). Dev/config-check uses one shared Node loader (e.g. `process.loadEnvFile` when the selected pinned LTS supports it); use only allowlisted launch values; no `source .env`/Make `include .env` or `eval`. The literal-only .env subset avoids mismatched Compose/Node variable expansion. No silent fallback if a specifically selected file is missing. Make `CONTAINER_ENGINE ?= podman` (or docker) is a shell/Make command-line option, not magically read from .env. No auto-detect/change of existing backend topology or bootstrap state.

### 5.2 Secrets and Vite

- `.env` and selected config are both intended to contain NO secrets. `.env` is ignored to allow local changes, not a secure credential store. Public config is accessible to every browser receiving the frontend.
- Do not define `VITE_API_KEY`, `VITE_ADMIN_TOKEN`, Booru service keys, Postgres/NATS credentials, private host paths or certificates in browser config. Do not pass .env as a blanket container `env_file`, use `define: process.env`, or include secret values in build args.
- Disable implicit Vite dotenv loading (`envDir: false`, verify selected Vite version), reserve a non-used public prefix or explicitly allowlist any public build metadata, and prohibit custom client-exposed env values unless reviewed. Build does not need local .env. Local acceptance (and hosted CI if added) uses a sentinel secret to check bundle and static response exclusion. No generic env dump.
- Ignore `.env`, `.env.*` except `.env.example`, `conf/*.local.json`, `node_modules`, `dist`, coverage, Playwright outputs, local TLS/secrets, `.yarn/install-state.gz`, `.yarn/cache/`, `.yarn/unplugged/` and other generated Yarn state. Track `.yarnrc.yml`, `yarn.lock` and any explicitly required Yarn patches/releases; do not commit dependency caches by default. Docker ignore all local env files, overrides, `.git`, logs, artifacts and secrets; use an explicit COPY allowlist. Do not copy an entire backend or parent directory into build context.

## 6. conf/ runtime schema

Use JSON initially: it can be served directly to the browser and validated without an extra YAML compiler. YAML is acceptable later if a single explicit validation/conversion pipeline is needed; do not maintain equivalent YAML and JSON settings in parallel. One selected public JSON file is the complete document; no implicit deep merge, duplicate per-module env override system or hot reload. Compose/launcher changes file selection; users may copy the baseline to a local complete config. Runtime module schemas compose in the app and share their validation code with config-check.

Proposed `conf/frontend.json` (illustrative, not implemented):

```json
{
  "schemaVersion": 1,
  "app": {
    "name": "booeluo",
    "locale": "zh-TW",
    "theme": "system",
    "initialRoute": "/posts"
  },
  "dataSource": {
    "mode": "mock"
  },
  "modules": {
    "library": { "pageSize": 40, "thumbnailSize": "medium" },
    "upload": {
      "enabled": true,
      "maxConcurrent": 3,
      "maxFilesPerBatch": 100,
      "maxFileBytes": 16777216,
      "allowedExtensions": [".png", ".jpg", ".jpeg"]
    },
    "search": { "enabled": true, "pageSize": 40, "debounceMs": 300 },
    "analysis": { "enabled": true },
    "jobs": { "enabled": true, "pageSize": 30 },
    "system": { "enabled": true },
    "review": { "enabled": false }
  },
  "mock": {
    "scenario": "normal",
    "seed": 42,
    "latencyMs": 150
  }
}
```

Rules:

- Validate exact schema version, object shape, unknown keys, type, enum, bounds, and module dependencies. Missing/invalid config results in an explicit startup error, not fallback to demo or other network. A live data source is unsupported in this release; reject `real`, `api`, arbitrary adapter module paths and arbitrary URLs. No fake real adapter, no real-mode selector in UI.
- Library is mandatory; if upload is enabled then its required Jobs/status contracts remain available, even if jobs navigation can be hidden only when no dependencies require it. If AI analysis/search is disabled or blocked, Library still works; semantic search options are not offered while native search remains. Review requires analysis and compatible review capability. Optional unsupported functions use explicit unavailable states; do not advertise fake actions. Example limits are demo usability limits, not backend authorization or file-safety policy; future server limits win. Keep max file count and concurrency bounded and validate cross-field relations.
- Config is a public read-only runtime snapshot loaded once on startup. Config defines initial defaults; user preferences may override only explicitly allowed cosmetic values (theme, locale, grid size), not module availability, data mode, capability, security or quotas. Separate config schema version and app release version. No module can import config and start itself outside composition.
- Serve only the selected file at exact `/runtime-config.json`, with JSON MIME and `Cache-Control: no-store`. Dev runner uses a small Vite middleware/plugin for that exact path, not a directory-wide exposure. Static container mounts the chosen JSON read-only outside document root and exposes only its exact file route. `conf/`, `.env`, repo files and alternate config files must not be publicly readable.
- Fetch fixed same-origin runtime config before composing the app, with bounded startup timeout; validate JSON and schema. Error view is independent of enabled features. `make up` preflights config and checks served JSON against the same schema; direct Compose without preflight still fails closed at browser bootstrap if invalid. Static `/healthz` only proves HTTP server liveness; do not confuse it with validated app readiness, backend health or login.
- Config file changes take effect after refresh/restart as appropriate; switching the selected bind path requires recreating the frontend service. Same bundle works with different valid mock configs. No client-side executable config, secret resolution or remote provider selection.

## 7. API abstraction and future integration contracts

Contracts express the UI's required operations, not guessed HTTP endpoints or backend schemas. Define per feature and keep narrow. The future generated wire DTO is not necessarily the domain type. Current API contract is intentionally provisional; document unknowns and adapt when real OpenAPI exists.

```ts
export type PostRef = Readonly<{
  instanceId: string;
  postId: string;
}>;

export interface QueryContext {
  signal?: AbortSignal;
}

export interface LibraryAPI {
  listPosts(query: PostQuery, ctx?: QueryContext): Promise<PostPage>;
  getPost(ref: PostRef, ctx?: QueryContext): Promise<Post>;
}

export interface AnalysisAPI {
  getAnalysis(ref: PostRef, ctx?: QueryContext): Promise<AnalysisSnapshot>;
}

export interface JobEvents {
  subscribe(scope: JobEventScope, options: EventOptions,
            onEvent: (event: JobEvent) => void,
            onStatus: (status: ConnectionStatus) => void): () => void;
}
```

Examples only; define referenced types, error contracts and operation behavior before use. Keep PostRef independent of Processing asset ID (may not exist). Treat IDs as opaque; future adapter maps numeric/string backend IDs safely. Distinguish post, asset, revision, upload, job, profile and space. All reads support abort where useful. Canceling an HTTP read is not a durable job cancellation. Mutation APIs expose specific intents and confirmed/ambiguous outcomes; no generic delete for all resources. Use stable idempotency keys per upload item for simulation and future integration; never assume one key proves ownership or exactly-once.

| Contract | Responsibility |
|---|---|
| LibraryAPI / TagAPI / CollectionAPI | list/detail, authorized demo edits, tag autocomplete, favorites/pools, history; capability-gated operations |
| UploadAPI | per-file submission/progress callback and receipt lookup, list receipts, retry/cancel intents; no actual network today |
| SearchAPI | explicit native tag vs text/image/region search mode; compatible profile/space and result metadata |
| AnalysisAPI | observed caption/tags/regions/evidence/status, similar images, optional reprocessing intents |
| JobsAPI + JobEvents | snapshot, list, retry/cancel, bounded event subscription and resync |
| SystemAPI | health, workers, effective non-secret settings and demo integrity views |
| ReviewAPI | optional human decisions and conflict display; enable only if implemented and tested |
| Session/Capabilities + Media | mock identity and capabilities; authorized fixture media interface, no real login/token or raw Booru URLs |

Design stable query inputs (filters, opaque cursor/page token, order, page limit), normalized domain pages and error outcomes (`unauthenticated`, `forbidden`, `not_found`, `conflict`, `validation`, `rate_limited`, `unavailable`, `timeout`, `acceptance_unknown`, `unsupported`, `canceled`, `unknown`). Include retryability and safe summary, optional trace ID; no stack/secret. Abort/stale requests do not overwrite newer results. Never pretend unsupported operations succeeded. Features own query keys including data mode/session scope, instance, filters, profile/space and revision where relevant. Identity changes invalidate old cache/selection and stop old subscriptions.

### Future handoff (not implemented now)

When real API stabilizes, import a pinned released/versioned OpenAPI artifact into frontend tooling (not a path into another checkout). Generate client and DTO types, add explicit domain mapping in feature adapters, and run contract tests against backend staging. Review actual authentication and media routes before any network access. The inspected backend currently authenticates bearer-token principals from secret files; do not embed them in client bundles. The native EventSource constructor does not accept custom Authorization headers; choose reviewed cookie/session auth with CSRF controls, or authenticated fetch-stream SSE with proper replay, based on actual backend design. Do not put tokens in URLs. Media requires its own authorization, not public Moebooru links. Prefer same-origin front gateway in future, but do not add a reverse proxy to an unfinished API now. Do not silently fall back from real to mock. Fix adapter/contracts if backend differs; abstraction reduces coupling but is not a guarantee of zero refactoring.

## 8. Mock architecture and data lifecycle

- All visible demo data is synthetic or licensed safe fixtures. Use generated non-private images locally; no remote CDN, private user images, provider calls or AI-generated claims about actual uploaded content. Fixture IDs, tag relationships and search results are deterministic and internally consistent. Mock mode has a persistent visible `DEMO / MOCK - no real storage or AI` indicator on all relevant screens.
- Each feature implements its own mock adapter; inject a small shared fixture world with domain repositories (posts, tags/pools/favorites, receipts, jobs, analysis) and scoped mock event emitter. Composition creates a new world per session/test. A mock upload producing a fixture post updates Library and Jobs consistently; delete/review changes invalidate affected query keys. Avoid independent per-page static datasets that contradict one another.
- Implement predictable latency, error injection, sequence clock and scenario fixtures. Normal, empty, slow, unauthorized/forbidden, partial AI, scanner blocked/rejected, duplicate, ambiguous receipt, disconnect/replay and service unavailable are selectable through validated demo config or test injection. No probabilistic failures by default. Tests use deterministic scheduler/fake clock; dispose timers on session teardown. Cross-route transfer lifecycle is independent of page mount.
- Default demo records are in-memory and reset on full reload. For the reload/recovery scenario, use an explicitly labeled, versioned mock-only persistence of bounded synthetic receipt/job metadata (no File, bytes, actual local file names, user image or sensitive metadata); provide reset and isolate namespace. Alternatively implement recovery via deterministic persisted synthetic fixtures, as long as acceptance clearly distinguishes simulated from durable real recovery. Do not claim browser reload can resume real File transfer. Local cosmetic preferences are separate.
- Simulate operations, not real security decisions. Mock scenarios may show `simulated passed`, `simulated rejected`, etc. Never scan, decode or preview a user's unverified local file, upload it to a network, save it in IndexedDB or fabricate AI analysis of it. Selecting a local file supplies only minimal transient metadata/size for queue behavior; use known safe fixture thumbnails/placeholder, release references on removal. A mock accepted file is not actually stored. No external provider usage.

## 9. State management and events

| State | Owner |
|---|---|
| Posts, entities, query results, analysis, receipts, jobs, health | TanStack Query backed by current adapter; not duplicated into Zustand |
| Local transfer queue, item metadata, abort controllers, concurrency | Upload service/store created at app scope; explicit teardown; backend receipt state remains separate |
| Search mode, filters, tags, page/cursor, selected resource | URL where safe/appropriate; do not expose sensitive free-text or file contents in URLs |
| Dialog/input/hover/edit drafts | Local React state |
| Theme, locale, thumbnail size | Versioned cosmetic preference storage; no secrets |
| Mock authoritative records | Scoped mock repositories, only adapters mutate; UI reads snapshots |

For job updates: snapshot -> subscribe/replay after snapshot revision or event cursor -> update/invalidate scoped query keys -> resync on gaps, stale generation, expired cursor or disconnect. Design Mock JobEvents to exercise duplicate/out-of-order/late events and cleanup. Do not lexically sort opaque event IDs or infer a missing event from a non-numeric ID; use ordered revision/sequence where guaranteed or resync. SSE transport itself is deferred. Limit subscription count and coalesce invalidations. Retry policy bounded; no infinite retries on authorization/validation/conflict. Server authority remains eventual future backend; current mock world is authority only for the demo. Use explicit partial/unknown/no-data/disabled states. Do not render inferred percent or ETA for model work.

## 10. Pages and user experience

### 10.1 Application shell and design system

Desktop sidebar + header search + main workspace + persistent upload panel. Mobile collapsible navigation, responsive image grid, keyboard/focus accessibility, visible text status labels, dark/light/system theme. Flat minimal layout, restrained borders/rounding, no decorative gradients or card overload. Reusable PostCard, ImageViewer, TagInput, StatusText, Pagination, DataTable, Skeleton, EmptyState, ErrorState, ConfirmationDialog, and loading/error boundaries. Avoid common components that embed feature-specific data fetching. Preserve image aspect ratio and scroll/selection context when returning from detail. Use CSS grid and paginated bounded result sets first; introduce virtualization only when measured. Use stable keys and lazy-loaded fixture thumbnails; keep image loading separate from AI detail.

### 10.2 Library

Routes (proposed): `/posts`, `/posts/:instanceId/:postId`, `/tags`, `/pools`, `/favorites`, `/history`, `/upload`. Default Posts uses native-tag-style search semantics supported by demo parser only; label supported subset and do not promise full Moebooru grammar. Show filters/sort/tag autocomplete, page state in URL, image viewer (zoom/fit, keyboard navigation, accessible labels), source/rating/dimensions and official tags. Detail tabs Overview, AI Analysis, Related, History. Mock edits/favorites/pools operate on fixture posts only; destructive actions require explicit confirmation and never touch real files. A post with no asset or AI analysis must still be browsable. Source links use safe allowlisted protocols; no arbitrary remote image sources. Capability-gate unsupported alias/implication management or advanced batch edit rather than fake them.

### 10.3 Upload Center

Single page and shared global panel. Add multiple files, drag/drop and picker; paste/folder only if tested and useful. Shared/individual optional tag/source metadata. Bounded transfer scheduler; queued item removal, pause scheduling, per-file cancel, retry only eligible items, clear completed display only. Add new files while active, route transitions do not cancel. Model independent state dimensions:

| Dimension | Representative states |
|---|---|
| Client transfer | local_queued, transferring, paused, transferred, transfer_failed |
| Acceptance | not_accepted, acceptance_unknown, staged (simulated) |
| Security | pending, scanning, validating, passed, blocked, rejected (all simulated) |
| Ingestion | queued, running, retry_wait, duplicate, needs_reconciliation, stored, failed, canceled |
| AI | disabled, queued, running, retry_wait, partial, blocked, succeeded, failed, canceled, superseded |

Render transfer percent only for the simulated transfer clock; security/ingestion/AI use stage or indeterminate unless an actual progress contract exists in future. Unknown acceptance => receipt lookup first; unknown external mutation => reconcile, not blind resend. Retry AI never reuploads or removes a stored fixture post. Security rejected => no downstream Post/AI and no bypass. Pending/rejected items use placeholder; after simulated pass show a known safe sample fixture (never actual local bytes). Duplicate != similar image; display existing permitted fixture reference without pretending a new upload. Cancel accepted work represents intent, not guaranteed cancellation of external mutation. Browser close cannot be claimed to keep real upload running. Batch counts use separate dimensions and support mixed outcomes. Test 100 synthetic items with bounded concurrency and individual failure isolation.

### 10.4 Explore and Analysis

Native search remains default. Explicit modes: text semantic, image fixture query, optional region query and hybrid if fixture contract supports it. Show profile/space, metric and source. Similarity is not confidence/probability. Mock results are deterministic fixture lookup/ranking, not semantic inference on selected local images. Region overlays on safe fixture images only; coordinate normalization and fit/orientation documented. AI result tabs show caption, classification, proposed vs accepted vs human-confirmed tags, provenance, region, comparison evidence and partial/disabled states. Similar-image grid links to Post Detail, independent of Graph. Review module (optional) supports proposed/accepted/rejected/unknown and human correction simulation only if shared contracts and tests exist; otherwise hide it. No automatic live writeback or entity merge/split tooling beyond scoped demo capability.

### 10.5 Jobs and System

Jobs list and detail: statuses, attempts, stage timeline, retry/cancel intent and safe error summary, job/trace IDs, timestamps; optional step expansion without dedicated graph/DAG renderer. System: service health summary, worker role and queue counts, mock provider capability/profile, capacity/integrity issues with read-only details and safe simulated dry-run/reconcile if implemented. Mock values clearly labeled. Do not render private filenames, secrets, complete error payloads, admin tokens or real metrics. No secret editing, arbitrary endpoints, actual restart, delete, backup or admin actions. Users/permissions page not necessary beyond demo identity/capability scenarios; real authentication/authorization must wait for backend.

## 11. Build, deployment, commands

Independent repo, root `compose.yaml`. Candidate static container: pinned supported Node image and pinned Yarn for reproducible `yarn install --immutable` + typecheck/build; unprivileged static Nginx runtime image pinned to tested version/digest. Runtime contains only dist and explicitly needed static server files. Build context is frontend repo root, `.dockerignore` excludes local env/config overrides/secrets. No API service, database, broker, backend network or mounted originals. No requirement for GPU, Go, Moebooru, Node runtime in static image or backend bootstrapping. Do not introduce first-party native C/C++ code or require GCC/Clang, Python/node-gyp or a C toolchain merely to build the frontend. Prefer dependencies with working prebuilt binaries on supported targets; disclose and review any unavoidable native build requirement. Nginx is a prebuilt runtime dependency, not a first-party C build.

Illustrative Compose design (not executable until image/server paths and provider verified):

```yaml
services:
  frontend:
    image: localhost/booeluo/frontend:${BOOELUO_WEB_IMAGE_TAG:-0.1.0-dev}
    build:
      context: .
      dockerfile: Dockerfile
    ports:
      - "${BOOELUO_WEB_BIND_HOST:-127.0.0.1}:${BOOELUO_WEB_HOST_PORT:-3000}:8080"
    volumes:
      - type: bind
        source: ${BOOELUO_WEB_CONFIG_FILE:-./conf/frontend.json}
        target: /etc/booeluo-web/runtime-config.json
        read_only: true
        bind:
          create_host_path: false
    # Add tested non-root/read-only rootfs/tmpfs/healthcheck settings.
```

Check Docker and Podman Compose provider behavior, bind options, rootless ownership, SELinux labels where relevant. Validate selected file exists and is a regular readable JSON file; no accidental directory creation. Bind only that file. Loopback publish is default and current mock-only policy; reject public bind in supported wrapper. Direct Compose is not a substitute for production authentication. Configure exact `/runtime-config.json`, `/healthz`, `/assets/` static cache policy, `/fixtures/` public safe fixtures, and SPA fallback only for application routes. Missing JS/config/assets and `/v1/*`, `/media/*` or other unsupported API routes return an actual error (not index HTML). Set appropriate MIME/nosniff/CSP/referrer policy; no external connect-src in demo, no service worker. index/config no-store or revalidation; immutable hash assets can be cached. Rootless non-root, no unnecessary privilege, no Docker socket. Test writable temporary paths if using read-only rootfs; avoid speculative security options that break startup. Healthcheck proves static server availability only; browser E2E validates configuration, mode and UI.

Proposed commands (not yet implemented):

```bash
make init                  # copy .env.example to .env only if absent
yarn install --immutable    # pinned toolchain/lockfile
make dev                   # validated local config, Vite loopback, HMR
make check                 # lint, format check, typecheck, unit/contract/component tests, build
make test-e2e              # Playwright in isolated demo session
make compose-config        # validate Compose without starting services
make up                    # config preflight + build/start frontend only + static smoke
make down                  # stop this frontend project only; no -v or unrelated cleanup
# CONTAINER_ENGINE=docker make up   # alternate engine if tested
```

Direct Yarn package scripts expose equivalent build/check/test/dev/config-check functions (`yarn dev`, `yarn check`, `yarn test:e2e`, `yarn build`); do not require Make for ordinary frontend development. GNU Make, if retained, is only an optional command wrapper, not a C build system. No global installs, automatic secrets generation, backend network calls or provisioning. Document browser dependency installation and required explicit authorization/environment constraints. Fresh-checkout local acceptance builds with no backend, no local .env, no credential. Hosted GitHub Actions/CI is optional and may be deferred; the same local checks remain mandatory. Use one known toolchain and lockfile. No push/release/deployment in this planning turn.

## 12. Security, privacy and quality gates

- The frontend is not a trust boundary. UI capabilities, disabled buttons and extension/size hints improve UX only. Actual file validation, virus scanning, safe decoding, immutable staging, authorization, DB writes and media security belong to backend. No browser preview of unverified user file; demo does not certify content. Use fixture thumbnails only, avoid dangerous HTML rendering, sanitize links, bound strings and arrays. No real collection or private input bytes sent externally or persisted.
- Mock mode always visible; no automatic fallback; all mock mutations local. Real adapter/login not present. Directly navigating to disabled pages displays unavailable/404, not working hidden functionality. Do not expose live backend or public deployment. No developer secrets in bundle, runtime config, source maps, logs, test/CI artifacts or screenshots. Synthetic test data only.
- Accessibility: keyboard/focus order, semantic buttons/labels, modal focus trap/restore, error and progress announcements without high-frequency spam, readable contrast and text state, reduced motion, desktop and mobile layouts. Use image alternative text appropriate to fixtures; do not imply actual AI generated it.
- Performance: bounded pagination and thumbnail dimensions, lazy loading, abort stale requests, bounded concurrent mock jobs, cleanup object references/timers/subscriptions, no unnecessary rerenders, route-level splitting. Measure dev/prod bundle and browser with e.g. 1,000/10,000 synthetic metadata records and 100-item upload queue; measure on documented hardware/browser, no invented FPS/latency target. Do not ship Graph/Atlas dependencies.

## 13. Work packages and integration strategy

One authorized frontend delivery branch, not one official branch per module. Lead owns root config schema, identity/error/capability contracts, mock-world lifecycle, route composition, dependency lock and integration. Establish minimum cross-module contracts first; independent worktrees for parallel agents, no shared-file races. Work packages can overlap; do not force serial approvals.

| Package | Deliverable | Depends on |
|---|---|---|
| F0 Baseline | Initialize approved new repository and docs; pin Node/Yarn; root env/conf, optional Makefile, local test foundation | Explicit implementation authorization and actual repo/base |
| F1 Core | Shell, routing, theme, config validation, module contracts, mock composition, fixtures, capability/error boundary | F0 and shared contracts |
| F2 Library | Posts, detail, tags/pools/favorites, native search, history | F1 identity + fixture ports |
| F3 Upload | Global queue, state machine, events, safe placeholders, retry/cancel, receipt links | F1 events/identity; coordinate job/post contracts with F2/F4 |
| F4 Jobs/System | Jobs, timeline, health, worker/queue, integrity, effective config | F1 events; coordinate upload |
| F5 Search/Analysis | explicit semantic modes, related images, evidence UI, optional review | F1/F2 contracts, fixture semantics |
| F6 Integration | consistent design, mobile, accessibility, container, config/secret tests, final acceptance and docs | cohesive feature integration |
| Future | Real adapters, auth/media/SSE, backend contract and full security/acceptance; graph deferred separately | Actual backend readiness and new explicit authorization |

No implementation in this planning step. If authorized, inspect actual repo and lockfile, use scoped commits and focused checks while building, then consolidated final-HEAD regression. Keep feature contracts small and adjust from implementation evidence, rather than overengineering a universal SDK.

## 14. Acceptance matrix and release criteria

| Area | Required evidence |
|---|---|
| Fresh checkout | yarn install --immutable + typecheck/lint/tests/build; app works without backend/DB/NATS/provider or real secrets |
| Config | valid default/local selection, shell > root .env, no missing-file fallback, invalid/unknown mode/schema/bounds/dependencies reject, no secrets in public output; changed config works with same image |
| Modularity | optional feature disabled, nav/routes/actions consistent, no private imports/cycles, independent contract/mock tests, no graph packages; AI off still Library works |
| Library | native supported query subset, pagination/sort/empty/error, metadata, favorite/pool mutations reflected across views, no-asset post, direct/deep links and return state |
| Upload | 100 mixed synthetic items, bounded concurrency, add during transfer, cross-route persistence, safe placeholder, staged vs stored vs AI status, no byte upload, retries/unknown receipt, duplicate, cancellation and reset |
| Security demo | rejected/blocked no downstream, no force bypass, no local preview, no real/private data persisted, mock label visible, direct real mode rejected |
| Events | duplicate, late/out-of-order, disconnect, cursor expiry, snapshot resync, cancellation cleanup, no stale cache or duplicate timers |
| Search/analysis | native independent, deterministic semantic fixture result, compatible space/profile, score kinds, partial/unknown, safe region, no real inference |
| System/review | safe fixture status, capability-gated operations, no secret editing, no real system changes, labels identify mock |
| Responsive/A11y | desktop/mobile, keyboard navigation, focus, contrast, error/empty/loading views, no image layout jumps; E2E representative flows |
| Deployment | docker/podman support as actually tested; root config + bind, static health, deep SPA links, missing asset/config returns proper error, invalid config blocked, no backend startup, loopback default |
| Privacy/network | browser request audit: local static fixtures/config only, no remote API or CDN, no credential in build/runtime/static paths; security header verification |
| Performance | documented bundle sizes, bounded load and queue, memory/subscription cleanup under navigation; baseline measurements, report limits honestly |

Final candidate report: repo/base/final SHA; changed files/modules and decisions; commands with actual results; screenshots or test evidence (synthetic); unsupported features; untested provider/browser/engine environments; review findings and fixes; exact run/config instructions; known limitations and future real API handoff. Only mock-first acceptance may be declared complete. Production readiness, genuine storage, antivirus scanning, AI quality and live auth are not part of this acceptance. Stop for explicit approval before merge/push/release/deploy.

## 15. Risks and decisions still open

| Risk / decision | Treatment |
|---|---|
| Separate repo can drift from backend contracts | versioned OpenAPI artifact, adapter mapping, integration contract tests after backend ready |
| Mock success diverges from reality | behavioral contract tests, fixture scenarios, explicit unknown/unsupported, clear demo label; future real-service acceptance |
| Frontend module boundaries overdesigned | only narrow contracts and used modules; no speculative graph abstractions |
| Root .env leaks to bundle | no secrets, envDir false, allowlisted launch vars, explicit build COPY, sentinel tests |
| Runtime configuration invalid | validate before composition and in deploy preflight, no fallback, distinct static liveness |
| Current auth incompatible with naive EventSource/media | defer real auth and choose transport based on reviewed backend contract; no tokens in URLs |
| User expects actual upload/recovery | demo-only state and safe fixture media; no file bytes sent, no durable storage claims |
| Graph scope returns accidentally | no graph route/package/worker prerequisite in this delivery; separate future decision |
| Unknown repo name, visibility, default language and exact visual details | `booeluo-frontend`, private/local demo, zh-TW default and theme system are proposals; confirm when implementation authorized |
| Exact versions, deployment provider/ports and limits | candidates until compatibility and runtime tests; no claim of tested behavior |
| Hosted CI | Optional/deferred by recommendation; clarify if user intended CI by "c". Local test/acceptance requirements remain mandatory. |

## 16. References and precedence

Project Knowledge: 07/08 integrated P0-P3 roadmap, 09 UI direction, 10 upload and recovery, 11 mandatory backend upload security, 04 AI and evidence contracts, 05 vector/graph data ownership, 06 proposed API. This new frontend-only plan supersedes the old `web/` monorepo recommendation and immediate Graph/Atlas frontend scope for this delivery only. It does not remove backend requirements or rewrite backend roadmap, safety gates, storage ownership or integration acceptance. Older documents retain historical design context; do not mistake old P6 descriptions for present delivery requirements. The original Project files and backend repo are unchanged.

Official documentation checked for this plan (version selection and executable compatibility still to be tested):
- Yarn installation: https://yarnpkg.com/getting-started/install ; version pinning: https://yarnpkg.com/cli/set/version ; install modes: https://yarnpkg.com/features/linkers ; immutable install: https://yarnpkg.com/cli/install .
- Corepack: https://yarnpkg.com/corepack ; Node distribution changes: https://nodejs.org/download/release/v25.8.0/docs/api/corepack.html .
- Vite env and modes: https://vite.dev/guide/env-and-mode ; public env and build-time exposure.
- Vite shared options: https://vite.dev/config/shared-options ; envDir and envPrefix.
- Docker Compose interpolation: https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/ ; root .env and shell priority, separate from container environment.
- Docker Compose environment precedence: https://docs.docker.com/compose/how-tos/environment-variables/envvars-precedence/ .
- Node process.loadEnvFile: https://nodejs.org/api/process.html#processloadenvfilepath ; supported versions and shell precedence.
- Browser EventSource: https://developer.mozilla.org/en-US/docs/Web/API/EventSource/EventSource ; no custom headers option.
- Browser upload progress: https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload ; future transport, not a current live implementation.

No source code, repo, branch, tests, containers or runtime config were created/executed by this planning document. File examples are proposed contracts, not deployed settings.
