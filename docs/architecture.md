# Architecture

## Ownership and dependency boundaries

In the four-service mesh architecture, Security owns OIDC authentication and
token issuance, Core owns canonical library/registry authority, Backend owns
processing, durable jobs, evidence, vector search, graph/atlas, review, and
writeback, and Main `booeluo` owns public Caddy HTTPS ingress and mesh
orchestration. Frontend composes these capabilities through its multi-service
Node.js BFF; it is neither an identity authority nor a second processing engine.

`src/app/config.ts` assembles feature validators; `src/app/composition.ts`
creates one app scope and injects offline/live ports, `AuthController`, and
`CoreRegistryAPI`. Core (`src/core/`) owns shared identities, errors, motion,
and contracts and imports no features. Infrastructure owns approved
HTTP/XHR/event transports (with optional `same-origin` session credentials and
CSRF header attachment when BFF auth is active) and navigation/preferences.
Feature `index.ts` and `ui.ts` files are public boundaries. Shared UI does not
directly access business adapters. Cross-feature imports must preserve these
boundaries.

```mermaid
flowchart TD
    I[Main booeluo Public Caddy Ingress] --> BFF[Frontend SPA + Multi-Service BFF]
    BFF --> S[Security: OIDC PKCE / JWKS / Revocation]
    BFF --> C[Core: /core/v1 with aud=core-api + mTLS]
    BFF --> B[Backend: /v1/* with distinct Backend audience]
    BFF --> R[Independent Readiness /v1/frontend/readiness]
```

In Offline Mode no live transport is instantiated for backend or peer
operations. In multi-service BFF mode, `/auth/*` manages OIDC sessions with
server-side token vaults segregated by audience (`core` vs `backend`),
`/core/v1/*` routes allowlisted Core OpenAPI 1.1.0 reads directly to Core, and
`/v1/*` routes Backend-owned operations to Backend with strict audience
isolation. Standalone local Live Mode (encrypted SQLite/`age` vault) remains
available for local evaluation without OIDC. No direct browser connection to
peer infrastructure, arbitrary forwarding, or deployment-management layer is
added.

## Feature boundaries

| Feature | Responsibility in the current candidate |
|---|---|
| Library | Native search, sorting, posts, tags, pool pagination, authorized media, metadata delta and receipt history |
| Upload | Immutable plan/consent/writeback intent, bounded raw transfer, receipt reconciliation and security-gated preview |
| Jobs | Authoritative snapshots, SSE invalidation/replay, step diagnostics, failure history and explicit retry/cancel |
| Search | Registered query spaces/profiles, single/multi/adaptive/local/stored-image/hybrid search, candidate sets and explicit text rerank |
| Analysis | Revision-bound asset/evidence reads, subject/region/comparison views, approval and explicit refresh |
| System | Shared health controller, capability catalog and separate on-demand operations adapter for AI, usage, budget, storage, workers and writeback |

Existing reserved extension interfaces are not automatically implemented ports.
The live search and analysis adapters supply their own reviewed boundaries.
`OperationsAPI` is injected through app scope; its tabs load details only when
selected. The shared health controller remains independent of these requests.
Neither an unavailable optional admin read nor an unavailable provider should
turn a confirmed API connection into an invented global outage.

## State and lifecycle

One app-scoped `StatusController` owns health snapshots, bounded reads and
last-request-wins. Live refresh is periodic, with a check on focus, visibility restoration and
reconnection. The shell, System and Upload share it. The app pauses automatic
checks while its tab is hidden or the browser reports no connectivity, and
cancels any in-flight check without adding an artificial sample. Browser
connectivity never establishes backend health. Offline Mode does not probe the
backend.

`LiveUploadQueue` owns transient file references and bounded transfer concurrency.
After durable acceptance, it follows actual job snapshots with bounded concurrent
reads and stale-cursor guards. Job detail uses a snapshot-first SSE monitor;
new events invalidate the view and resume by cursor instead of synthesizing
state. Capacity waits, failed attempts, partial outcomes and dynamic fan-out
remain distinct. Clearing UI state is not durable cancellation. Reload discards
local file references; accepted work is recovered from receipts and Jobs.

