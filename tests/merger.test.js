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
test("namespaces colliding bones, slots and animation names", () => {
  const result = mergeSkeletons([makeProject("A", "arm", "idle"), makeProject("B", "arm", "idle")]);
  assert.deepEqual(result.json.bones.map(bone => bone.name), ["root", "p1_arm", "p2_arm"]);
  assert.deepEqual(result.json.slots.map(slot => slot.name), ["p1_body", "p2_body"]);
  assert.ok(result.json.animations.p1_idle.bones.p1_arm);
  assert.ok(result.json.animations.p2_idle.bones.p2_arm);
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
