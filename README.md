# SA-Marge — Spine Project Merger

Browser UI for collecting multiple Spine project folders, their .spine files, images, atlases and optional JSON exports.

## Selecting projects
- Choose a project folder with **Add project folder**. The directory picker includes its nested images and other files.
- Repeat the action to add another folder; earlier selections remain in the list.
- ZIP archives can also be added.
- JSON skeleton exports can be added separately.

## Current implementation boundary
A Spine `.spine` project is a native editor project, not the Spine runtime JSON export format. The official Spine command-line tool can import project files and folders; a static GitHub Pages browser cannot execute the desktop Spine CLI. This version inventories selected .spine files and image assets but does not yet merge native .spine projects. Native project merging requires a local/authorized Spine CLI bridge.

The existing **MERGE ALL** operation currently merges only Spine JSON skeleton exports. It does not yet consolidate duplicate images or repack atlas files. Do not treat its output as a complete native Spine project until validated in Spine Editor 4.3.26.

## Development
Run `npm test`. GitHub Actions tests and deploys the static site to GitHub Pages on pushes to main.


## Native .spine local agent (development stage)

A Node.js loopback agent now exists under `agent/`. The page can pair with it and transfer the selected project files to the local machine, where the agent requires Spine CLI 4.3.26 and imports native projects into a single output project. It is not a hosted service: source project files are sent to `127.0.0.1` on the same Mac.

This is still a development integration, not a verified end-user installer. Starting the agent currently requires Node.js and a local process launch. It also does not yet repack atlases or validate every attachment-to-texture path. Exact duplicate images are detected and reported but not destructively deduplicated. Do not mark a native merge as production PASS until the output is opened and inspected in Spine Editor 4.3.26. Symbiotyc RemoteView is not connected in this build.

See [agent/README.md](agent/README.md) for the local API, pairing, and limitations.


## Public Tools Adapter catalogue

SA-Marge displays a read-only discovery panel sourced from the immutable public Tools Adapter registry. The consumer validates the node/schema identity, known adapter IDs and bounded metadata, uses locally fixed destinations, and never executes remote commands or follows manifest-provided URLs. Registry failure does not disable the merger UI.

The catalogue is informational only. It does not connect or authorize the local Spine CLI, RemoteView, or any provider adapter. Native project merge and real Spine Editor 4.3.26 acceptance remain separate development gates.

Browser verification runs with:
- `npm test` for the registry parser contract.
- `npm install --no-save --no-package-lock playwright@1.56.1`
- `npx playwright install --with-deps chromium`
- `node e2e/adapter-catalog.playwright.mjs`

