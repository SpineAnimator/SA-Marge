import test from "node:test";
import assert from "node:assert/strict";
import {mergeSkeletons} from "../src/merger.js";
const makeProject = (name, boneName, animationName) => ({
  name,
  json: {
    skeleton: {spine: "4.3.26", width: 100, height: 80},
    bones: [{name: "root"}, {name: boneName, parent: "root"}],
    slots: [{name: "body", bone: boneName}],
    skins: {default: {body: {image: {width: 10, height: 10}}}},
    animations: {[animationName]: {bones: {[boneName]: {rotate: [{time: 0, angle: 10}]}}}}
  }
});
test("automatically renames only colliding bones, slots and animation names", () => {
  const result = mergeSkeletons([makeProject("A", "arm", "idle"), makeProject("B", "arm", "idle")]);
  assert.deepEqual(result.json.bones.map(bone => bone.name), ["root", "p1_root", "arm", "p2_root", "arm_2"]);
  assert.deepEqual(result.json.slots.map(slot => slot.name), ["body", "body_2"]);
  assert.ok(result.json.animations.idle.bones.arm);
  assert.ok(result.json.animations.idle_2.bones.arm_2);
});
test("does not mutate input projects", () => {
  const input = [makeProject("A", "leg", "walk"), makeProject("B", "wing", "fly")];
  const before = JSON.stringify(input);
  mergeSkeletons(input);
  assert.equal(JSON.stringify(input), before);
});
test("rejects fewer than two skeletons and malformed input", () => {
  assert.throws(() => mergeSkeletons([]), /минимум два/);
  assert.throws(() => mergeSkeletons([makeProject("A", "arm", "idle"), {name: "broken", json: {}}]), /bones/);
});

test("produces one root and remaps all duplicated identifiers and references", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "arm", "idle");
  a.json.ik = [{name:"aim", bones:["arm"], target:"root"}];
  b.json.ik = [{name:"aim", bones:["arm"], target:"root"}];
  a.json.events = {footstep:{int:1}};
  b.json.events = {footstep:{int:2}};
  a.json.animations.idle.events = [{time:0,name:"footstep"}];
  b.json.animations.idle.events = [{time:0,name:"footstep"}];
  const result = mergeSkeletons([a,b]).json;
  assert.equal(result.bones.filter(bone => !bone.parent).length, 1);
  assert.deepEqual(result.bones.map(bone=>bone.name),["root","p1_root","arm","p2_root","arm_2"]);
  assert.equal(result.ik[0].bones[0],"arm");
  assert.equal(result.ik[1].bones[0],"arm_2");
  assert.ok(result.events.footstep);
  assert.ok(result.events.footstep_2);
  assert.equal(result.animations.idle.events[0].name,"footstep");
  assert.equal(result.animations.idle_2.events[0].name,"footstep_2");
});
test("rewrites modern skin metadata, deform slots, draw order, and weighted mesh bone indices", () => {
  const a=makeProject("A","arm","idle"), b=makeProject("B","arm","idle");
  a.json.skins=[{name:"default",bones:["arm"],attachments:{body:{mesh:{type:"mesh",uvs:[0,0],vertices:[1,1,0,0,1]}}}}];
  b.json.skins=[{name:"default",bones:["arm"],attachments:{body:{mesh:{type:"mesh",uvs:[0,0],vertices:[1,1,0,0,1]}}}}];
  a.json.animations.idle.drawOrder=[{time:0,offsets:[{slot:"body",offset:1}]}];
  a.json.animations.idle.deform={default:{body:{mesh:[{time:0,vertices:[1]}]}}};
  b.json.animations.idle.drawOrder=[{time:0,offsets:[{slot:"body",offset:1}]}];
  b.json.animations.idle.deform={default:{body:{mesh:[{time:0,vertices:[1]}]}}};
  const result=mergeSkeletons([a,b]).json;
  assert.deepEqual(result.skins.map(s=>s.name),["default","default_2"]);
  assert.deepEqual(result.skins[1].bones,["arm_2"]);
  assert.deepEqual(result.skins[0].attachments.body.mesh.vertices,[1,2,0,0,1]);
  assert.deepEqual(result.skins[1].attachments.body_2.mesh.vertices,[1,4,0,0,1]);
  assert.ok(result.animations.idle.deform.default.body);
  assert.ok(result.animations.idle_2.deform.default_2.body_2);
  assert.equal(result.animations.idle_2.drawOrder[0].offsets[0].slot,"body_2");
});
test("rejects malformed weighted mesh data rather than emitting broken bone references", () => {
  const a=makeProject("A","arm","idle"), b=makeProject("B","leg","walk");
  a.json.skins={default:{body:{mesh:{type:"mesh",uvs:[0,0],vertices:[2,0,0,0,1]}}}};
  assert.throws(()=>mergeSkeletons([a,b]),/weighted mesh/i);
});

