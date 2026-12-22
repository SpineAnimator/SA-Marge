# SA-Marge Local API v1

The local agent is the only privileged execution boundary. The static GitHub Pages UI does not execute Spine CLI. Browser project files are sent to the user's loopback agent at 127.0.0.1:43127.

## Transport and authorization

- Listener binds to 127.0.0.1.
- Browser CORS origins are restricted to the production SA-Marge Pages origin and the configured local development origins.
- GET /v1/health is available before pairing.
- All job routes require Authorization: Bearer <token>.
- Pairing code is six digits and one-time. The default lockout threshold is five invalid attempts. Attempts 1–4 return HTTP 401; attempt 5 locks the process and returns HTTP 429. A correct code after lockout is still rejected. Restart generates a new code and clears only the in-memory lockout.
- The browser UI refuses pairing while the health response says RemoteView is required but disconnected. Symbiotyc RemoteView is mandatory and not connected in this build; do not bypass this gate.

## Limits

- JSON request body: 1 MiB.
- Per-file source/upload limit: 128 MiB.
- Total job manifest: 1 GiB.
- Manifest: at most 10,000 files.
- Catbox batch: 1–100 links.
- Uploads are manifest-bound, relative-path only, and checked against size and SHA-256.
- Catbox accepts only direct HTTPS links on files.catbox.moe; redirects, credentials, query strings, fragments and custom ports are rejected.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---:|---|
| GET | /v1/health | No | Local agent status, paired flag and RemoteView state |
| POST | /v1/pair | Pairing code | Exchange one-time code for bearer token |
| POST | /v1/jobs | Bearer | Create a manifest-bound upload job |
| PUT | /v1/jobs/:id/file?path=... | Bearer | Upload one manifest file |
| POST | /v1/jobs/from-catbox | Bearer | Download approved direct Catbox links into a new job |
| POST | /v1/jobs/:id/merge | Bearer | Run normalization, structural merge, asset resolution and native build |
| GET | /v1/jobs/:id/download | Bearer | Download ZIP result |

## Merge behavior

Input skeleton types are .spine, .skel and .json. Native formats require Spine CLI 4.3.26. Native projects are normalized to JSON, merged into exactly one skeleton, and imported into a new .spine project.

The structural merge remaps duplicate bone, slot, skin, constraint, event and animation identifiers and adjusts weighted-mesh bone indices. Attachment textures resolve against their originating source paths; missing or ambiguous references fail the job. Source atlas files are unpacked with source-project context. A unified atlas is packed using the final project as mesh context when image attachments are resolved.

The successful response is an object containing downloadUrl and report. The report includes source files, skeleton/attachment counts, atlas status/pages, validation flags, warnings and CLI information.

## Error contract

- 401: invalid pairing code or missing/invalid bearer token.
- 403: origin or host denied.
- 409: pairing already completed or job not ready.
- 413: request/file/job size limit exceeded.
- 422: invalid manifest/input, unsupported source type, image path unresolved/ambiguous, or normalization error.
- 429: pairing process locked after repeated failures.
- 500: sanitized local operation failure; internal CLI details are not exposed in the generic HTTP message.

## Verification boundary

CI exercises the API with a controlled fake CLI and verifies job creation, manifest uploads, SHA-256 checks, source normalization, asset mapping, atlas unpack/pack, the single-skeleton result and ZIP contents. This is orchestration/test evidence, not acceptance by a real licensed editor.

Production acceptance requires the generated project to be opened in Spine Editor 4.3.26, saved, closed, reopened, and inspected for bones, slots, skins, constraints, attachments, atlas pages/regions, mesh/UV data and animation playback. The native release gate remains blocked until that and Symbiotyc RemoteView acceptance pass.
