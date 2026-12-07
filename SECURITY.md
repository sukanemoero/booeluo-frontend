# Security boundary

This is a local offline frontend source project, not a backend security gateway or production-ready deployment.

No user file bytes are read, previewed, transmitted or persisted by the shipped queue. Extension/size rejection is only a client UX check. Malware scanning, bounded decoding, durable staging, authorization, immutable content binding, actual image storage and safe derivatives remain required backend work. There is no bypass or force-pass control.

The only shipped browser request is a bounded same-origin runtime-config read, plus ordinary application/static assets. No third-party scripts/fonts/images, analytics, provider traffic, DB/NATS connection or service worker are present. No credential is expected in .env or JSON. Theme storage is cosmetic only.

Public JSON, dev source and static assets are public to a browser with access. An offline badge, disabled route or loopback bind does not constitute authentication. Do not expose this app publicly as a production service. Do not reuse backend secret-file principals in the browser.

Keep dependencies, Node and container images updated under review. The committed lockfile's Yarn 4.19.0 immutable install, the full typecheck and production build with pinned React19, TypeScript and Vite, and the sentinel privacy build have been verified. Container deployment, URL-based E2E and the release gate have not been verified. Review docs/verification.md before release. No guarantee of freedom from vulnerabilities is made.

There is no public disclosure endpoint yet. Report issues to the repository owner once a GitHub repository and contact policy have been established; do not place private image contents or secrets in public issues.
