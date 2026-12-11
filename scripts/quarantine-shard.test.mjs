import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { judgeShard } from "./quarantine.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const flaky = { project: "ouro-webkit", file: "registry/ouro/components/ouro/composer/composer.resize.test.tsx", title: "Composer resizable edge spring > lands at once" };
const other = { project: "ouro-chromium", file: "test/feel-gesture.test.tsx", title: "gestures prove they can fail > finds a card" };
const entry = (test, more = {}) => ({ ...test, issue: "https://github.com/ourostack/ouro-ui/issues/5646", owner: "lane-composer", expiry: "2099-01-01T00:00:00Z", open: true, expired: false, ...more });
const report = (failed, more = {}) => ({ reason: "failed", failed, unexplained: [], ...more });

test("judgeShard forgives a run whose only failures are quarantined under open issues and unexpired entries, naming each", () => {
  const plan = judgeShard({ report: report([flaky]), entries: [entry(flaky)] });
  assert.equal(plan.explained, true);
  assert.deepEqual(plan.forgiven.map(({ test }) => test), [flaky]);
  assert.deepEqual(plan.problems, []);
});

test("judgeShard forgives nothing when a failure beside the quarantined one is not quarantined", () => {
  const plan = judgeShard({ report: report([flaky, other]), entries: [entry(flaky)] });
  assert.equal(plan.explained, false);
  assert.deepEqual(plan.problems, ["ouro-chromium test/feel-gesture.test.tsx > gestures prove they can fail > finds a card failed and is not quarantined"]);
});

test("judgeShard forgives no test whose entry's issue is closed or whose expiry has passed", () => {
  for (const [more, says] of [
    [{ open: false }, "(not open, unexpired)"],
    [{ expired: true }, "(expired)"],
  ]) {
    const plan = judgeShard({ report: report([flaky]), entries: [entry(flaky, more)] });
    assert.equal(plan.explained, false);
    assert.match(plan.problems[0], new RegExp(`quarantined under https://github\\.com/ourostack/ouro-ui/issues/5646 \\${says.replace(")", "\\)")}`));
  }
});

test("judgeShard forgives nothing beside what failed without naming a test, a run that did not end on failed tests, or no report", () => {
  assert.deepEqual(judgeShard({ report: report([flaky], { unexplained: ["a reporter failed the run (exit code 1)"] }), entries: [entry(flaky)] }).problems, ["a reporter failed the run (exit code 1)"]);
  assert.deepEqual(judgeShard({ report: report([flaky], { reason: "interrupted" }), entries: [entry(flaky)] }).problems, ["the run ended interrupted, not on failed tests"]);
  assert.deepEqual(judgeShard({ report: undefined, entries: [entry(flaky)] }).problems, ["the run left no report, so it ended before Vitest reported"]);
});

test("judgeShard forgives a whole file's tests under a * entry, in its own project only", () => {
  const whole = entry({ ...other, title: "*" });
  assert.equal(judgeShard({ report: report([other]), entries: [whole] }).explained, true);
  assert.equal(judgeShard({ report: report([{ ...other, project: "ouro-webkit" }]), entries: [whole] }).explained, false);
});

/** Runs Vitest in Node on `files` (name to source) with the quarantine reporter last, and returns its report. */
async function vitestReport(files, { gate = false } = {}) {
  const dir = scratchDir("ouro-quarantine-reporter-");
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, name), source);
  const reporter = join(root, "scripts/quarantine-reporter.mts");
  writeFileSync(
    join(dir, "vitest.config.mjs"),
    `import { QuarantineReporter } from ${JSON.stringify(reporter)};
export default { test: { name: "ouro-node (node)", globals: true, include: ["*.test.mjs"], reporters: [new QuarantineReporter(${gate ? `[{ failures: ["[ouro-ui] Headroom: a test took over half its timeout"] }]` : ""})] } };
`,
  );
  const child = spawn(process.execPath, [join(root, "node_modules/vitest/vitest.mjs"), "run", "--root", dir, "--config", join(dir, "vitest.config.mjs")], { cwd: dir, stdio: "ignore" });
  const code = await new Promise((done) => child.on("close", done));
  return { code, report: JSON.parse(readFileSync(join(dir, ".tmp/quarantine/report.json"), "utf8")) };
}

