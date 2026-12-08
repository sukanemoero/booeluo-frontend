# Live stabilization patch

## Baseline and applying

Frontend: `sukanemoero/booeluo-frontend`, `dev`, `2bdd262baf1aa9585d40985a8079b0db996147992b9433e59bbe55583b94f37c`. Backend contracts reviewed: `sukanemoero/booeluo`, `dev`, `1e3284a5e5b2725b607b69b81343f753fefac82978a7ee8d55f99f796c21e86e`. This archive contains complete replacement files at repository-relative paths, not a complete checkout. Back up local changes and extract from the **frontend repository root**. No file deletion, backend change, credentials, local config, build artifact or dependency lockfile change is required.

If your checkout differs, inspect the overlay changes before overwriting. The old `conf/frontend.json` stays supported; migrate explicitly by copying `conf/frontend.yaml` to `conf/frontend.local.yaml`, selecting `live`, adding the private backend block, and selecting that file as documented in README. Never replace your current `.env` or local configuration with the baseline.

## Visual pipeline

Each live queue item has a thumbnail slot and a compact two-row progress visualization. First row: transfer, receipt/acceptance, security, permanent storage, AI. Second row: actual backend job steps, using their reported names and states (when present). No inline stage labels; hover/focus reveals a tooltip; an expandable legend is available. Blue animated marks mean active, green means completed, amber means attention/retry, red means failure, hatched gray means disabled/canceled, dashed outlines mean unknown. Only transfer uses a measured byte percentage. No elapsed-time guess, synthetic scanner progress, or 100% completion based only on transfer. Reduced-motion preference is respected.

The preview is not a browser decoding of the selected file. A placeholder remains until the job reports a passed security verdict and verified permanent storage. Then the authorized asset preview route may be used, with a stored-post preview fallback when the backend provides its post identity. This allows a stored image to appear while downstream AI steps continue, where the backend reports those states. The backend may deny media at any time; failed preview loads retain a placeholder. No safe staging-preview route exists in the reviewed backend contract.

## Validation performed in this environment

- 28 focused Node tests completed successfully on Node 22.16.0 in a local reconstructed harness containing overlay files and the relevant unchanged baseline contracts/validators. The harness is not a full repository checkout. Tests include YAML handling, gateway allowlisting, health, transfer versus acceptance, preview gating, accepted job polling, text search approval and revision-bound evidence.
- Strict TypeScript check of the focused non-UI harness and launcher scripts completed using the available TypeScript 5.8.3, not the pinned 5.9.3. TypeScript/TSX syntax transpilation and CSS parse checks also completed on the overlay.
- Not run: immutable pinned Yarn install, full repository typecheck/build/boundary/privacy tests, React rendering, browser E2E, container runs, actual Backend, actual provider calls, real upload security acceptance. The environment cannot clone GitHub or access the dependency registry. No release-ready claim; `SOURCE-MANIFEST.sha256` and historical reports describe the original baseline, not this patch.

## Required local verification

```bash
corepack yarn install --immutable
corepack yarn check
corepack yarn test:build-privacy
```

Then run the existing offline browser acceptance against the offline preview. Separately select your local live configuration, restart, and use the existing authorized backend plus approved synthetic images to verify:

1. Gallery portrait/landscape/oversized thumbnails remain inside their cells in both list and grid mode; mobile, desktop and dark/light themes work.
2. With successful API and dependency reads, the offline banner disappears. Stop/restart the test API and confirm recovery; missing admin token is not reported as a stopped service.
3. Click the System cards and confirm actual configured loopback API address, AI capabilities/plans, scanner check, worker/queue status. Disable AI and confirm storage-only upload remains selectable. A readiness report is not a model inference test.
4. Use synthetic PNG/JPEG images; watch transfer and acceptance separately, then actual step updates. Confirm the verified image appears after storage even if AI remains active. A failed scan or rejected image never displays an unverified preview. Cancel/retry and receipt reconciliation follow existing safety rules.
5. Verify text search requires a fresh explicit approval for each query, compatible registered query profile, no automatic model invocation, and raw-distance results. Verify analysis only reads authorized evidence for the correct revision.
6. Verify no private YAML/token paths in `/runtime-config.json`, logs, or built assets. Run real backend/security and provider acceptance separately; stop if a regression is found.

Interactive login, account system, UI editing of provider configuration, arbitrary connection tests, graph/Atlas and advanced semantic UI remain out of scope. Provider/DB/scanner internal endpoints that the backend does not expose remain unknown.