Library, search catalogs and analysis use cancellable reads. Search and
mutations are explicit actions, not effects of navigation. Aborting a browser
request is not proof that backend work stopped. Metadata, transfer approval,
refresh and writeback operations re-read relevant state as appropriate. Reconcile
ambiguous outcomes instead of automatically replaying mutations. Analysis
separates observations, snapshots, regions, comparisons and writeback provenance;
coordinates and scores are evidence, not verified identity or probability.
The analysis feature owns the local region-crop geometry and preview lifecycle.
It shares a decoded authorized original within the mounted gallery and renders
bounded canvases for visible cards, releasing their backing stores when hidden
or unmounted. It does not export blobs, add a transport, persist previews,
generate backend artifacts or initiate processing. Exact coordinate-space and
current-revision checks keep local display distinct from durable AI evidence.

Navigation is injected; theme is the only persisted browser preference. React
effects clean up subscriptions/timers. No new UI/state/animation dependency,
workflow engine or second job runner is introduced by API completion.

## Information presentation

Shared UI in `src/shared/ui/Information.tsx` provides flat disclosure rows,
grouped expand/collapse controls, nested semantic lists, property lists and
summary strips. Keep the main task, observed status, safety, cost uncertainty
and blocking reasons visible; expose already-authorized technical diagnostics
on demand. An explicit disclosure choice survives changes to live defaults
while the item remains mounted. Shared disclosures and wrapping tab indicators
animate by default, with a component opt-out. Disclosure is not an API or
authorization gate.

Information density is app-scoped and in memory only: Comfortable is the
default, Compact reduces spacing, Technical opens opted-in diagnostic rows
unless the person has explicitly changed them. Reload restores Comfortable;
theme remains the only persisted preference. The existing responsive shell and
language remain unchanged. `src/information.css` constrains intrinsic widths and
keeps long technical strings and form controls within the content area.

This foundation is used in job step diagnostics, service health, worker roles,
operational properties and provider usage summaries. It does not change API
calls, score semantics, search approval, job actions or gateway privileges.
The parity and later UX integration candidates extend this foundation to
search, library/analysis, Graph/Atlas, review and operations workflows. Source
changes alone do not establish deployed capability.

## Processing and System workspaces

Upload combines the local queue and optionally expanded receipt history.
Matching receipts are shown only once; local controls never delete stored
images. The queue and its batch confirmation remain separate from backend
acceptance, security, storage and model outcomes.

Jobs groups only the current backend page by exact Asset ID and content
revision. It enriches groups with bounded, cancellable reads, preserves the
backend cursor, and uses the authorized image viewer only when current
identity, storage and security observations permit it. Review keeps candidate
comparison separate from entity merge/split. An ambiguous decision blocks
further decisions until an explicit read confirms the exact item's terminal
state.

System opens on Ping Monitor. The shared controller keeps up to 40 completed
health observations in memory, including failed observations. Per-route
latency measures the browser's JSON read through the local gateway; missing or
failed reads have no latency value. The graph does not represent ICMP, model
execution time or uptime. Workers, Queue / Messaging, AI, Storage, Resources
and Diagnostics are separate from AI Configuration, Lifecycle and Writeback.
Resource capacity is limited to reported staging and artifact storage data.

## Scope and limitations

Default Offline Mode and explicit local Live Mode remain supported. The local
bearer gateway is not an interactive login, multi-user RBAC or public hosting
solution. Personal favorites, full account integration, Atlas clustering, complete
per-asset representation inventory, arbitrary selective Vision reprocessing,
raw-image query upload and UI container control remain deferred. See
[Decisions](decisions.md) for scope and [Verification](verification.md) for
acceptance; do not infer readiness from this architecture description.


## Managed AI feature boundary

The System feature owns the managed AI control-plane port, resource editors,
revision and dependency inspection, configuration and test flows. App
composition injects the live adapter only in Live Mode. The core managed-ai
contract contains typed definitions and credential-free field projection, no
feature imports, transport or resolver. The local gateway owns explicit route
admission and bounded projection before browser exposure. Credential inputs
are uncontrolled, cleared on submission, and never part of the application
configuration or persisted state. Upload batches and search/job provenance
remain with their existing features; publication does not rewrite their state.

The app-scoped CapabilityCatalog registers the management workspace and the write capability. The latter uses actual local gateway diagnostics as evidence; each resource/control additionally requires its own successful backend read, exact revision and confirmation. Worker health alone never grants admin mutation availability.


## Shared frontend motion

