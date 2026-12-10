import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

// Probe: runs audit's "a kept pass" tests once with axe.ts as it is, then once per mutant that deletes one of the kept
// pass's invalidations, and reports which tests fail under each. Always exits 0.
const file = "registry/ouro/lib/ouro/testing/axe.ts";
const original = readFileSync(file, "utf8");
// Leaves a property out everywhere the cache reads it: the full style's denylist, the cheap key's list and the anywhere flags.
const deny = (...names) => [
  ["const ignoresPaint = (name: string) => paintIgnores.some", `const ignoresPaint = (name: string) => /^(${names.join("|")})$/.test(name) || paintIgnores.some`],
  ...names.map((name) => [`"${name}", `, "", "all", "optional"]),
];
const denyPattern = (pattern) => [["const ignoresPaint = (name: string) => paintIgnores.some", `const ignoresPaint = (name: string) => /${pattern}/.test(name) || paintIgnores.some`]];
const mutants = {
  baseline: [],
  "background-color": deny("background-color"),
  "background-image": deny("background-image"),
  opacity: deny("opacity"),
  filter: deny("filter"),
  "mix-blend-mode": deny("mix-blend-mode"),
  "text-transform": deny("text-transform"),
  "color alone": deny("color"),
  "every colour property": denyPattern("color$"),
  "nothing reaches inside": [["    if (changed.some((part) => part === \"(reaches inside)\"", "    if (false && changed.some((part) => part === \"(reaches inside)\""]],
  "a new element": [["    if (!was || !is || was.boxed !== is.boxed) {", "    if (!was || !is) continue;\n    if (was.boxed !== is.boxed) {"]],
  "a hidden layer": [["if (layer && !layer.closest(hiddenFromAt)) continue;", "if (layer) continue;"]],
  "a far element's place": [["  if (was.place !== is.place) changed.push(\"(place)\");", "  if (was.full && is.full && was.place !== is.place) changed.push(\"(place)\");"]],
  "gaining a box": [["    if (!was || !is || was.boxed !== is.boxed) {", "    if (was && is && was.boxed !== is.boxed) continue;\n    if (!was || !is) {"]],
  "a plain audit keeps": [["on: options.keepPasses === true", "on: true"]],
};
const lines = [];
for (const [name, edits] of Object.entries(mutants)) {
  let source = original;
  for (const [from, to, all, optional] of edits) {
    if (!source.includes(from)) {
      if (optional) continue;
      throw new Error(`${name}: ${from} not found`);
    }
    source = all ? source.split(from).join(to) : source.replace(from, to);
  }
  writeFileSync(file, source);
  const run = spawnSync("pnpm", ["exec", "vitest", "run", "--project", "ouro-webkit", "--project", "ouro-chromium", "--retry=0", "registry/ouro/lib/ouro/testing/axe.test.ts", "-t", "a kept pass"], { encoding: "utf8", env: { ...process.env, CI: "true" }, timeout: 900_000 });
  writeFileSync(file, original);
  const out = `${run.stdout}\n${run.stderr}`;
  const failed = [...new Set(out.split("\n").filter((line) => /(FAIL|×)/.test(line) && /(kept pass|is measured again|holds while|is not kept)/.test(line)).map((line) => line.trim().slice(0, 240)))];
  const counts = /Tests\s+(.+)$/m.exec(out)?.[1] ?? "no summary";
  lines.push(`### ${name}\n${counts}\n${failed.length === 0 ? "- no test failed" : failed.map((test) => `- failed ${test}`).join("\n")}\n`);
  console.log(lines.at(-1));
  if (name === "baseline" && failed.length > 0) console.log(out.split("\n").slice(-120).join("\n"));
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
