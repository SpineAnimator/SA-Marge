import path from "node:path";
import {createHash} from "node:crypto";

const IMAGE_EXTENSIONS = [".png",".jpg",".jpeg",".webp",".gif",".bmp",".tga"];
const clone = value => JSON.parse(JSON.stringify(value));
const object = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const normalize = value => String(value || "").replaceAll("\\", "/").replace(/^\.\//, "");
const basenameWithoutExtension = value => path.posix.basename(value, path.posix.extname(value)).toLowerCase();
function outputAssetName(sourcePath) {
  const extension = path.posix.extname(sourcePath).toLowerCase();
  const originalStem = path.posix.basename(sourcePath, path.posix.extname(sourcePath));
  const safeStem = originalStem.replace(/[^a-z0-9_-]/gi, "_").slice(0, 64) || "image";
  const fingerprint = createHash("sha256").update(sourcePath).digest("hex").slice(0, 16);
  return safeStem + "-" + fingerprint + extension;
}

function candidatesFor(sourcePath, attachmentPath) {
  const raw = normalize(attachmentPath);
  if (!raw || raw.startsWith("/") || /^[a-z]:/i.test(raw) || raw.split("/").includes("..")) return [];
  const directory = path.posix.dirname(normalize(sourcePath || ""));
  const hasExtension = Boolean(path.posix.extname(raw));
  const names = hasExtension ? [raw] : IMAGE_EXTENSIONS.map(extension => raw + extension);
  const candidates = new Set();
  for (const name of names) {
    candidates.add(path.posix.normalize(path.posix.join(directory === "." ? "" : directory, name)));
  }
  return [...candidates];
}

function collectAttachmentRecords(project) {
  const skins = Array.isArray(project.json.skins)
    ? project.json.skins
    : Object.entries(object(project.json.skins)).map(([name, attachments]) => ({name, attachments}));
  const records = [];
  for (const skin of skins) {
    for (const [slotName, attachments] of Object.entries(object(skin.attachments))) {
      for (const [attachmentName, attachmentValue] of Object.entries(object(attachments))) {
        const attachment = object(attachmentValue);
        const type = attachment.type || "region";
        if (!["region","mesh","weightedmesh","linkedmesh"].includes(type)) continue;
        if (type === "linkedmesh" && !attachment.path) continue;
        const requested = attachment.path || attachmentName;
        records.push({skinName:skin.name || "default",slotName,attachmentName,attachment,requested});
      }
    }
  }
  return records;
}

export function planAttachmentAssets(projects, assetPaths) {
  const assets = [...new Set((assetPaths || []).map(normalize))].filter(Boolean);
  const rewritten = projects.map(project => ({...project, json:clone(project.json)}));
  const copies = new Map();
  const missing = [];

  for (let projectIndex = 0; projectIndex < rewritten.length; projectIndex++) {
    const project = rewritten[projectIndex];
    for (const record of collectAttachmentRecords(project)) {
      const candidates = candidatesFor(project.sourcePath, record.requested);
      let matches = assets.filter(asset => candidates.includes(asset));
      if (!matches.length) {
        const stem = basenameWithoutExtension(record.requested);
        const sourceDirectory = path.posix.dirname(normalize(project.sourcePath || ""));
        const scopedAssets = sourceDirectory && sourceDirectory !== "."
          ? assets.filter(asset => asset.startsWith(sourceDirectory + "/"))
          : assets;
        matches = scopedAssets.filter(asset => basenameWithoutExtension(asset) === stem && IMAGE_EXTENSIONS.includes(path.posix.extname(asset).toLowerCase()));
        if (!matches.length && projects.length === 1 && scopedAssets.length !== assets.length) {
          matches = assets.filter(asset => basenameWithoutExtension(asset) === stem && IMAGE_EXTENSIONS.includes(path.posix.extname(asset).toLowerCase()));
        }
      }
      matches = [...new Set(matches)];
      if (matches.length !== 1) {
        missing.push({
          project:project.name || project.sourcePath || "Project " + (projectIndex + 1),
          skin:record.skinName,slot:record.slotName,attachment:record.attachmentName,
          requested:record.requested,
          reason:matches.length ? "ambiguous image match: " + matches.join(", ") : "no matching image file after source-relative and atlas extraction lookup"
        });
        continue;
      }
      const sourcePath = matches[0];
      const outputPath = outputAssetName(sourcePath);
      copies.set(sourcePath, {sourcePath,outputPath});
      record.attachment.path = outputPath;
    }
  }
  return {projects:rewritten,copies:[...copies.values()],missing};
}
