import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { scratchDir } from "../scratch.mjs";
import { appleBehaviour, behaviourCaseNames, behaviourJobs, behaviourSpecs, caseTable, componentCaseNames, componentSpecs, jobLog, kits, latestMain, latestResults, parseBehaviour, parseComponentCases, sameCases, source } from "./table.mjs";

test("sameCases counts the case files a kit holds byte for byte, and names the ones that differ", () => {
  const dir = scratchDir("cross-kit");
  const core = join(dir, "core");
  const kit = join(dir, "kit");
  mkdirSync(core);
  mkdirSync(kit);
  writeFileSync(join(core, "a.json"), "{}");
  writeFileSync(join(core, "b.json"), "{}");
  writeFileSync(join(kit, "a.json"), "{}");
  writeFileSync(join(kit, "b.json"), '{"x":1}');
  assert.deepEqual(sameCases(core, kit), { cases: 2, same: 1, differing: ["b.json"] });
});

test("a kit's log becomes per-case results, and the table shows - where a kit names no case", async () => {
  const { parseCases, caseTable } = await import("./table.mjs");
  const win = parseCases("windows", 'Passed Ouro.Tests.A2UITests.Each_case_resolves_to_its_expect(name: "a.json") [1 ms]\nFailed Ouro.Tests.A2UITests.Each_case_resolves_to_its_expect(name: "b.json")');
  const web = parseCases("web", "✔ core case a.json resolves to its expect (2ms)");
  const apple = parseCases("apple", '◇ Test case passing 1 argument name → "a.json" to resolvesToExpect(_:) started.\n◇ Test case passing 1 argument name → "b.json" to resolvesToExpect(_:) started.\n✘ Test case passing 1 argument name → "b.json" to resolvesToExpect(_:) failed after 0.1 seconds.');
  assert.deepEqual([...win], [["a.json", true], ["b.json", false]]);
  assert.deepEqual([...apple], [["a.json", true], ["b.json", false]]);
  assert.equal(caseTable(["a.json", "b.json"], { web, windows: win }), "| Case | web | windows |\n|---|---|---|\n| a.json | pass | pass |\n| b.json | - | FAIL |");
});

test("Windows' cases about names count from the test that waits for the name rule, and only a full check of a case counts", async () => {
  const { parseCases } = await import("./table.mjs");
  const named = "Ouro.Tests.A2UITests.Each_case_about_names_does_too_once_the_name_rule_is_at_its_release";
  const log = [
    `2026-12-31T04:36:16.0239703Z   Passed ${named}(name: "confirm-names.json") [1 ms]`,
    `2026-12-31T04:36:16.0240815Z   Failed ${named}(name: "invalid-names.json") [1 ms]`,
    '2026-12-31T04:36:16.0045025Z   Passed Ouro.Tests.A2UITests.Each_tree_a_case_gives_passes_the_tree_validator(name: "invalid-tree.json") [1 ms]',
    `2026-12-31T04:36:16.0250000Z   Skipped ${named} [1 ms]`,
  ].join("\n");
  assert.deepEqual([...parseCases("windows", log)], [["confirm-names.json", true], ["invalid-names.json", false]]);
});

test("Android's component case lines become results keyed spec/case, and core's specs name the cases to look for", async () => {
  const { parseComponentCases, componentCaseNames } = await import("./table.mjs");
  const results = parseComponentCases("android", "| tab-bar/two-tabs | pass |\n| sidebar/collapsed-rail | FAIL |\n| a2ui.json | pass |");
  assert.deepEqual([...results], [["tab-bar/two-tabs", true], ["sidebar/collapsed-rail", false]]);
  const win = parseComponentCases("windows", '2026-11-20T19:00:00Z Passed Ouro.Claims.Each_spec_case_holds(name: "tabs/two")\nFailed Ouro.Claims.Each_spec_case_holds(name: "sidebar/rail")');
  assert.deepEqual([...win], [["tabs/two", true], ["sidebar/rail", false]]);
  const forms = parseComponentCases("windows", 'Passed Ouro.Claims.Each_spec_case_holds(name: "switch/wifi")\nPassed Ouro.Claims.Each_spec_case_holds(name: "select/course")');
  assert.deepEqual([...forms], [["switch/wifi", true], ["select/course", true]]);
  const dir = scratchDir("cross-kit-specs");
  mkdirSync(join(dir, "standard/hx/components"), { recursive: true });
  writeFileSync(join(dir, "standard/hx/components/tabs.spec.json"), JSON.stringify({ cases: [{ id: "recipe-sections" }] }));
  assert.deepEqual(componentCaseNames(dir, ["tabs"]), ["tabs/recipe-sections"]);
});

