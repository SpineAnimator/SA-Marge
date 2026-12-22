import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import {createReadStream} from "node:fs";
import {createHash, randomBytes, randomInt, randomUUID, timingSafeEqual} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {safeRelativePath, findImageDuplicates, buildImportArgs} from "./core.js";
import {createPairingGuard} from "./pairing.js";
import {downloadCatboxFile} from "./catbox.js";
import {mergeSkeletons} from "../../src/merger.js";
import {planAttachmentAssets} from "./assets.js";
import {assertSpineVersion, normalizeSkeletonInput, createUnifiedSpineProject, unpackAtlas, packUnifiedAtlas} from "./spine-cli.js";

const execFileAsync = promisify(execFile);
const ROOT = path.join(os.tmpdir(), "sa-marge-local-agent");
const PORT = Number(process.env.SA_MARGE_PORT || 43127);
const ORIGINS = new Set(["https://spineanimator.github.io","http://localhost:8080","http://127.0.0.1:8080"]);
const MAX_FILE = 128 * 1024 * 1024;
const MAX_TOTAL = 1024 * 1024 * 1024;
const ALLOWED = new Set([".spine",".skel",".png",".jpg",".jpeg",".webp",".gif",".bmp",".tga",".atlas",".txt",".json"]);
const PAIR_CODE = String(randomInt(100000, 1000000));
const TOKEN = randomBytes(32).toString("hex");
const jobs = new Map();
const pairing = createPairingGuard(PAIR_CODE);

