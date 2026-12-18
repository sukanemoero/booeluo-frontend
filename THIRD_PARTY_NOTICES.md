# booeluo-frontend distribution notices

The [MIT license](LICENSE) covers this project's original work. Each dependency retains its own terms.

| Component | Source and terms | Files shipped with this project |
| --- | --- | --- |
| React, React DOM, Scheduler and other bundled browser modules | [React](https://github.com/react/react/tree/v19.2.8) uses MIT. The Vite report lists the versions and notices for the current bundle. | `dist/THIRD_PARTY_LICENSES.txt` |
| age and age-keygen 1.4.0 | [age](https://github.com/FiloSottile/age/blob/v1.4.0/LICENSE), BSD-3-Clause | [Gateway notice](licenses/age/LICENSE) |
| Caddy 2.11.9 | [Caddy](https://github.com/caddyserver/caddy/blob/v2.11.9/LICENSE), Apache-2.0 | [Web server license](licenses/caddy/LICENSE) |

## Where to find the files

Both images include `LICENSE` and this index in `/usr/share/licenses/booeluo-frontend/`.
The Web image also contains `caddy/LICENSE` and `THIRD_PARTY_LICENSES.txt`.
The Gateway image contains `age/LICENSE` alongside the index.
The production web build and local preview serve `/LICENSE.txt` and `/THIRD_PARTY_LICENSES.txt`.
Keep both files with a standalone copy of `dist/`.

## Release checks

Run `corepack yarn build` and `corepack yarn test:build-privacy` after an immutable install.
Review the generated report for missing license texts. Vite reports bundled dependencies with the license information available in their installed packages.
When updating [versions.lock.json](versions.lock.json), refresh the matching upstream license files and check for new notices.
Retain the Node.js, Caddy and operating system notices supplied by the base images. Review the actual image contents and any additional source obligations before redistribution.