test("a kit's behaviour lines become results keyed spec/case, and core's specs name the behaviour cases to look for", async () => {
  const { parseBehaviour, behaviourCaseNames, caseTable } = await import("./table.mjs");
  const log = "behaviour button/press-by-keyboard: pass\nbehaviour switch/toggle: FAIL: after step 1, state differs (2 more)\nbehaviour switch/toggle: pass\n| a2ui.json | pass |";
  const results = parseBehaviour(log);
  assert.deepEqual([...results], [["button/press-by-keyboard", true], ["switch/toggle", false]]);
  const dir = scratchDir("cross-kit-behaviour");
  mkdirSync(join(dir, "standard/hx/components"), { recursive: true });
  writeFileSync(join(dir, "standard/hx/components/button.spec.json"), JSON.stringify({ cases: [], behaviour: [{ id: "press-by-keyboard" }] }));
  writeFileSync(join(dir, "standard/hx/components/tabs.spec.json"), JSON.stringify({ cases: [] }));
  const names = behaviourCaseNames(dir, ["button", "tabs"]);
  assert.deepEqual(names, ["button/press-by-keyboard"]);
  assert.equal(caseTable(names, { web: results, apple: new Map() }), "| Case | web | apple |\n|---|---|---|\n| button/press-by-keyboard | pass | - |");
});

test("the grid includes Sheet's core cases and only displays behaviour cases core declares", () => {
  const dir = scratchDir("cross-kit-sheet");
  const specs = join(dir, "standard/hx/components");
  mkdirSync(specs, { recursive: true });
  for (const spec of new Set([...componentSpecs, ...behaviourSpecs])) {
    writeFileSync(join(specs, `${spec}.spec.json`), JSON.stringify({ cases: [], behaviour: [] }));
  }
  const sheet = join(specs, "sheet.spec.json");
  writeFileSync(sheet, JSON.stringify({ cases: [{ id: "save-to-cookbook" }], behaviour: [] }));
  assert.ok(componentCaseNames(dir, componentSpecs).includes("sheet/save-to-cookbook"));
  const android = parseBehaviour("behaviour sheet/drag-scrollable-body: pass");
  assert.deepEqual(behaviourCaseNames(dir, behaviourSpecs), []);
  writeFileSync(sheet, JSON.stringify({ cases: [{ id: "save-to-cookbook" }], behaviour: [{ id: "drag-from-scroll-edge" }] }));
  const names = behaviourCaseNames(dir, behaviourSpecs);
  assert.deepEqual(names, ["sheet/drag-from-scroll-edge"]);
  const windows = parseBehaviour("behaviour sheet/drag-from-scroll-edge: FAIL: did not close");
  assert.equal(caseTable(names, { web: new Map(), windows, android }), "| Case | web | windows | android |\n|---|---|---|---|\n| sheet/drag-from-scroll-edge | - | FAIL | - |");
  assert.equal(caseTable(names, { android: parseBehaviour("behaviour sheet/drag-from-scroll-edge: pass") }), "| Case | android |\n|---|---|\n| sheet/drag-from-scroll-edge | pass |");
  assert.equal(parseComponentCases("android", "| sheet/save-to-cookbook | pass |").get("sheet/save-to-cookbook"), true);
});

const web = kits.find((k) => k.kit === "web");
const windows = kits.find((k) => k.kit === "windows");
const apple = kits.find((k) => k.kit === "apple");
const otherPhoneShards = (total, except) => Array.from({ length: total }, (_, i) => i + 1)
  .filter((shard) => shard !== except)
  .map((shard) => [`Gallery UI shard ${shard} of ${total} on iPhone`, "success", ""]);