function send(res, status, data, headers={}) {
  res.writeHead(status, {"content-type":"application/json; charset=utf-8", "cache-control":"no-store", ...headers});
  res.end(JSON.stringify(data));
}
function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && !ORIGINS.has(origin)) return false;
  if (origin) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-methods", "GET,POST,PUT,OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type,authorization");
    res.setHeader("access-control-max-age", "300");
    if (req.headers["access-control-request-private-network"] === "true") res.setHeader("access-control-allow-private-network", "true");
  }
  return true;
}
function authorized(req) {
  const value = req.headers.authorization || "";
  const supplied = value.startsWith("Bearer ") ? value.slice(7) : "";
  const a = Buffer.from(supplied), b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a,b);
}
async function jsonBody(req, limit=1024*1024) {
  const chunks=[]; let size=0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request body too large"), {status:413});
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Invalid JSON body"), {status:400}); }
}
function run(command, args, timeout=600000, options={}) {
  return execFileAsync(command, args, {timeout, maxBuffer:16*1024*1024, windowsHide:true, ...options});
}
async function createJob(body) {
  if (!Array.isArray(body.files) || !body.files.length || body.files.length > 10000) throw new Error("Invalid file manifest");
  let total=0;
  const manifest=[];
  const seen=new Set();
  for (const item of body.files) {
    const relative=safeRelativePath(item.path);
    const ext=path.extname(relative).toLowerCase();
    if (!ALLOWED.has(ext)) throw new Error("Unsupported file type: "+ext);
    if (!Number.isSafeInteger(item.size) || item.size < 0 || item.size > MAX_FILE) throw new Error("Invalid file size: "+relative);
    if (seen.has(relative)) throw new Error("Duplicate file path: "+relative);
    seen.add(relative); total += item.size;
    if (total > MAX_TOTAL) throw new Error("Project upload exceeds 1 GB");
    manifest.push({path:relative,size:item.size,sha256:typeof item.sha256==="string"?item.sha256:null,uploaded:false});
  }
  const id=randomUUID(), dir=path.join(ROOT,id);
  await fs.mkdir(dir,{recursive:true});
  const job={id,dir,manifest,status:"RECEIVING",createdAt:new Date().toISOString(),result:null};
  jobs.set(id,job);
  return job;
}
async function mergeJob(job) {
  const missing=job.manifest.filter(item=>!item.uploaded);
  if (missing.length) throw new Error("Files are still missing: "+missing.map(x=>x.path).slice(0,5).join(", "));
  const skeletonItems=job.manifest.filter(item=>[".spine",".json",".skel"].includes(path.extname(item.path).toLowerCase()));
  if (skeletonItems.length<2) throw Object.assign(new Error("At least two skeleton inputs are required"),{status:422});
  job.status="MERGING";
  const cli=process.env.SPINE_CLI||"/Applications/Spine.app/Contents/MacOS/Spine";
  const hasNative=skeletonItems.some(item=>[".spine",".skel"].includes(path.extname(item.path).toLowerCase()));
  if (hasNative) await assertSpineVersion(cli);
  const inputs=[];
  for (let index=0;index<skeletonItems.length;index++) {
    const item=skeletonItems[index];
    const file=path.join(job.dir,item.path);
    try {
      const normalized=await normalizeSkeletonInput({cli,inputPath:file,workspace:path.join(job.dir,"work",String(index))});
      inputs.push(...normalized.map(project=>({...project,sourcePath:item.path})));
    } catch(error) {
      throw Object.assign(new Error("Unable to normalize "+item.path+": "+error.message),{status:422});
    }
  }
  if (inputs.length<2) throw Object.assign(new Error("The selected inputs produced fewer than two skeletons"),{status:422});
  const assetItems=job.manifest.filter(item=>![".spine",".json",".skel"].includes(path.extname(item.path).toLowerCase()));
  const imageItems=assetItems.filter(item=>[".png",".jpg",".jpeg",".webp",".gif",".bmp",".tga"].includes(path.extname(item.path).toLowerCase()));
  const atlasItems=assetItems.filter(item=>item.path.toLowerCase().endsWith(".atlas") || item.path.toLowerCase().endsWith(".atlas.txt"));
  const extractedImagePaths=[];
  if (hasNative) {
    for (let atlasIndex=0;atlasIndex<atlasItems.length;atlasIndex++) {
      const atlas=atlasItems[atlasIndex];
      const atlasDirectory=path.posix.dirname(atlas.path.replaceAll("\\","/"));
      const related=inputs.filter(project=>{
        const sourceDirectory=path.posix.dirname(String(project.sourcePath||"").replaceAll("\\","/"));
        return sourceDirectory==="." || atlasDirectory===sourceDirectory || atlasDirectory.startsWith(sourceDirectory+"/");
      });
      if (!related.length) continue;
      const atlasPath=path.join(job.dir,atlas.path);
      const groups=new Map();
      for (const project of related) {
        const sourceDirectory=path.posix.dirname(String(project.sourcePath||"").replaceAll("\\","/"));
        const group=groups.get(sourceDirectory)||[];
        group.push(project);
        groups.set(sourceDirectory,group);
      }
      for (const [sourceDirectory,group] of groups) {
        const outputDirectory=path.join(job.dir,sourceDirectory,".sa-marge-atlas-unpacked",String(atlasIndex));
        const files=await unpackAtlas({
          cli,atlasPath,imagesDirectory:path.dirname(atlasPath),outputDirectory,
          projectPaths:group.map(project=>project.projectPath)
        });
        extractedImagePaths.push(...files.map(file=>path.relative(job.dir,file)));
      }
    }
  }
  const assetPlan=planAttachmentAssets(inputs,[...imageItems.map(item=>item.path),...extractedImagePaths]);
  if (assetPlan.missing.length) throw Object.assign(new Error("Attachment images could not be resolved safely: "+assetPlan.missing.slice(0,5).map(item=>item.project+"/"+item.slot+"/"+item.attachment+" ("+item.reason+")").join("; ")),{status:422});
  const merged=mergeSkeletons(assetPlan.projects);
  merged.json.skeleton.images="images/";
  const rootBones=merged.json.bones.filter(bone=>!bone.parent);
  const boneNames=new Set(merged.json.bones.map(bone=>bone.name));
  if (rootBones.length!==1 || rootBones[0].name!=="root") throw new Error("Unified merge validation failed: output must contain exactly one root bone.");
  for (const bone of merged.json.bones) if (bone.parent && !boneNames.has(bone.parent)) throw new Error("Unified merge validation failed: missing parent bone "+bone.parent);
  for (const slot of merged.json.slots) if (!boneNames.has(slot.bone)) throw new Error("Unified merge validation failed: slot references missing bone "+slot.bone);
  const outputDir=path.join(job.dir,"output");
  await fs.rm(outputDir,{recursive:true,force:true});
  await fs.mkdir(outputDir,{recursive:true});
  const outputJson=path.join(outputDir,"SA-Marge-unified-skeleton.json");
  await fs.writeFile(outputJson,JSON.stringify(merged.json,null,2));
  const duplicates=findImageDuplicates(imageItems);
  const imagesRoot=path.join(outputDir,"images");
  await fs.mkdir(imagesRoot,{recursive:true});
  for (const item of assetPlan.copies) {
    const source=path.join(job.dir,item.sourcePath), destination=path.join(imagesRoot,item.outputPath);
    await fs.copyFile(source,destination);
  }
  const assetRoot=path.join(outputDir,"source-assets");
  await fs.mkdir(assetRoot,{recursive:true});
  for (const item of assetItems) {
    const source=path.join(job.dir,item.path), destination=path.join(assetRoot,item.path);
    await fs.mkdir(path.dirname(destination),{recursive:true});
    await fs.copyFile(source,destination);
  }
  let nativeProject=null, atlasResult=null;
  if (hasNative) {
    nativeProject=await createUnifiedSpineProject({cli,jsonPath:outputJson,outputPath:path.join(outputDir,"SA-Marge-unified.spine")});
    if (assetPlan.copies.length) {
      atlasResult=await packUnifiedAtlas({cli,imagesDirectory:imagesRoot,outputDirectory:outputDir,projectPath:nativeProject.projectPath});
    }
  }
  const report={
    status:"UNIFIED_JSON_SKELETON_PASS",skeletonCount:1,sourceSkeletonCount:inputs.length,
    sourceFiles:skeletonItems.map(item=>item.path),outputProject:nativeProject?path.basename(nativeProject.projectPath):path.basename(outputJson),
    nativeProjectCreated:Boolean(nativeProject),
    textureStatus:atlasResult?"ATTACHMENT_PATHS_RECONCILED_AND_ATLAS_PACKED":"ATTACHMENT_PATHS_RECONCILED_ATLAS_PACK_SKIPPED_OR_PENDING",
    attachmentImagesResolved:assetPlan.copies.length,
    atlasPacked:Boolean(atlasResult),atlasFile:atlasResult?path.basename(atlasResult.atlasPath):null,atlasPages:atlasResult?.pages||[],
    bones:merged.json.bones.length,slots:merged.json.slots.length,skins:merged.json.skins.length,
    animations:Object.keys(merged.json.animations).length,sourceAssetFiles:imageItems.length,
    identicalImageGroups:duplicates,warnings:merged.warnings,manifest:merged.manifest,
    validation:{oneRoot:true,parentReferences:true,slotBoneReferences:true,attachmentPathsResolved:true,atlasPacked:hasNative?Boolean(atlasResult):false},
    nativeFormats:hasNative?"Native .spine/.skel inputs were normalized through Spine CLI, structurally merged as JSON into one skeleton, and imported into a new .spine project.":"No native source formats were supplied.",
    spineCliInfo:nativeProject?.info||null
  };
  await fs.writeFile(path.join(outputDir,"merge-report.json"),JSON.stringify(report,null,2));
  const zipPath=path.join(job.dir,"SA-Marge-merged-project.zip");
  if (process.platform==="darwin") {
    await run("/usr/bin/ditto",["-c","-k","--sequesterRsrc","--keepParent",outputDir,zipPath],120000);
  } else {
    await run("zip",["-qr",zipPath,"."],120000,{cwd:outputDir});
  }
  job.status="COMPLETED";job.result={downloadUrl:"/v1/jobs/"+job.id+"/download",report};
  return job.result;
}

