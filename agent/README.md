# SA-Marge Local Agent (macOS)

This is a development-stage loopback service. It has no third-party Node dependencies and requires Node.js 20+ and a licensed Spine Editor 4.3.26 installation.

## Start

From the repository root:

```bash
node agent/src/server.js
```

The process binds only to `127.0.0.1:43127` and prints a one-time six-digit pairing code. Enter that code in the SA-Marge page. The code can be used once; the page keeps the returned bearer token only for the current browser session.

Override the CLI path with `SPINE_CLI=/path/to/Spine` if the editor is installed outside `/Applications/Spine.app`.

## API

- `GET /v1/health` — local status.
- `POST /v1/pair` — one-time pairing.
- `POST /v1/jobs` — create a manifest-bound job.
- `PUT /v1/jobs/:id/file?path=...` — upload one file; size and SHA-256 are checked.
- `POST /v1/jobs/from-catbox` — ingest direct Catbox file URLs through the allowlisted downloader.
- `POST /v1/jobs/:id/merge` — normalize, merge, unpack source atlases, reconcile attachment images, create the native project and pack a unified atlas.
- `GET /v1/jobs/:id/download` — retrieve the resulting ZIP.

Requests are restricted to loopback and the production Pages origin. File paths are relative and traversal/absolute paths are rejected. The CLI is invoked with argument arrays (not a shell command). Each file is limited to 128 MB and each job to 1 GB.

## Merge semantics and current limits

Native inputs are normalized through Spine CLI 4.3.26 before structural merging:
- `.spine` projects are exported to runtime JSON using `-i project.spine -o export-folder -e json`.
- Binary `.skel` inputs are imported into a temporary project using `-i input.skel -o temporary.spine -r`, then exported to JSON.
- JSON inputs are parsed directly.
- All resulting skeleton JSON documents are structurally merged into exactly one skeleton, then imported into a new `SA-Marge-unified.spine` project using `-i merged.json -o output.spine -r SA-Marge`. The CLI project-info command is run against that output.

The adapter and orchestration are covered by tests using a controlled fake CLI process. Those tests prove argument ordering, format normalization and output creation logic; they do **not** prove compatibility against an installed licensed Spine Editor. A real local Spine 4.3.26 run is still required.

**Texture handling is partially implemented.** Region/mesh image paths are resolved first relative to the source project folder and then by unique basename. Resolved images are copied to the unified project's images/ folder and attachment paths are rewritten to collision-safe filenames. Missing or ambiguous references reject the merge. Source .atlas/.atlas.txt files are unpacked using the originating project as mesh context. The resulting region images are resolved per source folder; after importing the unified project, Spine CLI packs one atlas using the final project as mesh context. Real Editor visual validation, mesh UV inspection and save/reopen/playback remain pending. Do not treat CLI project creation or project-info output as a successful visual round-trip. The Symbiotyc RemoteView integration is also not connected in this development build.

## Tests

```bash
cd agent
npm test
```
