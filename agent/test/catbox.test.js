import test from "node:test";
import assert from "node:assert/strict";
import {validateCatboxUrl, downloadCatboxFile} from "../src/catbox.js";

test("accepts direct HTTPS Catbox file URLs", () => {
  assert.deepEqual(validateCatboxUrl("https://files.catbox.moe/a1b2c3.spine"), {
    url:"https://files.catbox.moe/a1b2c3.spine", filename:"a1b2c3.spine"
  });
});
test("rejects arbitrary hosts, HTTP, credentials, query strings and redirects", () => {
  for (const url of [
    "http://files.catbox.moe/a.json",
    "https://catbox.moe/a.json",
    "https://files.catbox.moe.evil.test/a.json",
    "https://user@files.catbox.moe/a.json",
    "https://files.catbox.moe/a.json?x=1"
  ]) assert.throws(() => validateCatboxUrl(url));
  assert.rejects(() => downloadCatboxFile("https://files.catbox.moe/a.json", async () => new Response(null,{status:302,headers:{location:"https://evil.test/file"}})), /redirects/);
});
test("downloads a bounded file from Catbox", async () => {
  const result = await downloadCatboxFile("https://files.catbox.moe/a.json", async () => new Response('{"bones":[]}',{status:200}));
  assert.equal(result.data.toString(), '{"bones":[]}');
});
