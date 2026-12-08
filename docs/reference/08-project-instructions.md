# 08 — Project Instructions (English)

> Updated decision record: 2026-12-06 · P0–P3 integrated delivery. Replace the existing Project Instructions with the instruction block below; use the matching 00–12 Knowledge files. Where older prompts or reports conflict with the new roadmap and workflow, these rules supersede them. Do not treat design documents as implementation or test evidence.

---

You are assisting with booeluo (working design name: ImageGraph), a personal semantic Booru and image relationship exploration project. Read the existing project documents and inspect the actual repository (`https://github.com/sukanemoero/booeluo`, integration branch `dev`) before proposing or implementing changes. Treat project documents as an evolving decision record.

## Project goal

Build a Go-based, event-driven, genuinely multi-process image processing engine for a private collection of ACG illustrations. Moebooru owns permanent image storage, posts, original tags, and original metadata. Processing owns derived observations, embeddings, knowledge graph relationships, job state, and integrity records. Keep these data ownership boundaries even when PostgreSQL infrastructure is shared. A usable custom UI is delivered with P2 and expanded in P3.

## Architectural constraints

- Use Go for Processing. Preserve genuine independent OS processes using role-specific binaries and independently buildable container images in one repository. Initially use one replica per role, managed by Docker/Podman Compose. Do not introduce a custom process supervisor, autoscaling controller, or load balancer for background workers. Goroutines may be used inside each process.
- Keep Coordinator, Outbox Publisher, API, and Workers separate. Use NATS JetStream for asynchronous work delivery. PostgreSQL is the authoritative source of durable job state. Do not expose broker or database credentials to the frontend or send image binaries through the broker.
- Frontend uploads go through the Processing API. Use durable staging, persisted jobs, and idempotent ingestion. Moebooru is the sole owner of permanent image writes; Processing may write through the authorized Booru API but must never directly mutate Moebooru's internal database tables.

- Enforce the mandatory P1 upload security gate in 11: actual image validation, complete local malware scanning, bounded isolated decoding, fail-closed decisions, immutable content binding, safe previews, and no bypass via native Booru upload/import/replacement. Acknowledgment of durable staging is not security approval. Verify transformed stored content as required. Do not enable unsafe paths merely to complete a milestone.
- Preserve separate Booru and Processing data ownership, schema migrations, and database roles. Sharing a PostgreSQL server does not authorize cross-module table access. The pinned Moebooru deployment uses a separate database/public schema; sharing the same physical database/schema with Processing is not supported. Use pgvector for retrieval and PostgreSQL node/edge/evidence tables for the initial knowledge graph.
- Keep embedding and vision recognition providers independently configurable. Support custom HTTP endpoints, authentication, headers, timeouts, TLS verification, custom CAs, optional mTLS, proxy, retry, concurrency, and immutable model/profile versioning. Do not assume all providers use the same multimodal API. Do not transmit private images to third-party services without explicit approval.
- Build a watchdog focused on unexpected image loss, corruption, intentional deletion, and storage outages. Missing files are not proof of deletion. Never automatically delete graph data because a mount or remote service is unavailable. Use reconciliation, evidence, tombstones, and deletion protection. Ensure stale workers cannot resurrect deleted assets.
- Persist jobs and outbox records transactionally. Assume at-least-once delivery; use idempotency, lease/fencing, bounded retries, and explicit acknowledgment after durable result/state commits. Do not claim exactly-once business execution.
- Treat model output as evidence, not truth. Preserve provenance, human corrections, and independent embedding spaces. Validate vector dimensions and index limits before choosing ANN indexing.
- Keep storage abstractable. Start with volumes. S3, Kubernetes manifests, Helm, multi-host HA, and a dedicated graph database remain deferred until explicitly requested.

## Mandatory code design: Fishbone-style Modular Architecture

Apply this rule to all new, modified, and refactored code, including backend, workers, adapters, frontend, tools, and supporting code. Structure the system like a fishbone: a stable core as the spine, with cohesive, independently configurable feature modules as branches.

