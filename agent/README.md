# SA-Marge Local Agent (macOS)

This is a development-stage loopback service. It has no third-party Node dependencies and requires Node.js 20+ and a licensed Spine Editor 4.3.26 installation.

## Start

From the repository root:

```bash
node agent/src/server.js
```

The process binds only to `127.0.0.1:43127` and prints a one-time six-digit pairing code to the local terminal. Enter that code in the SA-Marge page. The code can be used once. Five incorrect pairing attempts lock the current process and the API returns HTTP 429; restarting the agent generates a new random code and clears the in-memory lockout. After pairing, the page keeps the bearer token only for the current browser session.

Override the CLI path with `SPINE_CLI=/path/to/Spine` if the editor is installed outside `/Applications/Spine.app`.

## API

- `GET /v1/health` — local status.
- `POST /v1/pair` — one-time pairing.
- `POST /v1/jobs` — create a manifest-bound job.
- `PUT /v1/jobs/:id/file?path=...` — upload one file; size and SHA-256 are checked.
- `POST /v1/jobs/:id/merge` — import all native projects sequentially using Spine CLI.
- `GET /v1/jobs/:id/download` — retrieve the resulting ZIP.

Requests are restricted to loopback and the production Pages origin. File paths are relative and traversal/absolute paths are rejected. The CLI is invoked with argument arrays (not a shell command). Each file is limited to 128 MB and each job to 1 GB.

## Merge semantics and current limits

The service requires Spine CLI version 4.3.26 and at least two `.spine` files. It imports each source project into one output project with the documented `-i source -o target -r` CLI operation, then runs Spine's project-info command against the result. The original asset tree is included in the ZIP. Byte-identical image files are detected by SHA-256 and reported, but are not deleted or renamed: rewriting image paths without verifying mesh/attachment references would risk corrupting projects.

**This is not yet a production-complete texture merge.** The current service does not repack atlases or prove that every imported attachment resolves to the intended image path. A real Spine Editor 4.3.26 open-and-inspect test is required before calling the result production-ready. The remote Symbiotyc RemoteView integration is also not connected in this development build.

## Tests

```bash
cd agent
npm test
```
