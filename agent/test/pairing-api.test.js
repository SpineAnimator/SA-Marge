import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import {fileURLToPath} from "node:url";

const AGENT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER_PATH = path.join(AGENT_ROOT, "src", "server.js");

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = address.port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startAgent(port) {
  const child = spawn(process.execPath, [SERVER_PATH], {
    cwd: AGENT_ROOT,
    env: {...process.env, SA_MARGE_PORT: String(port)},
    stdio: ["ignore", "pipe", "pipe"]
  });

  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => { stdout += chunk; });
  child.stderr.on("data", chunk => { stderr += chunk; });

  const deadline = Date.now() + 8000;
  let code = null;
  while (Date.now() < deadline && !code) {
    const match = stdout.match(/One-time pairing code: (\d{6})/);
    if (match) {
      code = match[1];
      break;
    }
    if (child.exitCode !== null) {
      throw new Error("Local agent exited during startup: " + stderr);
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  if (!code) {
    child.kill("SIGTERM");
    throw new Error("Local agent did not publish its local pairing code: " + stderr);
  }

  return {child, code, baseUrl: "http://127.0.0.1:" + port};
}

test("HTTP pairing route locks after five incorrect codes and rejects the correct code afterward", async () => {
  const port = await reservePort();
  const agent = await startAgent(port);

  try {
    const health = await fetch(agent.baseUrl + "/v1/health");
    assert.equal(health.status, 200);
    assert.equal((await health.json()).paired, false);

    for (let attempt = 1; attempt <= 4; attempt++) {
      const response = await fetch(agent.baseUrl + "/v1/pair", {
        method: "POST",
        headers: {"content-type": "application/json"},
        body: JSON.stringify({code: "000000" === agent.code ? "111111" : "000000"})
      });
      assert.equal(response.status, 401, "attempt " + attempt + " should be rejected but not lock yet");
      assert.equal((await response.json()).error.code, "PAIRING_FAILED");
    }

    const fifth = await fetch(agent.baseUrl + "/v1/pair", {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({code: "000000" === agent.code ? "111111" : "000000"})
    });
    assert.equal(fifth.status, 429);
    assert.equal((await fifth.json()).error.code, "PAIRING_LOCKED");

    const correctAfterLock = await fetch(agent.baseUrl + "/v1/pair", {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({code: agent.code})
    });
    assert.equal(correctAfterLock.status, 429);
    assert.equal((await correctAfterLock.json()).error.code, "PAIRING_LOCKED");

    const unpairedJob = await fetch(agent.baseUrl + "/v1/jobs", {method: "POST"});
    assert.equal(unpairedJob.status, 401, "lockout must keep all authenticated job routes closed");

    const healthAfterLock = await fetch(agent.baseUrl + "/v1/health");
    assert.equal((await healthAfterLock.json()).paired, false);
  } finally {
    agent.child.kill("SIGTERM");
  }
});


test("HTTP pairing issues a bearer token once and protects the job API", async () => {
  const port = await reservePort();
  const agent = await startAgent(port);

  try {
    const paired = await fetch(agent.baseUrl + "/v1/pair", {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({code: agent.code})
    });
    assert.equal(paired.status, 200);
    const pairedBody = await paired.json();
    assert.match(pairedBody.token, /^[a-f0-9]{64}$/);

    const repeatedPair = await fetch(agent.baseUrl + "/v1/pair", {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({code: agent.code})
    });
    assert.equal(repeatedPair.status, 409);
    assert.equal((await repeatedPair.json()).error.code, "ALREADY_PAIRED");

    const withoutToken = await fetch(agent.baseUrl + "/v1/jobs");
    assert.equal(withoutToken.status, 401);

    const withToken = await fetch(agent.baseUrl + "/v1/jobs", {
      headers: {authorization: "Bearer " + pairedBody.token}
    });
    assert.equal(withToken.status, 404,
      "authenticated request must pass the bearer gate and reach route matching");
  } finally {
    agent.child.kill("SIGTERM");
  }
});


function requestWithHostHeader(port, host) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: "127.0.0.1",
      port,
      path: "/v1/health",
      method: "GET",
      headers: {host}
    }, response => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks).toString("utf8")
      }));
    });
    request.once("error", reject);
    request.end();
  });
}

test("rejects foreign browser origins and accepts only the configured Pages origin", async () => {
  const port = await reservePort();
  const agent = await startAgent(port);

  try {
    const denied = await fetch(agent.baseUrl + "/v1/health", {
      headers: {origin: "https://attacker.example"}
    });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error.code, "ORIGIN_DENIED");
    assert.equal(denied.headers.get("access-control-allow-origin"), null);

    const allowed = await fetch(agent.baseUrl + "/v1/health", {
      headers: {origin: "https://spineanimator.github.io"}
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://spineanimator.github.io");
    assert.equal(allowed.headers.get("access-control-allow-credentials"), null);
  } finally {
    agent.child.kill("SIGTERM");
  }
});

test("allows the configured Private Network Access preflight only for the trusted origin", async () => {
  const port = await reservePort();
  const agent = await startAgent(port);

  try {
    const trusted = await fetch(agent.baseUrl + "/v1/pair", {
      method: "OPTIONS",
      headers: {
        origin: "https://spineanimator.github.io",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
        "access-control-request-private-network": "true"
      }
    });
    assert.equal(trusted.status, 204);
    assert.equal(trusted.headers.get("access-control-allow-origin"), "https://spineanimator.github.io");
    assert.equal(trusted.headers.get("access-control-allow-private-network"), "true");
    assert.match(trusted.headers.get("access-control-allow-methods"), /POST/);

    const foreign = await fetch(agent.baseUrl + "/v1/pair", {
      method: "OPTIONS",
      headers: {
        origin: "https://attacker.example",
        "access-control-request-method": "POST",
        "access-control-request-private-network": "true"
      }
    });
    assert.equal(foreign.status, 403);
    assert.equal((await foreign.json()).error.code, "ORIGIN_DENIED");
    assert.equal(foreign.headers.get("access-control-allow-private-network"), null);
  } finally {
    agent.child.kill("SIGTERM");
  }
});

test("rejects a spoofed non-loopback Host header even when the TCP socket connects to loopback", async () => {
  const port = await reservePort();
  const agent = await startAgent(port);

  try {
    const response = await requestWithHostHeader(port, "attacker.example");
    assert.equal(response.status, 403);
    assert.equal(JSON.parse(response.body).error.code, "HOST_DENIED");
  } finally {
    agent.child.kill("SIGTERM");
  }
});
