const REGISTRY_URL = "https://raw.githubusercontent.com/SpineAnimator/tools-adapter/496ed9855e4ddffae3637d85f339c94b850a2a8b/adapter-registry.json";
const MAX_REGISTRY_BYTES = 64 * 1024;

const FIXED_LINKS = Object.freeze({
  "sa-marge-native": {
    sourceUrl: "https://github.com/SpineAnimator/SA-Marge",
    pagesUrl: "https://spineanimator.github.io/SA-Marge/",
    documentationUrl: "https://github.com/SpineAnimator/SA-wiki/blob/main/docs/98-sa-marge-unified-project-merger-architecture-2026-12-22.md"
  },
  "psd-to-spine-browser": {
    sourceUrl: "https://github.com/SpineAnimator/scripts-psd-2-spine",
    pagesUrl: "https://spineanimator.github.io/scripts-psd-2-spine/",
    documentationUrl: "https://github.com/SpineAnimator/SA-wiki/blob/main/docs/97-browser-psd-intake-hidden-layer-api-contract-2026-12-22.md"
  },
  "spine-cli-local": {
    sourceUrl: "https://github.com/SpineAnimator/SA-Marge",
    pagesUrl: null,
    documentationUrl: "https://github.com/SpineAnimator/SA-wiki/blob/main/docs/99-tools-adapter-infrastructure-node-2026-12-22.md"
  },
  "provider-adapters": {
    sourceUrl: "https://github.com/SpineAnimator/tools-adapter",
    pagesUrl: "https://spineanimator.github.io/tools-adapter/",
    documentationUrl: "https://github.com/SpineAnimator/SA-wiki/blob/main/docs/99-tools-adapter-infrastructure-node-2026-12-22.md"
  }
});

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function boundedText(value, maximum = 240) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum
    ? value.trim()
    : null;
}

export function parseAdapterRegistry(value) {
  if (!isRecord(value)) throw new Error("Adapter registry must be a JSON object");
  if (value.schemaVersion !== "1.0.0") throw new Error("Unsupported adapter registry schema version");
  if (
    !isRecord(value.node) ||
    value.node.id !== "SA-INFRA-TOOLS-ADAPTER" ||
    value.node.repository !== "https://github.com/SpineAnimator/tools-adapter"
  ) {
    throw new Error("Adapter registry identity does not match the pinned node");
  }
  const updateDate = typeof value.updatedAt === "string"
    ? new Date(value.updatedAt + "T00:00:00.000Z")
    : null;
  if (
    typeof value.updatedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.updatedAt) ||
    !updateDate ||
    Number.isNaN(updateDate.getTime()) ||
    updateDate.toISOString().slice(0, 10) !== value.updatedAt
  ) {
    throw new Error("Invalid adapter registry update date");
  }
  if (!Array.isArray(value.adapters) || value.adapters.length > 32) {
    throw new Error("Invalid adapter list");
  }

  const seen = new Set();
  const adapters = [];
  for (const raw of value.adapters) {
    if (!isRecord(raw) || typeof raw.id !== "string" || seen.has(raw.id)) continue;
    seen.add(raw.id);
    const fixedLinks = FIXED_LINKS[raw.id];
    if (!fixedLinks) continue;

    const name = boundedText(raw.name, 100);
    const description = boundedText(raw.description, 500);
    const status = boundedText(raw.status, 100);
    const integration = boundedText(raw.integration, 120);
    if (!name || !description || !status || !integration) continue;

    adapters.push({
      id: raw.id,
      name,
      description,
      status,
      integration,
      ...fixedLinks
    });
  }

  return {
    schemaVersion: value.schemaVersion,
    updatedAt: value.updatedAt,
    adapters
  };
}

export async function loadAdapterRegistry(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== "function") throw new Error("Fetch is unavailable");
  const response = await fetchImpl(REGISTRY_URL, {
    mode: "cors",
    credentials: "omit",
    cache: "force-cache",
    redirect: "error"
  });
  if (!response || !response.ok) {
    const status = response && Number.isInteger(response.status) ? response.status : "unknown";
    throw new Error("Adapter registry request failed: HTTP " + status);
  }
  const body = await response.text();
  if (new TextEncoder().encode(body).byteLength > MAX_REGISTRY_BYTES) {
    throw new Error("Adapter registry exceeds the 64 KiB limit");
  }
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error("Adapter registry is not valid JSON");
  }
  return parseAdapterRegistry(parsed);
}

export const adapterRegistrySource = REGISTRY_URL;
