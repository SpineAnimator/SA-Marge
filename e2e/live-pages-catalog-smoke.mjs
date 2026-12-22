import assert from "node:assert/strict";
import {chromium} from "playwright";

const PAGE_URL = "https://spineanimator.github.io/SA-Marge/";
const REGISTRY_URL = "https://raw.githubusercontent.com/SpineAnimator/tools-adapter/4d53d0f8c05715d932f323b62b65fbce786ebc85/adapter-registry.json";

const browser = await chromium.launch({headless: true});
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  let registryRequest = null;
  let registryResponseStatus = null;

  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", error => consoleErrors.push(error.message));
  page.on("request", request => {
    if (request.url() === REGISTRY_URL) registryRequest = request;
  });
  page.on("response", response => {
    if (response.url() === REGISTRY_URL) registryResponseStatus = response.status();
  });

  // JSZip is unrelated to this read-only page smoke; keep the production manifest fetch real.
  await page.route("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js", route =>
    route.fulfill({status: 200, contentType: "application/javascript", body: "window.JSZip = function () {};"}));

  await page.goto(PAGE_URL, {waitUntil: "domcontentloaded"});
  await page.locator(".adapter-card").nth(3).waitFor({state: "visible", timeout: 45000});

  assert.equal(await page.locator(".adapter-card").count(), 4, "live catalogue should render all four allowlisted entries");
  assert.equal(registryResponseStatus, 200, "browser must successfully fetch the real immutable registry");
  assert.ok(registryRequest, "real pinned registry request must be observed");

  const requestHeaders = await registryRequest.allHeaders();
  assert.equal(requestHeaders.authorization, undefined, "registry fetch must not carry Authorization");
  assert.equal(requestHeaders.cookie, undefined, "registry fetch must omit cookies");

  const psdCard = page.locator(".adapter-card").filter({hasText: "Browser PSD-to-Spine intake"});
  assert.equal(await psdCard.count(), 1);
  assert.equal(await psdCard.locator("a").count(), 3);
  assert.equal(await page.locator(".adapter-card img").count(), 0);
  assert.equal(await page.locator("#folders").count(), 1, "folder intake must remain available");
  assert.equal(await page.locator("#merge").count(), 1, "merge control must remain available");
  assert.deepEqual(consoleErrors, [], "live catalogue should render without browser console errors");

  await context.close();
  console.log("SA_MARGE_LIVE_PAGES_CATALOG_SMOKE_PASS");
} finally {
  await browser.close();
}
