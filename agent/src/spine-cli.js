import fs from "node:fs/promises";
import path from "node:path";

const runDefault = async (command, args, timeout=600000) => {
  const {execFile} = await import("node:child_process");
  const {promisify} = await import("node:util");
  return promisify(execFile)(command, args, {timeout, maxBuffer:16*1024*1024, windowsHide:true});
};

export function parseSpineVersion(output) {
  const match = String(output || "").match(/(?:Spine\s*)?(\d+\.\d+\.\d+)/i);
  return match ? match[1] : null;
}

export async function assertSpineVersion(cli, run=runDefault) {
  const result = await run(cli, ["-v"], 30000);
  const version = parseSpineVersion(result.stdout + "\n" + result.stderr);
  if (version !== "4.3.26") {
    throw new Error("Spine CLI 4.3.26 is required; detected " + (version || "unknown") + ".");
  }
  return version;
}

async function collectJsonFiles(directory) {
  const found = [];
  async function walk(current) {
    for (const entry of await fs.readdir(current, {withFileTypes:true})) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".json")) found.push(full);
    }
  }
  await walk(directory);
  return found.sort();
}

export async function normalizeSkeletonInput({cli, inputPath, workspace, run=runDefault}) {
  const extension = path.extname(inputPath).toLowerCase();
  if (extension === ".json") {
    const json = JSON.parse(await fs.readFile(inputPath, "utf8"));
    if (!Array.isArray(json.bones) || !json.bones.length) throw new Error("JSON input does not contain a Spine skeleton: " + inputPath);
    return [{name:path.basename(inputPath), json, sourcePath:inputPath, projectPath:null}];
  }
  if (![".spine", ".skel"].includes(extension)) throw new Error("Unsupported Spine skeleton format: " + extension);

  await fs.mkdir(workspace, {recursive:true});
  let projectPath = inputPath;
  if (extension === ".skel") {
    projectPath = path.join(workspace, path.basename(inputPath, extension) + ".imported.spine");
    await run(cli, ["-i", inputPath, "-o", projectPath, "-r", path.basename(inputPath, extension)]);
    await fs.access(projectPath);
  }

  const exportDir = path.join(workspace, "json-export");
  await fs.mkdir(exportDir, {recursive:true});
  await run(cli, ["-i", projectPath, "-o", exportDir, "-e", "json"]);
  const jsonFiles = await collectJsonFiles(exportDir);
  const projects = [];
  for (const file of jsonFiles) {
    const json = JSON.parse(await fs.readFile(file, "utf8"));
    if (Array.isArray(json.bones) && json.bones.length) projects.push({name:path.basename(inputPath) + "::" + path.basename(file), json, sourcePath:inputPath, projectPath});
  }
  if (!projects.length) throw new Error("Spine CLI exported no skeleton JSON from " + inputPath);
  return projects;
}

export async function createUnifiedSpineProject({cli, jsonPath, outputPath, run=runDefault}) {
  await run(cli, ["-i", jsonPath, "-o", outputPath, "-r", "SA-Marge"]);
  await fs.access(outputPath);
  const info = await run(cli, ["-i", outputPath], 120000);
  return {projectPath:outputPath, info:info.stdout || info.stderr || ""};
}


async function collectImageFiles(directory) {
  const found = [];
  const extensions = new Set([".png",".jpg",".jpeg",".webp",".gif",".bmp",".tga"]);
  async function walk(current) {
    for (const entry of await fs.readdir(current, {withFileTypes:true})) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) found.push(full);
    }
  }
  await walk(directory);
  return found.sort();
}

export async function unpackAtlas({cli, atlasPath, imagesDirectory, outputDirectory, projectPaths=[], run=runDefault}) {
  await fs.rm(outputDirectory,{recursive:true,force:true});
  await fs.mkdir(outputDirectory,{recursive:true});
  const args=["-i",imagesDirectory,"-o",outputDirectory];
  for (const projectPath of [...new Set(projectPaths.filter(Boolean))]) args.push("-j",projectPath);
  args.push("-c",atlasPath);
  await run(cli,args,600000);
  const files=await collectImageFiles(outputDirectory);
  if (!files.length) throw new Error("Spine CLI atlas unpack produced no image regions: "+atlasPath);
  return files;
}

export async function packUnifiedAtlas({cli, imagesDirectory, outputDirectory, projectPath, name="SA-Marge", run=runDefault}) {
  const entriesBefore=await fs.readdir(outputDirectory);
  for (const entry of entriesBefore) {
    const lower=entry.toLowerCase();
    if (entry===name+".atlas" || (entry.startsWith(name) && [".png",".jpg",".jpeg",".webp"].some(extension=>lower.endsWith(extension)))) {
      await fs.rm(path.join(outputDirectory,entry),{force:true});
    }
  }
  const args=["-i",imagesDirectory,"-j",projectPath,"-o",outputDirectory,"-p",name];
  await run(cli,args,600000);
  const entries=await fs.readdir(outputDirectory);
  const atlasName=name+".atlas";
  if (!entries.includes(atlasName)) throw new Error("Spine CLI did not create the expected atlas file: "+atlasName);
  const pages=entries.filter(entry=>entry.startsWith(name) && [".png",".jpg",".jpeg",".webp"].some(extension=>entry.toLowerCase().endsWith(extension))).sort();
  if (!pages.length) throw new Error("Spine CLI created an atlas without page images: "+atlasName);
  return {atlasPath:path.join(outputDirectory,atlasName),pages};
}