/** A GitHub that answers from `main` and `queue` runs, each with its jobs, and each job with its log; a log that is an Error cannot be read. */
function github({ main, queue = [] }) {
  const said = [];
  const all = [...main, ...(Array.isArray(queue) ? queue : [])];
  const row = ({ id, sha, conclusion }) => ({ databaseId: id, headSha: sha, conclusion, url: `run/${id}` });
  const gh = (_run, verb, ...args) => {
    const viewed = all.find((run) => String(run.id) === args[0]);
    if (verb === "view" && viewed.jobs instanceof Error) throw viewed.jobs;
    if (verb === "view") return { jobs: viewed.jobs.map(([name, conclusion], i) => ({ name, conclusion, databaseId: `${args[0]}/${i}` })) };
    if (!args.includes("merge_group")) return main.map(row);
    if (queue instanceof Error) throw queue;
    return queue.map(row);
  };
  const log = (_repo, id) => {
    const [run, i] = id.split("/");
    const text = all.find((one) => String(one.id) === run).jobs[i][2];
    if (text instanceof Error) throw text;
    return text;
  };
  return { from: source(gh, log, (line) => said.push(line)), said };
}
const behaviour = (from, k) => {
  const { results, sha } = latestResults(from, k, behaviourJobs[k.kit], parseBehaviour);
  return { cases: Object.fromEntries(results), sha };
};
const pass = "behaviour button/press: pass";
const fail = "behaviour button/press: FAIL: after step 1, focus differs";

test("a commit whose main run skipped the tests is read from the merge queue's run on that commit", () => {
  const { from } = github({
    main: [{ id: 2, sha: "bbbbbbbb", conclusion: "success", jobs: [["browser (1/18)", "skipped", ""], ["scripts (1/2)", "skipped", ""]] }],
    queue: [{ id: 9, sha: "not-main", conclusion: "success", jobs: [["browser (1/12)", "success", fail]] }, { id: 1, sha: "bbbbbbbb", conclusion: "success", jobs: [["browser (1/12)", "success", pass], ["scripts (1/2)", "success", ""]] }],
  });
  assert.deepEqual(behaviour(from, web), { cases: { "button/press": true }, sha: "bbbbbbb" });
  assert.deepEqual(latestMain(from, web), { result: "success", url: "run/1", sha: "bbbbbbb" });
});

test("a failure in main's own run shows, whatever the merge queue's run on that commit said", () => {
  const { from } = github({
    main: [{ id: 2, sha: "bbbbbbbb", conclusion: "failure", jobs: [["browser (1/18)", "failure", fail], ["scripts (1/2)", "success", ""], ["scripts (2/2)", "failure", ""]] }],
    queue: [{ id: 1, sha: "bbbbbbbb", conclusion: "success", jobs: [["browser (1/12)", "success", pass], ["scripts (1/2)", "success", ""]] }],
  });
  assert.deepEqual(behaviour(from, web).cases, { "button/press": false });
  assert.equal(latestMain(from, web).result, "failure");
});

test("a cancelled run counts for the jobs it finished, and is passed over when it finished none", () => {
  const older = { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [["windows", "success", pass]] };
  const none = github({ main: [{ id: 2, sha: "bbbbbbbb", conclusion: "cancelled", jobs: [["windows", "cancelled", ""]] }, older] });
  assert.deepEqual(behaviour(none.from, windows), { cases: { "button/press": true }, sha: "aaaaaaa" });
  const failed = github({ main: [{ id: 2, sha: "bbbbbbbb", conclusion: "cancelled", jobs: [["windows", "failure", fail]] }, older] });
  assert.deepEqual(behaviour(failed.from, windows), { cases: { "button/press": false }, sha: "bbbbbbb" });
});

