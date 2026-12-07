# Decision record

## Source precedence

1. Latest explicit user instruction: maintain an independent repository; implement React/TypeScript UI and API abstraction only; start without backend; clearly show offline server status.
2. Existing mandatory project rules: fishbone modularity, ownership, no private egress, upload safety, reliable state and no unauthorized Git/deployment changes.
3. Frontend-first plan v0.2 and prior review, adapted to the offline requirement rather than mocked success.
4. Historical 00-12 Knowledge, with 07/08 integrated P0-P3 and 11 upload-security rules overriding older phase/supervisor statements.

## Implemented choices

- Independent frontend repository named `booeluo-frontend`.
- `dataSource.mode=offline`, no mock world or live adapter. Explicit offline implementations satisfy typed ports while refusing data operations.
- React + strict TypeScript + Vite source toolchain, pinned Yarn Modern, node_modules linker and a committed lockfile. Yarn4.19.0 immutable installation succeeds.
- Small framework-independent domain/configuration models; feature UI in React; native CSS and injected browser history. Additional router/cache/store/schema/component frameworks were candidates and are not installed without a current need.
- Local upload metadata queue only. No simulated transfer clock, scanner, storage, duplicate detector or AI interpretation of selected files.
- StatusController is independent of page navigation and frontend startup; application errors cannot silently mark services healthy.
- Runtime config is an explicit public document; launch settings are private-to-the-launcher but must contain no secrets. Module flags and defaults are not user preference/authorization state.
- A static Nginx runtime and local-only Compose templates; no backend topology changes. Host Nginx verified, container execution deferred.
- Configuration validation, boundaries for 60 source files, strict typechecking, 92 unit/contract tests, the Vite7.3.8 production build and the build-privacy check pass with the committed dependencies. URL-based Playwright E2E, `release:check` and container acceptance remain pending; the earlier React18 component run is supplemental compatibility evidence only.

## Scope retained but deferred

Actual API auth/media/SSE/upload, durable server recovery, malware scanning, official tag/pool/favorite mutations, real search/inference, interactive image viewing, graph/Atlas, advanced review/writeback, full cursor pagination and production deployment. Ports and safe unavailable UI preserve these integration boundaries; placeholders do not imply those capabilities are implemented.

## Knowledge synchronization

The historical documents are copied unchanged into reference/ so their original organization and claims remain inspectable. They are not active implementation instructions when contradicted above. New frontend ownership and delivery scope are summarized here rather than silently modifying the user's Project files or backend repository. Parent roadmap/safety acceptance is not rewritten by this frontend delivery.
