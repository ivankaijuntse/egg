"use strict";
// Integrator-policy checks for pull requests (see NOTES.md "CI").
// Pure logic is exported for tests; the CLI gathers the file lists from git.
const { execFileSync } = require("node:child_process");

// Paths a normal Egg PR may touch. Anything else is out of scope and
// needs a human/integrator decision, not a silent merge.
const ALLOWED = [
  /^(index\.html|style\.css|game\.js|\.nojekyll)$/,
  /^test\/[^/]+\.test\.js$/,
  /^scripts\/[^/]+\.js$/,
  /^\.github\/workflows\/[^/]+\.ya?ml$/,
  /^[^/]+\.md$/,
];
const MAX_FILES = 20;

function evaluate({ changedFiles, mainChangedFiles = [], behindMain = false }) {
  const errors = [];
  const warnings = [];
  const changed = [...new Set(changedFiles)].filter(Boolean);
  if (changed.length === 0) errors.push("empty diff: no files changed");
  if (changed.length > MAX_FILES) {
    errors.push(`diff scope: ${changed.length} files changed (max ${MAX_FILES}); split the PR`);
  }
  for (const file of changed) {
    if (!ALLOWED.some((re) => re.test(file))) {
      errors.push(`diff scope: ${file} is outside the allowed Egg paths`);
    }
  }
  // Stale snapshot: branch diverged behind main and touches a file main
  // changed since divergence — merging could silently revert that work.
  if (behindMain) {
    const overlap = changed.filter((f) => mainChangedFiles.includes(f));
    if (overlap.length > 0) {
      errors.push(
        `stale snapshot: branch is behind main and touches files main changed since divergence: ${overlap.join(", ")}; rebase on current main`
      );
    } else {
      warnings.push("branch is behind main (no overlapping files); rebase before merge");
    }
  }
  // Standing rule: context .md files updated in the same PR.
  const nonMd = changed.filter((f) => !f.endsWith(".md"));
  if (nonMd.length > 0 && !changed.includes("NOTES.md")) {
    errors.push("context: NOTES.md must be updated in the same PR as code/workflow changes");
  }
  return { errors, warnings };
}

function gitFiles(range) {
  const out = execFileSync("git", ["diff", "--name-only", range], { encoding: "utf8" });
  return out.split("\n").filter(Boolean);
}

function main() {
  const base = process.env.BASE_SHA || process.argv[2];
  const head = process.env.HEAD_SHA || process.argv[3] || "HEAD";
  if (!base) {
    console.log("policy-check: no BASE_SHA (not a PR); skipping");
    return;
  }
  const mergeBase = execFileSync("git", ["merge-base", base, head], { encoding: "utf8" }).trim();
  const baseSha = execFileSync("git", ["rev-parse", base], { encoding: "utf8" }).trim();
  const { errors, warnings } = evaluate({
    changedFiles: gitFiles(`${mergeBase}..${head}`),
    mainChangedFiles: gitFiles(`${mergeBase}..${baseSha}`),
    behindMain: mergeBase !== baseSha,
  });
  for (const w of warnings) console.log(`warning: ${w}`);
  for (const e of errors) console.error(`error: ${e}`);
  if (errors.length > 0) process.exit(1);
  console.log("policy-check: ok");
}

if (require.main === module) main();
module.exports = { evaluate, ALLOWED, MAX_FILES };
