import test from "node:test";
import assert from "node:assert/strict";
import {spawn, execFileSync} from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";

const AGENT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER_PATH = path.join(AGENT_ROOT, "src", "server.js");
const TEMP_ROOT = path.join(os.tmpdir(), "sa-marge-local-agent");

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function fakeCliSource() {
  return String.raw`#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const after = flag => args[args.indexOf(flag) + 1];

function skeletonFor(input) {
  const isSourceA = input.includes("source-a");
  const bone = isSourceA ? "arm" : "leg";
  const slot = isSourceA ? "body-a" : "body-b";
  const attachment = isSourceA
    ? {region:{type:"region",path:"region"}}
    : {body:{type:"region",path:"images/body"}};
  return {
    skeleton:{spine:"4.3.26",width:128,height:96},
    bones:[{name:"root"},{name:bone,parent:"root"}],
    slots:[{name:slot,bone}],
    skins:[{name:"default",attachments:{[slot]:attachment}}],
    animations:{idle:{bones:{[bone]:{rotate:[{time:0,angle:0}]}}}}
  };
}

if (args.length === 1 && args[0] === "-v") {
  process.stdout.write("Spine 4.3.26\\n");
} else if (args.includes("-e") && args.includes("json")) {
  const input = after("-i");
  const output = after("-o");
  await fs.mkdir(output,{recursive:true});
  await fs.writeFile(path.join(output,"skeleton.json"),JSON.stringify(skeletonFor(input)));
} else if (args.includes("-c")) {
  const output = after("-o");
  await fs.rm(output,{recursive:true,force:true});
  await fs.mkdir(output,{recursive:true});
  await fs.writeFile(path.join(output,"region.png"),"fake-atlas-region");
} else if (args.includes("-p")) {
  const output = after("-o");
  const name = after("-p");
  await fs.mkdir(output,{recursive:true});
  await fs.writeFile(path.join(output,name+".atlas"),"fake-atlas");
  await fs.writeFile(path.join(output,name+".png"),"fake-atlas-page");
} else if (args.includes("-r") && args.includes("-o")) {
  const output = after("-o");
  await fs.mkdir(path.dirname(output),{recursive:true});
  await fs.writeFile(output,"fake-native-spine-project");
} else if (args.length === 2 && args[0] === "-i") {
  process.stdout.write("Project info: Spine 4.3.26\\n");
} else {
  process.stderr.write("Unexpected fake Spine CLI arguments: "+JSON.stringify(args));
  process.exit(2);
}
`;
}

