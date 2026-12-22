import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {parseSpineVersion, assertSpineVersion, normalizeSkeletonInput, createUnifiedSpineProject} from "../src/spine-cli.js";

test("parses exact Spine editor version", () => {
  assert.equal(parseSpineVersion("Spine 4.3.26"), "4.3.26");
  assert.equal(parseSpineVersion("Spine 4.3.25"), "4.3.25");
  assert.equal(parseSpineVersion("not a version"), null);
});

test("requires Spine CLI 4.3.26", async () => {
  await assert.rejects(assertSpineVersion("/fake/Spine", async () => ({stdout:"Spine 4.3.25",stderr:""})), /4\.3\.26 is required/);
});

test("normalizes a JSON skeleton without invoking Spine CLI", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-json-"));
  const inputPath = path.join(dir, "one.json");
  await fs.writeFile(inputPath, JSON.stringify({bones:[{name:"root"}]}));
  const projects = await normalizeSkeletonInput({cli:"/unused",inputPath,workspace:path.join(dir,"work"),run:async()=>{throw new Error("CLI must not run for JSON");}});
  assert.equal(projects.length,1);
  assert.equal(projects[0].json.bones[0].name,"root");
});

test("imports binary .skel into a temporary project before JSON export", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-skel-"));
  const inputPath = path.join(dir, "binary.skel");
  await fs.writeFile(inputPath, "binary");
  const calls = [];
  const run = async (_cli,args) => {
    calls.push(args);
    if (args[0] === "-i" && args[1] === inputPath) await fs.writeFile(args[args.indexOf("-o")+1], "project");
    if (args.includes("-e")) {
      const out = args[args.indexOf("-o")+1];
      await fs.writeFile(path.join(out,"binary.json"), JSON.stringify({bones:[{name:"root"}]}));
    }
    return {stdout:"",stderr:""};
  };
  const projects = await normalizeSkeletonInput({cli:"/fake/Spine",inputPath,workspace:path.join(dir,"work"),run});
  assert.equal(projects.length,1);
  assert.deepEqual(calls[0].slice(0,5),["-i",inputPath,"-o",path.join(dir,"work","binary.imported.spine"),"-r"]);
  assert.deepEqual(calls[1],["-i",path.join(dir,"work","binary.imported.spine"),"-o",path.join(dir,"work","json-export"),"-e","json"]);
});

test("exports native .spine project to JSON", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-spine-"));
  const inputPath = path.join(dir, "native.spine");
  await fs.writeFile(inputPath, "project");
  const run = async (_cli,args) => {
    const out = args[args.indexOf("-o")+1];
    await fs.writeFile(path.join(out,"native.json"), JSON.stringify({bones:[{name:"root"}]}));
    return {stdout:"",stderr:""};
  };
  const projects = await normalizeSkeletonInput({cli:"/fake/Spine",inputPath,workspace:path.join(dir,"work"),run});
  assert.equal(projects.length,1);
  assert.equal(projects[0].json.bones[0].name,"root");
});

test("creates and inspects the final unified .spine project", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-output-"));
  const jsonPath = path.join(dir,"merged.json");
  const outputPath = path.join(dir,"merged.spine");
  await fs.writeFile(jsonPath, "{}");
  const calls = [];
  const run = async (_cli,args) => {
    calls.push(args);
    if (args.includes("-r")) await fs.writeFile(args[args.indexOf("-o")+1], "project");
    return {stdout:"Project info: Spine 4.3.26",stderr:""};
  };
  const result = await createUnifiedSpineProject({cli:"/fake/Spine",jsonPath,outputPath,run});
  assert.equal(result.projectPath,outputPath);
  assert.match(result.info,/Spine 4\.3\.26/);
  assert.deepEqual(calls[0],["-i",jsonPath,"-o",outputPath,"-r","SA-Marge"]);
  assert.deepEqual(calls[1],["-i",outputPath]);
});


