# SA-Marge — Spine Project Merger

Browser UI for collecting multiple Spine project folders, their .spine files, images, atlases and optional JSON exports.

## Selecting projects
- Choose a project folder with **Add project folder**. The directory picker includes its nested images and other files.
- Repeat the action to add another folder; earlier selections remain in the list.
- ZIP archives can also be added.
- JSON skeleton exports can be added separately.

## Current implementation boundary
A Spine `.spine` project is a native editor project, not the Spine runtime JSON export format. The official Spine command-line tool can import project files and folders; a static GitHub Pages browser cannot execute the desktop Spine CLI. This version inventories selected .spine files and image assets but does not yet merge native .spine projects. Native project merging requires a local/authorized Spine CLI bridge.

The browser JSON path performs structural single-skeleton merging: it creates one synthetic root, retains each source root as a child, remaps duplicate identifiers and their references, and adjusts weighted-mesh bone indices. The local agent now uses this same structural merger for JSON-only jobs and verifies a single root plus parent/slot references. Native `.spine` and binary `.skel` files can be uploaded and inventoried, but their structural one-skeleton merge is not implemented; mixed/native jobs are rejected rather than passed through CLI import as if they were unified. Atlas repacking and texture-path rewriting are still outstanding.

## Development
Run `npm test`. GitHub Actions tests and deploys the static site to GitHub Pages on pushes to main.


## Native .spine local agent (development stage)

A Node.js loopback agent now exists under `agent/`. The page can pair with it and transfer selected project files to the local machine. For JSON-only jobs, the agent structurally merges the skeleton data into one JSON skeleton. Native `.spine`/`.skel` inputs are accepted for intake but currently rejected at merge time until a real native structural adapter is implemented. It is not a hosted service: source project files are sent to `127.0.0.1` on the same Mac.

This is still a development integration, not a verified end-user installer. Starting the agent currently requires Node.js and a local process launch. It also does not yet repack atlases or validate every attachment-to-texture path. Exact duplicate images are detected and reported but not destructively deduplicated. Do not mark a native merge as production PASS until the output is opened and inspected in Spine Editor 4.3.26. Symbiotyc RemoteView is not connected in this build.

See [agent/README.md](agent/README.md) for the local API, pairing, and limitations.
