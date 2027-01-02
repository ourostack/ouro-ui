import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { mention, onlyListsNames, plannedJobs, reach } from "./ci-reach.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ciText = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const pathsText = readFileSync(join(root, "scripts/ci-paths.mjs"), "utf8");

test("any name a file could load a script by counts, and a plain word, another file's name or a path elsewhere does not", () => {
  const path = "scripts/part-needs.mjs";
  for (const [from, text] of [
    ["test/a.test.ts", 'import { x } from "../scripts/part-needs.mjs";'],
    ["scripts/a.mjs", 'import { x } from "./part-needs";'],
    ["site/vite.config.ts", 'spawnSync("node", [join(root, "scripts", "part-needs.mjs")]);'],
    ["site/vite.config.ts", "const name = `part-needs`;"],
    ["package.json", '"docs": "node scripts/part-needs.mjs --render"'],
    [".github/workflows/ci.yml", 'node "$GITHUB_WORKSPACE/scripts/part-needs.mjs"'],
    [".github/workflows/ci.yml", "hashFiles('scripts/*.mjs')"],
    ["vitest.config.ts", 'include: ["**/*.{mjs,js}"]'],
    ["test/a.test.ts", "await import(`../scripts/${name}.mjs`);"],
    ["test/a.test.ts", 'readdirSync(join(root, "scripts"))'],
    ["test/a.test.ts", '["registry", "scripts"].flatMap(walk)'],
    ["test/a.test.ts", 'for (const file of walk("scripts")) await import(file);'],
    ["test/a.test.ts", 'execFileSync("git", ["ls-files", "-z", "scripts/"])'],
    ["tsconfig.json", '"include": ["scripts"]'],
    ["test/a.test.ts", 'execSync("git ls-files scripts");'],
    ["test/a.test.ts", "walk(`scripts`);"],
    ["test/a.test.ts", "join(root, `scripts/`)"],
    [".github/workflows/ci.yml", "find scripts/ -name '*.mjs' -exec node {} \\;"],
    ["package.json", '"test": "node --test scripts/"'],
    ["package.json", '"check": "tsx --test scripts"'],
    [".github/workflows/ci.yml", "shellcheck scripts"],
    ["test/a.test.ts", 'spawnSync("git", ["ls-files", "scripts"]);'],
    [".github/workflows/ci.yml", "find scripts -name '*.mjs' -exec node {} \\;"],
    [".github/workflows/ci.yml", "for file in $(git ls-files scripts); do"],
    ["package.json", '"lint": "eslint scripts"'],
    ["test/a.test.ts", 'new URL("../scripts/" + name, import.meta.url)'],
    ["scripts/a.mjs", "await import(`./${name}.mjs`);"],
    ["test/a.test.ts", "await import(`../scripts/part-${kind}.mjs`);"],
    ["test/a.test.ts", 'await import("../scripts/part-" + kind + ".mjs");'],
    ["test/a.test.ts", 'join(root, "scripts", `part-${kind}.mjs`)'],
    [".github/workflows/ci.yml", "node scripts/part-$KIND.mjs"],
    [".github/workflows/ci.yml", "for file in scripts/{links,part-needs}.mjs; do"],
  ]) assert.ok(mention(path, from, text, new Set(["registry/"])), `${from}: ${text}`);
  for (const [from, text, known = []] of [
    ["test/a.test.ts", 'testExists: "scripts/part-needs.test.mjs::a test"'],
    ["test/a.test.ts", 'import x from "./part-needs-list.mjs";'],
    ["site/src/a.ts", 'import x from "./parts/part-needs";', ["site/src/parts/part-needs"]],
    ["site/src/a.ts", 'read("part-needs.json")'],
    ["tsconfig.json", '"paths": { "@/*": ["./*"] }'],
    ["registry/a.mjs", "throw new Error(`${/** @type {Error} */ (error).message}`);"],
    ["scripts/a.mjs", 'if (command === "scripts") run();'],
    ["scripts/a.mjs", 'readTimings("scripts")'],
    ["scripts/a.mjs", 'Object.fromEntries(["vitest", "scripts", "e2e"].map(read))'],
    ["site/e2e/a.spec.ts", 'expect(text).toBe("scripts and tasks 90 ms");'],
    ["scripts/a.mjs", '["scripts", /^scripts \\(\\d+\\)$/],'],
    ["scripts/a.mjs", 'join(root, "scripts", "pin-only.mjs")'],
    ["package.json", '"scripts": {'],
    ["registry/a.ts", '"rule": "No repository path (`src/`, `scripts/`, `registry/`) in a message."'],
    [".github/workflows/ci.yml", "mkdir -p scripts .github/workflows"],
  ]) assert.equal(mention(path, from, text, new Set(known)), null, `${from}: ${text}`);
  // One plain word is a name only beside its folder's, and a page's address is no path to a script.
  assert.ok(mention("scripts/adoption/ledger.mjs", "test/a.ts", 'load("adoption", "ledger")'));
  assert.equal(mention("scripts/adoption/ledger.mjs", "test/a.ts", 'label: "ledger"'), null);
  assert.equal(mention("scripts/adoption/ledger.mjs", "site/e2e/zoom.spec.ts", '["ax/", "adoption/"]'), null);
  assert.equal(mention("scripts/cross-kit/table.mjs", "feel/a.tsx", "<table></table>"), null);
  assert.equal(mention("scripts/claims.mjs", ".github/ouro-check.json", '"/docs/claims/": 135'), null);
});

