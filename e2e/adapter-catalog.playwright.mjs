import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 43819;
const BASE_URL = "http://127.0.0.1:" + PORT + "/";
const REGISTRY_URL = "https://raw.githubusercontent.com/SpineAnimator/tools-adapter/4d53d0f8c05715d932f323b62b65fbce786ebc85/adapter-registry.json";

const allowedFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/src/merger.js", ["src/merger.js", "text/javascript; charset=utf-8"]],
  ["/src/selection.js", ["src/selection.js", "text/javascript; charset=utf-8"]],
  ["/src/adapter-registry.js", ["src/adapter-registry.js", "text/javascript; charset=utf-8"]]
]);

const server = http.createServer(async (request, response) => {
  const entry = allowedFiles.get(new URL(request.url, BASE_URL).pathname);
  if (!entry) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  try {
    const body = await readFile(path.join(ROOT, entry[0]));
    response.writeHead(200, {
      "content-type": entry[1],
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    });
    response.end(body);
  } catch {
    response.writeHead(500);
    response.end("Test server failed");
  }
});

const registryFixture = {
  schemaVersion: "1.0.0",
  updatedAt: "2026-12-22",
  node: {
    id: "SA-INFRA-TOOLS-ADAPTER",
    repository: "https://github.com/SpineAnimator/tools-adapter"
  },
  adapters: [
    {
      id: "sa-marge-native",
      name: "SA-Marge native project adapter",
      description: "Native project metadata",
      status: "contract-documented",
      integration: "draft",
      sourceRepository: "javascript:alert(1)",
      documentationUrl: "https://evil.invalid/docs"
    },
    {
      id: "psd-to-spine-browser",
      name: "Browser PSD-to-Spine intake",
      description: "<img src=x onerror=alert('registry-xss')> PSD parsing metadata",
      status: "implemented",
      integration: "browser-pages-e2e-verified",
      sourceRepository: "https://evil.invalid/replace-me",
      pagesUrl: "javascript:alert('registry-link')",
      documentationUrl: "https://evil.invalid/docs"
    },
    {
      id: "spine-cli-local",
      name: "Local Spine CLI execution",
      description: "Local execution metadata",
      status: "blocked-unverified",
      integration: "not-connected",
      sourceRepository: "https://evil.invalid/cli"
    },
    {
      id: "provider-adapters",
      name: "Provider adapter interface",
      description: "Provider contract metadata",
      status: "proposed",
      integration: "not-implemented",
      sourceRepository: "https://evil.invalid/provider",
      documentationUrl: "https://evil.invalid/provider-docs"
    },
    {
      id: "arbitrary-command-runner",
      name: "Untrusted arbitrary runner",
      description: "Must never appear in the catalogue",
      status: "implemented",
      integration: "unsafe",
      sourceRepository: "https://evil.invalid/run"
    }
  ]
};

function waitForServer() {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 5000;
    const check = () => {
      const request = http.get(BASE_URL, response => {
        response.resume();
        if (response.statusCode === 200) resolve();
        else reject(new Error("Local fixture server returned HTTP " + response.statusCode));
      });
      request.on("error", error => {
        if (Date.now() > deadline) reject(error);
        else setTimeout(check, 50);
      });
    };
    check();
  });
}

let browser;
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", resolve);
  });
  await waitForServer();
  browser = await chromium.launch({headless: true});

  // Scenario 1: malicious registry links/markup never become active UI elements.
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", error => consoleErrors.push(error.message));

  let capturedRegistryRequest;
  await page.route("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js", route =>
    route.fulfill({status: 200, contentType: "application/javascript", body: "window.JSZip = function () {};"}));
  await page.route(REGISTRY_URL, async route => {
    capturedRegistryRequest = route.request();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {"access-control-allow-origin": "*", "cache-control": "no-store"},
      body: JSON.stringify(registryFixture)
    });
  });

  await page.goto(BASE_URL, {waitUntil: "networkidle"});
  await page.locator("#adapterCatalogStatus").waitFor({state: "visible"});
  await page.getByText("Реестр v1.0.0", {exact: false}).waitFor();

  const cards = page.locator(".adapter-card");
  assert.equal(await cards.count(), 4, "only four allowlisted adapter IDs should render");
  assert.equal(await page.getByRole("heading", {name: "Untrusted arbitrary runner"}).count(), 0);
  assert.equal(await page.locator(".adapter-card img").count(), 0, "registry text must not create executable HTML");
  assert.equal(await page.locator(".adapter-card").filter({hasText: "registry-xss"}).count(), 1,
    "malicious-looking description must render as text only");

  const psdCard = page.locator(".adapter-card").filter({hasText: "Browser PSD-to-Spine intake"});
  const psdLinks = await psdCard.locator("a").evaluateAll(anchors => anchors.map(anchor => ({
    text: anchor.textContent.trim(),
    href: anchor.href
  })));
  assert.deepEqual(psdLinks, [
    {text: "Инструмент", href: "https://spineanimator.github.io/scripts-psd-2-spine/"},
    {text: "Исходный код", href: "https://github.com/SpineAnimator/scripts-psd-2-spine"},
    {text: "Документация", href: "https://github.com/SpineAnimator/SA-wiki/blob/main/docs/97-browser-psd-intake-hidden-layer-api-contract-2026-12-22.md"}
  ], "UI destinations must come from the consumer allowlist, not the public manifest");
  assert.ok(capturedRegistryRequest, "the pinned registry request should occur");
  assert.equal(capturedRegistryRequest.headers()["authorization"], undefined);
  assert.equal(capturedRegistryRequest.headers()["cookie"], undefined);
  assert.deepEqual(consoleErrors, [], "catalogue rendering should not produce browser console errors");

  await context.close();

  // Scenario 2: catalogue network failure is isolated from the merger interface.
  const offlineContext = await browser.newContext();
  const offlinePage = await offlineContext.newPage();
  await offlinePage.route("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js", route =>
    route.fulfill({status: 200, contentType: "application/javascript", body: "window.JSZip = function () {};"}));
  let redirectTargetRequested = false;
  await offlinePage.route(REGISTRY_URL, route => route.fulfill({
    status: 302,
    headers: {"location": "https://evil.invalid/redirected-registry.json"}
  }));
  await offlinePage.route("https://evil.invalid/**", async route => {
    redirectTargetRequested = true;
    await route.fulfill({status: 200, contentType: "application/json", body: "{}"});
  });
  await offlinePage.goto(BASE_URL, {waitUntil: "domcontentloaded"});
  await offlinePage.getByText("Каталог временно недоступен", {exact: false}).waitFor();
  assert.equal(redirectTargetRequested, false, "redirect:error must prevent requests to redirect targets");
  assert.equal(await offlinePage.locator("#merge").count(), 1, "merger must remain present when catalogue is offline");
  assert.equal(await offlinePage.locator("#folders").count(), 1, "folder intake must remain available when catalogue is offline");
  await offlineContext.close();

  console.log("SA_MARGE_ADAPTER_CATALOG_BROWSER_E2E_PASS");
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