test("rejects source skeletons with dangling bone parents before merging", () => {
  const a = makeProject("A", "arm", "idle");
  a.json.bones[1].parent = "missing-parent";
  assert.throws(() => mergeSkeletons([a, makeProject("B", "leg", "walk")]), /missing parent bone/i);
});

test("remaps all four skin-scoped constraint families when duplicate identifiers collide", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "arm", "idle");
  const types = ["ik", "transform", "path", "physics"];
  a.json.skins = [{name:"default", attachments:{body:{}}}];
  b.json.skins = [{name:"default", attachments:{body:{}}}];
  for (const type of types) {
    const constraintName = type + "Aim";
    a.json[type] = [{name:constraintName, bones:["arm"], target:"root"}];
    b.json[type] = [{name:constraintName, bones:["arm"], target:"root"}];
    a.json.skins[0][type] = [{name:constraintName}];
    b.json.skins[0][type] = [{name:constraintName}];
  }

  const result = mergeSkeletons([a,b]).json;

  for (const type of types) {
    const constraintName = type + "Aim";
    assert.equal(result.skins[0][type][0].name, constraintName, type + " first project");
    assert.equal(result.skins[1][type][0].name, constraintName + "_2", type + " second project");
  }
});


test("rejects linked meshes whose parent attachment cannot be resolved in the referenced skin and slot", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  a.json.skins = [{name:"default", attachments:{body:{linked:{type:"linkedmesh", parent:"missingParent", skin:"default"}}}}];
  assert.throws(() => mergeSkeletons([a,b]), /linked mesh.*missingParent/i);
});


test("preserves linked mesh parent attachment and remaps an explicit parent skin name", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  for (const project of [a, b]) {
    project.json.skins = [{name:"default", attachments:{body:{base:{type:"mesh", worldVerticesLength:2, uvs:[0,0,1,1], triangles:[0,1,0], vertices:[0,0,1,1]}, linked:{type:"linkedmesh", parent:"base", skin:"default", deform:true}}}}];
  }
  const result = mergeSkeletons([a,b]).json;
  const linked = result.skins[1].attachments.body_2.linked;
  assert.equal(linked.parent, "base");
  assert.equal(linked.skin, "default_2");
  assert.deepEqual(result.skins[1].attachments.body_2.base.uvs, [0,0,1,1]);
  assert.deepEqual(result.skins[1].attachments.body_2.base.triangles, [0,1,0]);
});


test("rejects deform timelines with missing skin, slot, or attachment references", () => {
  const cases = [
    {deform:{missingSkin:{body:{image:[{time:0}]}}}, expected:/deform.*missing skin/i},
    {deform:{default:{missingSlot:{image:[{time:0}]}}}, expected:/deform.*missing slot/i},
    {deform:{default:{body:{missingAttachment:[{time:0}]}}}, expected:/deform.*missing attachment/i}
  ];
  for (const item of cases) {
    const a = makeProject("A", "arm", "idle");
    const b = makeProject("B", "leg", "walk");
    a.json.animations.idle.deform = item.deform;
    assert.throws(() => mergeSkeletons([a, b]), item.expected);
  }
});


test("remaps slot attachment timelines with renamed slots and preserves attachment names and hide keys", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  a.json.animations.idle.slots = {body:{attachment:[{time:0,name:"image"},{time:1,name:null}]}};
  b.json.animations.walk.slots = {body:{attachment:[{time:0,name:"image"},{time:1,name:null}]}};
  const result = mergeSkeletons([a,b]).json;
  assert.deepEqual(result.animations.idle.slots.body.attachment, [
    {time:0,name:"image"},{time:1,name:null}
  ]);
  assert.deepEqual(result.animations.walk.slots.body_2.attachment, [
    {time:0,name:"image"},{time:1,name:null}
  ]);
});

test("rejects slot attachment timelines that reference missing attachments", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  a.json.animations.idle.slots = {body:{attachment:[{time:0,name:"does-not-exist"}]}};
  assert.throws(() => mergeSkeletons([a,b]), /attachment timeline.*does-not-exist/i);
});


test("remaps physics constraint animation timelines when constraint names collide", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  a.json.physics = [{name:"wind", bones:["arm"], target:"root"}];
  b.json.physics = [{name:"wind", bones:["leg"], target:"root"}];
  a.json.animations.idle.physics = {wind:{inertia:[{time:0,value:0.4}], strength:[{time:1,value:0.8}]}};
  b.json.animations.walk.physics = {wind:{inertia:[{time:0,value:0.2}], strength:[{time:1,value:0.6}]}};
  const result = mergeSkeletons([a,b]).json;
  assert.deepEqual(result.animations.idle.physics.wind, {
    inertia:[{time:0,value:0.4}], strength:[{time:1,value:0.8}]
  });
  assert.deepEqual(result.animations.walk.physics.wind_2, {
    inertia:[{time:0,value:0.2}], strength:[{time:1,value:0.6}]
  });
});

test("rejects event timelines that reference undefined event data", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  a.json.animations.idle.events = [{time:0,name:"undefined-event"}];
  assert.throws(() => mergeSkeletons([a,b]), /event timeline.*undefined-event/i);
});


