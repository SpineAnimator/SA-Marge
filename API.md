# SA-Marge API v1

The local agent is the privileged execution boundary. The GitHub Pages UI never executes the Spine CLI and never receives a user's local files unless the user explicitly submits them to the local agent.

## Authentication and transport

- Bind only to `127.0.0.1`.
- Pair with the one-time code printed by the local agent.
- Send the returned bearer token in `Authorization: Bearer <token>`.
- Enforce an exact allowlist of browser origins, bounded request sizes, safe relative paths, SHA-256 verification and structured errors.
- Never accept arbitrary remote URLs. Catbox ingestion accepts only direct HTTPS links on `files.catbox.moe`, without redirects.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/health` | Agent and integration status |
| POST | `/v1/pair` | One-time local pairing |
| POST | `/v1/jobs` | Create a manifest-bound upload job |
| PUT | `/v1/jobs/:id/file?path=...` | Upload a file with manifest size/hash validation |
| POST | `/v1/jobs/from-catbox` | Create a job by downloading direct Catbox file links |
| POST | `/v1/jobs/:id/merge` | Execute a validated merge |
| GET | `/v1/jobs/:id/download` | Download the result ZIP |

### Catbox ingestion

Request:

```json
{
  "files": [
    {"url":"https://files.catbox.moe/example.spine","path":"source-a/example.spine"},
    {"url":"https://files.catbox.moe/example.json","path":"source-b/example.json"}
  ]
}
```

The agent downloads the files locally, enforces the same per-file and per-job limits as browser uploads, computes SHA-256 itself, and creates a normal manifest-bound job. The API does not accept user-supplied hashes as proof of downloaded content.

## Merge contract

The required output contract is exactly one Spine skeleton containing all imported bones, slots, skins, attachments, constraints, events and animations. Duplicate identifiers must be deterministically renamed and every reference in setup data and animation timelines must be rewritten. The result must be reopened and validated with the target Spine Editor/CLI version.

**Implemented:** JSON-only jobs run a structural merge that emits exactly one skeleton with one synthetic root, all source bones, slots, skins, constraints, events and animations. Duplicate names are deterministically suffixed and references are remapped; weighted-mesh bone indices are rewritten for the new combined bone array. The agent verifies one root and valid parent/slot-bone references before packaging.

**Not yet implemented:** native `.spine` and binary `.skel` structural merging. These formats are accepted by intake, but any job containing them is rejected at merge time. The agent must not use CLI import as a substitute for a one-skeleton merge. Atlas repacking, texture path reconciliation and a real Spine Editor 4.3.26 round-trip test remain required before production acceptance.

## Catbox upload of results

Uploading a result archive to Catbox is a separate, explicit operation. It must use Catbox's documented multipart API, must never run automatically, and must return the resulting direct file URL. Do not put a Catbox userhash or other secret in browser code or repository files.