async function startAgent(port, cliPath) {
  const child = spawn(process.execPath,[SERVER_PATH],{
    cwd:AGENT_ROOT,
    env:{...process.env,SA_MARGE_PORT:String(port),SPINE_CLI:cliPath},
    stdio:["ignore","pipe","pipe"]
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data",chunk=>{stdout+=chunk;});
  child.stderr.on("data",chunk=>{stderr+=chunk;});

  const deadline = Date.now()+8000;
  let code = null;
  while (Date.now()<deadline && !code) {
    const match = stdout.match(/One-time pairing code: (\d{6})/);
    if (match) { code=match[1]; break; }
    if (child.exitCode !== null) throw new Error("Local agent exited during startup: "+stderr);
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  if (!code) {
    child.kill("SIGTERM");
    throw new Error("Local agent did not publish its local pairing code: "+stderr);
  }
  return {child,code,baseUrl:"http://127.0.0.1:"+port};
}

const jsonInput = {
  skeleton:{spine:"4.3.26",width:96,height:72},
  bones:[{name:"root"},{name:"leg",parent:"root"}],
  slots:[{name:"body-b",bone:"leg"}],
  skins:[{name:"default",attachments:{"body-b":{body:{type:"region",path:"images/body"}}}}],
  animations:{walk:{bones:{leg:{rotate:[{time:0,angle:5}]}}}}
};

test("HTTP native merge normalizes sources, resolves atlas assets and packages one Spine project", async () => {
  const working = await fs.mkdtemp(path.join(os.tmpdir(),"sa-marge-native-api-"));
  const fakeCli = path.join(working,"FakeSpine.mjs");
  await fs.writeFile(fakeCli,fakeCliSource(),"utf8");
  await fs.chmod(fakeCli,0o755);

  const port = await reservePort();
  const agent = await startAgent(port,fakeCli);
  let jobId = null;

  try {
    const health = await fetch(agent.baseUrl+"/v1/health");
    assert.equal(health.status,200);
    assert.equal((await health.json()).paired,false);

    const pair = await fetch(agent.baseUrl+"/v1/pair",{
      method:"POST",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({code:agent.code})
    });
    assert.equal(pair.status,200);
    const token = (await pair.json()).token;
    assert.match(token,/^[a-f0-9]{64}$/);

    const files = [
      {path:"source-a/project.spine",data:Buffer.from("fake-source-a")},
      {path:"source-a/source.atlas",data:Buffer.from("fake-atlas-source")},
      {path:"source-b/project.json",data:Buffer.from(JSON.stringify(jsonInput))},
      {path:"source-b/images/body.png",data:Buffer.from("fake-body-image")}
    ];
    const manifest = files.map(item=>({
      path:item.path,
      size:item.data.length,
      sha256:createHash("sha256").update(item.data).digest("hex")
    }));

    const created = await fetch(agent.baseUrl+"/v1/jobs",{
      method:"POST",
      headers:{"content-type":"application/json",authorization:"Bearer "+token},
      body:JSON.stringify({files:manifest})
    });
    assert.equal(created.status,201);
    const job = await created.json();
    jobId = job.id;
    assert.equal(job.files,4);

    for (const item of files) {
      const upload = await fetch(agent.baseUrl+"/v1/jobs/"+job.id+"/file?path="+encodeURIComponent(item.path),{
        method:"PUT",
        headers:{authorization:"Bearer "+token,"content-type":"application/octet-stream"},
        body:item.data
      });
      assert.equal(upload.status,200,item.path+" should upload successfully");
    }

    const mergedResponse = await fetch(agent.baseUrl+"/v1/jobs/"+job.id+"/merge",{
      method:"POST",
      headers:{authorization:"Bearer "+token}
    });
    const mergedText = await mergedResponse.text();
    assert.equal(mergedResponse.status,200,mergedText);
    const result = JSON.parse(mergedText);

    const report = result.report;
    assert.equal(report.status,"UNIFIED_JSON_SKELETON_PASS");
    assert.equal(report.skeletonCount,1);
    assert.equal(report.sourceSkeletonCount,2);
    assert.equal(report.nativeProjectCreated,true);
    assert.equal(report.atlasPacked,true);
    assert.equal(report.attachmentImagesResolved,2);
    assert.equal(report.validation.oneRoot,true);
    assert.equal(report.validation.attachmentPathsResolved,true);
    assert.deepEqual(report.atlasPages,["SA-Marge.png"]);

    const download = await fetch(agent.baseUrl+"/v1/jobs/"+job.id+"/download",{
      headers:{authorization:"Bearer "+token}
    });
    assert.equal(download.status,200);
    const bytes = Buffer.from(await download.arrayBuffer());
    assert.ok(bytes.length>0);

    const zipPath = path.join(working,"result.zip");
    await fs.writeFile(zipPath,bytes);
    const entries = execFileSync("unzip",["-Z1",zipPath],{encoding:"utf8"}).split(/\r?\n/).filter(Boolean);
    assert.ok(entries.some(entry=>entry.endsWith("SA-Marge-unified.spine")));
    assert.ok(entries.some(entry=>entry.endsWith("SA-Marge.atlas")));
    assert.ok(entries.some(entry=>entry.endsWith("SA-Marge.png")));
    assert.ok(entries.some(entry=>entry.includes("/images/") && entry.endsWith(".png")));
    assert.ok(entries.some(entry=>entry.endsWith("merge-report.json")));
  } finally {
    agent.child.kill("SIGTERM");
    if (jobId) await fs.rm(path.join(TEMP_ROOT,jobId),{recursive:true,force:true});
    await fs.rm(working,{recursive:true,force:true});
  }
});
