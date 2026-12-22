const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "tga"]);
export function isImageFile(name) {
  const extension = String(name).split(".").pop().toLowerCase();
  return IMAGE_EXTENSIONS.has(extension);
}
export function groupSpineFolderFiles(files) {
  const groups = new Map();
  for (const file of files || []) {
    const relative = file.webkitRelativePath || file.name;
    const parts = relative.split("/").filter(Boolean);
    const folderName = parts.length > 1 ? parts[0] : (file.webkitRelativePath ? parts[0] : "Выбранные файлы");
    if (!groups.has(folderName)) groups.set(folderName, {name: folderName, files: [], spineFiles: [], images: [], jsonFiles: []});
    const group = groups.get(folderName);
    group.files.push(file);
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".spine") || lower.endsWith(".skel")) group.spineFiles.push(file);
    else if (isImageFile(file.name)) group.images.push(file);
    else if (lower.endsWith(".json")) group.jsonFiles.push(file);
  }
  return [...groups.values()].filter(group => group.spineFiles.length || group.jsonFiles.length);
}
