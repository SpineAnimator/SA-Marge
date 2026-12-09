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
