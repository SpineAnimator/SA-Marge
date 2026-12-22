import test from "node:test";
import assert from "node:assert/strict";
import {planAttachmentAssets} from "../src/assets.js";

const project = (sourcePath, attachments) => ({
  name: sourcePath,
  sourcePath,
  json: {bones:[{name:"root"}], skins:[{name:"default",attachments:{slot:attachments}}]}
});

test("resolves attachment image paths relative to each source project and gives collision-safe output paths", () => {
  const projects = [
    project("alpha/hero.spine", {hero:{type:"region",path:"images/hero"}}),
    project("beta/hero.spine", {hero:{type:"mesh",path:"images/hero"}})
  ];
  const plan = planAttachmentAssets(projects, [
    "alpha/images/hero.png",
    "beta/images/hero.png"
  ]);
  assert.equal(plan.missing.length, 0);
  assert.deepEqual(plan.copies.map(item => item.sourcePath), ["alpha/images/hero.png","beta/images/hero.png"]);
  assert.notEqual(plan.copies[0].outputPath, plan.copies[1].outputPath);
  assert.equal(plan.projects[0].json.skins[0].attachments.slot.hero.path, plan.copies[0].outputPath);
  assert.equal(plan.projects[1].json.skins[0].attachments.slot.hero.path, plan.copies[1].outputPath);
});

test("resolves extensionless attachment paths by a unique basename when source-relative path is absent", () => {
  const projects = [project("one.spine", {body:{type:"region",path:"body"}})];
  const plan = planAttachmentAssets(projects, ["textures/body.png"]);
  assert.equal(plan.missing.length, 0);
  assert.equal(plan.copies.length, 1);
  assert.equal(plan.projects[0].json.skins[0].attachments.slot.body.path, plan.copies[0].outputPath);
});

test("fails closed on ambiguous basename matches instead of selecting an arbitrary texture", () => {
  const projects = [project("one.spine", {body:{type:"region",path:"body"}})];
  const plan = planAttachmentAssets(projects, ["a/body.png","b/body.png"]);
  assert.equal(plan.missing.length, 1);
  assert.match(plan.missing[0].reason, /ambiguous/i);
});

test("does not mutate source project JSON", () => {
  const projects = [project("one.spine", {body:{type:"region",path:"body"}})];
  const before = JSON.stringify(projects);
  planAttachmentAssets(projects, ["textures/body.png"]);
  assert.equal(JSON.stringify(projects), before);
});

test("reports atlas-only region references as unresolved until atlas extraction is implemented", () => {
  const projects = [project("one.spine", {body:{type:"region",path:"atlas-region"}})];
  const plan = planAttachmentAssets(projects, ["one.atlas","one.png"]);
  assert.equal(plan.missing.length, 1);
  assert.match(plan.missing[0].reason, /no matching image/i);
});


test("scopes atlas-region basename resolution to each source project directory", () => {
  const projects = [
    project("alpha/project.spine", {hero:{type:"region",path:"hero"}}),
    project("beta/project.spine", {hero:{type:"region",path:"hero"}})
  ];
  const plan = planAttachmentAssets(projects, [
    "alpha/.atlas-unpacked/hero.png",
    "beta/.atlas-unpacked/hero.png"
  ]);
  assert.equal(plan.missing.length, 0);
  assert.equal(plan.projects[0].json.skins[0].attachments.slot.hero.path, "alpha__.atlas-unpacked__hero.png");
  assert.equal(plan.projects[1].json.skins[0].attachments.slot.hero.path, "beta__.atlas-unpacked__hero.png");
});


test("does not borrow an image from a different source project when a local attachment is missing", () => {
  const projects = [
    project("alpha/project.spine", {body:{type:"region",path:"images/body"}}),
    project("beta/project.spine", {body:{type:"region",path:"images/body"}})
  ];
  const plan = planAttachmentAssets(projects, ["beta/images/body.png"]);
  assert.equal(plan.missing.length, 1);
  assert.equal(plan.missing[0].project, "alpha/project.spine");
  assert.equal(plan.projects[1].json.skins[0].attachments.slot.body.path, "beta__images__body.png");
});


test("keeps flattened-path collision candidates distinct in the unified images directory", () => {
  const projects = [
    project("x/project.spine", {nested:{type:"region",path:"y.png"}}),
    project("project.spine", {flat:{type:"region",path:"x__y.png"}})
  ];
  const plan = planAttachmentAssets(projects, ["x/y.png", "x__y.png"]);
  assert.equal(plan.missing.length, 0);
  assert.equal(plan.copies.length, 2);
  assert.notEqual(plan.copies[0].outputPath, plan.copies[1].outputPath);
  assert.deepEqual(plan.copies.map(item => item.sourcePath), ["x/y.png", "x__y.png"]);
  assert.equal(plan.projects[0].json.skins[0].attachments.slot.nested.path, plan.copies[0].outputPath);
  assert.equal(plan.projects[1].json.skins[0].attachments.slot.flat.path, plan.copies[1].outputPath);
});
