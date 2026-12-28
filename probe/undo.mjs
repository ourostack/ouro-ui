// Undoes each part of the change, one at a time, and says which of its tests fail.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const P = "scripts/mutation/plugins.mjs";
const undo = [
  ["nothing undone", null],
  ["no error is a connection failure", P, "  if (!error) return false;\n", "  if (error || !error) return false;\n"],
  ["every error is a connection failure", P, "  if (!error) return false;\n", "  if (error) return true;\n"],
  ["the gate ignores unjudged mutants", "scripts/mutation.mjs", "const unjudged = results.filter(isUnjudged);", "const unjudged = [];"],
  ["unjudged mutants are kept", "scripts/mutation/cache.mjs", "export function dropUnjudged(report) {\n", "export function dropUnjudged(report) {\n  if (report) return report;\n"],
  ["every runner takes one folder", "scripts/mutation/vite-cache.mjs", "  mkdirSync(parent, { recursive: true });\n", "  mkdirSync(parent, { recursive: true });\n  if (parent) return join(parent, \"1\");\n"],
  ["a folder is never taken over", "scripts/mutation/vite-cache.mjs", "if (Number.isNaN(owner) || isRunning(owner)) continue;", "if (owner) continue;"],
  ["Vitest ignores the claimed cache", "vitest.config.ts", "...(mutationCache ? { cacheDir: mutationCache } : {}),", ""],
];
const names = ["a mutant whose browser was lost", "a mutant's own error is still a kill", "a mutant with no verdict fails", "dropUnjudged leaves", "runners that start together each claim", "a restarted runner takes over", "a runner gives Vitest the cache"];
mkdirSync("probe-out", { recursive: true });
const out = ["### Each part of the change undone", "", "| Undone | Passed | Failed |", "| --- | --- | --- |"];
for (const [what, file, from, to] of undo) {
  const kept = file && readFileSync(file, "utf8");
  if (file) {
    if (!kept.includes(from)) throw new Error(`${what}: text not found`);
    writeFileSync(file, kept.replace(from, () => to));
  }
  const run = spawnSync("node", ["--test", "--test-reporter=tap", `--test-name-pattern=${names.join("|")}`, "scripts/mutation.test.mjs"], { encoding: "utf8" });
  if (file) writeFileSync(file, kept);
  writeFileSync(`probe-out/undo-${undo.findIndex((entry) => entry[0] === what)}.tap`, run.stdout + run.stderr);
  const lines = run.stdout.split("\n").map((line) => line.trim());
  const passed = lines.filter((line) => /^ok \d+ - /.test(line) && !/# SKIP/.test(line)).length;
  const failed = lines.filter((line) => /^not ok \d+ - /.test(line)).map((line) => line.replace(/^not ok \d+ - /, ""));
  out.push(`| ${what} | ${passed} | ${failed.join("; ")} |`);
  console.log(out.at(-1));
}
writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${out.join("\n")}\n`, { flag: "a" });
