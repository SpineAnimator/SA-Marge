import {mergeSkeletons} from "./src/merger.js";
const $ = selector => document.querySelector(selector);
const projects = [];
const setStatus = (message, warning = false) => { $("#status").textContent = message; $("#status").classList.toggle("warning", warning); };
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
function render() {
  $("#count").textContent = projects.length;
  $("#merge").disabled = projects.length < 2;
  $("#clear").disabled = !projects.length;
  $("#projects").innerHTML = projects.length ? projects.map((project, index) => '<div class="project"><div><strong>' + escapeHtml(project.name) + '</strong><small>' + project.json.bones.length + ' bones · ' + Object.keys(project.json.animations || {}).length + ' animations</small></div><button class="remove" data-remove="' + index + '" aria-label="Удалить">×</button></div>').join("") : '<p class="empty">Пока нет добавленных проектов.</p>';
}
async function addJson(file, displayName) {
  try {
    const json = JSON.parse(await file.text());
    if (!Array.isArray(json.bones)) throw new Error("Это не Spine JSON: отсутствует bones.");
    projects.push({name: displayName || file.name.replace(/\\.json$/i, ""), json});
    render();
  } catch (error) { setStatus(file.name + ": " + error.message, true); }
}
async function addFiles(fileList) {
  for (const file of [...fileList]) {
    if (file.name.toLowerCase().endsWith(".zip")) {
      if (!window.JSZip) { setStatus("ZIP-модуль не загрузился. Попробуйте выбрать JSON или папку.", true); continue; }
      try {
        const zip = await window.JSZip.loadAsync(file);
        const entries = Object.values(zip.files).filter(entry => !entry.dir && entry.name.toLowerCase().endsWith(".json"));
        for (const entry of entries) {
          const blob = await entry.async("blob");
          const segments = entry.name.split("/");
          const projectName = segments.length > 1 ? segments[segments.length - 2] : file.name.replace(/\\.zip$/i, "");
          await addJson(blob, projectName);
        }
      } catch (error) { setStatus("Не удалось прочитать " + file.name + ": " + error.message, true); }
    } else if (file.name.toLowerCase().endsWith(".json")) await addJson(file);
  }
}
for (const id of ["folders", "archives", "jsonFiles"]) $("#" + id).addEventListener("change", event => { addFiles(event.target.files); event.target.value = ""; });
$("#projects").addEventListener("click", event => {
  const button = event.target.closest("[data-remove]");
  if (button) { projects.splice(Number(button.dataset.remove), 1); render(); }
});
$("#clear").addEventListener("click", () => { projects.length = 0; render(); $("#report").hidden = true; setStatus(""); });
$("#drop").addEventListener("dragover", event => { event.preventDefault(); $("#drop").classList.add("over"); });
$("#drop").addEventListener("dragleave", () => $("#drop").classList.remove("over"));
$("#drop").addEventListener("drop", event => { event.preventDefault(); $("#drop").classList.remove("over"); addFiles(event.dataTransfer.files); });
$("#merge").addEventListener("click", async () => {
  try {
    setStatus("Объединение JSON-структур…");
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
    setStatus("ZIP сформирован. Перед использованием проверьте его в Spine Editor 4.3.26.");
  } catch (error) { setStatus(error.message, true); }
});