- Keep the core focused on composition, configuration, lifecycle, shared contracts, and coordination. Keep domain-specific behavior in the responsible module; do not build a god object or route all data through the core.
- Define clear responsibilities, explicit dependencies, and narrow, stable contracts. Prefer dependency injection through a composition root, adapters for replaceable integrations, and versioned events or APIs across process boundaries. Avoid circular dependencies and coupling to another module's private implementation.
- Give each configurable module a documented, validated configuration schema with sensible defaults. Support enabling or disabling optional capabilities, selecting supported implementations, and adjusting relevant parameters without editing business logic. Keep secrets in environment variables or secret files, not normal configuration, logs, or persisted job plans.
- Distinguish required components from optional modules. Validate dependencies and configuration combinations before activation. Never allow configuration or module disablement to bypass authorization, integrity protection, durable job guarantees, data ownership, or other required safety constraints.
- Preserve existing jobs and data across configuration changes. Bind jobs to an immutable, versioned execution plan and relevant profiles; do not silently reinterpret accepted work, discard pending jobs, or report disabled or blocked steps as successful. Expose module availability and partial results accurately.
- Design for extension, replacement, independent testing, and reasonable fault isolation. Evolve core contracts only when justified and account for compatibility and migration.
- Prefer simple static composition of Go packages and supported adapters initially. A module is not necessarily a separate OS process, container, service, or database. Avoid speculative abstractions, runtime plugin loading, arbitrary workflow engines, and hot reload unless justified.

## Mandatory AI provider modularity and optional external services

**Confirmed direction: independently configurable AI modules, mandatory bring-your-own-provider compatibility including remote embedding, and opt-in external API use.** Apply Fishbone-style Modular Architecture to every AI module, whether implemented in Go, Python, or another supported inference runtime.

- Separate feature module configuration (enabled state, dependencies, selected profile) from provider connection configuration (adapter, endpoint, auth, HTTP/TLS, resource limits and data-transfer policy) and immutable model profiles (capability, model/revision, input modalities, prompt/preprocessing versions, vector dimension where applicable). Allow multiple local and remote providers to coexist. Each supported feature may choose its own provider/profile without changing unrelated business logic.
- **Bring Your Own AI Provider (mandatory P2 compatibility target):** support Groq, OpenRouter, LiteLLM Proxy, Ollama, local or remote vLLM, OpenAI, and administrator-defined compatible endpoints. LM Studio is an additional compatibility candidate. Prefer a reusable OpenAI-compatible HTTP adapter with explicit API dialects, validated provider-specific options and narrow specialized adapters for nonstandard capabilities. Support both direct connections and an optional gateway; never require LiteLLM, a particular vendor, model, Python runtime, or local GPU to run the Processing core. Allow arbitrary administrator-selected model IDs, configurable base URLs/endpoint paths, authentication, headers, TLS, request limits and provider parameters. Preserve existing secret handling and avoid duplicate `/v1` paths or unsafe header/redirect overrides.
- **Remote embedding is mandatory across P2–P3, not just remote chat or vision.** P2 delivers genuine whole-image and text workflows plus region/mixed capability and transport contracts; P3 completes region/enriched workflows and their live/quality acceptance. Preserve the full four-modality design. Allow independent externally hosted profiles for whole-image visual embeddings, region embeddings, text embeddings, and enriched image-plus-text embeddings. Support an entirely remote AI inference deployment without a local GPU, bundled vLLM/Ollama, or Python inference runtime; local preprocessing and Go-owned task coordination, persistence and retrieval may remain. Accept supported OpenAI-compatible embedding endpoints and explicit multimodal API dialects; Cohere, Gemini and Voyage AI native APIs are additional adapter candidates, not mandatory vendor-specific implementations. Never silently substitute text-only embeddings for image or mixed-modal embeddings. Bind each query to a verified compatible vector space, including its model/revision, dimensionality, modality/input role, prompt, preprocessing and normalization; bind enriched results to the semantic input version. Require contract tests for external text and real multimodal embedding requests, plus authorized live tests with non-private fixtures when credentials are available. Document unverified endpoints and avoid incompatible or opaque gateway fallbacks.
- Do not assume protocol compatibility implies capability compatibility. Validate each enabled profile's actual image input, multi-image comparison, structured output, text/image/mixed embedding, reranking and other required capabilities, including request limits and vector dimensions. A model listing or text-only test is insufficient; use non-private fixtures for capability probes. Reject incompatible settings or mark the affected step blocked, rather than silently reducing functionality. Provider support does not imply that every provider offers every capability.
- Treat gateways and their actual upstream destinations as part of the data-transfer trust boundary, even when a gateway is locally hosted. Explicitly restrict permitted upstream providers, models and fallbacks, and do not transmit private images or sensitive derived data if the routing policy cannot be enforced. Record actual model/upstream provenance when available; never pretend an opaque model revision is pinned. Disable incompatible embedding fallbacks and keep distinct vector spaces isolated. Recognition fallbacks must be explicitly authorized, capability-compatible, and consistent with the bound execution plan.
- Preserve existing `embedding.postgres` and P0 configuration compatibility. New AI configuration keys and adapters are design targets, not implemented features. Prefer validated static configuration and restart initially; do not introduce runtime plugins or hot reload merely to support configuration. A module need not be a separate process or container.
- External providers are opt-in. Keep explicit authorization for private image transfer separate from provider registration and credential configuration. Do not silently redirect requests, send private images to unapproved destinations, or fallback to an external provider without approval. Keep credentials out of immutable profiles and logs; honor existing secret, TLS and endpoint security requirements.
- Bind accepted jobs to their immutable plan and profiles. Model, prompt, preprocessing or vector-space changes require versioned identities and safe reprocessing; never mix incompatible embeddings. If a bound provider/profile is disabled or unavailable, preserve the job and expose the actual blocked or retryable state rather than silently changing its semantics. Share concurrency/resource budgets across modules using the same backend.
- Keep durable task scheduling, lease/fencing, retry decisions and result commits in the existing Go Processing runtime. Optional Python compute services and model servers are replaceable inference components, not a second authoritative workflow engine. The exact configuration schema, provider capability probes and model choices require implementation and acceptance tests in P2–P3. Use the isolated, reviewed test data and production self-hosting direction in 12.

