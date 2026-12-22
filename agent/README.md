# SA-Marge Local Agent

Development-stage macOS loopback service. Requires Node.js 20+ and a licensed Spine Editor/CLI 4.3.26 installation. It is not hosted and does not transfer project data to a remote SA-Marge server.

## Start

From the repository root:

~~~bash
node agent/src/server.js
~~~

The agent binds only to 127.0.0.1:43127 and prints a one-time six-digit code to the local terminal. Use the code in the SA-Marge UI. Pairing allows one successful use; five invalid attempts lock the process with HTTP 429 until restart. Restart issues a fresh random code and clears the in-memory counter.

Override the CLI executable path with SPINE_CLI=/path/to/Spine.

## API

- GET /v1/health — unpaired local health and RemoteView status.
- POST /v1/pair — one-time pairing; first four invalid attempts return 401, fifth and later return 429.
- POST /v1/jobs — create a manifest-bound upload job.
- PUT /v1/jobs/:id/file?path=... — upload one file with size and SHA-256 validation.
- POST /v1/jobs/from-catbox — ingest direct Catbox file URLs (HTTPS files.catbox.moe, no redirects).
- POST /v1/jobs/:id/merge — normalize skeletons, structurally merge, resolve assets, unpack source atlases, create the native project and pack a unified atlas.
- GET /v1/jobs/:id/download — retrieve the resulting ZIP.

All non-health operations require the bearer token returned by pairing. Paths are relative and traversal/absolute paths are rejected. CLI commands use argument arrays and are not passed through a shell. Per-file limit is 128 MiB and per-job limit is 1 GiB.

## Merge semantics

- .spine: exported to JSON through Spine CLI 4.3.26.
- .skel: imported into a temporary project, then exported to JSON through Spine CLI 4.3.26.
- .json: parsed directly as a Spine skeleton.
- The normalized skeletons merge into one skeleton. Duplicate identifiers are remapped across bones, slots, skins, constraints, events, animations, deform timelines and weighted-mesh bone indices.
- Attachment image paths are resolved source-relatively. Missing or ambiguous paths fail closed. Output texture names contain a source-path SHA-256 suffix to prevent collisions.
- Source atlases are unpacked with originating project context; the final unified atlas is packed with the new project as mesh context.
- The final merged JSON is imported into a new SA-Marge-unified.spine and inspected through CLI project-info before packaging.

Catbox files are downloaded locally, hashed locally and then enter the same manifest-bound job flow.

## Security and acceptance

The pairing lockout is process-local, not a persistent rate limiter. Bearer-token authorization remains required for jobs.

The public UI refuses pairing while health reports remoteView.required=true and remoteView.connected=false. **Symbiotyc RemoteView is still required and is not available in this build. Do not bypass it.**

The automated pipeline uses a controlled fake CLI. Its tests verify request handling, normalization argument order, atlas unpack/pack orchestration, image mapping, merge structure and ZIP contents. They do not prove compatibility with an installed licensed Spine Editor.

Production acceptance still requires a real Spine Editor 4.3.26 open/save/close/reopen check, texture/atlas/mesh inspection and playback of all relevant animations, plus the mandatory RemoteView connection.

## Tests

~~~bash
cd agent
npm test
~~~