const server=http.createServer(async(req,res)=>{
  try {
    if (!cors(req,res)) return send(res,403,{error:{code:"ORIGIN_DENIED",message:"Origin is not allowed"}});
    const host=(req.headers.host||"").split(":")[0];
    if (!["127.0.0.1","localhost","[::1]"].includes(host)) return send(res,403,{error:{code:"HOST_DENIED",message:"Loopback host required"}});
    if (req.method==="OPTIONS") {res.writeHead(204);return res.end();}
    const url=new URL(req.url,"http://127.0.0.1");
    if (req.method==="GET" && url.pathname==="/v1/health") return send(res,200,{name:"SA-Marge Local Agent",version:"0.1.0",paired:pairing.paired,platform:process.platform,remoteView:{required:true,connected:false,reason:"Symbiotyc RemoteView connector is not available in this build"}});
    if (req.method==="POST" && url.pathname==="/v1/pair") {
      if (pairing.paired) return send(res,409,{error:{code:"ALREADY_PAIRED",message:"Agent is already paired"}});
      if (pairing.locked) return send(res,429,{error:{code:"PAIRING_LOCKED",message:"Too many invalid pairing attempts. Restart the local agent to issue a new one-time code."}});
      const body=await jsonBody(req);
      const result=pairing.verify(body.code);
      if (result.status==="invalid") return send(res,401,{error:{code:"PAIRING_FAILED",message:"Invalid one-time pairing code"}});
      if (result.status==="locked") return send(res,429,{error:{code:"PAIRING_LOCKED",message:"Too many invalid pairing attempts. Restart the local agent to issue a new one-time code."}});
      if (result.status==="already-paired") return send(res,409,{error:{code:"ALREADY_PAIRED",message:"Agent is already paired"}});
      return send(res,200,{token:TOKEN});
    }
    if (!pairing.paired || !authorized(req)) return send(res,401,{error:{code:"UNAUTHORIZED",message:"Pair this local agent first"}});
    if (req.method==="POST" && url.pathname==="/v1/jobs/from-catbox") {
      const body=await jsonBody(req);
      if (!Array.isArray(body.files) || !body.files.length || body.files.length>100) throw Object.assign(new Error("Provide between 1 and 100 Catbox file links"),{status:422});
      const downloaded=[];
      let total=0;
      for (const entry of body.files) {
        if (!entry || typeof entry.url!=="string" || typeof entry.path!=="string") throw Object.assign(new Error("Each Catbox entry requires url and path"),{status:422});
        const relative=safeRelativePath(entry.path);
        const ext=path.extname(relative).toLowerCase();
        if (!ALLOWED.has(ext)) throw Object.assign(new Error("Unsupported file type: "+ext),{status:422});
        const file=await downloadCatboxFile(entry.url);
        total+=file.data.length;
        if (total>MAX_TOTAL) throw Object.assign(new Error("Catbox import exceeds 1 GB"),{status:413});
        downloaded.push({path:relative,data:file.data,sha256:createHash("sha256").update(file.data).digest("hex")});
      }
      const job=await createJob({files:downloaded.map(file=>({path:file.path,size:file.data.length,sha256:file.sha256}))});
      for (const file of downloaded) {
        const destination=path.join(job.dir,file.path);
        await fs.mkdir(path.dirname(destination),{recursive:true});
        await fs.writeFile(destination,file.data,{flag:"wx"});
        const item=job.manifest.find(entry=>entry.path===file.path);
        item.uploaded=true;
      }
      return send(res,201,{id:job.id,status:job.status,files:job.manifest.length,source:"catbox"});
    }
    if (req.method==="POST" && url.pathname==="/v1/jobs") {
      const job=await createJob(await jsonBody(req));
      return send(res,201,{id:job.id,status:job.status,files:job.manifest.length});
    }
    const match=url.pathname.match(/^\/v1\/jobs\/([0-9a-f-]+)(?:\/(file|merge|download))?$/);
    if (!match) return send(res,404,{error:{code:"NOT_FOUND",message:"Endpoint not found"}});
    const job=jobs.get(match[1]);
    if (!job) return send(res,404,{error:{code:"JOB_NOT_FOUND",message:"Job not found"}});
    if (req.method==="PUT" && match[2]==="file") {
      const relative=safeRelativePath(url.searchParams.get("path")||"");
      const item=job.manifest.find(file=>file.path===relative);
      if (!item) return send(res,404,{error:{code:"FILE_NOT_IN_MANIFEST",message:"File is not in the manifest"}});
      const chunks=[];let size=0;
      for await (const chunk of req) {size+=chunk.length;if(size>MAX_FILE) return send(res,413,{error:{code:"FILE_TOO_LARGE",message:"File exceeds 128 MB"}});chunks.push(chunk);}
      const data=Buffer.concat(chunks);
      if (data.length!==item.size) return send(res,422,{error:{code:"SIZE_MISMATCH",message:"Uploaded file size does not match manifest"}});
      const digest=createHash("sha256").update(data).digest("hex");
      if (item.sha256 && digest!==item.sha256) return send(res,422,{error:{code:"HASH_MISMATCH",message:"Uploaded file hash does not match manifest"}});
      const destination=path.join(job.dir,relative);
      await fs.mkdir(path.dirname(destination),{recursive:true});
      await fs.writeFile(destination,data,{flag:"wx"});
      item.uploaded=true;item.sha256=digest;
      return send(res,200,{path:relative,uploaded:true,sha256:digest});
    }
    if (req.method==="POST" && match[2]==="merge") {
      const result=await mergeJob(job);
      return send(res,200,result);
    }
    if (req.method==="GET" && match[2]==="download") {
      if (job.status!=="COMPLETED") return send(res,409,{error:{code:"NOT_READY",message:"Merge is not complete"}});
      const file=path.join(job.dir,"SA-Marge-merged-project.zip");
      res.writeHead(200,{"content-type":"application/zip","content-disposition":'attachment; filename="SA-Marge-merged-project.zip"',"content-length":(await fs.stat(file)).size});
      return createReadStream(file).pipe(res);
    }
    return send(res,405,{error:{code:"METHOD_NOT_ALLOWED",message:"Method not allowed"}});
  } catch(error) {
    const status=error.status||500;
    send(res,status,{error:{code:"AGENT_ERROR",message:status===500?"Local operation failed":error.message}});
  }
});
await fs.mkdir(ROOT,{recursive:true});
server.listen(PORT,"127.0.0.1",()=> {
  process.stdout.write("SA-Marge Local Agent listening on http://127.0.0.1:"+PORT+"\n");
  process.stdout.write("One-time pairing code: "+PAIR_CODE+"\n");
  process.stdout.write("Spine CLI: "+(process.env.SPINE_CLI||"/Applications/Spine.app/Contents/MacOS/Spine")+"\n");
});