test("a log GitHub will not give is named, and its run shows failures but no passes", () => {
  const older = { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [["browser (1/2)", "success", pass], ["browser (2/2)", "success", pass]] };
  const unread = (text) => github({ main: [{ id: 2, sha: "bbbbbbbb", conclusion: "failure", jobs: [["browser (1/2)", "failure", new Error("HTTP 502")], ["browser (2/2)", "failure", text]] }, older] });
  const passes = unread(pass);
  assert.deepEqual(behaviour(passes.from, web), { cases: { "button/press": true }, sha: "aaaaaaa" });
  assert.match(passes.said.join("\n"), /the log of ourostack\/ouro-ui's job browser \(1\/2\).*HTTP 502/);
  assert.deepEqual(behaviour(unread(`${pass}\nbehaviour switch/toggle: FAIL: after step 1, state differs`).from, web), { cases: { "switch/toggle": false }, sha: "bbbbbbb" });
});

test("a commit whose own jobs GitHub will not list is passed over, not read from the merge queue's pass", () => {
  const { from, said } = github({
    main: [{ id: 3, sha: "bbbbbbbb", conclusion: "failure", jobs: new Error("HTTP 502") }, { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [["browser (1/2)", "success", pass]] }],
    queue: [{ id: 2, sha: "bbbbbbbb", conclusion: "success", jobs: [["browser (1/2)", "success", pass]] }],
  });
  assert.equal(behaviour(from, web).sha, "aaaaaaa");
  assert.equal(said.length, 1);
});

test("a merge queue GitHub will not list still leaves main's own results", () => {
  const { from, said } = github({ main: [{ id: 2, sha: "bbbbbbbb", conclusion: "success", jobs: [["browser (1/2)", "success", pass]] }], queue: new Error("HTTP 502") });
  assert.deepEqual(behaviour(from, web).cases, { "button/press": true });
  assert.equal(said.length, 1);
});

test("a run with a shard that never finished shows no pass, and one that timed out failed", () => {
  const older = { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [["browser (1/2)", "success", pass], ["scripts (1/2)", "success", ""]] };
  const main = (conclusion) => github({ main: [{ id: 2, sha: "bbbbbbbb", conclusion: "cancelled", jobs: [["browser (1/2)", "success", pass], ["browser (2/2)", conclusion, ""], ["scripts (1/2)", "success", ""], ["scripts (2/2)", conclusion, ""]] }, older] }).from;
  assert.equal(behaviour(main("cancelled"), web).sha, "aaaaaaa");
  assert.equal(latestMain(main("cancelled"), web).sha, "aaaaaaa");
  assert.equal(behaviour(main("timed_out"), web).sha, "aaaaaaa");
  assert.deepEqual(latestMain(main("timed_out"), web), { result: "failure", url: "run/2", sha: "bbbbbbb" });
});

test("a kit that prints no such case is read for five finished runs, not for its whole history", () => {
  const quiet = (id) => ({ id, sha: `sha-${id}`, conclusion: "success", jobs: [["windows", "success", ""]] });
  const older = { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [["windows", "success", pass]] };
  assert.equal(behaviour(github({ main: [6, 5, 4, 3].map(quiet).concat(older) }).from, windows).sha, "aaaaaaa");
  assert.equal(behaviour(github({ main: [7, 6, 5, 4, 3].map(quiet).concat(older) }).from, windows).sha, "");
});

test("each column says which commit its results are from", () => {
  assert.equal(caseTable(["a"], { web: new Map([["a", true]]), apple: new Map() }, { web: "bbbbbbb", apple: "" }), "| Case | web | apple |\n|---|---|---|\n| Commit | bbbbbbb | - |\n| a | pass | - |");
});

test("Apple behaviour reads the Mac and iPhone jobs at any shard number, and includes Sheet cases", () => {
  for (const shard of [1, 4, 17]) {
    const { from } = github({ main: [{ id: 2, sha: "bbbbbbbb", conclusion: "success", jobs: [
      ["Build, test, DocC and gallery", "success", "behaviour sheet/escape-closes-it: pass"],
      [`Gallery UI shard ${shard} of 17 on iPhone (free macos-26, Xcode 26)`, "success", "behaviour sheet/drag-scrollable-body-closes-it: pass"],
      ...otherPhoneShards(17, shard),
    ] }] });
    const result = appleBehaviour(from, apple);
    assert.equal(result.read, true);
    assert.deepEqual(Object.fromEntries(result.results), { "sheet/escape-closes-it": true, "sheet/drag-scrollable-body-closes-it": true });
    assert.match(caseTable(["sheet/drag-scrollable-body-closes-it"], { apple: result.results }), /\| sheet\/drag-scrollable-body-closes-it \| pass \|/);
  }
  assert.ok(behaviourSpecs.includes("sheet"));
});

test("Apple behaviour keeps the last non-skipped iPhone shard with the newest Mac result", () => {
  const phone = "Gallery UI shard 4 of 4 on iPhone (free macos-26, Xcode 26)";
  const mac = "Build, test, DocC and gallery";
  const { from } = github({ main: [
    { id: 2, sha: "bbbbbbbb", conclusion: "success", jobs: [[mac, "success", "behaviour sheet/escape-closes-it: pass"], [phone, "skipped", ""], ...otherPhoneShards(4, 4)] },
    { id: 1, sha: "aaaaaaaa", conclusion: "failure", jobs: [[mac, "success", "behaviour sheet/escape-closes-it: FAIL"], [phone, "failure", "behaviour sheet/drag-scrollable-body-closes-it: FAIL"]] },
  ] });
  const result = appleBehaviour(from, apple);
  assert.equal(result.read, true);
  assert.deepEqual(Object.fromEntries(result.results), { "sheet/escape-closes-it": true, "sheet/drag-scrollable-body-closes-it": false });
  assert.equal(result.sha, "bbbbbbb / aaaaaaa");
  assert.equal(result.provenance["sheet/drag-scrollable-body-closes-it"].url, "run/1");
});

test("an unread or unfinished Apple iPhone job renders unread, retaining explicit failures", () => {
  const phone = "Gallery UI shard 2 of 8 on iPhone (free macos-26, Xcode 26)";
  for (const [conclusion, log] of [["success", new Error("HTTP 403")], ["cancelled", ""], ["in_progress", ""], ["timed_out", "behaviour sheet/drag-scrollable-body-closes-it: pass"]]) {
    const { from } = github({ main: [{ id: 2, sha: "bbbbbbbb", conclusion: "failure", jobs: [
      ["Build, test, DocC and gallery", "failure", "behaviour sheet/escape-closes-it: FAIL"],
      [phone, conclusion, log],
      ...otherPhoneShards(8, 2),
    ] }] });
    const result = appleBehaviour(from, apple);
    assert.equal(result.read, false);
    assert.match(caseTable(["sheet/drag-scrollable-body-closes-it", "sheet/escape-closes-it"], { apple: result.results }, {}, { apple: !result.read }), /\| sheet\/drag-scrollable-body-closes-it \| unread \|[\s\S]*\| sheet\/escape-closes-it \| FAIL \|/);
  }
});

test("Apple retains an omitted shard and reads a requeued shard's failure", () => {
  const mac = "Build, test, DocC and gallery";
  const phone = "Gallery UI shard 4 of 4 on iPhone";
  const { from } = github({ main: [
    { id: 2, sha: "bbbbbbbb", conclusion: "success", jobs: [[mac, "success", pass], ...otherPhoneShards(4, 4)] },
    { id: 1, sha: "aaaaaaaa", conclusion: "failure", jobs: [[phone, "success", ""], [`${phone}, requeued on a fresh runner`, "failure", "behaviour sheet/drag-scrollable-body-closes-it: FAIL"]] },
  ] });
  const result = appleBehaviour(from, apple);
  assert.equal(result.read, true);
  assert.equal(result.results.get("sheet/drag-scrollable-body-closes-it"), false);
  assert.equal(result.provenance["sheet/drag-scrollable-body-closes-it"].url, "run/1");
});

for (const [description, conclusion, jobs] of [
  ["waiting", "", []],
  ["in-progress", "", [["Build, test, DocC and gallery", "success", "behaviour sheet/escape-closes-it: FAIL"]]],
  ["cancelled without jobs", "cancelled", []],
]) test(`the Apple table passes over a ${description} run and shows the last finished results`, () => {
  const { from } = github({ main: [
    { id: 2, sha: "bbbbbbbb", conclusion, jobs },
    { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [
      ["Build, test, DocC and gallery", "success", "behaviour sheet/escape-closes-it: pass"],
      ["Gallery UI shard 1 of 1 on iPhone", "success", "behaviour sheet/drag-scrollable-body-closes-it: pass"],
    ] },
  ] });
  const result = appleBehaviour(from, apple);
  assert.equal(result.read, true);
  assert.equal(result.sha, "aaaaaaa");
  assert.equal(result.commit, "aaaaaaaa");
  assert.equal(caseTable(["sheet/escape-closes-it", "sheet/drag-scrollable-body-closes-it"], { apple: result.results }, { apple: result.sha }, { apple: !result.read }),
    "| Case | apple |\n|---|---|\n| Commit | aaaaaaa |\n| sheet/escape-closes-it | pass |\n| sheet/drag-scrollable-body-closes-it | pass |");
});

test("an Apple Mac job failing before tests keeps older passes and their commit", () => {
  const { from } = github({ main: [
    { id: 2, sha: "bbbbbbbb", conclusion: "failure", jobs: [["Build, test, DocC and gallery", "failure", "Not run: this main run had already failed"]] },
    { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [
      ["Build, test, DocC and gallery", "success", pass],
      ["Gallery UI shard 1 of 1 on iPhone", "success", "behaviour sheet/drag: pass"],
    ] },
  ] });
  const result = appleBehaviour(from, apple);
  assert.equal(result.read, true);
  assert.equal(result.results.get("button/press"), true);
  assert.equal(result.sha, "aaaaaaa");
  assert.equal(result.provenance["button/press"].commit, "aaaaaaaa");
});

test("an Apple iPhone shard failing before tests keeps its older result beside the newest Mac results", () => {
  const phone = "Gallery UI shard 1 of 1 on iPhone";
  const { from } = github({ main: [
    { id: 2, sha: "bbbbbbbb", conclusion: "failure", jobs: [
      ["Build, test, DocC and gallery", "success", pass],
      [phone, "failure", "Not run"],
      [`${phone}, requeued on a fresh runner`, "failure", "Not run"],
    ] },
    { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [[phone, "success", "behaviour sheet/drag: pass"]] },
  ] });
  const result = appleBehaviour(from, apple);
  assert.equal(result.read, true);
  assert.equal(result.results.get("button/press"), true);
  assert.equal(result.results.get("sheet/drag"), true);
  assert.equal(result.provenance["button/press"].commit, "bbbbbbbb");
  assert.equal(result.provenance["sheet/drag"].commit, "aaaaaaaa");
  assert.equal(result.sha, "bbbbbbb / aaaaaaa");
});

test("an Apple Mac job with an explicit FAIL retains its newest result", () => {
  const { from } = github({ main: [
    { id: 2, sha: "bbbbbbbb", conclusion: "failure", jobs: [
      ["Build, test, DocC and gallery", "failure", fail],
      ["Gallery UI shard 1 of 1 on iPhone", "success", ""],
    ] },
    { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [["Build, test, DocC and gallery", "success", pass]] },
  ] });
  const result = appleBehaviour(from, apple);
  assert.equal(result.results.get("button/press"), false);
  assert.equal(result.sha, "bbbbbbb");
});

test("Apple stays unread when every job failed before testing", () => {
  const { from } = github({ main: [2, 1].map((id) => ({
    id, sha: `${id}aaaaaaa`, conclusion: "failure", jobs: [
      ["Build, test, DocC and gallery", "failure", "Not run"],
      ["Gallery UI shard 1 of 1 on iPhone", "failure", "Not run"],
    ],
  })) });
  const result = appleBehaviour(from, apple);
  assert.equal(result.read, false);
  assert.equal(result.results.size, 0);
  assert.equal(result.sha, "");
});

test("a requeued Apple shard that tested anything still counts beside an empty failed job", () => {
  for (const [conclusion, log, expected] of [["success", "", undefined], ["failure", "behaviour sheet/drag: FAIL", false], ["success", "behaviour sheet/drag: pass", true]]) {
    const phone = "Gallery UI shard 1 of 1 on iPhone";
    const { from } = github({ main: [
      { id: 2, sha: "bbbbbbbb", conclusion: "failure", jobs: [
        ["Build, test, DocC and gallery", "success", pass],
        [phone, "failure", "Not run"],
        [`${phone}, requeued on a fresh runner`, conclusion, log],
      ] },
      { id: 1, sha: "aaaaaaaa", conclusion: "success", jobs: [[phone, "success", "behaviour sheet/drag: FAIL"]] },
    ] });
    const result = appleBehaviour(from, apple);
    assert.equal(result.read, true);
    assert.equal(result.sha, "bbbbbbb");
    assert.equal(result.results.get("sheet/drag"), expected);
  }
});

test("web's results are looked for in the jobs of ci.yml that run them", () => {
  const ci = readFileSync(join(import.meta.dirname, "../../.github/workflows/ci.yml"), "utf8").split(/^(?= {2}[a-z][a-z-]*:$)/m);
  const names = (command) => ci.filter((job) => command.test(job)).map((job) => job.match(/^ {4}name: (.*)$/m)[1].replace("${{ matrix.shard }}", "1"));
  const shards = names(/vitest run --coverage --shard=/);
  assert.ok(shards.length > 0);
  for (const name of shards) assert.match(name, behaviourJobs.web);
  assert.ok(names(/run-script-tests\.mjs/).some((name) => web.job.test(name)));
});

test("a job's log is read from its own address, and from the whole run's logs only when that fails twice", () => {
  const reads = (failures) => {
    const asked = [];
    const log = jobLog("ourostack/ouro-ui", 7, (args) => {
      asked.push(args[0]);
      if (asked.length <= failures) throw new Error("unexpected EOF");
      return args.join(" ");
    });
    return { asked, log };
  };
  assert.deepEqual(reads(0), { asked: ["api"], log: "api --allow-escape-sequences repos/ourostack/ouro-ui/actions/jobs/7/logs" });
  assert.deepEqual(reads(1).asked, ["api", "api"]);
  assert.deepEqual(reads(2), { asked: ["api", "api", "run"], log: "run view --job 7 -R ourostack/ouro-ui --log" });
  assert.throws(() => reads(3), /unexpected EOF/);
});