test("the reporter writes each failed test by its project, without its browser, file and full name, and what failed without naming a test", async () => {
  const { code, report: written } = await vitestReport({
    "spring.test.mjs": `describe("Composer resizable edge spring", () => { test("lands at once", () => { throw new Error("9.67 is not under 9.6"); }); test("holds", () => {}); });`,
    "hook.test.mjs": `describe("a suite", () => { beforeAll(() => { throw new Error("setup broke"); }); test("never runs", () => {}); });`,
  });
  assert.equal(code, 1);
  assert.equal(written.reason, "failed");
  assert.deepEqual(written.failed, [{ project: "ouro-node", file: "spring.test.mjs", title: "Composer resizable edge spring > lands at once" }]);
  assert.deepEqual(written.unexplained, ["ouro-node hook.test.mjs > a suite: setup broke"]);
});

test("the reporter lists what a reporter that fails the run failed it for, as the headroom reporter does", async () => {
  const { report: written } = await vitestReport({ "pass.test.mjs": `test("passes", () => {});` }, { gate: true });
  assert.deepEqual(written, { reason: "passed", failed: [], unexplained: ["[ouro-ui] Headroom: a test took over half its timeout"] });
});

test("the reporter loads by path as Vitest loads it: the default export, built with an options object, writes the report", async () => {
  const { default: Loaded } = await import(join(root, "scripts/quarantine-reporter.mts"));
  const reporter = new Loaded({ some: "option" });
  const previous = process.cwd();
  const dir = scratchDir("ouro-quarantine-loaded-");
  process.chdir(dir);
  try {
    reporter.onInit({ config: { root: dir } });
    reporter.onTestRunEnd([], [{ message: "boom" }], "failed");
    assert.deepEqual(JSON.parse(readFileSync(join(dir, ".tmp/quarantine/report.json"), "utf8")), { reason: "failed", failed: [], unexplained: ["an unhandled error: boom"] });
  } finally {
    process.chdir(previous);
  }
});

test("Vitest runs the reporter named by path on the command line, as the install shards name it", async () => {
  const dir = scratchDir("ouro-quarantine-cli-");
  writeFileSync(join(dir, "a.test.mjs"), `test("fails", () => { throw new Error("x"); });`);
  const child = spawn(process.execPath, [join(root, "node_modules/vitest/vitest.mjs"), "run", "--root", dir, "--globals", `--reporter=${join(root, "scripts/quarantine-reporter.mts")}`], { cwd: dir, stdio: "ignore" });
  assert.equal(await new Promise((done) => child.on("close", done)), 1);
  const written = JSON.parse(readFileSync(join(dir, ".tmp/quarantine/report.json"), "utf8"));
  assert.equal(written.failed.length, 1);
});