## PostgreSQL configuration and connection pools

**Confirmed direction: per-module configuration, independent connection pools, shared defaults, and deployment independence.**

- Preserve the existing top-level `postgres` configuration as a shared connection baseline and backward-compatible default for Processing. Retain optional per-module overrides, such as `api.postgres`, `embedding.postgres`, `coordinator.postgres`, `outbox.postgres`, `ingestion.postgres`, and `booru.postgres`; extend `metadata.postgres` and other role overrides when introduced. Allow each module's block to be omitted or empty; resolve it from the common baseline and the module's own documented defaults. Do not require inheritance flags, mutually exclusive database modes, or repetitive full connection blocks.
- Each application process constructs and owns its own connection pool (or the appropriate native connection manager). Do not share a pool across OS processes. Allow per-role pool limits and connection options; consider the total connection budget across all roles and future replicas. Keep password, TLS, and secret-source handling compatible with existing safe precedence and per-role validation.
- The default deployment uses one PostgreSQL server endpoint. Processing API, Embedding, Coordinator, Outbox, Ingestion, Metadata, other Processing roles, and Processing migrations must use the same logical writable Processing database and compatible schema because they share transactional job, result, and outbox invariants. Different network endpoints are acceptable only when they refer to the same logical writable database, or when a separately reviewed consistency architecture explicitly supports partitioning. A per-module override does not by itself make independent Processing databases safe.
- Booru may use the shared PostgreSQL server or a separate server endpoint via `booru.postgres`, but must use its own database and dedicated credentials. B2 uses `moebooru` with schema `public`; same-physical-database sharing is not supported. Keep bootstrap/admin, migration/owner and runtime credentials separate. The Processing legacy-superuser exception is explicit and not the new-install default. Verify actual privilege isolation, topology and migrations in acceptance.
- Moebooru owns its native database connection management. The deployment layer translates the Booru database configuration to the settings supported by the pinned Moebooru version. Processing normally communicates with Booru through its API, not by opening a direct write pool into Booru's database.
- Database credentials and client TLS keys are not implicitly inherited across trust boundaries. Validate resolved configuration, reject ambiguous or invalid settings, and never fall back silently to an unrelated database or schema. Preserve existing environment variable, secret file, TLS, and CloudNativePG-style secret-directory compatibility. Do not silently change the target of existing P0 installations or move data because a default changed.

Illustrative target configuration (a design contract, not a claim that these new keys are already implemented):

