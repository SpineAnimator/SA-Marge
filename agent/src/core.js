import path from "node:path";

const IMAGE_EXTENSIONS = new Set([".png",".jpg",".jpeg",".webp",".gif",".bmp",".tga"]);
export function safeRelativePath(input) {
  if (typeof input !== "string" || !input || input.includes("\0")) throw new Error("Invalid file path");
  const normalized = input.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) throw new Error("Absolute paths are not allowed");
  const parts = normalized.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) throw new Error("Unsafe relative path");
  return parts.join(path.sep);
}
export function findImageDuplicates(files) {
  const groups = new Map();
  for (const file of files) {
    if (!IMAGE_EXTENSIONS.has(path.extname(file.path).toLowerCase()) || !file.sha256) continue;
    const list = groups.get(file.sha256) || [];
    list.push(file.path);
    groups.set(file.sha256, list);
  }
  return [...groups.values()].filter(group => group.length > 1);
}
export function buildImportArgs(projectFiles, outputFile) {
  if (!Array.isArray(projectFiles) || projectFiles.length < 2) throw new Error("At least two .spine projects are required");
  if (!projectFiles.every(file => typeof file === "string" && [".spine",".json",".skel"].includes(path.extname(file).toLowerCase()))) {
    throw new Error("Only .spine, .json or .skel skeleton inputs can be imported by this operation");
  }
  const args = [];
  for (const input of projectFiles) args.push("-i", input, "-o", outputFile, "-r");
  return args;
}