test("a script is reached through others at any depth, also when it was removed, and a comment or a script test does not reach one", () => {
  const scratch = scratchDir("ci-reach-");
  const files = {
    ".github/workflows/ci.yml": "jobs:\n  plan:\n    steps:\n      - run: node scripts/planner.mjs\n  browser:\n    if: needs.plan.outputs.browser != 'false'\n    steps:\n      - run: node scripts/deep.mjs\n  scripts:\n    if: needs.plan.outputs.tested != 'true'\n    steps:\n      - run: node scripts/tests-only.mjs\n",
    "scripts/planner.mjs": "",
    "scripts/deep.mjs": 'import "./middle.mjs";',
    "scripts/middle.mjs": 'import "./bottom-one.mjs";\nimport "./gone-now.mjs";',
    "scripts/bottom-one.mjs": "",
    "scripts/tests-only.mjs": "",
    "scripts/alone.mjs": "",
    "scripts/alone.test.mjs": 'import "./alone.mjs";',
    "scripts/beside-one.mjs": "",
    "scripts/beside-two.mjs": "",
    "test/shared.ts": '// scripts/alone.mjs says more.\n/* scripts/alone.mjs */\n/**\n * scripts/alone.mjs\n */\nawait import(\n  /* @vite-ignore */ "../scripts/beside-one.mjs",\n);\n/** @type {any} */ const two = require("../scripts/beside-two.mjs");\n',
    "docs/guide.md": "Run node scripts/alone.mjs.",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(scratch, path)), { recursive: true });
    writeFileSync(join(scratch, path), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: scratch });
  execFileSync("git", ["add", "-A"], { cwd: scratch });
  const chain = (path) => reach([path], scratch)[0].reached;
  assert.match(chain("scripts/bottom-one.mjs"), /named by scripts\/middle\.mjs .*named by scripts\/deep\.mjs .*named by ci\.yml's browser job/);
  assert.match(chain("scripts/gone-now.mjs"), /ci\.yml's browser job/);
  assert.match(chain("scripts/planner.mjs"), /ci\.yml's plan job/);
  assert.equal(chain("scripts/alone.mjs"), null);
  for (const path of ["scripts/beside-one.mjs", "scripts/beside-two.mjs"]) assert.match(chain(path), /test\/shared\.ts/, "code after a comment on its line still counts");
  assert.equal(chain("scripts/tests-only.mjs"), null, "the script tests' job reads no plan, so it runs the same");
  assert.match(chain("scripts/a b.mjs"), /a character/);
  assert.deepEqual(reach(["scripts/alone.mjs", "scripts/planner.mjs", "scripts/tests-only.mjs"], scratch).length, 2, "one shared script settles it");
});

test("the pushes that waited for every job: part-needs and the parity matrix reach none the plan narrows, and AX Feel was never asked about", () => {
  // Branch card-0a6529a0a910-part-issues, which also lists its new script in ci-paths.mjs.
  const listed = pathsText.replace('"part-needs.mjs", ', "");
  assert.notEqual(listed, pathsText);
  const parts = reach([".github/workflows/part-needs.yml", "changes/part-issues.md", "docs/platforms/parity.md", "scripts/ci-paths.mjs", "scripts/part-needs.mjs", "scripts/part-needs.test.mjs", "scripts/workflows.test.mjs"], root, () => listed);
  assert.deepEqual(parts, ["scripts/ci-paths.mjs", "scripts/part-needs.mjs"].map((path) => ({ path, reached: null })));
  // Branch card-0a6529a0a910.
  assert.deepEqual(reach([".github/workflows/apple-release.yml", "scripts/parity-data/platforms.json", "scripts/parity-matrix.mjs", "scripts/parity-matrix.test.mjs"]), [{ path: "scripts/parity-matrix.mjs", reached: null }]);
  // Branch card-3bd3d03aa337: ci-paths.mjs already scopes scripts/ax-feel/.
  assert.deepEqual(reach(["docs/guides/ax-eval.md", "scripts/ax-feel/score.mjs", "scripts/ax-feel/ax-feel.test.mjs"]), []);
});

test("a script a test, a generator, a check or the plan itself loads is still shared", () => {
  for (const path of ["scripts/test-impact.mjs", "scripts/ci-reach.mjs", "scripts/ci-relevance.mjs", "scripts/feel-gate.mjs", "scripts/motion-actions.mjs", "scripts/gen-docs.mts", "scripts/source-rules.mjs", "scripts/check/kit.mts", "scripts/story-costs.mjs", "scripts/headroom.mjs", "scripts/sr-classify.mjs", "scripts/tree.mjs", "scripts/generate.mjs", "scripts/install-check.mjs"]) {
    assert.ok(reach([path])[0].reached, path);
  }
  assert.ok(reach(["scripts/ci-paths.mjs"], root, () => pathsText.replace("tiers: []", 'tiers: ["browser"]'))[0].reached, "a rule changed");
});

test("ci-paths.mjs says the same only when nothing but plain names in runsAll changed", () => {
  // It is not read for the scripts it names, so it may load none.
  assert.doesNotMatch(pathsText, /^\s*(?:import|export .* from)\b|\bimport\(|\brequire\(/m);
  assert.ok(onlyListsNames(pathsText, pathsText.replace('"ci-paths.mjs", ', '"ci-paths.mjs", "new-one.mjs", ')));
  assert.ok(!onlyListsNames(pathsText, pathsText.replace('"ci-paths.mjs", ', '"ci-paths.mjs", ...more(), ')));
  assert.ok(!onlyListsNames(pathsText, pathsText.replace("const sharedSuite", "const otherSuite")));
  // A name taken out, or moved to another list, or a list renamed, is a change to what runs everything.
  assert.ok(!onlyListsNames(pathsText, pathsText.replace('"ci-paths.mjs", ', "")));
  assert.ok(!onlyListsNames(pathsText, pathsText.replace("  scripts: [", "  tools: [")));
  assert.ok(!onlyListsNames(pathsText, pathsText.replace('"ci-paths.mjs", ', "").replace('"__screenshots__/", ', '"__screenshots__/", "ci-paths.mjs", ')));
  assert.ok(!onlyListsNames("", pathsText));
});

/** What each planner says of `files` when the plan job found `unreached`. */
function planned(files, unreached) {
  const script = `
    import { designPages } from "./scripts/design-pages.mjs";
    import { feelGatePlan } from "./scripts/feel-gate.mjs";
    import { relevance, targets } from "./scripts/ci-relevance.mjs";
    import { testImpact } from "./scripts/test-impact.mjs";
    const files = ${JSON.stringify(files)};
    const runs = Object.fromEntries(Object.keys(targets).map((target) => [target, relevance(target, files).run]));
    const { full, components } = testImpact(files);
    console.log(JSON.stringify({ ...runs, full, components: full ? "all" : components.join(), feel: (await feelGatePlan(files)).run, everyPage: designPages(files).all }));`;
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: root, encoding: "utf8", env: { ...process.env, OURO_UNREACHED: unreached.join(" ") } });
  assert.ok(stdout, stderr);
  return JSON.parse(stdout);
}

test("every planner agrees: an unreached script starts no browser, design, install, heavy, check or Feel job, and a shared file beside it starts them all", () => {
  const files = ["scripts/ci-paths.mjs", "scripts/part-needs.mjs", "scripts/part-needs.test.mjs", ".github/workflows/part-needs.yml", "changes/part-issues.md"];
  const unreached = files.slice(0, 2);
  const none = { installs: false, "install-current": false, heavy: false, browser: false, screens: false, check: false, full: false, components: "", feel: false, everyPage: false };
  const all = { installs: true, "install-current": true, heavy: true, browser: true, screens: true, check: true, full: true, components: "all", feel: true, everyPage: true };
  assert.deepEqual(planned(files, unreached), none);
  assert.deepEqual(planned(files, []), all, "the merge queue, main and a step that failed");
  assert.deepEqual(planned([...files, "scripts/test-impact.mjs"], unreached), all);
  assert.deepEqual(planned(["scripts/part-needsXmjs"], unreached), all, "a name is matched whole");
});

test("only a pull request asks, before any planner, and a question that fails leaves every script shared", () => {
  const { steps } = parse(ciText, { maxAliasCount: -1 }).jobs.plan;
  const asks = steps.filter((step) => /ci-reach|OURO_UNREACHED/.test(JSON.stringify(step)));
  assert.deepEqual(asks.map(({ id }) => id), ["reach"]);
  assert.equal(asks[0].if, "github.event_name == 'pull_request' && steps.base.outputs.ref != ''");
  assert.equal(asks[0]["continue-on-error"], true);
  const planners = steps.findIndex((step) => /scripts\/(?:test-impact|ci-relevance|design-pages|feel-gate|push-plan)\.mjs/.test(step.run ?? ""));
  assert.ok(steps.indexOf(asks[0]) < planners);
  assert.ok(steps.findIndex(({ run }) => /^pnpm i /.test(run ?? "")) < steps.indexOf(asks[0]), "it reads YAML, so the packages are in");
  const env = join(scratchDir("ci-reach-env-"), "env");
  writeFileSync(env, "");
  const run = (...args) => spawnSync(process.execPath, [join(root, "scripts/ci-reach.mjs"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_ENV: env } }).status;
  assert.equal(run("no-such-commit", "HEAD"), 1);
  assert.equal(run(), 1);
  assert.equal(run("HEAD", "HEAD"), 0);
  assert.equal(readFileSync(env, "utf8"), "");
});

test("the jobs that always run read no plan, and every job a planner can leave out does", () => {
  const ids = plannedJobs(ciText).map(({ id }) => id);
  for (const id of ["plan", "browser", "subsets", "design", "site-build", "feel-gate", "themes-shard", "conformance-shard", "visual", "e2e-shard", "sweep-shard", "latency-shard", "lighthouse", "theme-install", "install-prep", "install-shard", "install-checks", "install-upgrade", "install-current", "check-node"]) assert.ok(ids.includes(id), id);
  for (const id of ["checks", "scripts", "scripts-browser", "registry", "mutation-plan", "attribution"]) assert.ok(!ids.includes(id), id);
});
