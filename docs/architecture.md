# Architecture

## Ownership

`app/config.ts` assembles feature-owned validators; `app/composition.ts` creates one application scope. Each feature owns its contracts, offline adapter and domain behavior. UI receives narrow explicit dependencies through props; navigation uses a small context containing only NavigationPort. This context is not a business-data container.

```text
main -> validated public config -> static scope -> App / Shell / routes
                                             -> Library port -> offline error
                                             -> Upload queue + abstract UploadAPI
                                             -> Search port -> offline error
                                             -> Analysis port -> offline error
                                             -> Jobs / events ports -> offline status
                                             -> StatusController -> SystemAPI -> offline error
```

Core provides shared identities/errors/configuration primitives and navigation contracts. It imports no features. Shared UI has no backend knowledge. Infrastructure contains the fixed config fetch, browser history adapter and versioned theme storage. The boundary script checks source imports, cycles, forbidden transports, unsafe preview APIs and unauthorized persistence.

Public `index.ts` files export contracts/configuration/composition tools. Public `ui.ts` files export feature views; the app lazily imports most feature pages. No feature imports `app`.

## State ownership

- Backend-style queries: `useRequest` in the mounted feature, with an abort signal, stale-result guard and explicit loading/error/success union. This release has no server cache or fake authoritative data.
- Upload selection: one app-scoped UploadQueue containing bounded primitive metadata only. Its immutable snapshots are read via React `useSyncExternalStore`.
- Status: one app-scoped StatusController, with last-request-wins generation, bounded timeout, cancellation and listener cleanup.
- Navigation: injected NavigationPort; browser implementation uses history and popstate. Module flags gate both navigation and direct routes.
- Draft forms: local component state. Theme: versioned cosmetic storage, with graceful denial/unavailability handling.
- Durable business state, authenticated identity and media: future backend; not emulated locally.

No event loop, worker, fake HTTP server, timer-driven processing simulation or second workflow engine is introduced.

## Offline semantics

A missing adapter is a typed `offline` failure, not a successful empty collection. Counts therefore display unknown (`—`) rather than zero. The system screen has a functioning frontend but no observed backend dependencies. `navigator.onLine` is deliberately not used as service health.

An upload start is a local action: eligible queue items become `blocked` with reason `offline`, acceptance remains `not_accepted`, security remains `not_checked`, and ingestion remains `not_started`. Byte progress, receipts, scanning results, duplicates, stored posts and AI results are not synthesized.

`maxConcurrent` is a reserved bound for a future real transport implementation, not an already implemented transfer scheduler. There are zero transfer requests in this delivery. Batch and total metadata queue limits are actually enforced now.

## Lifecycle

The entrypoint creates the scope once, outside rendering. StrictMode may replay effects; duplicate checks cancel prior work. Status cancellation settles even if an adapter ignores its signal. Every pending check clears its timeout and abort listener. Unmounted reads cannot update later component state. HMR disposal closes the scope and root.

Route changes retain the scope and local metadata queue. Full reload starts a new scope and discards the queue. Browser close is not background upload or server-side recovery.

## Why the dependency set is small

React Router, TanStack Query, Zustand, Zod, Tailwind and shadcn were candidates, not mandatory project dependencies. This offline slice does not use them. A bounded route parser, injected native-history port, cancellable read hook, immutable scoped stores, small validators and CSS implement the actually used behavior. React and ReactDOM remain genuine upstream dependencies; no replacement React runtime is shipped.

If live integration makes caching, nested route loading, optimistic updates or richer schemas necessary, add the appropriate library with evidence and tests. Do not expand homegrown infrastructure into an unbounded framework.

## Extension boundary

A real adapter will need wire validation, authorization/media design, capability handling, credential-free browser transport, consistent errors, versioned API artifacts, query cache policy and genuine integration tests. Port abstraction reduces coupling; it does not promise zero UI or contract changes. See backend-integration.md.