`src/core/motion.ts` is the code-level source for global and per-effect
switches, semantic delays, durations, easing, bounded-list limits and policy.
All 22 effect switches and the global switch default to true.
`src/shared/ui/motion.ts` installs CSS custom properties on the document before
the application mounts; `src/motion.css` supplies shared visual rules. Change
the flags and timing in code and rebuild as described in
[Configuration](configuration.md#frontend-motion). There is no new preference
persistence or Settings control. OS reduced motion takes precedence, including
for in-flight visual guards and Web Animations API work.

Guarded motion is local to a disclosure, upload row, image-focus toggle or floating information-pane toggle. The first action
commits immediately; duplicate local gestures are ignored until the bounded
motion window ends. Disabling the effect releases its visual guard. Visual-only
motion (tabs, routes, native modal entry, authorized preview reveal, list reflow,
inspector, progress and controls) does not impose an animation cooldown on
selection or writes. The viewer has a separate close lifecycle: it disables
its closing controls, fades out, releases the native modal, then completes the
requested close or detail navigation. The close wait is skipped with viewer
motion disabled or reduced. Only current authorized content may be animated;
list removal, permission loss,
concealment, destructive confirmation dismissal and ordinary modal close may
snap immediately rather than retaining stale content or a top-layer input
lock. The queue list reflow uses surviving rows only; it skips moving
disclosures, lists above 48 rows and displacements above 320px. These bounds
are code-level defaults. The `list` and `uploadRow` effects are independent.
Ordinary route entry uses `page`; retained viewer route entry uses `viewer`.
Direct manipulation and keyboard focus stay immediate.

Viewer read coalescing and region-crop decode dwell are independent of visual
configuration, as are the capability catalog, API request scheduling, receipt
reconciliation, write locks, retries, and server-side safety rules. No additional
animation dependency is introduced.

### Stable media, focus and live snapshots

Small preview containers own their size or aspect ratio independently of the
image element. The shared `src/thumbnail.css` rules keep gallery, upload,
related, review, Job and Processing previews inside the existing layout,
including when a link or placeholder replaces the media. An image load must
not resize its surrounding row. Only authorized media is mounted. Thumbnail
sources try advertised preview then sample (where available), with a single
bounded retry after exhaustion and recovery on a fresh authorization read.
Originals are never fetched by thumbnail or adjacent preload collections.

The active detail route handles Left/Right without requiring initial tab
focus. Form controls and other arrow-key widgets retain their own behavior;
an open modal owns its keyboard interaction. Keyboard focus uses the
theme-aware internal markers and selection styles in `src/focus.css`, rather
than a second bright outer ring. Focus stays immediately discernible from
selection; forced-colors mode retains the system focus outline.

Thumbnail cards use a dedicated frame overlay in `src/thumbnail.css`.
Hover brightens the frame, pressing slightly scales it without changing
layout, and keyboard focus draws a theme-colored inner ring and highlights
the identifier. Metadata does not gain a filled focus background. A real
selected/pressed state, where supplied by a selection widget, has its own
persistent marker; opening a viewer does not select a card.

The shared thumbnail keyboard handler uses explicit collection/target
markers, native focus and current layout geometry. On a neutral Gallery,
Favorites, Pool or Search result page, an arrow enters the first item.
Left/Right follow loaded collection order; Up/Down choose the nearest column
in the adjacent rendered row. Nested related strips and the image-source
picker accept arrows only while a thumbnail has focus. Other controls keep
their native keyboard behavior. Enter activates the original link or button
(the picker still selects a search origin). For viewer-enabled cards, Enter
opens the floating preview; a fresh Enter from its neutral focus opens the
current confirmed detail route. Pending reads and repeated Enter do not
queue detail navigation. Explicitly focused modal controls retain native Enter activation. The source focus and existing history-return behavior are
preserved; moving focus itself never starts a media read or mutation.

The detail viewport prefers the currently advertised, authorized original
at every zoom. A decoded sample (or preview when sample is absent or fails) provides
a fallback until the original decodes or when that source is unavailable.
Fit, 1:1, tabs and focus mode change view geometry, not quality. A distinct
analysis-only source remains scoped to its active overlay and must still
match verified dimensions; obsolete sources are discarded. The selected floating viewer also requests an advertised original alongside
one lightweight fallback, promotes only a decoded source, and retains its
image-space anchor during a quality upgrade. Original-only assets are valid.
Neighbor preloads remain preview-only. Optional AI snapshot reads have a
three-second deadline for viewer metadata; missing rating remains unknown
and still obeys the active concealment policy.
The floating viewer keeps only one
still-visible previous image and one hidden candidate while a new selection
is checked and decoded. The previous selection is identified as such and
cannot be acted on. Once decoding and bounded information preparation finish,
the still-authorized
previous image fades out over the fully opaque replacement using the existing
viewer timing (20ms delay, 180ms duration). Only one outgoing image is retained
for the bounded fade; another selection, closing, disabled/reduced motion or
visibility invalidation cancels it immediately. The toolbar and image area
never fade to empty between selections. Failed reads, concealment, deletion
and identity/authorization changes invalidate the appropriate pixels promptly.
The Processing status icon precedes the collection label in the toolbar; its
reserved space prevents the source text from shifting during reads.

Job lists and Processing status use same-loader refresh snapshots via
`useRefreshingRequest`. A normal refresh shows the last successful result
as such while checking and gates stage mutations. Changing query/identity or
receiving an error clears the affected data. Same-revision thumbnails can
remain during revalidation only while the source job and visibility checks
still permit them. Processing mutation admission does not itself grant or
deny media: the independently authorized, active, stored current asset
revision and advertised paths are checked. Failed authorization and revision
changes clear pixels; a failed thumbnail transfer can use the bounded retry. Live status updates do not replay page-entry motion.

### Image workstation and coordinated presentation

Post and Asset detail routes use the actual remaining shell height on wide
desktop windows, a compact back/refresh row, and a resizable image/inspector
split (60:40 initially, subject to minimum pane widths). The image ID and
available identity label are in the inspector header; the existing read
projection does not invent an image filename. The header and tab strip stay
fixed while the inspector body scrolls independently. Narrow containers
stack the panes; short viewports keep the normal page scroll.

The icon-only image-focus control is anchored to the preview's upper left.
Hovering the preview reveals it at half opacity, hovering or keyboard
focusing the control reveals it fully. Touch and forced-colors users retain
a visible entry point. Entering focus mode changes the pane layout immediately
and temporarily suppresses analysis overlays and zoom locks without changing
the selected tab, annotation selection or visibility policy. The inspector
remains mounted. Leaving restores its width, scroll position and analysis
mode. Ordinary pane toggles retain the zoom and the intended image-space
center; returning to an active analysis overlay requires Fit.

Space toggles image focus in the detail workspace and the information pane
in the floating viewer. It is scoped to neutral view focus and presentation
controls, leaving unrelated forms and management controls alone. Both
viewers use one guarded grid-track/opacity transition (20ms delay, 280ms
layout, 180ms fade and 320ms local guard). No preliminary Fit animation
or compound delay is scheduled. The guard rejects repeated toggles,
conflicting zoom/drag and detail tab/splitter changes; in the floating
viewer it also rejects previous/next input including touch swipes.
Confirmed-detail Enter and explicit close are not gated. Detail entry
saves the current pane state and cancels unfinished layout motion.
A pending selection read is not delayed by the guard; if it settles during
pane motion, the decoded image replaces the old one without an overlapping
crossfade. A page load already in flight is not interrupted by a competing
pane toggle. Turning off workspace or viewer motion, or enabling reduced
motion, settles the pane without a visual guard.

Both viewers share left-anchored, compact zoom controls. The floating
viewer uses minus/percentage-Fit/plus (100–400%); the detail workspace adds
a native integer-percentage slider (100–1000%) with exact endpoints and a
fixed-width readout. The percentage button restores Fit. Wheel zoom and
double-click expansion use the pointer position; pan is bounded by the
fitted image rather than its letterbox. Wheel input and dragging are direct
manipulation, not guarded animations.

In the floating viewer, an explicit standalone return to Fit animates only
the image transform (existing mediaViewport delay 20ms and transform
duration 220ms). Its target state commits immediately, and a new zoom/drag
interrupts from the rendered transform. This visual-only animation remains
unguarded; a pane toggle does not create a new Fit request or wait for one.
It respects the applicable motion flags and reduced motion. Image changes,
invalidation and close cancel obsolete animation.

The shared media geometry keeps a normalized image-space center and
relative Fit multiplier, projecting them into the current fitted rectangle.
Layout changes, splitter moves and ordinary detail tabs retain that view.
At an image edge, rendering clamps to actual pixels without overwriting
the intended center. Explicit 1:1 sizing retains its actual-pixel scale
across ordinary layout and tab changes; the Fit-relative ratio may differ.
Entering Subjects or Related with the inspector visible restores Fit for
verified annotation alignment; leaving full-image mode on either tab also
restores that lock. A different image, revision, authorization scope or
route starts a fresh Fit view. The floating viewer never resets the previous
image to Fit before selection: its still-authorized outgoing stage keeps its
own transform through the decoded swap; the new stage starts at Fit, even
when revisiting an image. Zoom and pan are not persisted or stored in
viewer history. Original-file access remains separate, and analysis may
still use its authorized overlay source.

The floating dialog and neutral keyboard toolbar keep their normal border
and shadow but do not acquire an outer focus outline. Interactive child
controls retain their own theme-aware and high-contrast focus indicators.

The shared coordinated-reveal controller batches registered read readiness
for the current presentation. Detail entry and tab content use a stable
shell and an 80ms settle window, capped at 300ms after primary data arrives.
The floating viewer prepares a hidden, inert candidate inspector alongside
its candidate image, including the existing Processing and management
capability reads. After actual image decoding, it waits at most another
300ms for these reads, then swaps the decoded image and inspector together.
Later data uses truthful pending/unavailable states and local section height
motion. Another selection discards obsolete candidates; the reveal timer
does not schedule backend work or defer authorization invalidation. Reduced
motion or the reveal off switch skips visual batching, not primary decoding.

`StableResize` animates bounded natural section-height changes without
cloning old content. Width changes and focused content snap to their real
layout. Native auto-scrollbars reserve the gutter and fade only a registered
visibility percentage, keeping the theme's muted thumb hue unchanged.
Chromium/WebKit scrollbar parts have explicit normal, hover and pressed
colors rather than native interaction tints. The standard scrollbar color
path remains available to other engines; forced-colors mode retains the
system palette. Wheel, keyboard and native thumb dragging remain browser-owned.
Platform scrollbar behavior can differ.
Same-identity detail refreshes retain the last confirmed display while
gating inspector actions; errors and identity invalidation clear it.
All layout/focus/scroll state is local memory, not persisted.


## Managed connection runtime generation (candidate)

The connection feature's narrow local API owns encrypted profile management.
The launcher owns key selection, vault storage and deployment network policy; the managed Connection Manager owns the selected upstream
gateway. A managed apply is a revision-checked synchronous transition: check
admitted writes and uncertain results, prepare the replacement gateway,
atomically save the selected profile, publish a new runtime configuration
and close old read streams. The already-unlocked vault remains in memory;
the private identity is not reloaded just to change profiles. The runtime
configuration getter exposes the current non-secret generation identifier.
Each browser bootstrap binds its API/XHR/SSE/media URLs to that generation
and never mutates the binding. Only the initiating document reloads, after
its upload and deletion guards allow it. Other tabs fail closed until
explicitly reloaded; this is not cross-tab draft persistence, job cancellation
or multiple concurrent backends. Offline and legacy Live Mode are unchanged.
No process-management or container-control interface is introduced.

## Compose-first service boundary (candidate)

Caddy serves only built Web assets and the fixed application routes. It
proxies the public runtime configuration and allowlisted API namespace
through an owner-private Unix socket. Only Gateway attaches to the optional
dedicated Backend API network when configured, or uses explicit native Linux host networking; no TCP Gateway port is published or listened
on. The trusted local deployment boundary includes the Caddy process and
container-engine operator. The application configuration is validated in
Gateway. The SQLite record adapter and age cipher have separate interfaces;
existing Connection Manager logic retains the revision and runtime-generation
fence. A distinct key volume is read-only in the runtime. Storage uses an
exclusive SQLite session and short CAS transactions with no PID lock. The
Backend stays authoritative. See Configuration for deployment, migration,
recovery, and unverified engine-specific limitations.

## Managed endpoint and connection workspace (candidate)

The transport package owns origin normalization, destination policy, pinned IPv4 lookup and verified HTTP/HTTPS for both gateway and probes. Existing encrypted records remain readable; optional private CA trust belongs to the profile. The deployment wrapper selects bridge, opt-in host/auto or offline independently of profile selection. Connection Settings puts active runtime and observed health before saved profiles and collapsed vault/recovery panels. Shared styled native dialogs provide explicit consent and focus management; shared motion remains presentation-only. Profile switches retain the existing revision and generation fence and reload, without container recreation.