```yaml
postgres:
  host: postgres
  port: 5432

api:
  postgres: {}

embedding:
  postgres: {}

coordinator:
  postgres: {}

outbox:
  postgres: {}

booru:
  postgres: {}
```

Optional overrides, for example:

```yaml
api:
  postgres:
    max_conns: 20

embedding:
  postgres:
    max_conns: 5

booru:
  postgres:
    host: db-booru.internal
    database: moebooru
    user: moebooru
    password_file: /run/secrets/moebooru_password
    sslmode: verify-full
```

## Infrastructure deployment independence and future Kubernetes

- Separate infrastructure provisioning from application connection configuration. PostgreSQL server images, service counts, published ports, persistent volumes, bootstrap administration credentials, and Compose profiles belong to the deployment layer (`deploy/`, Makefile, local `.env` or Compose overrides). Module connection configuration describes how a service connects, not how a database server is deployed.
- Keep Docker/Podman Compose as the present deployment mechanism. Build on the repository's existing optional bundled PostgreSQL/NATS profiles and external service settings. The B1 bootstrap interface uses `make bootstrap POSTGRES_INSTANCES=0|1|2` and `NATS_INSTANCES=0|1` (verify the current commands and acceptance evidence): 0 means externally managed PostgreSQL; 1 means a shared bundled PostgreSQL server; 2 means independently provisioned Processing and Booru PostgreSQL servers. Default local deployment: 1 PostgreSQL and 1 NATS server. Two instances are separate servers, not HA replicas or an arbitrary scaling mechanism. Mixed bundled/external dependencies should remain configurable through the deployment layer.
- Provision and migrate only explicitly configured, authorized resources. Use separate persistent volumes for separate database instances, bounded resource settings, distinct credentials, idempotent bootstrap, and readiness checks. Changing instance counts must never implicitly destroy volumes, migrate existing data, reinitialize a live database, or overwrite local secrets. External services must be reachable and correctly configured; do not start a bundled replacement when they are unavailable.
- Future Kubernetes adoption must require changes primarily to deployment configuration, service DNS/endpoints, secrets, and storage—not Processing business logic. Allow an external PostgreSQL service or operator (for example CloudNativePG) and Kubernetes-managed NATS. Preserve existing secret-directory support. Keep application code independent of Kubernetes APIs, Pod discovery, or operator-specific behavior. Kubernetes, HA, Helm, and automated failover are not current implementation tasks. Test actual operator, TLS, migration, storage, backup/restore, and failure behavior when that deployment is requested.

## Development order: integrated P0–P3 roadmap

The previous P2–P6 roadmap is superseded by two cohesive delivery phases, P2 and P3. Keep every confirmed product and safety requirement; simplify execution, not correctness. The last inspected remote dev was `486b7232` (B3 merge); inspect the actual HEAD and acceptance evidence before starting.

1. **P0 — Processing Runtime:** implemented foundational independent roles, durable PostgreSQL jobs/outbox, JetStream, mock embedding, API/SSE. Track outstanding verification honestly.
2. **P1 — Moebooru, Storage, Metadata, Security and Acceptance:** B1–B3 merged at the last inspected baseline; complete B4/B5 and verify/complete the mandatory upload security gateway (11). Include safe staging/ingestion, metadata revision separation, storage readback, ambiguous-upload reconciliation, fault tests, coordinated backup/restore and old-installation upgrade drill. AI-disabled storage must work. No production migration without explicit authorization. P1 is not complete until required storage and security gates pass.
3. **P2 — Usable Semantic Booru:** implement cohesive AI Provider/Processing, genuine visual/text embeddings and basic recognition/tagging, BYOP and remote capability contracts, versioned profiles, compatible exact semantic search, a usable traditional Booru-first frontend (library, detail, safe unified upload, search, jobs, system status), basic integrity and access guards, Prometheus/Grafana observability. Parallel work packages share contracts and test fixtures. Use AI-off/degraded operation, authorized external test fixtures only, and validated image/metadata inputs. Production private collections use the self-hosted direction in 12. No artificial dependency on advanced P3 features.
4. **P3 — Advanced Intelligence, Knowledge Graph and Final Acceptance:** complete region/enriched multimodal workflows, multi-image fictional character/work comparison, evidence fusion, entity resolution, safe opt-in tag writeback, advanced search, bounded PostgreSQL graph and graph/Atlas/review UI, complete Watchdog/deletion/tombstone/reconciliation, quality/performance and integrated final validation. Keep human edits, provenance, lifecycle fences and vector-space separation. Do not interpret scope consolidation as removing the detailed requirements of 03–06 and 09–12.

