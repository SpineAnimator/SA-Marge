const clone = value => JSON.parse(JSON.stringify(value));
const list = value => Array.isArray(value) ? value : [];
const prefixedMap = (items, prefix) => new Map(list(items).filter(x => x && typeof x.name === "string").map(x => [x.name, prefix + x.name]));
const renameKeys = (value, map) => Object.fromEntries(Object.entries(value || {}).map(([key, item]) => [map.get(key) || key, item]));
function rewriteConstraint(source, boneMap) {
  const item = clone(source);
  for (const key of ["bone", "target", "root"]) if (item[key]) item[key] = boneMap.get(item[key]) || item[key];
  if (Array.isArray(item.bones)) item.bones = item.bones.map(name => boneMap.get(name) || name);
  return item;
}
function mergeAnimation(source, boneMap, slotMap, constraintMap, eventMap, skinMap) {
  const animation = clone(source || {});
  if (animation.bones) animation.bones = renameKeys(animation.bones, boneMap);
  if (animation.slots) animation.slots = renameKeys(animation.slots, slotMap);
  for (const key of ["ik", "transform", "path", "physics"]) if (animation[key]) animation[key] = renameKeys(animation[key], constraintMap);
  if (Array.isArray(animation.drawOrder)) animation.drawOrder = animation.drawOrder.map(entry => ({...entry, slot: slotMap.get(entry.slot) || entry.slot}));
  if (Array.isArray(animation.events)) animation.events = animation.events.map(event => ({...event, name: eventMap.get(event.name) || event.name}));
  if (animation.deform) {
    const deform = {};
    for (const [skin, slots] of Object.entries(animation.deform)) deform[skinMap.get(skin) || skin] = renameKeys(slots, slotMap);
    animation.deform = deform;
  }
  return animation;
}
export function mergeSkeletons(projects) {
  if (!Array.isArray(projects) || projects.length < 2) throw new Error("Добавьте минимум два Spine JSON-скелета.");
  const output = {skeleton: {spine: "4.3.26", width: 0, height: 0}, bones: [{name: "root"}], slots: [], skins: [], animations: {}};
  const manifest = [], warnings = [], versions = new Set();
  projects.forEach((project, index) => {
    const source = project?.json;
    if (!source || !Array.isArray(source.bones) || !source.bones.length) throw new Error("В проекте «" + (project?.name || index + 1) + "» отсутствует корректный массив bones.");
    const prefix = "p" + (index + 1) + "_";
    const boneMap = prefixedMap(source.bones, prefix);
    if (boneMap.has("root")) boneMap.set("root", "root");
    const slotMap = prefixedMap(source.slots, prefix);
    const constraintMap = new Map();
    for (const key of ["ik", "transform", "path", "physics"]) for (const item of list(source[key])) if (item?.name) constraintMap.set(item.name, prefix + item.name);
    const eventMap = new Map(Object.keys(source.events || {}).map(name => [name, prefix + name]));
    const skinNames = Array.isArray(source.skins) ? source.skins.map(skin => skin.name) : Object.keys(source.skins || {});
    const skinMap = new Map(skinNames.map(name => [name, prefix + name]));
    for (const bone of source.bones.filter(item => item.name !== "root")) {
      const item = {...clone(bone), name: boneMap.get(bone.name)};
      item.parent = bone.parent ? (boneMap.get(bone.parent) || bone.parent) : "root";
      output.bones.push(item);
    }
    for (const slot of list(source.slots)) output.slots.push({...clone(slot), name: slotMap.get(slot.name), bone: boneMap.get(slot.bone) || slot.bone});
    for (const key of ["ik", "transform", "path", "physics"]) if (source[key]) {
      output[key] = [...list(output[key]), ...source[key].map(item => ({...rewriteConstraint(item, boneMap), name: constraintMap.get(item.name) || item.name}))];
    }
    if (source.events) {
      output.events = output.events || {};
      for (const [name, value] of Object.entries(source.events)) output.events[eventMap.get(name)] = clone(value);
    }
    const skinEntries = Array.isArray(source.skins) ? source.skins.map(skin => [skin.name, skin.attachments || {}]) : Object.entries(source.skins || {});
    for (const [skinName, skinValue] of skinEntries) {
      const attachments = skinValue?.attachments || skinValue || {};
      const mergedAttachments = {};
      for (const [slotName, slotAttachments] of Object.entries(attachments)) mergedAttachments[slotMap.get(slotName) || slotName] = clone(slotAttachments);
      output.skins.push({name: prefix + skinName, attachments: mergedAttachments});
    }
    for (const [name, animation] of Object.entries(source.animations || {})) {
      output.animations[prefix + name] = mergeAnimation(animation, boneMap, slotMap, constraintMap, eventMap, skinMap);
    }
    output.skeleton.width = Math.max(output.skeleton.width, Number(source.skeleton?.width) || 0);
    output.skeleton.height = Math.max(output.skeleton.height, Number(source.skeleton?.height) || 0);
    if (source.skeleton?.spine) versions.add(source.skeleton.spine);
    manifest.push({project: project.name || "Project " + (index + 1), namespace: prefix, bones: source.bones.length, slots: list(source.slots).length, skins: skinEntries.length, animations: Object.keys(source.animations || {}).length});
  });
  if (versions.size > 1) warnings.push("Входные проекты экспортированы из разных версий Spine: " + [...versions].join(", ") + ". Проверьте совместимость.");
  if (versions.size === 1 && !versions.has("4.3.26")) warnings.push("Исходная версия Spine — " + [...versions][0] + ". Для целевого Spine 4.3.26 проверьте/обновите JSON через редактор.");
  if (versions.size === 1) output.skeleton.spine = [...versions][0];
  warnings.push("Atlas и текстуры пока не перепаковываются автоматически. Сохраните исходные изображения и перепакуйте atlas перед production-использованием.");
  warnings.push("Проверьте результат в Spine Editor 4.3.26: этот инструмент объединяет JSON-структуры, но не заменяет редакторскую валидацию.");
  return {json: output, manifest, warnings};
}
