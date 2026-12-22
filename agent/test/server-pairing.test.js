import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";

const agentDirectory = new URL("../", import.meta.url);

test("pairing endpoint fails closed while RemoteView is unavailable", {timeout:15000}, async () => {
  const port = 45000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: agentDirectory,
    env: {...process.env, SA_MARGE_PORT:String(port)},
    stdio:["ignore","pipe","pipe"]
  });
  let output = "";
  let errors = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { errors += chunk; });

  try {
    await Promise.race([
      new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error("Local agent did not start: " + errors)), 8000);
        child.stdout.on("data", chunk => {
          if (chunk.includes("One-time pairing code:")) {
            clearTimeout(deadline);
            resolve();
          }
        });
        child.once("exit", code => {
          clearTimeout(deadline);
          reject(new Error("Local agent exited before startup (" + code + "): " + errors));
        });
      }),
      once(child, "error").then(([error]) => { throw error; })
    ]);

    const response = await fetch("http://127.0.0.1:" + port + "/v1/pair", {
      method:"POST",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({code:"000000"})
    });
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.error.code, "REMOTEVIEW_REQUIRED");
  } finally {
    child.kill("SIGTERM");
  }
});