test("unpacks source atlas files with the originating project context", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-atlas-unpack-"));
  const atlasPath = path.join(dir,"source.atlas");
  const imagesDirectory = path.join(dir,"images");
  const outputDirectory = path.join(dir,"unpacked");
  const projectPath = path.join(dir,"source.spine");
  await fs.mkdir(imagesDirectory);
  await fs.writeFile(atlasPath,"atlas");
  await fs.writeFile(projectPath,"project");
  const calls = [];
  const {unpackAtlas} = await import("../src/spine-cli.js");
  const files = await unpackAtlas({cli:"/fake/Spine",atlasPath,imagesDirectory,outputDirectory,projectPaths:[projectPath],run:async(_cli,args)=>{
    calls.push(args);
    await fs.writeFile(path.join(outputDirectory,"region.png"),"png");
    return {stdout:"",stderr:""};
  }});
  assert.deepEqual(calls[0],["-i",imagesDirectory,"-o",outputDirectory,"-j",projectPath,"-c",atlasPath]);
  assert.deepEqual(files.map(file=>path.basename(file)),["region.png"]);
});

test("packs a unified atlas using the final project for mesh-aware packing", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-atlas-pack-"));
  const imagesDirectory = path.join(dir,"images");
  const outputDirectory = path.join(dir,"output");
  const projectPath = path.join(outputDirectory,"SA-Marge-unified.spine");
  await fs.mkdir(imagesDirectory);
  await fs.mkdir(outputDirectory);
  await fs.writeFile(projectPath,"project");
  const calls = [];
  const {packUnifiedAtlas} = await import("../src/spine-cli.js");
  const result = await packUnifiedAtlas({cli:"/fake/Spine",imagesDirectory,outputDirectory,projectPath,run:async(_cli,args)=>{
    calls.push(args);
    await fs.writeFile(path.join(outputDirectory,"SA-Marge.atlas"),"atlas");
    await fs.writeFile(path.join(outputDirectory,"SA-Marge.png"),"page");
    return {stdout:"",stderr:""};
  }});
  assert.deepEqual(calls[0],["-i",imagesDirectory,"-j",projectPath,"-o",outputDirectory,"-p","SA-Marge"]);
  assert.equal(result.atlasPath,path.join(outputDirectory,"SA-Marge.atlas"));
  assert.deepEqual(result.pages,["SA-Marge.png"]);
});


test("does not accept stale atlas unpack output after a failed CLI run", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-atlas-stale-unpack-"));
  const outputDirectory = path.join(dir,"unpacked");
  await fs.mkdir(outputDirectory);
  await fs.writeFile(path.join(outputDirectory,"stale.png"),"old");
  const {unpackAtlas} = await import("../src/spine-cli.js");
  await assert.rejects(unpackAtlas({cli:"/fake/Spine",atlasPath:path.join(dir,"source.atlas"),imagesDirectory:dir,outputDirectory,run:async()=>({stdout:"",stderr:""})}),/produced no image regions/i);
});

test("does not accept stale atlas pages after a failed CLI pack", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sa-marge-atlas-stale-pack-"));
  const imagesDirectory = path.join(dir,"images");
  const outputDirectory = path.join(dir,"output");
  const projectPath = path.join(dir,"output","SA-Marge-unified.spine");
  await fs.mkdir(imagesDirectory);
  await fs.mkdir(outputDirectory);
  await fs.writeFile(projectPath,"project");
  await fs.writeFile(path.join(outputDirectory,"SA-Marge.atlas"),"old");
  await fs.writeFile(path.join(outputDirectory,"SA-Marge.png"),"old");
  const {packUnifiedAtlas} = await import("../src/spine-cli.js");
  await assert.rejects(packUnifiedAtlas({cli:"/fake/Spine",imagesDirectory,outputDirectory,projectPath,run:async()=>({stdout:"",stderr:""})}),/did not create the expected atlas/i);
});