test("rejects draw-order offsets that reference a missing slot", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  a.json.animations.idle.drawOrder = [{time:0, offsets:[{slot:"ghost-slot", offset:1}]}];
  assert.throws(() => mergeSkeletons([a,b]), /draw order.*ghost-slot/i);
});

test("preserves draw-order offsets and frame payload while remapping slot names", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  a.json.animations.idle.drawOrder = [{time:0.5, offsets:[{slot:"body", offset:2, extra:"keep"}]}];
  b.json.animations.walk.drawOrder = [{time:1, offsets:[{slot:"body", offset:-1, extra:"also-keep"}]}];
  const result = mergeSkeletons([a,b]).json;
  assert.deepEqual(result.animations.idle.drawOrder, [{time:0.5, offsets:[{slot:"body", offset:2, extra:"keep"}]}]);
  assert.deepEqual(result.animations.walk.drawOrder, [{time:1, offsets:[{slot:"body_2", offset:-1, extra:"also-keep"}]}]);
});


test("preserves unweighted mesh XY vertices when remapping bone indices", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "arm", "walk");
  a.json.skins = [{name:"default", attachments:{body:{mesh:{
    type:"mesh", uvs:[0,0, 1,1], worldVerticesLength:4,
    vertices:[10,20, 30,40], triangles:[0,1,0]
  }}}}];
  const result = mergeSkeletons([a,b]).json;
  assert.deepEqual(result.skins[0].attachments.body.mesh.vertices, [10,20,30,40]);
  assert.deepEqual(result.skins[0].attachments.body.mesh.uvs, [0,0,1,1]);
});


test("remaps weighted bounding box, path, and clipping bone indices", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "leg", "walk");
  const weightedVertices = count => Array.from({length:count}, (_, i) => [1,1, i*2, i*2+1,1]).flat();
  a.json.skins = [{
    name:"default",
    attachments:{body:{
      bounds:{type:"boundingbox", vertexCount:3, vertices:weightedVertices(3)},
      curve:{type:"path", vertexCount:4, vertices:weightedVertices(4)},
      clip:{type:"clipping", vertexCount:3, vertices:weightedVertices(3)}
    }}
  }];
  const result = mergeSkeletons([a,b]).json;
  const attachments = result.skins[0].attachments.body;
  assert.deepEqual(attachments.bounds.vertices, weightedVertices(3).map((value, i) => i % 5 === 1 ? 2 : value));
  assert.deepEqual(attachments.curve.vertices, weightedVertices(4).map((value, i) => i % 5 === 1 ? 2 : value));
  assert.deepEqual(attachments.clip.vertices, weightedVertices(3).map((value, i) => i % 5 === 1 ? 2 : value));
});


test("preserves deform frame payload and mesh geometry across successive merges", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "arm", "idle");
  const c = makeProject("C", "arm", "idle");
  const deformFrames = [
    {time:0.25, vertices:[1.5,-2.25,3], offset:2, curve:[0.1,0.2,0.3,0.4], custom:"preserve"},
    {time:0.75, vertices:[], offset:0, curve:"stepped"}
  ];
  for (const project of [a,b,c]) {
    project.json.skins = [{
      name:"default",
      attachments:{body:{mesh:{
        type:"mesh", uvs:[0,0,1,1], vertices:[0,0,10,10],
        triangles:[0,1,0], hull:2, width:10, height:10
      }}}
    }];
    project.json.animations.idle.deform = {default:{body:{mesh:structuredClone(deformFrames)}}};
  }

  const first = mergeSkeletons([a,b]).json;
  const second = mergeSkeletons([{name:"first merge",json:first},c]).json;

  assert.deepEqual(second.animations.idle.deform.default.body.mesh, deformFrames);
  assert.deepEqual(second.animations.idle_2.deform.default_2.body_2.mesh, deformFrames);
  assert.deepEqual(second.animations.idle_3.deform.default_3.body_3.mesh, deformFrames);
  for (const skin of second.skins) {
    const mesh = Object.values(skin.attachments)[0].mesh;
    assert.deepEqual(mesh.uvs,[0,0,1,1]);
    assert.deepEqual(mesh.triangles,[0,1,0]);
    assert.deepEqual(mesh.vertices,[0,0,10,10]);
    assert.equal(mesh.hull,2);
    assert.equal(mesh.width,10);
    assert.equal(mesh.height,10);
  }
});

test("maps IK and transform targets to bones when a colliding slot has the same source name", () => {
  const a = makeProject("A", "target", "idle");
  const b = makeProject("B", "target", "walk");
  b.json.slots[0].name = "target";
  for (const project of [a, b]) {
    project.json.ik = [{name:"aim", bones:[project.json.bones[1].name], target:"target"}];
    project.json.transform = [{name:"follow", bones:[project.json.bones[1].name], target:"target"}];
  }
  const result = mergeSkeletons([a, b]).json;
  assert.equal(result.ik[1].target, "target_2");
  assert.equal(result.transform[1].target, "target_2");
});
