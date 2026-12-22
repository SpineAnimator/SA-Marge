import {mergeSkeletons} from "./src/merger.js";
import {groupSpineFolderFiles} from "./src/selection.js";
import {loadAdapterRegistry} from "./src/adapter-registry.js";
const $ = selector => document.querySelector(selector);
const projects = [];
const folderProjects = [];
let folderSequence = 0;
const AGENT = "http://127.0.0.1:43127";
let agentToken = sessionStorage.getItem("saMargeAgentToken") || "";
const setStatus = (message, warning = false) => { $("#status").textContent = message; $("#status").classList.toggle("warning", warning); };

async function renderAdapterCatalog() {
  const list = $("#adapterCatalog");
  const status = $("#adapterCatalogStatus");
  if (!list || !status) return;
  try {
    const registry = await loadAdapterRegistry();
    const cards = registry.adapters.map(adapter => {
      const card = document.createElement("article");
      card.className = "adapter-card";
      const title = document.createElement("h3");
      title.textContent = adapter.name;
      const description = document.createElement("p");
      description.textContent = adapter.description;
      const state = document.createElement("p");
      state.className = "adapter-state";
      state.textContent = "Статус: " + adapter.status + " · " + adapter.integration;
      const links = document.createElement("div");
      links.className = "adapter-links";
      for (const [label, url] of [["Инструмент", adapter.pagesUrl], ["Исходный код", adapter.sourceUrl], ["Документация", adapter.documentationUrl]]) {
        if (!url) continue;
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        anchor.textContent = label;
        links.append(anchor);
      }
      card.append(title, description, state, links);
      return card;
    });
    list.replaceChildren(...cards);
    status.textContent = "Реестр v" + registry.schemaVersion + " · обновлён " + registry.updatedAt + " · " + cards.length + " адаптеров";
  } catch (error) {
    list.replaceChildren();
    status.textContent = "Каталог временно недоступен. Объединение проектов продолжает работать независимо от каталога.";
  }
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const nativeProjects = () => folderProjects.reduce((sum, folder) => sum + folder.spineFiles.length, 0);
const totalSkeletonInputs = () => nativeProjects() + projects.length;
const isSkeletonFile = name => /\.(?:spine|skel|json)$/i.test(String(name));
function render() {
  $("#count").textContent = folderProjects.length + " папок · " + projects.length + " JSON";
  $("#merge").disabled = totalSkeletonInputs() < 2;
  $("#clear").disabled = !projects.length && !folderProjects.length;
  const folderRows = folderProjects.map(folder => {
    const jsonReady = folder.jsonFiles.length > 0;
    return '<div class="project"><div><strong>📁 ' + escapeHtml(folder.name) + '</strong><small>' + folder.spineFiles.length + ' .spine · ' + folder.images.length + ' изображений · ' + folder.files.length + ' файлов</small><small class="' + (jsonReady ? "" : "warning") + '">' + (jsonReady ? "Есть JSON-экспорт" : "Native project") + '</small></div><button class="remove" data-folder-remove="' + folder.id + '" aria-label="Удалить папку">×</button></div>';
  }).join("");
  const jsonRows = projects.map((project, index) => '<div class="project"><div><strong>' + escapeHtml(project.name) + '</strong><small>' + project.json.bones.length + ' bones · ' + Object.keys(project.json.animations || {}).length + ' animations · JSON</small></div><button class="remove" data-remove="' + index + '" aria-label="Удалить">×</button></div>').join("");
  $("#projects").innerHTML = folderRows + jsonRows || '<p class="empty">Пока нет добавленных проектов.</p>';
  if (!agentToken) $("#agentState").textContent = "Не подключён";
}
async function addJson(file, displayName) {
  try {
    const json = JSON.parse(await file.text());
    if (!Array.isArray(json.bones)) throw new Error("Это не экспорт скелета Spine JSON: отсутствует bones.");
    projects.push({name: displayName || file.name.replace(/\.json$/i, ""), json, file});
    render();
  } catch (error) { setStatus(file.name + ": " + error.message, true); }
}
async function addFolderFiles(fileList) {
  const groups = groupSpineFolderFiles([...fileList]);
  if (!groups.length) { setStatus("В выбранных папках не найдены файлы .spine, .skel или JSON.", true); return; }
  for (const group of groups) {
    const folder = {...group, id: ++folderSequence};
    folderProjects.push(folder);
    for (const file of group.jsonFiles) await addJson(file, group.name + " / " + file.name);
  }
  render();
  const spineCount = groups.reduce((sum, group) => sum + group.spineFiles.length, 0);
  const imageCount = groups.reduce((sum, group) => sum + group.images.length, 0);
  setStatus("Добавлено папок: " + groups.length + "; native skeletons (.spine/.skel): " + spineCount + "; изображений: " + imageCount + ".");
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
    else if ([".spine",".skel"].includes(file.name.slice(file.name.lastIndexOf(".")).toLowerCase())) {
      folderProjects.push({id: ++folderSequence, name: file.name, files: [file], spineFiles: [file], images: [], jsonFiles: []});
      render();
      setStatus("Файл "+file.name.slice(file.name.lastIndexOf("."))+" принят. Добавьте второй skeleton и связанную папку с текстурами/atlas.");
    }
  }
}
async function pairLocalAgent() {
  const code=$("#pairCode").value.trim();
  if (!/^\d{6}$/.test(code)) {setStatus("Введите шестизначный код из окна локального агента.",true);return;}
  try {
    const health=await fetch(AGENT+"/v1/health");
    if (!health.ok) throw new Error("Локальный агент недоступен.");
    const healthData=await health.json();
    if (healthData.remoteView?.required && !healthData.remoteView?.connected) throw new Error("Сопряжение заблокировано: обязательный Symbiotyc RemoteView пока не подключён.");
    const response=await fetch(AGENT+"/v1/pair",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code})});
    const data=await response.json();
    if (!response.ok) throw new Error(data.error?.message || "Сопряжение не удалось.");
    agentToken=data.token;
    sessionStorage.setItem("saMargeAgentToken",agentToken);
    $("#agentState").textContent="Подключён";
    $("#pairCode").value="";
    setStatus("Локальный Spine CLI подключён.");
  } catch(error) {setStatus(error.message+" Запустите локальный агент и повторите сопряжение.",true);}
}
async function agentRequest(path, options={}) {
  const response=await fetch(AGENT+path,{...options,headers:{...(options.headers||{}),authorization:"Bearer "+agentToken}});
  if (!response.ok) {
    let message="Local agent request failed";
    try {message=(await response.json()).error?.message || message;} catch {}
    throw new Error(message);
  }
  return response;
}
async function mergeNativeWithAgent() {
  if (!agentToken) throw new Error("Сначала подключите локальный Spine CLI.");
  const allFiles=[];
  const includedFiles=new Set();
  for (const folder of folderProjects) for (const file of folder.files) {
    const relative=file.webkitRelativePath || file.name;
    allFiles.push({file,path:"project_"+folder.id+"/"+relative.replaceAll("\\","/")});
    includedFiles.add(file);
  }
  for (let index=0;index<projects.length;index++) {
    const item=projects[index];
    if (item.file && !includedFiles.has(item.file)) {
      allFiles.push({file:item.file,path:"standalone-json_"+index+"/"+item.file.name});
      includedFiles.add(item.file);
    }
  }
  if (allFiles.filter(item=>isSkeletonFile(item.file.name)).length<2) throw new Error("Добавьте минимум два файла скелета (.spine, .skel или .json).");
  const manifest=[];
  for (const item of allFiles) {
    const digest=await crypto.subtle.digest("SHA-256",await item.file.arrayBuffer());
    const sha256=[...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
    manifest.push({path:item.path,size:item.file.size,sha256});
  }
  setStatus("Подготовка передачи "+allFiles.length+" файлов локальному агенту…");
  const created=await agentRequest("/v1/jobs",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({files:manifest})});
  const job=await created.json();
  for(let i=0;i<allFiles.length;i++) {
    setStatus("Передача файлов: "+(i+1)+"/"+allFiles.length);
    await agentRequest("/v1/jobs/"+job.id+"/file?path="+encodeURIComponent(allFiles[i].path),{method:"PUT",headers:{"content-type":"application/octet-stream"},body:allFiles[i].file});
  }
  setStatus("Spine CLI объединяет проекты и проверяет выходной .spine…");
  const merged=await agentRequest("/v1/jobs/"+job.id+"/merge",{method:"POST"});
  const result=await merged.json();
  const archive=await agentRequest("/v1/jobs/"+job.id+"/download");
  const blob=await archive.blob();
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement("a");anchor.href=url;anchor.download="SA-Marge-merged-project.zip";anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
  $("#report").hidden=false;
  const report=result.report||{};
  const sourceNames=(report.sourceFiles||report.importedProjects||[]).join(", ");
  const atlasText=report.atlasPacked?"Общий atlas создан.":"Atlas не собран или не требовался для этого набора.";
  $("#report").innerHTML="<h3>Native merge завершён</h3><p>"+escapeHtml(sourceNames)+"</p><p>"+Number(report.sourceAssetFiles||0)+" исходных изображений; привязано "+Number(report.attachmentImagesResolved||0)+" текстур. Совпадающих групп: "+(report.identicalImageGroups||[]).length+".</p><p>"+escapeHtml(atlasText)+"</p><p class='warning'>Откройте проект в Spine Editor 4.3.26, сохраните, закройте и откройте повторно; проверьте mesh/UV и воспроизведение анимаций.</p>";
  setStatus("Архив собран. Нативная приёмка в Spine Editor 4.3.26 обязательна.");
}
$("#folders").addEventListener("change", event => { addFolderFiles(event.target.files); event.target.value = ""; });
for (const id of ["archives", "jsonFiles"]) $("#" + id).addEventListener("change", event => { addFiles(event.target.files); event.target.value = ""; });
$("#pairAgent").addEventListener("click",pairLocalAgent);
$("#importCatbox").addEventListener("click", async () => {
  try {
    if (!agentToken) throw new Error("Сначала подключите локальный Spine CLI.");
    const entries=$("#catboxLinks").value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
      const separator=line.lastIndexOf("|");
      if(separator<0) throw new Error("Для каждой строки укажите URL | относительный/проектный/путь.ext");
      return {url:line.slice(0,separator).trim(),path:line.slice(separator+1).trim()};
    });
    if(entries.filter(item=>[".spine",".json",".skel"].includes(item.path.toLowerCase().slice(item.path.lastIndexOf(".")))).length<2) throw new Error("Для объединения нужны минимум два skeleton-файла (.spine, .json или .skel); добавьте связанные текстуры и atlas.");
    setStatus("Локальный агент загружает файлы из Catbox…");
    const created=await agentRequest("/v1/jobs/from-catbox",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({files:entries})});
    const job=await created.json();
    setStatus("Catbox-файлы приняты. Spine CLI выполняет импорт…");
    const merged=await agentRequest("/v1/jobs/"+job.id+"/merge",{method:"POST"});
    const result=await merged.json();
    const archive=await agentRequest("/v1/jobs/"+job.id+"/download");
    const blob=await archive.blob(), url=URL.createObjectURL(blob);
    const anchor=document.createElement("a");anchor.href=url;anchor.download="SA-Marge-catbox-import.zip";anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
    $("#report").hidden=false;
    $("#report").innerHTML="<h3>Catbox merge завершён</h3><p>"+escapeHtml((result.report.sourceFiles||[]).join(", "))+"</p><p>"+Number(result.report.sourceAssetFiles||0)+" исходных изображений; общий atlas: "+(result.report.atlasPacked?"создан":"не создан")+".</p><p class='warning'>Проверьте нативный проект в Spine Editor 4.3.26, включая текстуры, mesh/UV и playback.</p>";
    setStatus("Catbox архив собран. Проверка в Spine Editor 4.3.26 обязательна.");
  } catch(error) {setStatus(error.message,true);}
});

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
    if (nativeProjects() > 0) await mergeNativeWithAgent();
    else {
      setStatus("Объединение JSON-экспортов…");
      const result = mergeSkeletons(projects);
      const zip = new window.JSZip();
      zip.file("merged-skeleton.json", JSON.stringify(result.json, null, 2));
      zip.file("merge-report.json", JSON.stringify({projects: result.manifest, warnings: result.warnings}, null, 2));
      const blob = await zip.generateAsync({type: "blob"});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");anchor.href=url;anchor.download="SA-Marge-merged-project.zip";anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      $("#report").hidden=false;
      $("#report").innerHTML="<h3>JSON-объединение завершено</h3><ul>"+result.manifest.map(item=>"<li>"+escapeHtml(item.project)+": "+item.bones+" bones, "+item.slots+" slots, "+item.animations+" animations</li>").join("")+result.warnings.map(item=>"<li class='warning'>"+escapeHtml(item)+"</li>").join("")+"</ul>";
      setStatus("ZIP с JSON сформирован. Проверьте результат в Spine Editor 4.3.26.");
    }
  } catch(error) {setStatus(error.message,true);}
});


renderAdapterCatalog();
