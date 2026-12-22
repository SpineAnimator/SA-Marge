# SA-Marge — Spine Project Merger

Browser UI for collecting multiple Spine project folders, their .spine files, images, atlases and optional JSON exports.

## Selecting projects
- Choose a project folder with **Add project folder**. The directory picker includes its nested images and other files.
- Repeat the action to add another folder; earlier selections remain in the list.
- ZIP archives can also be added.
- JSON skeleton exports can be added separately.

## Current implementation boundary
A Spine `.spine` project is a native editor project, not the Spine runtime JSON export format. The official Spine command-line tool can import project files and folders; a static GitHub Pages browser cannot execute the desktop Spine CLI. The browser UI delegates native processing to the loopback local agent; it does not run Spine CLI in the browser. The agent normalizes .spine/.skel inputs through the local authorized Spine CLI, merges all normalized skeletons into one structural skeleton, stages attachment images and creates one unified .spine project plus atlas for native-input jobs.

The browser JSON path performs structural single-skeleton merging: it creates one synthetic root, retains each source root as a child, remaps duplicate identifiers and their references, and adjusts weighted-mesh bone indices. The local agent now uses this same structural merger for JSON-only jobs and verifies a single root plus parent/slot references. Native `.spine` projects are exported through Spine CLI 4.3.26 to JSON; binary `.skel` files are imported into a temporary project and then exported to JSON. The resulting skeletons are structurally merged into one skeleton and imported into a new `.spine` project. This path is covered with a fake CLI in automated tests, but still needs a real licensed Spine Editor 4.3.26 run. Direct image attachment paths are reconciled against each source project's folder and copied into the unified project's images/ directory. Source atlases are unpacked with Spine CLI using source project context; the merged images are then packed into one unified atlas using the final project for mesh-aware packing. A real licensed Spine Editor 4.3.26 round-trip remains outstanding; unresolved or ambiguous image references fail closed.


## Public adapter discovery catalogue

SA-Marge reads the public [Tools Adapter catalogue](https://spineanimator.github.io/tools-adapter/) as **metadata only**. The reader is pinned to an immutable manifest commit in `src/adapter-registry.js`, validates schema version and node identity, caps payload size, accepts only locally allowlisted adapter IDs, and uses fixed local URLs instead of trusting links from the manifest. It does not execute commands, authorize the local Spine CLI or fetch private project artifacts. The UI continues working if the catalogue is unavailable.

The catalogue is a discovery index, not a health check. SA-Marge's own adapter remains contract-documented until native Spine Editor 4.3.26 round-trip and RemoteView acceptance pass. The browser PSD tool's Pages test is not a substitute for generated-ZIP native Editor validation.

## Development
Run `npm test`. GitHub Actions tests and deploys the static site to GitHub Pages on pushes to main.


## Native .spine local agent (development stage)

A Node.js loopback agent now exists under `agent/`. The page can pair with it and transfer selected project files to the local machine. For JSON-only jobs, the agent structurally merges the skeleton data into one JSON skeleton. Native `.spine`/`.skel` inputs now use a Spine CLI normalization adapter before the structural one-skeleton merge; the resulting merged JSON is imported into a new `.spine` project. Automated adapter tests do not replace a real Spine Editor 4.3.26 round-trip. It is not a hosted service: source project files are sent to `127.0.0.1` on the same Mac.

This is still a development integration, not a verified end-user installer. Starting the agent currently requires Node.js and a local process launch. It now extracts atlas regions, rewrites region/mesh attachment paths, stages images under the unified images/ directory and packs a single atlas for native-input jobs. Source-relative asset resolution and atlas unpack/repack orchestration are covered by fake-CLI CI tests. Real editor validation is still pending. Exact duplicate images are detected and reported but not destructively deduplicated. Do not mark a native merge as production PASS until the output is opened and inspected in Spine Editor 4.3.26. Symbiotyc RemoteView is not connected in this build.

See [agent/README.md](agent/README.md) for the local API, pairing, and limitations.
