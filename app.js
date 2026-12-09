import {mergeSkeletons} from "./src/merger.js";
import {groupSpineFolderFiles} from "./src/selection.js";
const $ = selector => document.querySelector(selector);
const projects = [];
const folderProjects = [];
let folderSequence = 0;
const setStatus = (message, warning = false) => { $("#status").textContent = message; $("#status").classList.toggle("warning", warning); };
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
function render() {
  $("#count").textContent = folderProjects.length + " папок · " + projects.length + " JSON";
  $("#merge").disabled = projects.length < 2;
  $("#clear").disabled = !projects.length && !folderProjects.length;
  const folderRows = folderProjects.map(folder => {
    const jsonReady = folder.jsonFiles.length > 0;
    return '<div class="project"><div><strong>📁 ' + escapeHtml(folder.name) + '</strong><small>' + folder.spineFiles.length + ' .spine · ' + folder.images.length + ' изображений · ' + folder.files.length + ' файлов</small><small class="' + (jsonReady ? "" : "warning") + '">' + (jsonReady ? "Есть JSON-экспорт" : "Проект выбран; для слияния нужен Spine CLI") + '</small></div><button class="remove" data-folder-remove="' + folder.id + '" aria-label="Удалить папку">×</button></div>';
  }).join("");
  const jsonRows = projects.map((project, index) => '<div class="project"><div><strong>' + escapeHtml(project.name) + '</strong><small>' + project.json.bones.length + ' bones · ' + Object.keys(project.json.animations || {}).length + ' animations · JSON</small></div><button class="remove" data-remove="' + index + '" aria-label="Удалить">×</button></div>').join("");
  $("#projects").innerHTML = folderRows + jsonRows || '<p class="empty">Пока нет добавленных проектов.</p>';
  if (!projects.length && folderProjects.length) setStatus("Папки .spine и изображения выбраны. Для реального объединения .spine нужен локальный Spine CLI; GitHub Pages не может запускать настольный редактор.", true);
}
async function addJson(file, displayName) {
  try {
    const json = JSON.parse(await file.text());
    if (!Array.isArray(json.bones)) throw new Error("Это не экспорт скелета Spine JSON: отсутствует bones.");
    projects.push({name: displayName || file.name.replace(/\\.json$/i, ""), json});
    render();
  } catch (error) { setStatus(file.name + ": " + error.message, true); }
}
async function addFolderFiles(fileList) {
  const groups = groupSpineFolderFiles([...fileList]);
  if (!groups.length) { setStatus("В выбранных папках не найдены файлы .spine или JSON.", true); return; }
  for (const group of groups) {
    const folder = {...group, id: ++folderSequence};
    folderProjects.push(folder);
    for (const file of group.jsonFiles) await addJson(file, group.name + " / " + file.name);
  }
  render();
  const spineCount = groups.reduce((sum, group) => sum + group.spineFiles.length, 0);
  const imageCount = groups.reduce((sum, group) => sum + group.images.length, 0);
  setStatus("Добавлено папок: " + groups.length + "; файлов .spine: " + spineCount + "; изображений: " + imageCount + ".");
  if (spineCount && !projects.length) setStatus("Папки выбраны корректно. Для чтения и слияния самих .spine-проектов подключим Spine CLI; одного браузерного GitHub Pages для этого недостаточно.", true);
}
async function addFiles(fileList) {
  for (const file of [...fileList]) {
    if (file.name.toLowerCase().endsWith(".zip")) {
      if (!window.JSZip) { setStatus("ZIP-модуль не загрузился.", true); continue; }
      try {
        const zip = await window.JSZip.loadAsync(file);
        const entries = Object.values(zip.files).filter(entry => !entry.dir);
        const virtualFiles = [];
        for (const entry of entries) {
          const blob = await entry.async("blob");
          const segments = entry.name.split("/");
          const virtual = new File([blob], segments.at(-1), {type: blob.type});
          Object.defineProperty(virtual, "webkitRelativePath", {value: entry.name});
          virtualFiles.push(virtual);
        }
        await addFolderFiles(virtualFiles);
      } catch (error) { setStatus("Не удалось прочитать " + file.name + ": " + error.message, true); }
    } else if (file.name.toLowerCase().endsWith(".json")) await addJson(file);
    else if (file.name.toLowerCase().endsWith(".spine")) {
      folderProjects.push({id: ++folderSequence, name: file.name, files: [file], spineFiles: [file], images: [], jsonFiles: []});
      render();
      setStatus("Файл .spine принят. Для разбора проекта и его текстур требуется Spine CLI.", true);
    }
  }
}
$("#folders").addEventListener("change", event => { addFolderFiles(event.target.files); event.target.value = ""; });
for (const id of ["archives", "jsonFiles"]) $("#" + id).addEventListener("change", event => { addFiles(event.target.files); event.target.value = ""; });
$("#projects").addEventListener("click", event => {
  const folderButton = event.target.closest("[data-folder-remove]");
  const jsonButton = event.target.closest("[data-remove]");
  if (folderButton) {
    const folder = folderProjects.find(item => item.id === Number(folderButton.dataset.folderRemove));
    if (folder) {
      const names = new Set(folder.jsonFiles.map(file => file.name));
      folderProjects.splice(folderProjects.indexOf(folder), 1);
      for (let i = projects.length - 1; i >= 0; i--) if (projects[i].name.startsWith(folder.name + " / ") && names.has(projects[i].name.split(" / ").at(-1))) projects.splice(i, 1);
    }
    render();
  } else if (jsonButton) { projects.splice(Number(jsonButton.dataset.remove), 1); render(); }
});
$("#clear").addEventListener("click", () => { projects.length = 0; folderProjects.length = 0; render(); $("#report").hidden = true; setStatus(""); });
$("#drop").addEventListener("dragover", event => { event.preventDefault(); $("#drop").classList.add("over"); });
$("#drop").addEventListener("dragleave", () => $("#drop").classList.remove("over"));
$("#drop").addEventListener("drop", event => { event.preventDefault(); $("#drop").classList.remove("over"); addFolderFiles(event.dataTransfer.files); });
$("#merge").addEventListener("click", async () => {
  try {
    setStatus("Объединение JSON-экспортов…");
    const result = mergeSkeletons(projects);
    const zip = new window.JSZip();
    zip.file("merged-skeleton.json", JSON.stringify(result.json, null, 2));
    zip.file("merge-report.json", JSON.stringify({projects: result.manifest, warnings: result.warnings}, null, 2));
    const blob = await zip.generateAsync({type: "blob"});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "SA-Marge-merged-project.zip"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $("#report").hidden = false;
    $("#report").innerHTML = '<h3>JSON-объединение завершено</h3><ul>' + result.manifest.map(item => '<li>' + escapeHtml(item.project) + ': ' + item.bones + ' bones, ' + item.slots + ' slots, ' + item.animations + ' animations</li>').join("") + result.warnings.map(item => '<li class="warning">' + escapeHtml(item) + '</li>').join("") + '</ul>';
    setStatus("ZIP с JSON сформирован. Проверьте результат в Spine Editor 4.3.26.");
  } catch (error) { setStatus(error.message, true); }
});
