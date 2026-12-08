# Decision record

## Source precedence

Latest explicit user decisions, mandatory project safety/ownership rules, then the frontend-first plan and historical Knowledge. Repository source and tested API contracts determine what is actually implemented; historical verification is not current release evidence.

## Current decisions

- Maintain independent `booeluo-frontend`, React/TypeScript/Vite and pinned Yarn. Default Offline Mode, explicit local Live Mode; never fabricate successful data or service health.
- Prefer launcher YAML with a restricted, validated config subset. Preserve legacy public JSON compatibility and existing `.env`/local settings. Only validated public JSON reaches the browser; the optional backend block is launcher-only.
- Keep one fixed loopback gateway and existing bearer-token model. No interactive login or production exposure in this MVP. Narrow read-only diagnostics may use the optional admin token. Missing monitoring permission is not an offline backend.
- Use one shared health snapshot; service details are expandable, statuses human-readable, and missing telemetry explicit. AI disabled is a normal configuration; readiness is not proof of inference success.
- Use contained Gallery previews and image-first upload rows. Separate transfer, acceptance, security, storage and AI tracks; actual job steps supply finer-grained progress. No fake percentages. Verified backend previews only.
- Add narrow text search and read-only analysis integration without broadening the reserved extension APIs. Explicit text transfer approval is required; do not automatically execute model requests.
- Keep Moebooru and Go responsibilities, the security gateway, no-private-egress rules, durable jobs and receipt reconciliation. No backend rewrite, new runtime dependency, or workflow orchestration system.

## Deferred

Interactive login, account registration/identity, dynamic RBAC, personal favorites, graph/Atlas, image/region/hybrid/rerank UI, human correction/reprocessing, UI provider config and container control, public deployment, and full real-backend safety/production acceptance. Do not classify planned capabilities as bugs solely because they are not implemented.

## Evidence

Historical offline baseline remains in `docs/verification.md` and `docs/verification/`. The overlay is an unmerged stabilization proposal; see `docs/live-stabilization.md` for its tested and untested scope. Historical source manifests are not release evidence for this overlay. Parent project Knowledge is not overwritten.
