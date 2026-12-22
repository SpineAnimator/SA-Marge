import test from "node:test";
import assert from "node:assert/strict";
import {loadAdapterRegistry, parseAdapterRegistry, adapterRegistrySource} from "../src/adapter-registry.js";

const entry = (id, extra = {}) => ({
  id,
  name: id,
  description: "Public adapter metadata",
  status: "implemented",
  integration: "metadata-only",
  sourceRepository: "https://attacker.invalid/execute",
  pagesUrl: "javascript:alert(1)",
  documentationUrl: "https://attacker.invalid/docs",
  ...extra
});

const registry = (adapters = [entry("psd-to-spine-browser")], extra = {}) => ({
  schemaVersion: "1.0.0",
  updatedAt: "2026-12-22",
  node: {
    id: "SA-INFRA-TOOLS-ADAPTER",
    repository: "https://github.com/SpineAnimator/tools-adapter"
  },
  adapters,
  ...extra
});

test("accepts the pinned tools-adapter schema and returns allowlisted PSD tool metadata", () => {
  const result = parseAdapterRegistry(registry());
  assert.equal(result.schemaVersion, "1.0.0");
  assert.equal(result.updatedAt, "2026-12-22");
  assert.equal(result.adapters.length, 1);
  assert.equal(result.adapters[0].id, "psd-to-spine-browser");
  assert.equal(result.adapters[0].pagesUrl, "https://spineanimator.github.io/scripts-psd-2-spine/");
  assert.equal(result.adapters[0].sourceUrl, "https://github.com/SpineAnimator/scripts-psd-2-spine");
  assert.equal(result.adapters[0].documentationUrl, "https://github.com/SpineAnimator/SA-wiki/blob/main/docs/97-browser-psd-intake-hidden-layer-api-contract-2026-12-22.md");
});

test("ignores unknown adapter IDs and never trusts URLs from the public manifest", () => {
  const result = parseAdapterRegistry(registry([
    entry("unknown-executable-adapter"),
    entry("psd-to-spine-browser")
  ]));
  assert.deepEqual(result.adapters.map(item => item.id), ["psd-to-spine-browser"]);
  assert.equal(result.adapters[0].pagesUrl.startsWith("javascript:"), false);
  assert.equal(result.adapters[0].documentationUrl.includes("attacker.invalid"), false);
});

test("rejects a different schema version or registry node identity", () => {
  assert.throws(() => parseAdapterRegistry(registry([], {schemaVersion: "2.0.0"})), /schema version/i);
  assert.throws(() => parseAdapterRegistry(registry([], {
    node: {id: "UNTRUSTED-NODE", repository: "https://github.com/SpineAnimator/tools-adapter"}
  })), /registry identity/i);
});

test("ignores malformed and duplicate entries and bounds untrusted text fields", () => {
  const result = parseAdapterRegistry(registry([
    entry("psd-to-spine-browser", {description: "x".repeat(5000)}),
    entry("psd-to-spine-browser", {name: "duplicate"}),
    {id: "sa-marge-native", name: "SA-Marge"}
  ]));
  assert.equal(result.adapters.length, 0);
});

test("rejects impossible calendar dates", () => {
  assert.throws(() => parseAdapterRegistry(registry([], {updatedAt: "2026-02-31"})), /update date/i);
});

test("rejects oversized or malformed manifest payload structures", () => {
  assert.throws(() => parseAdapterRegistry(null), /object/i);
  assert.throws(() => parseAdapterRegistry(registry().adapters), /object/i);
  assert.throws(() => parseAdapterRegistry(registry([], {adapters: new Array(100)})), /adapter list/i);
});

test("loads only the immutable raw manifest with anonymous read-only fetch settings", async () => {
  let requestUrl = "";
  let requestOptions;
  const loaded = await loadAdapterRegistry(async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return {ok: true, status: 200, text: async () => JSON.stringify(registry())};
  });
  assert.equal(requestUrl, adapterRegistrySource);
  assert.ok(requestUrl.includes("/tools-adapter/496ed9855e4ddffae3637d85f339c94b850a2a8b/adapter-registry.json"));
  assert.equal(requestOptions.credentials, "omit");
  assert.equal(requestOptions.redirect, "error");
  assert.equal(loaded.adapters[0].id, "psd-to-spine-browser");
});

test("rejects a manifest body larger than 64 KiB", async () => {
  await assert.rejects(
    () => loadAdapterRegistry(async () => ({ok: true, status: 200, text: async () => " ".repeat(65537)})),
    /64 KiB/i
  );
});
