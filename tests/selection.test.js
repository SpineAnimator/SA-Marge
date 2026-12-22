import test from "node:test";
import assert from "node:assert/strict";
import {groupSpineFolderFiles, isImageFile} from "../src/selection.js";
const file = (name, path = name) => ({name, webkitRelativePath: path});
test("groups each selected folder by its top-level directory and retains project plus images", () => {
  const groups = groupSpineFolderFiles([
    file("hero.spine", "Hero/hero.spine"),
    file("body.png", "Hero/images/body.png"),
    file("run.png", "Hero/images/run.png"),
    file("enemy.spine", "Enemy/enemy.spine"),
    file("idle.png", "Enemy/idle.png")
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, "Hero");
  assert.equal(groups[0].spineFiles.length, 1);
  assert.equal(groups[0].images.length, 2);
  assert.equal(groups[1].name, "Enemy");
  assert.equal(groups[1].spineFiles.length, 1);
});
test("recognizes common Spine texture formats", () => {
  for (const name of ["a.png", "b.webp", "c.jpg", "d.jpeg", "e.tga"]) assert.equal(isImageFile(name), true);
  assert.equal(isImageFile("readme.txt"), false);
});
test("supports repeated folder selection using relative path or last known folder", () => {
  const groups = groupSpineFolderFiles([
    file("third.spine", "Third/third.spine"),
    file("texture.png", "Third/texture.png"),
    file("fourth.spine", "fourth/fourth.spine")
  ]);
  assert.deepEqual(groups.map(group => group.name), ["Third", "fourth"]);
});

test("groups binary .skel inputs as native skeleton files with their related textures", () => {
  const groups = groupSpineFolderFiles([
    file("hero.skel", "Hero/hero.skel"),
    file("hero.atlas", "Hero/hero.atlas"),
    file("body.png", "Hero/images/body.png"),
    file("enemy.spine", "Enemy/enemy.spine")
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].spineFiles.map(item => item.name), ["hero.skel"]);
  assert.equal(groups[0].images.length, 1);
  assert.ok(groups[0].files.some(item => item.name === "hero.atlas"));
  assert.deepEqual(groups[1].spineFiles.map(item => item.name), ["enemy.spine"]);
});
