# SA-Marge — Spine Skeleton Merger

Browser-based utility for combining multiple Spine JSON skeleton exports into one namespaced skeleton.

## Use
1. Open the GitHub Pages site.
2. Add at least two Spine JSON files, project folders, or ZIP archives.
3. Press **MERGE ALL** and download the ZIP.
4. Inspect the generated JSON in Spine Editor 4.3.26.

## Current scope
- Combines bones, slots, skins, animations, events and supported constraint collections.
- Prefixes source object names (p1_, p2_, ...) to avoid collisions.
- Processes files locally in the browser.
- Accepts JSON files and ZIP archives containing JSON exports.

## Limitations
- Binary .skel parsing is not implemented; export JSON from Spine first.
- Atlas packing, texture copying, duplicate-image consolidation and attachment-path remapping are not implemented yet. The output archive contains merged JSON and a report only.
- Spine JSON schemas vary by editor version. Validate in Spine Editor 4.3.26 before production use; this MVP does not claim full editor compatibility.

## Development
Run `npm test`. GitHub Actions tests and deploys the static site to GitHub Pages on pushes to main.
