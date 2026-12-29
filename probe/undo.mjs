// Undoes each part of the change, one at a time, and says which of its tests fail.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const P = "scripts/mutation/plugins.mjs";
const undo = [
  ["nothing undone", null],
  ["an unopened page is a timeout", P, 'if (run.unreached) return { status: MutantRunStatus.Error,', 'if (run.unreached) return { status: MutantRunStatus.Timeout,'],
  ["no margin before Stryker's limit", P, "const unreachedMarginMs = 2_000;", "const unreachedMarginMs = 0;"],
  ["every hang is an unopened page", P, '!reached.has(name) && resolve("unreached")', 'resolve("unreached")'],
  ["an unfinished runner goes on", P, "if (this.unfinished) throw", "if (false) throw"],
  ["a failed launch is a kill", P, "  /^browserType\\.(?:launch|launchPersistentContext|connect): /,\n", ""],
  ["a page that cannot open is a kill", P, "  /^browserContext\\.newPage: /,\n", ""],
  ["a crash does not run again", P, "if (!first.crashed) return first;", "return first;"],
  ["a second crash is no verdict", P, "if (!second.crashed) return second;", "return second;"],
  ["a crash before the mutant was on runs again", P, "reached.has(this.project) && run.errors", "run.errors"],
];
const names = ["a mutant whose browser was lost", "a mutant's own error is still a kill", "a mutant no page asked for", "a mutant whose page crashed"];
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
