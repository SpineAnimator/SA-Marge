import test from "node:test";
import assert from "node:assert/strict";
import {safeRelativePath, findImageDuplicates, buildImportArgs} from "../src/core.js";

test("rejects traversal and absolute upload paths", () => {
  assert.throws(() => safeRelativePath("../outside.png"));
  assert.throws(() => safeRelativePath("/etc/passwd"));
  assert.equal(safeRelativePath("images/hero.png"), "images/hero.png");
});

test("reports byte-identical images without deleting or renaming them", () => {
  const duplicates = findImageDuplicates([
    {path:"a/hero.png", sha256:"abc"},
    {path:"b/hero-copy.png", sha256:"abc"},
    {path:"c/unique.png", sha256:"def"}
  ]);
  assert.deepEqual(duplicates, [["a/hero.png","b/hero-copy.png"]]);
});

test("builds sequential Spine project imports into one output project", () => {
  const args = buildImportArgs([
    "/tmp/job/one/source.spine",
    "/tmp/job/two/source.spine"
  ], "/tmp/job/output/merged.spine");
  assert.deepEqual(args, [
    "-i","/tmp/job/one/source.spine","-o","/tmp/job/output/merged.spine","-r",
    "-i","/tmp/job/two/source.spine","-o","/tmp/job/output/merged.spine","-r"
  ]);
});

test("requires at least two native Spine projects", () => {
  assert.throws(() => buildImportArgs(["/tmp/one.spine"], "/tmp/out.spine"));
});

test("accepts JSON and binary skeleton exports alongside native projects", () => {
  const args = buildImportArgs(["/tmp/a/export.json","/tmp/b/export.skel"],"/tmp/out/merged.spine");
  assert.deepEqual(args,["-i","/tmp/a/export.json","-o","/tmp/out/merged.spine","-r","-i","/tmp/b/export.skel","-o","/tmp/out/merged.spine","-r"]);
});
test("rejects unrelated files as skeleton inputs", () => {
  assert.throws(() => buildImportArgs(["/tmp/a/readme.txt","/tmp/b/export.skel"],"/tmp/out/merged.spine"));
});