/** Runs `quarantine.mjs shard` on a report and a quarantine, with GitHub's issue states answered by a local server. */
async function shardRun(written, entries, states) {
  const dir = scratchDir("ouro-quarantine-shard-");
  writeFileSync(join(dir, "report.json"), JSON.stringify(written));
  writeFileSync(join(dir, "quarantine.json"), JSON.stringify(entries));
  const server = createServer((request, response) => {
    const number = /\/issues\/(\d+)$/.exec(request.url ?? "")?.[1];
    response.writeHead(states[number] ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify({ state: states[number] }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const api = `http://127.0.0.1:${server.address().port}`;
  const child = spawn(process.execPath, [join(root, "scripts/quarantine.mjs"), "shard", join(dir, "report.json")], {
    env: { ...process.env, OURO_QUARANTINE_FILE: join(dir, "quarantine.json"), OURO_GITHUB_API: api, GITHUB_STEP_SUMMARY: "" },
  });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  const code = await new Promise((done) => child.on("close", done));
  server.close();
  return { code, out };
}

/** An entry as .github/quarantine.json writes it, without the state the judge reads. */
const listed = (full) => Object.fromEntries(Object.entries(full).filter(([key]) => key !== "open" && key !== "expired"));

test("shard passes a run that failed only on a quarantined test whose issue GitHub says is open, warning of it", async () => {
  const { code, out } = await shardRun(report([flaky]), [listed(entry(flaky))], { 5646: "open" });
  assert.equal(code, 0);
  assert.match(out, /::warning title=Quarantined failure forgiven::.*ouro-webkit registry\/ouro\/components\/ouro\/composer\/composer\.resize\.test\.tsx > Composer resizable edge spring > lands at once\. Issue https:\/\/github\.com\/ourostack\/ouro-ui\/issues\/5646, owner @lane-composer/);
});

test("shard fails a run with an unquarantined failure beside a quarantined one, or a quarantined one whose issue is closed or unreadable", async () => {
  assert.equal((await shardRun(report([flaky, other]), [listed(entry(flaky))], { 5646: "open" })).code, 1);
  const closed = await shardRun(report([flaky]), [listed(entry(flaky))], { 5646: "closed" });
  assert.equal(closed.code, 1);
  assert.match(closed.out, /::warning title=Stale quarantine entry::/);
  assert.equal((await shardRun(report([flaky]), [listed(entry(flaky))], {})).code, 1);
});

/**
 * Runs install-test.sh's shipped-tests tail as an install shard in CI does, with `npx` standing for the app's Vitest:
 * it writes `written` as the quarantine reporter's report and fails, writes none and fails for "none", and passes otherwise.
 */
async function installShard(written, entries, states) {
  const dir = scratchDir("ouro-install-shard-");
  const tail = readFileSync(join(root, "scripts/install-test.sh"), "utf8");
  const script = tail.slice(tail.indexOf("# The shipped tests to run:"));
  for (const file of ["src/components/ouro/button/button.test.tsx", "e2e/ouro/button.spec.ts"]) {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), "");
  }
  writeFileSync(join(dir, "quarantine.json"), JSON.stringify(entries));
  const stubs = `npx() {
  case "$1" in
    vitest)
      [ -z "\${WRITE:-}" ] || { [ "$WRITE" = none ] || { mkdir -p .tmp/quarantine && printf '%s' "$WRITE" > .tmp/quarantine/report.json; }; return 1; } ;;
    *) echo "npx $*" ;;
  esac
}
pgrep() { return 1; }`;
  const server = createServer((request, response) => {
    const number = /\/issues\/(\d+)$/.exec(request.url ?? "")?.[1];
    response.writeHead(states[number] ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify({ state: states[number] }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const child = spawn("bash", ["-e", "-u", "-o", "pipefail", "-c", `${stubs}\nroot=${JSON.stringify(root)}\n${script}`], {
    cwd: dir,
    env: {
      ...process.env,
      CI: "1",
      OURO_SYSTEM_PACKAGES: "image",
      OURO_SHARD: "1/1",
      WRITE: typeof written === "string" ? written : written ? JSON.stringify(written) : "",
      OURO_QUARANTINE_FILE: join(dir, "quarantine.json"),
      OURO_GITHUB_API: `http://127.0.0.1:${server.address().port}`,
      GITHUB_STEP_SUMMARY: "",
    },
  });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  const code = await new Promise((done) => child.on("close", done));
  server.close();
  return { code, out };
}

const installed = (test) => ({ ...test, file: `src/${test.file.slice("registry/ouro/".length)}` });

test("an install shard passes a run that failed only on a quarantined test, under the installed copy's path, and then runs its specs", async () => {
  const { code, out } = await installShard(report([installed(flaky)]), [listed(entry(flaky))], { 5646: "open" });
  assert.equal(code, 0, out);
  assert.match(out, /::warning title=Quarantined failure forgiven::/);
  assert.match(out, /^npx playwright test /m);
});

test("an install shard still fails on an unquarantined failure, on a quarantined one whose issue is closed, on a run that left no report, and passes a run with no failure", async () => {
  const unquarantined = await installShard(report([installed(flaky), installed(other)]), [listed(entry(flaky))], { 5646: "open" });
  assert.equal(unquarantined.code, 1);
  assert.match(unquarantined.out, /Not forgiven: .* failed and is not quarantined/);
  assert.doesNotMatch(unquarantined.out, /^npx playwright test /m);
  assert.equal((await installShard(report([installed(flaky)]), [listed(entry(flaky))], { 5646: "closed" })).code, 1);
  assert.equal((await installShard("none", [listed(entry(flaky))], { 5646: "open" })).code, 1);
  assert.equal((await installShard(undefined, [], {})).code, 0);
});
