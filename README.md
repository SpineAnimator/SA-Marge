# SA-Marge — Spine Project Merger

SA-Marge combines multiple Spine skeleton inputs into one structural skeleton and, for native inputs, creates a new .spine project through the local licensed Spine CLI. The GitHub Pages UI does not execute desktop software or upload projects to a hosted merge service; files are sent only to the loopback agent on the user's Mac.

## Inputs

- Native Spine projects: .spine
- Binary skeletons: .skel
- Spine JSON exports: .json
- Associated atlas and image assets: .atlas, .atlas.txt, PNG, JPG, WEBP, GIF, BMP and TGA.

Select complete project folders or ZIP archives so source skeletons stay associated with their original textures and atlas files. Standalone JSON files are supported as well.

## Native merge pipeline

For a native job, the local agent:

1. Requires Spine CLI version 4.3.26.
2. Exports each .spine project to JSON; imports each .skel into a temporary project and exports it to JSON; parses JSON inputs directly.
3. Merges the resulting skeletons into one skeleton, deterministically renaming collisions and remapping bone, slot, skin, constraint, event, animation, deform and weighted-mesh references.
4. Resolves each attachment image relative to its originating source project. Ambiguous or missing attachment images reject the job. Output image names use a deterministic source-path hash to prevent path-flattening collisions.
5. Unpacks supplied source atlases with the originating project as mesh context, then packs a single output atlas with the final project as mesh context when resolved attachment images are available.
6. Imports the merged JSON into a new SA-Marge-unified.spine, inspects the output through CLI project-info, writes merge-report.json, and packages a ZIP.

Catbox ingestion accepts only direct HTTPS links on files.catbox.moe, does not follow redirects, computes hashes locally, and applies the same file/job limits as browser uploads.

## Local agent security boundary

The agent binds to 127.0.0.1:43127, accepts only the configured local/Pages origins, uses manifest-bound upload paths and SHA-256 checks, and invokes the CLI with argument arrays rather than shell strings. Files are limited to 128 MiB each and 1 GiB per job.

Pairing uses a one-time six-digit code. Five incorrect attempts lock the running process and subsequent pairing requests return HTTP 429; restart creates a new code and resets the in-memory lockout. The bearer token remains in the current browser session.

**Symbiotyc RemoteView remains mandatory and is not connected in this build.** The page checks /v1/health and refuses pairing while remoteView.required is true and remoteView.connected is false. Do not bypass this gate or replace RemoteView with another remote-control route.

## Verification boundary

CI exercises the structural merger, asset resolution, Catbox validation, Spine CLI argument orchestration, HTTP upload/merge/download flow and ZIP contents using a controlled fake CLI. This verifies program logic and orchestration only; it is not proof that a licensed Spine Editor accepted the generated project.

Before marking a native output production-ready, it must be opened in licensed Spine Editor 4.3.26, saved, closed, reopened and inspected for skeleton structure, attachments, texture paths, atlas page/region data, mesh geometry/UVs and animation playback. That real-editor and RemoteView acceptance has **not** passed yet.

## Development

~~~bash
npm test
cd agent && npm test
~~~

The adapter discovery catalogue is read-only metadata, pinned to an immutable public registry revision. It cannot start jobs or invoke tools.

See API.md, agent/README.md, and the Tools Adapter catalogue:
https://spineanimator.github.io/tools-adapter/
