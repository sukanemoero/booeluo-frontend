# Frontend UX — System Monitor handoff

Base: `refactor/frontend-ux-foundation` at `c30d99e4ddddb2e885f570f8a34ca84ca0c5f6839028d88d8772dcfcc91797ec`.
Target: `refactor/frontend-ux-monitor`.

## Source changes

- Default Ping Monitor and selectable Workers, Queue/Messaging, AI, Storage, Resources and Diagnostics views.
- Reuses the app-scoped StatusController and its existing health schedule. No second monitor polling loop or ICMP requests. Measures browser/Gateway HTTP JSON read duration, not provider inference, server execution or round-trip ICMP time.
- Keeps at most 40 completed health observations in memory, including failed observations. Unknown/disabled/offline/error remain distinct; failed HTTP calls have no latency value. Individual successful HTTP responses do not imply service readiness.
- Uses existing read-only operations ports for role/lease, messaging, AI capability/budget/usage, storage and diagnostics. Resource capacity comes from actual staging quota and artifact filesystem fields. CPU, RAM/RSS, GPU/VRAM, disk I/O and network I/O are explicitly unavailable because the reviewed API does not expose those measurements.
- Management is separate from monitoring: AI Configuration, Lifecycle and Writeback keep original adapters and confirmation/authorization. No mutation in the Monitor views, no provider call, no new gateway/Backend route, direct broker/DB connection, dependencies, shared CSS or App edit.

## Validation handoff

Tests were **not executed** in this delivery, by request. Added `tests/unit/frontend-ux-monitor.test.ts` for bounded history, permission distinction, missing latency and offline behavior. It is not a successful test report.

On the integrated candidate:

```bash
corepack yarn install --immutable
corepack yarn check
corepack yarn test:build-privacy
```

Run isolated browser/fixture and live acceptance. Verify default tab, existing periodic schedule without duplicate probes, manual refresh, late generation/abort, bounded history, offline/forbidden/unknown/degraded/disabled/ready distinction, all-failure probes, response-vs-readiness separation, resource zero/null/over-capacity, queue hierarchy, worker truncation/leases, AI readiness versus inference, and no Monitor mutations. Verify all original management controls in the separate management workspace. Existing E2E selectors for the old System overview and tab labels may need updating; preserve behavioral assertions. Check mobile, dark/light, accessibility and no misleading placeholder data.

Merge common Foundation first, then the two feature packages under the authorized integration review. No merge or deployment was performed by this work package. Keep this handoff separate from Processing to minimize merge conflicts.
