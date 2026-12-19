"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluate } = require("../scripts/policy-check.js");

test("policy: in-scope change with NOTES.md passes", () => {
  const r = evaluate({ changedFiles: ["game.js", "test/game.test.js", "NOTES.md"] });
  assert.deepEqual(r.errors, []);
});

test("policy: code change without NOTES.md fails", () => {
  const r = evaluate({ changedFiles: ["game.js"] });
  assert.ok(r.errors.some((e) => e.includes("NOTES.md")));
});

test("policy: out-of-scope path fails", () => {
  const r = evaluate({ changedFiles: ["package.json", "NOTES.md"] });
  assert.ok(r.errors.some((e) => e.includes("diff scope")));
});

test("policy: stale snapshot overlapping main fails, non-overlap only warns", () => {
  const overlap = evaluate({
    changedFiles: ["game.js", "NOTES.md"],
    mainChangedFiles: ["game.js"],
    behindMain: true,
  });
  assert.ok(overlap.errors.some((e) => e.includes("stale snapshot")));
  const clean = evaluate({
    changedFiles: ["style.css", "NOTES.md"],
    mainChangedFiles: ["game.js"],
    behindMain: true,
  });
  assert.deepEqual(clean.errors, []);
  assert.equal(clean.warnings.length, 1);
});

test("policy: docs-only and workflow changes are in scope", () => {
  assert.deepEqual(evaluate({ changedFiles: ["README.md"] }).errors, []);
  assert.deepEqual(
    evaluate({ changedFiles: [".github/workflows/ci.yml", "scripts/policy-check.js", "NOTES.md"] }).errors,
    []
  );
});
