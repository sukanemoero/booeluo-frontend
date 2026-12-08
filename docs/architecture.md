# Architecture

## Ownership and dependency boundaries

`app/config.ts` assembles feature validators; `app/composition.ts` creates a single app scope, selects offline/live adapters and injects narrow ports into the UI. Core owns shared identities/errors/contracts and imports no features. Infrastructure owns approved same-origin HTTP/XHR/event transports and navigation/preferences. Feature `index.ts` and `ui.ts` files are public boundaries. Shared UI does not directly access business adapters.

```text
launcher YAML/JSON -> strict public configuration -> browser bootstrap
                        private backend block -> loopback gateway
App scope -> Library, System, Upload, Jobs, Search, Analysis feature ports
          -> StatusController -> SystemAPI (offline or live)
          -> UploadQueue (offline) / LiveUploadQueue -> UploadAPI + job read port
```

The private gateway configuration is never serialized to the browser. The gateway uses fixed route classification, explicit local-origin checks and server-side bearer credentials. No direct backend database/NATS/scanner/provider access, arbitrary forwarding or new deployment-management layer.

## State and lifecycle

One app-scoped StatusController owns health snapshots, timeout/abort and last-request-wins. Live refresh is periodic and also triggered on focus/reconnection; the shell, System and Upload consume the same state. Offline mode never probes the network. A browser online signal only triggers a probe and is not proof of health.

The live upload queue owns transient file references and bounded transfer concurrency. After durable acceptance, it follows actual job snapshots with bounded concurrent reads, cleanup and stale cursor guards. Progress tracks render reported dimensions and actual steps; no fake scan or AI timing. Job state is authoritative; full reload discards local files, and receipt/history views recover accepted server jobs. Upload cancellation and server job cancellation remain different operations.

Library, search catalog and analysis use cancellable read hooks. Text search is explicit and has no automatic model invocation or retry on navigation. Analysis exposes stored evidence with revision identity. Broader semantic extensions remain reserved rather than implicitly supported.

Navigation is injected; theme is the only persistent browser preference. React effects clean up subscriptions/timers. No new UI/state/animation dependency, workflow engine or second job runner is added.

## Scope

Default offline and explicit loopback live mode remain supported. Interactive login, accounts/RBAC, favorites, production hosting, graph/Atlas, advanced semantic operations and UI container control remain deferred. Live safety and integration acceptance are separate from historical offline evidence.
