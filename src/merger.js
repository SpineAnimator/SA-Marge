const clone = value => JSON.parse(JSON.stringify(value));
const list = value => Array.isArray(value) ? value : [];
const object = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
function allocateName(name, used, preferred) {
  const base = String(name || "unnamed");
  if (preferred && !used.has(preferred)) { used.add(preferred); return preferred; }
  if (!used.has(base)) { used.add(base); return base; }
  let index = 2, candidate;
  do candidate = base + "_" + index++; while (used.has(candidate));
  used.add(candidate);
  return candidate;
}
function mapNamed(items, used, projectIndex, {roots = false} = {}) {
  const result = new Map();
  for (const item of list(items)) {
    if (!item || typeof item.name !== "string") continue;
    const preferred = roots && item.name === "root" ? "p" + (projectIndex + 1) + "_root" : null;
    result.set(item.name, allocateName(item.name, used, preferred));
  }
  return result;
}
function renameObjectKeys(value, map) {
  return Object.fromEntries(Object.entries(object(value)).map(([key, item]) => [map.get(key) || key, item]));
}
function rewriteConstraint(source, boneMap, slotMap, type) {
  const item = clone(source);
  if (item.bone) item.bone = boneMap.get(item.bone) || item.bone;
  if (item.target) {
    const targetMap = type === "path" ? slotMap : boneMap;
    item.target = targetMap.get(item.target) || item.target;
  }
  if (item.root) item.root = boneMap.get(item.root) || item.root;
  if (Array.isArray(item.bones)) item.bones = item.bones.map(name => boneMap.get(name) || name);
  return item;
}
function rewriteWeightedVertices(vertices, unweightedLength, boneIndexMap, label = "weighted attachment") {
  if (!Array.isArray(vertices)) return vertices;
  if (!Number.isInteger(unweightedLength) || unweightedLength < 0) {
    throw new Error("Невозможно определить формат вершин для " + label + ": отсутствует корректная геометрия.");
  }
  if (vertices.length === unweightedLength) return vertices;
  const result = [...vertices];
  let cursor = 0;
  while (cursor < result.length) {
    const count = Number(result[cursor]);
    if (!Number.isInteger(count) || count < 1 || cursor + 1 + count * 4 > result.length) {
      throw new Error("Некорректный " + label + ": невозможно безопасно переназначить индексы костей.");
    }
    cursor++;
    for (let i = 0; i < count; i++) {
      const oldIndex = Number(result[cursor]);
      if (!Number.isInteger(oldIndex) || !boneIndexMap.has(oldIndex)) {
        throw new Error("Weighted attachment ссылается на отсутствующий индекс кости: " + oldIndex);
      }
      result[cursor] = boneIndexMap.get(oldIndex);
      cursor += 4;
    }
  }
  return result;
}
function rewriteAttachments(attachments, slotMap, skinMap, boneIndexMap) {
  const output = {};
  for (const [slotName, slotAttachments] of Object.entries(object(attachments))) {
    const mapped = {};
    for (const [attachmentName, raw] of Object.entries(object(slotAttachments))) {
      const attachment = clone(raw);
      if (attachment && typeof attachment === "object") {
        if (attachment.skin) attachment.skin = skinMap.get(attachment.skin) || attachment.skin;
        if (attachment.type === "mesh") {
          if (Array.isArray(attachment.vertices)) {
            const uvLength = Array.isArray(attachment.uvs) ? attachment.uvs.length : -1;
            attachment.vertices = rewriteWeightedVertices(attachment.vertices, uvLength, boneIndexMap, "weighted mesh");
          }
        } else if (["boundingbox", "path", "clipping"].includes(attachment.type)) {
          if (Array.isArray(attachment.vertices)) {
            const vertexCount = Number(attachment.vertexCount);
            const unweightedLength = Number.isInteger(vertexCount) && vertexCount >= 0 ? vertexCount * 2 : -1;
            attachment.vertices = rewriteWeightedVertices(attachment.vertices, unweightedLength, boneIndexMap, "weighted " + attachment.type);
          }
        }
      }
      mapped[attachmentName] = attachment;
    }
    output[slotMap.get(slotName) || slotName] = mapped;
  }
  return output;
}
function rewriteSkin(source, skinMap, boneMap, slotMap, constraintMaps, boneIndexMap) {
  const skin = clone(source || {});
  skin.name = skinMap.get(source.name) || source.name;
  skin.attachments = rewriteAttachments(source.attachments, slotMap, skinMap, boneIndexMap);
  if (Array.isArray(skin.bones)) skin.bones = skin.bones.map(name => boneMap.get(name) || name);
  for (const type of ["ik", "transform", "path", "physics"]) {
    if (Array.isArray(skin[type])) skin[type] = skin[type].map(item => {
      const rewritten = rewriteConstraint(item, boneMap, slotMap, type);
      if (rewritten.name) rewritten.name = constraintMaps[type]?.get(rewritten.name) || rewritten.name;
      return rewritten;
    });
  }
  return skin;
}
function rewriteAnimation(source, maps) {
  const animation = clone(source || {});
  if (animation.bones) animation.bones = renameObjectKeys(animation.bones, maps.bones);
  if (animation.slots) animation.slots = renameObjectKeys(animation.slots, maps.slots);
  for (const type of ["ik", "transform", "path", "physics"]) if (animation[type]) animation[type] = renameObjectKeys(animation[type], maps.constraints[type] || new Map());
  if (Array.isArray(animation.drawOrder)) animation.drawOrder = animation.drawOrder.map(frame => ({
    ...frame,
    offsets: Array.isArray(frame.offsets) ? frame.offsets.map(offset => ({...offset, slot: maps.slots.get(offset.slot) || offset.slot})) : frame.offsets
  }));
  if (Array.isArray(animation.events)) animation.events = animation.events.map(frame => ({...frame, name: maps.events.get(frame.name) || frame.name}));
  if (animation.deform) {
    const deform = {};
    for (const [skinName, slots] of Object.entries(animation.deform)) deform[maps.skins.get(skinName) || skinName] = renameObjectKeys(slots, maps.slots);
    animation.deform = deform;
  }
  return animation;
}
function validateSource(project, index) {
  const source = project?.json;
  const label = project?.name || "Project " + (index + 1);
  const bones = new Set(list(source?.bones).map(item => item?.name).filter(Boolean));
  const slots = new Set(list(source?.slots).map(item => item?.name).filter(Boolean));
  const fail = message => { throw new Error("В проекте «" + label + "»: " + message); };
  if (bones.size !== list(source?.bones).length) fail("обнаружены отсутствующие или повторяющиеся имена костей.");
  for (const bone of list(source?.bones)) {
    if (bone.parent && !bones.has(bone.parent)) fail("missing parent bone: " + bone.parent);
  }
  for (const slot of list(source?.slots)) {
    if (!slot?.name || !slots.has(slot.name)) fail("обнаружен слот без имени.");
    if (!bones.has(slot.bone)) fail("slot «" + slot.name + "» references missing bone: " + slot.bone);
  }
  const constraintNames = {};
  for (const type of ["ik", "transform", "path", "physics"]) {
    constraintNames[type] = new Set(list(source[type]).map(item => item?.name).filter(Boolean));
    for (const item of list(source[type])) {
      for (const name of [...list(item.bones), ...(item.bone ? [item.bone] : []), ...(item.root ? [item.root] : [])]) {
        if (!bones.has(name)) fail(type + " constraint references missing bone: " + name);
      }
      if (item.target && !bones.has(item.target) && !slots.has(item.target)) fail(type + " constraint references missing target: " + item.target);
    }
  }
  const skinSource = Array.isArray(source.skins) ? source.skins : Object.entries(object(source.skins)).map(([name, attachments]) => ({name, attachments}));
  const skinsByName = new Map(skinSource.filter(skin => skin?.name).map(skin => [skin.name, skin]));
  for (const skin of skinSource) {
    if (Array.isArray(skin.bones)) for (const name of skin.bones) if (!bones.has(name)) fail("skin «" + skin.name + "» references missing bone: " + name);
    for (const type of ["ik", "transform", "path", "physics"]) for (const item of list(skin[type])) {
      if (!constraintNames[type].has(item.name)) fail("skin «" + skin.name + "» references missing " + type + " constraint: " + item.name);
    }
    for (const [slotName, attachments] of Object.entries(object(skin.attachments))) {
      if (!slots.has(slotName)) fail("skin «" + skin.name + "» references missing slot: " + slotName);
      for (const [attachmentName, attachment] of Object.entries(object(attachments))) {
        if (attachment?.type !== "linkedmesh" || !attachment.parent) continue;
        const parentSkinName = attachment.skin || skin.name;
        const parentSkin = skinsByName.get(parentSkinName);
        if (!parentSkin) fail("linked mesh «" + attachmentName + "» references missing parent skin: " + parentSkinName);
        const parentAttachment = object(object(parentSkin.attachments)[slotName])[attachment.parent];
        if (!parentAttachment) fail("linked mesh «" + attachmentName + "» references missing parent attachment: " + attachment.parent);
        if (parentAttachment.type !== "mesh" && parentAttachment.type !== "weightedmesh") fail("linked mesh «" + attachmentName + "» parent is not a mesh: " + attachment.parent);
      }
    }
  }
  for (const [animationName, animation] of Object.entries(object(source.animations))) {
    for (const name of Object.keys(object(animation.bones))) if (!bones.has(name)) fail("animation «" + animationName + "» references missing bone timeline: " + name);
    for (const name of Object.keys(object(animation.slots))) if (!slots.has(name)) fail("animation «" + animationName + "» references missing slot timeline: " + name);
    for (const frame of list(animation.drawOrder)) {
      for (const offset of list(frame?.offsets)) {
        if (offset?.slot && !slots.has(offset.slot)) {
          fail("animation «" + animationName + "» draw order references missing slot: " + offset.slot);
        }
      }
    }
    const eventNames = new Set(Object.keys(object(source.events)));
    for (const frame of list(animation.events)) {
      if (frame?.name && !eventNames.has(frame.name)) {
        fail("animation «" + animationName + "» event timeline references missing event: " + frame.name);
      }
    }
    for (const [slotName, timelines] of Object.entries(object(animation.slots))) {
      const availableAttachments = new Set();
      for (const skin of skinSource) {
        for (const attachmentName of Object.keys(object(object(skin.attachments)[slotName]))) availableAttachments.add(attachmentName);
      }
      for (const frame of list(object(timelines).attachment)) {
        if (frame?.name != null && !availableAttachments.has(frame.name)) {
          fail("animation «" + animationName + "» attachment timeline references missing attachment: " + frame.name);
        }
      }
    }
    for (const type of ["ik", "transform", "path", "physics"]) for (const name of Object.keys(object(animation[type]))) {
      if (!constraintNames[type].has(name)) fail("animation «" + animationName + "» references missing " + type + " constraint: " + name);
    }
    if (animation.deform) {
      for (const [skinName, slotTimelines] of Object.entries(object(animation.deform))) {
        const skin = skinsByName.get(skinName);
        if (!skin) fail("animation «" + animationName + "» deform references missing skin: " + skinName);
        for (const [slotName, attachmentTimelines] of Object.entries(object(slotTimelines))) {
          const slotAttachments = object(object(skin.attachments)[slotName]);
          if (!slots.has(slotName) || !Object.keys(slotAttachments).length) {
            fail("animation «" + animationName + "» deform references missing slot: " + slotName);
          }
          for (const attachmentName of Object.keys(object(attachmentTimelines))) {
            if (!Object.hasOwn(slotAttachments, attachmentName)) {
              fail("animation «" + animationName + "» deform references missing attachment: " + attachmentName);
            }
          }
        }
      }
    }
  }
}
export function mergeSkeletons(projects) {
  if (!Array.isArray(projects) || projects.length < 2) throw new Error("Добавьте минимум два Spine JSON-скелета.");
  const output = {skeleton: {spine: "4.3.26", width: 0, height: 0}, bones: [{name: "root"}], slots: [], skins: [], animations: {}};
  const used = {bones: new Set(["root"]), slots: new Set(), skins: new Set(), animations: new Set(), events: new Set(), constraints: new Set()};
  const manifest = [], warnings = [], versions = new Set();
  projects.forEach((project, index) => {
    const source = project?.json;
    if (!source || !Array.isArray(source.bones) || !source.bones.length) throw new Error("В проекте «" + (project?.name || index + 1) + "» отсутствует корректный массив bones.");
    validateSource(project, index);
    const sourceBoneNames = new Set(source.bones.map(item => item?.name).filter(Boolean));
    const boneMap = mapNamed(source.bones, used.bones, index, {roots: true});
    const slotMap = mapNamed(source.slots, used.slots, index);
    const constraintMaps = {};
    for (const type of ["ik", "transform", "path", "physics"]) constraintMaps[type] = mapNamed(source[type], used.constraints, index);
    const eventMap = new Map(Object.keys(object(source.events)).map(name => [name, allocateName(name, used.events)]));
    const skinSource = Array.isArray(source.skins) ? source.skins : Object.entries(object(source.skins)).map(([name, attachments]) => ({name, attachments}));
    const skinMap = new Map(skinSource.filter(skin => skin?.name).map(skin => [skin.name, allocateName(skin.name, used.skins)]));
    for (const bone of source.bones) {
      if (!bone?.name || !sourceBoneNames.has(bone.name)) throw new Error("В проекте «" + (project.name || index + 1) + "» обнаружена кость без имени.");
      const item = {...clone(bone), name: boneMap.get(bone.name)};
      item.parent = bone.parent ? (boneMap.get(bone.parent) || bone.parent) : "root";
      output.bones.push(item);
    }
    for (const slot of list(source.slots)) output.slots.push({...clone(slot), name: slotMap.get(slot.name) || slot.name, bone: boneMap.get(slot.bone) || slot.bone});
    for (const type of ["ik", "transform", "path", "physics"]) if (Array.isArray(source[type])) {
      output[type] = [...list(output[type]), ...source[type].map(item => {
        const rewritten = rewriteConstraint(item, boneMap, slotMap, type);
        rewritten.name = constraintMaps[type].get(item.name) || item.name;
        return rewritten;
      })];
    }
    if (source.events) {
      output.events = output.events || {};
      for (const [name, value] of Object.entries(source.events)) output.events[eventMap.get(name)] = clone(value);
    }
    const indexMap = new Map(source.bones.map((bone, oldIndex) => [oldIndex, output.bones.length - source.bones.length + oldIndex]));
    for (const rawSkin of skinSource) output.skins.push(rewriteSkin(rawSkin, skinMap, boneMap, slotMap, constraintMaps, indexMap));
    for (const [name, animation] of Object.entries(object(source.animations))) {
      const mergedName = allocateName(name, used.animations);
      output.animations[mergedName] = rewriteAnimation(animation, {bones: boneMap, slots: slotMap, constraints: constraintMaps, events: eventMap, skins: skinMap});
    }
    output.skeleton.width = Math.max(output.skeleton.width, Number(source.skeleton?.width) || 0);
    output.skeleton.height = Math.max(output.skeleton.height, Number(source.skeleton?.height) || 0);
    if (source.skeleton?.spine) versions.add(source.skeleton.spine);
    manifest.push({project: project.name || "Project " + (index + 1), bones: source.bones.length, slots: list(source.slots).length, skins: skinSource.length, animations: Object.keys(object(source.animations)).length, outputBoneNames: [...boneMap.values()]});
  });
  if (versions.size > 1) warnings.push("Входные проекты экспортированы из разных версий Spine: " + [...versions].join(", ") + ". Проверьте совместимость.");
  if (versions.size === 1 && !versions.has("4.3.26")) warnings.push("Исходная версия Spine — " + [...versions][0] + ". Для целевого Spine 4.3.26 проверьте/обновите JSON через редактор.");
  if (versions.size === 1) output.skeleton.spine = [...versions][0];
  warnings.push("Native .spine/.skel normalization uses the local Spine CLI before this structural JSON merge; real Spine Editor round-trip remains mandatory.");
  warnings.push("Проверьте итоговый JSON в Spine Editor 4.3.26; weighted mesh индексы переназначены, но runtime/editor validation остаётся обязательной.");
  return {json: output, manifest, warnings};
}
