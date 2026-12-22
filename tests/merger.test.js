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
  a.json.skins=[{name:"default",bones:["arm"],attachments:{body:{mesh:{type:"mesh",worldVerticesLength:1,vertices:[1,1,0,0,1]}}}}];
  b.json.skins=[{name:"default",bones:["arm"],attachments:{body:{mesh:{type:"mesh",worldVerticesLength:1,vertices:[1,1,0,0,1]}}}}];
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
  a.json.skins={default:{body:{mesh:{type:"mesh",worldVerticesLength:1,vertices:[2,0,0,0,1]}}}};
  assert.throws(()=>mergeSkeletons([a,b]),/weighted mesh/i);
});

test("rejects source skeletons with dangling bone parents before merging", () => {
  const a = makeProject("A", "arm", "idle");
  a.json.bones[1].parent = "missing-parent";
  assert.throws(() => mergeSkeletons([a, makeProject("B", "leg", "walk")]), /missing parent bone/i);
});

test("maps constraint targets according to constraint type when bone and slot names collide", () => {
  const first = makeProject("First", "arm", "idle");
  first.json.bones = [{name:"root"}];
  first.json.slots = [{name:"target", bone:"root"}];
  first.json.skins = {};
  first.json.animations = {};

  const second = makeProject("Second", "target", "follow");
  second.json.slots = [{name:"target", bone:"root"}];
  second.json.skins = {};
  second.json.ik = [{name:"aim-ik", bones:["target"], target:"target"}];
  second.json.path = [{name:"follow-path", bones:["target"], target:"target"}];

  const result = mergeSkeletons([first, second]).json;
  assert.equal(result.ik[0].target, "target", "IK target must resolve to the renamed bone");
  assert.equal(result.path[0].target, "target_2", "Path target must resolve to the renamed slot");
});

test("rejects duplicate slot names before reference maps become ambiguous", () => {
  const project = makeProject("Duplicate slots", "arm", "idle");
  project.json.slots.push({name:"body", bone:"root"});
  assert.throws(() => mergeSkeletons([project, makeProject("Other", "leg", "walk")]), /duplicate.*slot|slot.*duplicate/i);
});

test("rejects duplicate names in constraint arrays", () => {
  const project = makeProject("Duplicate constraints", "arm", "idle");
  project.json.ik = [
    {name:"aim", bones:["arm"], target:"root"},
    {name:"aim", bones:["arm"], target:"root"}
  ];
  assert.throws(() => mergeSkeletons([project, makeProject("Other", "leg", "walk")]), /duplicate.*ik|ik.*duplicate/i);
});

test("rejects duplicate skin names before linked-mesh skin references become ambiguous", () => {
  const project = makeProject("Duplicate skins", "arm", "idle");
  project.json.skins = [
    {name:"default", attachments:{}},
    {name:"default", attachments:{}}
  ];
  assert.throws(() => mergeSkeletons([project, makeProject("Other", "leg", "walk")]), /duplicate.*skin|skin.*duplicate/i);
});

test("renames skin-scoped constraint references with the owning project constraint map", () => {
  const a = makeProject("A", "arm", "idle");
  const b = makeProject("B", "arm", "idle");
  a.json.ik = [{name:"aim", bones:["arm"], target:"root"}];
  b.json.ik = [{name:"aim", bones:["arm"], target:"root"}];
  a.json.skins = [{name:"default", ik:[{name:"aim"}], attachments:{body:{}}}];
  b.json.skins = [{name:"default", ik:[{name:"aim"}], attachments:{body:{}}}];

  const result = mergeSkeletons([a, b]).json;
  assert.equal(result.skins[0].ik[0].name, "aim");
  assert.equal(result.skins[1].ik[0].name, "aim_2");
});