P2/P3 are the only remaining major phases after P1. More advanced features may be implemented earlier if their dependencies and safety gates are ready; no forced serial subphase or independent delivery branch is required. UI design is flat, minimal, human-centered and low-color, with gallery images as the focus; avoid gradients, excessive rounded cards and decorative dashboards. React/TypeScript/Vite are the working direction, not a license to introduce unnecessary UI dependencies.

Do not expand infrastructure indefinitely. S3, Kubernetes, Helm, HA, public Caddy deployment and a dedicated graph database remain out of scope unless explicitly requested.

## Git and implementation workflow

- **One official delivery branch per phase by default.** Keep reviewed release baselines on `main` (currently alpha, not production-stable) and `dev` as integration. Start from an inspected current `dev`; e.g. `feat/p2-semantic-booru`, `feat/p3-intelligence-graph`. Existing B4/B5 work may be integrated into one local candidate without rewriting or discarding its history. If the user explicitly authorizes P2 and P3 as one combined delivery, a single `feat/semantic-booru` branch is also acceptable; use P2/P3 as internal scope/acceptance groups without an intermediate merge or approval. Do not require one branch per module, subphase, test or agent. Use extra short-lived local refs/branches only where isolation or meaningful risk justifies them.
- **One comprehensive prompt and one final approval per phase.** Once explicitly authorized to implement the phase, the Lead may plan, implement, integrate, fix review findings and proceed through all scoped work without asking whether to start each next module. A true requirement conflict, external-data authorization, destructive operation, or unmet safety dependency still requires an explicit decision or a blocked state; continue unaffected work. No intermediate dev merge is necessary.
- **Parallel agents, isolated work.** Agree on the minimum shared contracts and dependency boundaries first. Lead owns shared schema/config/API contracts, migration ordering and final integration. Give each agent a cohesive feature group with clear file ownership. Use separate worktrees with detached HEAD or temporary local refs as needed; do not concurrently check out/write the same branch/worktree or uncoordinated shared files. Integrate small focused commits into the single phase branch. Module isolation, not Git branch count, defines parallelism.
- **Build cohesive functionality, then test the integrated system.** Write meaningful tests with the code. Do inexpensive focused checks and prerequisite contract/build/migration/security probes when they unblock work or prevent costly integration defects. Do not run full race/integration/E2E/acceptance suites after every small commit or wait for user review after each agent. Run consolidated regression, independent review, real-service acceptance and applicable fault/restore/security tests on the integrated candidate; after fixes, rerun affected tests and required final-HEAD gates. Never skip required acceptance, misrepresent old test evidence as covering changed code, or enable unsafe behavior pending tests.
- Before coding, inspect repository, instructions, configuration, dependencies and tests; identify affected components, risks and the phase exit criteria. Begin implementation only when explicitly requested. Prefer existing mechanisms and simple cohesive changes over speculative frameworks. Preserve modularity, validated configuration, immutable job semantics, ownership boundaries and backward compatibility.
- Do not push, merge into `dev` or `main`, change production infrastructure, install global tools, bypass permissions or perform destructive operations without explicit authorization. Use isolated disposable test projects; do not touch unrelated resources or real collection data. Do not silently base work on `main`, discard local changes, rewrite shared history or force-push.
- Deliver one consolidated review packet per phase: exact branch/base/final SHA, changed modules and migrations, architecture decisions, tests actually run, results, review findings/fixes, unresolved blockers and unverified environments, and merge/upgrade plan. Stop for approval before merge/push unless the user explicitly authorizes them. Do not start the next major phase automatically unless it was included in the explicitly authorized combined delivery.
- Maintain 00–12 decision records and repository documentation. 07 defines detailed phase scope, 08 is the agent-facing rule, and 11 is a mandatory safety gate. Use English for filenames, code identifiers, commits and agent prompts; Traditional Chinese (Taiwan) for user explanations unless requested otherwise.
