import { test } from "node:test";
import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { run, runWalkers } from "./census.mts";
import { buildProductReport, renderText } from "./report.mts";
import type { CensusReport } from "./types.mts";
import type { Door, DoorCard } from "./types.mts";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");
const guard = join(here, "guard.mjs");

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "ax-census-test-"));
}

function baselineFile(dir: string, gaps: string[], name = "baseline.json"): string {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify({ census: "census/1", gaps }));
  return path;
}

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (s: string) => void out.push(s), err: (s: string) => void err.push(s) } };
}

function args(config: string, baseline: string, extra: string[] = []): string[] {
  return ["--config", join(fixtures, config), "--baseline", baseline, "--base-baseline", "none", "--base-config", "absent", ...extra];
}

function probe(...argv: string[]) {
  return spawnSync(process.execPath, ["--import", pathToFileURL(guard).href, join(fixtures, "guard-probe.mjs"), ...argv], { encoding: "utf8", timeout: 10_000 });
}

test("the guard refuses a non-loopback connection", async () => {
  const refused = probe("net", "93.184.216.34", "443");
  ok(refused.status !== 0, "the probe should fail");
  ok(refused.stderr.includes("ax-census: refused a connection to 93.184.216.34"), refused.stderr);

  const fetched = probe("fetch", "https://example.com/");
  ok(fetched.status !== 0);
  ok(fetched.stderr.includes("ax-census: refused a connection to example.com"), fetched.stderr);

  const lookalike = probe("net", "127.attacker.example", "443");
  ok(lookalike.stderr.includes("ax-census: refused a connection to 127.attacker.example"), lookalike.stderr);
  const lookup = probe("lookup", "localhost", "443");
  ok(lookup.stderr.includes("ax-census: refused a connection to localhost (custom lookup)"), lookup.stderr);

  for (const mode of ["dgram", "dgram-connect"]) {
    const sent = probe(mode, "93.184.216.34", "53");
    ok(sent.status !== 0, mode);
    ok(sent.stderr.includes("ax-census: refused a connection to 93.184.216.34"), sent.stderr);
    const local = probe(mode, "127.0.0.1", "9");
    equal(local.status, 0, local.stderr);
    ok(local.stdout.includes("sent"), local.stdout);
  }

  const server = createServer((socket) => socket.end());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const allowed = await new Promise<{ status: number | null; stdout: string }>((resolve) => {
      // Spawn asynchronously so this process can accept the connection.
      import("node:child_process").then(({ execFile }) => {
        execFile(process.execPath, ["--import", pathToFileURL(guard).href, join(fixtures, "guard-probe.mjs"), "net", "127.0.0.1", String(port)], (error, stdout) => {
          resolve({ status: error ? 1 : 0, stdout });
        });
      });
    });
    equal(allowed.status, 0);
    ok(allowed.stdout.includes("connected"), allowed.stdout);
    const http = await new Promise<string>((resolve) => {
      import("node:child_process").then(({ execFile }) => {
        execFile(process.execPath, ["--import", pathToFileURL(guard).href, join(fixtures, "guard-probe.mjs"), "fetch", `http://127.0.0.1:${port}/`], (_error, stdout, stderr) => resolve(stdout + stderr));
      });
    });
    ok(!http.includes("ax-census: refused"), http);
  } finally {
    server.close();
  }
});

test("the child runs with an empty HOME and no credentials", async () => {
  process.env.AX_CENSUS_TEST_TOKEN = "not-a-real-token";
  try {
    const { errors } = await runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, childScript: join(fixtures, "child-env.mts") });
    const home = errors.find((e) => e.startsWith("HOME="))!.slice(5);
    ok(home.startsWith(join(tmpdir(), "ax-census-")) || home.includes("ax-census-"), home);
    ok(home !== homedir());
    ok(!existsSync(home), "the parent removes the child's HOME afterwards");
    equal(errors.find((e) => e.startsWith("TMPDIR=")), `TMPDIR=${home}`);
    equal(errors.find((e) => e.startsWith("CREDENTIALS=")), "CREDENTIALS=");
    // macOS adds __CF_USER_TEXT_ENCODING to every process it starts, node --experimental-test-coverage adds NODE_V8_COVERAGE, and on Windows node passes on the variables libuv says every program there needs.
    const windows = process.platform === "win32" ? ["HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "SYSTEMDRIVE", "SYSTEMROOT", "TEMP", "USERDOMAIN", "USERNAME", "USERPROFILE", "WINDIR"] : [];
    const names = errors.find((e) => e.startsWith("NAMES="))!.slice(6).split(",").filter((n) => !n.startsWith("__CF_") && n !== "NODE_V8_COVERAGE" && !windows.includes(n.toUpperCase()));
    deepEqual(names, ["HOME", "PATH", "TMPDIR"]);
  } finally {
    delete process.env.AX_CENSUS_TEST_TOKEN;
  }
});

test("a home that can't be removed leaves the census its own result", async () => {
  const { doors, errors } = await runWalkers({ config: join(fixtures, "config-fixture.json"), root: here, childScript: join(fixtures, "child-locked-home.mts") });
  const home = String(errors[0]);
  if (existsSync(join(home, "locked"))) chmodSync(join(home, "locked"), 0o755);
  rmSync(home, { recursive: true, force: true });
  deepEqual(doors, []);
  ok(home.includes("ax-census-home-"), home);
});

test("a child that crashes fails the census and writes no report", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const out = join(dir, "census.json");
    const code = await run({ argv: args("config-fixture.json", baselineFile(dir, [])).concat(["--out", out]), io, root: here, childScript: join(fixtures, "child-crash.mts") });
    equal(code, 1);
    ok(err.join("\n").includes("the fixture walker exploded"), err.join("\n"));
    ok(!existsSync(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a child that prints nothing fails the census", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const out = join(dir, "census.json");
    const code = await run({ argv: args("config-fixture.json", baselineFile(dir, [])).concat(["--out", out]), io, root: here, childScript: join(fixtures, "child-silent.mts") });
    equal(code, 1);
    ok(err.join("\n").includes("ax-census: the walkers printed 0 lines, not one JSON line"), err.join("\n"));
    ok(!existsSync(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a child that hangs fails after 10 seconds", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const code = await run({ argv: args("config-fixture.json", baselineFile(dir, [])), io, root: here, childScript: join(fixtures, "child-hang.mts"), timeoutMs: 200 });
    equal(code, 1);
    ok(err.join("\n").includes("ax-census: the walkers didn't finish within 0.2 seconds"), err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a child that hangs names the walker in progress and the stderr tail", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    // A longer budget than the other timeout tests: the child's "start" line must cross the pipe to this
    // process before the kill, which a loaded runner can delay past 200ms.
    const code = await run({ argv: args("config-fixture.json", baselineFile(dir, [])), io, root: here, childScript: join(fixtures, "child-hang.mts"), timeoutMs: 2000 });
    equal(code, 1);
    const message = err.join("\n");
    ok(message.includes("ax-census: the walkers didn't finish within 2 seconds (fixture was running)"), message);
    ok(message.includes("ax-census: start fixture"), message);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a child whose grandchild holds its pipes still fails at the timeout", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const started = Date.now();
    const code = await run({ argv: args("config-fixture.json", baselineFile(dir, [])), io, root: here, childScript: join(fixtures, "child-grandchild.mts"), timeoutMs: 500 });
    equal(code, 1);
    // The time to start PowerShell on Windows comes on top.
    ok(Date.now() - started < (process.platform === "win32" ? 15_000 : 5000), `took ${Date.now() - started} ms`);
    ok(err.join("\n").includes("ax-census: the walkers didn't finish within 0.5 seconds"), err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a census over the mcp-ok fixture writes the report and the text", async () => {
  const dir = scratch();
  try {
    const { out, err, io } = capture();
    const file = join(dir, "out", "census.json");
    const baseline = baselineFile(dir, ["mcp:ask", "mcp:status", "mcp:catchup"]);
    const code = await run({ argv: args("config-ok.json", baseline, ["--out", file, "--commit", "abc123", "--ref", "refs/pull/1/merge"]), io, root: here });
    equal(code, 0, err.join("\n"));
    const report = JSON.parse(readFileSync(file, "utf8"));
    equal(report.ax, "census/1");
    equal(report.tool, "ouro-census");
    equal(report.target.commit, "abc123");
    equal(report.target.ref, "refs/pull/1/merge");
    ok(/^[0-9a-f]{64}$/.test(report.checker.sha256));
    deepEqual(report.products[0].walked.kinds, ["mcp"]);
    equal(report.products[0].summary.found, 3);
    equal(report.products[0].summary.baseline, 3);
    equal(report.products[0].undeclared[0].walker, "mcp-schemas");
    ok(out.includes("harness: 3 found, 0 declared, 0 weak, 3 undeclared (mcp 3)"), out.join("\n"));
    ok(out.includes("walkers/fixtures/mcp-ok.ts:5 mcp:ask"), out.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a new tool with no card fails the census", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const code = await run({ argv: args("config-four.json", baselineFile(dir, ["mcp:ask", "mcp:status", "mcp:catchup"])), io, root: here });
    equal(code, 1);
    ok(err.includes("mcp:delegate: a door with no valid card, not on the baseline. Fix: give it an ax card in this pull request."), err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a census error fails even when the baseline matches", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const code = await run({ argv: args("config-dup.json", baselineFile(dir, ["mcp:ask", "mcp:status"])), io, root: here });
    equal(code, 1);
    ok(err.join("\n").includes("listed twice"), err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the pull request's base decides whether the baseline may grow", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const gaps = ["mcp:ask", "mcp:status", "mcp:catchup"];
    const argv = ["--config", join(fixtures, "config-ok.json"), "--baseline", baselineFile(dir, gaps), "--base-baseline", baselineFile(dir, ["mcp:ask"], "base.json"), "--base-config", join(fixtures, "config-ok.json")];
    equal(await run({ argv, io, root: here }), 1);
    ok(err.includes("mcp:status: added to the baseline. Fix: declare the door instead; the baseline only shrinks."), err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a usage error exits 2", async () => {
  const { err, io } = capture();
  equal(await run({ argv: ["--config"], io, root: here }), 2);
  equal(await run({ argv: ["--config", "a", "--baseline", "b", "--base-baseline", "none", "--base-config"], io, root: here }), 2);
  equal(await run({ argv: ["--nope", "x"], io, root: here }), 2);
  equal(await run({ argv: ["--config", "a", "--baseline", "b"], io, root: here }), 2);
  ok(err.includes("ax-census: missing --base-baseline"), err.join("\n"));
  ok(err.some((e) => e.startsWith("usage: node census.mts")), err.join("\n"));
});

test("a baseline that isn't a census baseline fails", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const bad = join(dir, "bad.json");
    writeFileSync(bad, JSON.stringify({ gaps: "mcp:ask" }));
    equal(await run({ argv: args("config-ok.json", bad), io, root: here }), 1);
    ok(err.some((e) => e.includes("not a census/1 baseline")), err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runWalkers rejects a config with no sources", async () => {
  const dir = scratch();
  try {
    const config = join(dir, "config.json");
    writeFileSync(config, JSON.stringify({ product: "harness", sources: [] }));
    await rejects(runWalkers({ config, root: here }), /no walker sources/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a door whose name isn't a literal is weak, and the text names the reasons", () => {
  const door: Door = { id: "mcp:ask", kind: "mcp", product: "harness", name: "ask", description: "", file: "a.ts", line: null, card: null, evidence: {} };
  const report = buildProductReport("harness", [door], new Map([["mcp:ask", ["name: not a literal", "card: none declared"]]]), 1, { kinds: ["mcp"], finders: [] });
  equal(report.summary.weak, 1);
  equal(report.summary.undeclared, 0);
  const text = renderText({ ax: "census/1", tool: "ouro-census", checker: { version: "0", sha256: "", walkers: [] }, target: { repo: null, ref: null, commit: null }, at: "", products: [report] });
  ok(text.includes("a.ts:? mcp:ask (weak: name: not a literal; card: none declared)"), text);
});

async function failsWith(argv: string[], message: string, options: { childScript?: string } = {}) {
  const { err, io } = capture();
  equal(await run({ argv, io, root: here, ...options }), 1);
  ok(err.some((e) => e.includes(message)), err.join("\n"));
}

test("a config or baseline the census can't read fails with its path", async () => {
  const dir = scratch();
  try {
    const empty = baselineFile(dir, []);
    await failsWith(["--config", join(dir, "missing.json"), "--baseline", empty, "--base-baseline", "none", "--base-config", "absent"], "can't read the config");
    await failsWith(args("config-bad-source.json", empty), "each source needs walker, module and source strings");
    await failsWith(args("config-ok.json", join(dir, "missing.json")), "can't read the baseline");
    const noProduct = join(dir, "no-product.json");
    writeFileSync(noProduct, JSON.stringify({ sources: [] }));
    await failsWith(["--config", noProduct, "--baseline", empty, "--base-baseline", "none", "--base-config", "absent"], "names no product");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a child that prints something other than its result fails the census", async () => {
  const dir = scratch();
  try {
    const argv = args("config-fixture.json", baselineFile(dir, []));
    await failsWith(argv, "printed something that isn't JSON", { childScript: join(fixtures, "child-garbage.mts") });
    await failsWith(argv, "has no doors and errors lists", { childScript: join(fixtures, "child-shapeless.mts") });
    await failsWith(argv, "a census that counts nothing is broken", { childScript: join(fixtures, "child-empty.mts") });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a config naming a walker the child doesn't have fails", async () => {
  const dir = scratch();
  try {
    await failsWith(args("config-unknown-walker.json", baselineFile(dir, [])), "nope: no such walker");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a door with a weak card is a gap with its reasons", async () => {
  const dir = scratch();
  try {
    const { out, io } = capture();
    const code = await run({ argv: args("config-card.json", baselineFile(dir, ["mcp:ask"])), io, root: here });
    equal(code, 0);
    ok(out.includes("harness: 1 found, 0 declared, 1 weak, 0 undeclared (mcp 1)"), out.join("\n"));
    ok(out.some((l) => l.startsWith("walkers/fixtures/mcp-card.ts:7 mcp:ask (weak: ") && l.includes("errors: none declared")), out.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a door with a valid card counts as declared", () => {
  const card: DoorCard = {
    id: "mcp:ask",
    group: "agent",
    when: "Ask the agent a question and wait for its answer in this turn.",
    effect: "read",
    errors: [{ code: "agent-unreachable", means: "The agent's daemon isn't running.", fix: "Run ouro up, then ask again." }],
  };
  const door: Door = { id: "mcp:ask", kind: "mcp", product: "harness", name: "ask", description: "", file: "a.ts", line: 3, card, evidence: { readOnly: true } };
  const report = buildProductReport("harness", [door], new Map(), 0, { kinds: ["mcp"], finders: [] });
  deepEqual(report.summary, { found: 1, declared: 1, weak: 0, undeclared: 0, unwalked: 0, stale: 0, excluded: 0, baseline: 0 });
  deepEqual(report.byKind, { mcp: { found: 1, declared: 1, weak: 0, undeclared: 0, unwalked: 0 } });
});

test("the text sorts gaps by file, then line, then id", () => {
  const gap = (id: string, file: string, line: number | null) => ({ id, kind: "mcp", file, line, walker: "mcp-schemas" });
  const report: CensusReport = {
    ax: "census/1", tool: "ouro-census", checker: { version: "0", sha256: "", walkers: [] }, target: { repo: null, ref: null, commit: null }, at: "",
    products: [{
      product: "harness", walked: { kinds: ["mcp"], finders: [] },
      summary: { found: 4, declared: 0, weak: 0, undeclared: 4, unwalked: 0, stale: 0, excluded: 0, baseline: 4 },
      byKind: { mcp: { found: 4, declared: 0, weak: 0, undeclared: 4, unwalked: 0 } },
      undeclared: [gap("mcp:b", "b.ts", 1), gap("mcp:z", "a.ts", null), gap("mcp:y", "a.ts", 2), gap("mcp:x", "a.ts", 2)],
      weak: [], unwalked: [], excluded: [],
    }],
  };
  deepEqual(renderText(report).split("\n").slice(1), ["a.ts:2 mcp:x", "a.ts:2 mcp:y", "a.ts:? mcp:z", "b.ts:1 mcp:b"]);
});

test("run from the command line, it prints the table and sets the exit code", () => {
  const dir = scratch();
  try {
    const baseline = baselineFile(dir, ["mcp:ask", "mcp:status"]);
    const result = spawnSync(process.execPath, [join(here, "census.mts"), ...args("config-ok.json", baseline)], { cwd: here, encoding: "utf8", timeout: 15_000 });
    equal(result.status, 1);
    ok(result.stdout.includes("harness: 3 found, 0 declared, 0 weak, 3 undeclared (mcp 3)"), result.stdout);
    ok(result.stderr.includes("mcp:catchup: a door with no valid card, not on the baseline."), result.stderr);
    ok(result.stderr.includes("ax-census: 1 problem"), result.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a door whose name isn't a literal is counted as weak with its reason", async () => {
  const dir = scratch();
  try {
    const { out, io } = capture();
    equal(await run({ argv: args("config-computed.json", baselineFile(dir, ["mcp:ask", "mcp:check_response"])), io, root: here }), 0);
    ok(out.includes("harness: 2 found, 0 declared, 2 weak, 0 undeclared (mcp 2)"), out.join("\n"));
    ok(out.includes("walkers/fixtures/mcp-computed.ts:? mcp:ask (weak: name: not a literal; card: none declared)"), out.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a walker source the base has and this branch lacks fails", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const gaps = ["mcp:ask", "mcp:status", "mcp:catchup", "mcp:delegate"];
    const argv = ["--config", join(fixtures, "config-ok.json"), "--baseline", baselineFile(dir, gaps.slice(0, 3)), "--base-baseline", baselineFile(dir, gaps, "base.json"), "--base-config", join(fixtures, "config-four.json")];
    equal(await run({ argv, io, root: here }), 1);
    ok(err.some((e) => e.startsWith("mcp-schemas walkers/fixtures/mcp-four.cjs walkers/fixtures/mcp-four.ts: a walker source on the base branch is missing here.")), err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a pull request may drop an approvals resolver that names no tool any more, and only that one", async () => {
  const dir = scratch();
  try {
    const at = join(here, "walkers/fixtures/tools-resolvers");
    const gaps = baselineFile(dir, ["tool:restart_box", "tool:list_box", "approval:restart_box"]);
    const config = (name: string, approvals: string[]) => {
      const path = join(dir, name);
      writeFileSync(path, JSON.stringify({ product: "harness", sources: [{ walker: "tool-schemas", module: "built", source: "src", ...(approvals.length ? { approvals } : {}) }], groups: [] }));
      return path;
    };
    const census = async (mine: string[], base: string[] | null) => {
      const { err, io } = capture();
      const code = await run({ argv: ["--config", config("mine.json", mine), "--baseline", gaps, "--base-baseline", base ? gaps : "none", "--base-config", base ? config("base.json", base) : "absent"], io, root: at });
      return { code, err: err.join("\n") };
    };
    deepEqual(await census([], ["src/a.ts#generic"]), { code: 0, err: "" });
    // Main has no base config, so the config the pull request left passes there too.
    deepEqual(await census([], null), { code: 0, err: "" });
    ok((await census(["src/a.ts#generic"], ["src/a.ts#generic"])).err.includes("compares no tool name. Fix: remove it from the config."));
    for (const [fn, reason] of [["direct", "it names the tool restart_box"], ["importedList", "it uses the tool's name"], ["gone", "no function has that name now"]] as const) {
      const { code, err } = await census([], [`src/a.ts#${fn}`]);
      equal(code, 1);
      ok(err.includes("a walker source on the base branch is missing here.") && err.includes(`approvals src/a.ts#${fn} can't be dropped: ${reason}`), err);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a malformed card is weak, not a crash, and the report names the repository", async () => {
  const dir = scratch();
  try {
    const { out, err, io } = capture();
    const file = join(dir, "census.json");
    const code = await run({ argv: args("config-malformed.json", baselineFile(dir, ["mcp:ask"]), ["--out", file, "--repo", "ourostack/ouroboros"]), io, root: here });
    equal(code, 0, err.join("\n"));
    ok(out.some((l) => l.includes("mcp:ask (weak: card: malformed")), out.join("\n"));
    equal(JSON.parse(readFileSync(file, "utf8")).target.repo, "ourostack/ouroboros");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--inventory writes the declared doors only, in the X-ray's inventory shape", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const file = join(dir, "inventory.json");
    const code = await run({ argv: args("config-declared.json", baselineFile(dir, ["mcp:status"]), ["--inventory", file]), io, root: here });
    equal(code, 0, err.join("\n"));
    deepEqual(JSON.parse(readFileSync(file, "utf8")), { mcp: ["ask"] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("with the code that gates consequential declarations named, a consequential declared tool counts as declared", async () => {
  const dir = scratch();
  try {
    const { out, err, io } = capture();
    const code = await run({ argv: args("config-declared-tools-gated.json", baselineFile(dir, ["tool:shop_remove_shopping_list_item", "tool:shop_clear_shopping_list"])), io, root: here });
    equal(code, 0, err.join("\n"));
    ok(out.includes("bundle: 5 found, 3 declared, 1 weak, 1 undeclared (tool 5)"), out.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const DECLARED_GAPS = ["tool:shop_remove_shopping_list_item", "tool:shop_share_shopping_list", "tool:shop_clear_shopping_list"];

test("a bundle's declared tools are carded, and a tool its server serves uncarded counts as undeclared", async () => {
  const dir = scratch();
  try {
    const { out, err, io } = capture();
    const report = join(dir, "report.json");
    const inventory = join(dir, "inventory.json");
    const code = await run({ argv: args("config-declared-tools.json", baselineFile(dir, DECLARED_GAPS), ["--out", report, "--inventory", inventory]), io, root: here });
    equal(code, 0, err.join("\n"));
    // Core's v1.11.0 cards: remove_shopping_list_item declares no errors, and nothing asks the person before
    // share_shopping_list, a consequential tool, runs here, since this config names no approvals: the census reports both
    // as weak, as for any tool card.
    ok(out.includes("bundle: 5 found, 2 declared, 2 weak, 1 undeclared (tool 5)"), out.join("\n"));
    deepEqual(JSON.parse(readFileSync(report, "utf8")).products[0].undeclared.map((g: { id: string }) => g.id), ["tool:shop_clear_shopping_list"]);
    deepEqual(JSON.parse(readFileSync(inventory, "utf8")), { tool: ["shop_get_shopping_list", "shop_add_shopping_list_item"] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const CLI_GAPS = [
  "mcp:ask", "mcp:status", "mcp:catchup",
  "cli:connect", "cli:friend", "cli:friend list", "cli:friend show", "cli:lock", "cli:mode", "cli:mode live", "cli:mode shadow",
  "cli:secret", "cli:secret rotate", "cli:stop", "cli:tool", "cli:tool run", "cli:unlock", "cli:up", "cli:work", "cli:work card", "cli:work gauntlet",
  "cli:pause", "cli:resume", "cli:seal", "cli:key", "cli:key acme", "cli:key acme add", "cli:key acme show",
  "cli:kind seal", "cli:kind hidden", "cli:kind extra", "cli:kind resume.all", "cli:type { kind: `plug.${string}` }", 'cli:type Partial<{ kind: "partial" }>',
  "cli:node dist/alias-entry.js", "cli:node dist/bracket-entry.js", "cli:node dist/global-entry.js",
  "cli:node dist/daemon-entry.js", "cli:node dist/ouro-entry.mjs rescue", "cli:node dist/lone-entry.js", "cli:node dist/stats-main.js", "cli:node dist/stats-main.js summary", "cli:node dist/stats-main.js export",
];

test("a census with the CLI walkers walks both kinds, and counts unwalked kinds against zero", async () => {
  const dir = scratch();
  try {
    const { out, err, io } = capture();
    const file = join(dir, "census.json");
    const code = await run({ argv: args("config-cli.json", baselineFile(dir, CLI_GAPS), ["--out", file]), io, root: here });
    equal(code, 0, err.join("\n"));
    const product = JSON.parse(readFileSync(file, "utf8")).products[0];
    deepEqual(product.walked.kinds, ["mcp", "cli"]);
    equal(product.summary.unwalked, 6);
    deepEqual(product.unwalked.map((g: { id: string }) => g.id), ["cli:kind seal", "cli:kind hidden", "cli:kind extra", "cli:kind resume.all", "cli:type { kind: `plug.${string}` }", 'cli:type Partial<{ kind: "partial" }>']);
    deepEqual(product.byKind.cli, { found: 34, declared: 0, weak: 0, undeclared: 34, unwalked: 6 });
    // Each gap names the walker that found it, even where two walkers find one kind.
    equal(product.undeclared.find((g: { id: string }) => g.id === "cli:up").walker, "ts-parser");
    equal(product.undeclared.find((g: { id: string }) => g.id === "cli:node dist/lone-entry.js").walker, "argv-entries");
    ok(out.includes("harness: 37 found, 0 declared, 0 weak, 37 undeclared, 6 unwalked (mcp 3, cli 34)"), out.join("\n"));
    ok(out.includes("walkers/fixtures/cli/cli-types.ts:" + lineIn("walkers/fixtures/cli/cli-types.ts", '"hidden"') + " cli:kind hidden (unwalked: no walked path returns this kind)"), out.join("\n"));

    // An unwalked kind off the baseline fails like any other gap.
    const short = capture();
    equal(await run({ argv: args("config-cli.json", baselineFile(dir, CLI_GAPS.filter((g) => g !== "cli:kind extra"))), io: short.io, root: here }), 1);
    ok(short.err.some((e) => e.startsWith("cli:kind extra: ")), short.err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a source's claims must be a list of entry and parser paths", async () => {
  const dir = scratch();
  try {
    await failsWith(args("config-bad-claims.json", baselineFile(dir, [])), "parser, kinds and claims");
    await failsWith(args("config-bad-handlers.json", baselineFile(dir, [])), "cards must be a string and its handlers a list of paths");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function lineIn(file: string, text: string): number {
  return readFileSync(join(here, file), "utf8").split("\n").findIndex((l) => l.includes(text)) + 1;
}

test("the pull request that starts walking CLI doors seeds their baseline against an MCP-only base", async () => {
  const dir = scratch();
  try {
    const { err, io } = capture();
    const argv = ["--config", join(fixtures, "config-cli.json"), "--baseline", baselineFile(dir, CLI_GAPS), "--base-baseline", baselineFile(dir, CLI_GAPS.slice(0, 3), "base.json"), "--base-config", join(fixtures, "config-ok.json")];
    equal(await run({ argv, io, root: here }), 0, err.join("\n"));
    const grown = capture();
    const more = ["--config", join(fixtures, "config-cli.json"), "--baseline", baselineFile(dir, CLI_GAPS, "b2.json"), "--base-baseline", baselineFile(dir, CLI_GAPS.slice(0, 2), "base2.json"), "--base-config", join(fixtures, "config-ok.json")];
    equal(await run({ argv: more, io: grown.io, root: here }), 1);
    ok(grown.err.includes("mcp:catchup: added to the baseline. Fix: declare the door instead; the baseline only shrinks."), grown.err.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI doors carry their declarations' cards: declared, weak with reasons, and in the inventory", async () => {
  const dir = scratch();
  try {
    const gaps = [
      "cli:friend show", "cli:work card", "cli:work gauntlet", "cli:mode live", "cli:mode shadow", "cli:pause", "cli:resume", "cli:friend", "cli:connect",
      "cli:work", "cli:mode", "cli:lock", "cli:unlock", "cli:tool", "cli:seal", "cli:secret", "cli:secret rotate", "cli:tool run",
      "cli:key", "cli:key acme", "cli:key acme add", "cli:key acme show",
      "cli:kind extra", "cli:kind resume.all", "cli:kind hidden", "cli:type { kind: `plug.${string}` }", 'cli:type Partial<{ kind: "partial" }>',
    ];
    const { out, err, io } = capture();
    const file = join(dir, "census.json");
    const inventory = join(dir, "inventory.json");
    const code = await run({ argv: args("config-cli-cards.json", baselineFile(dir, gaps), ["--out", file, "--inventory", inventory]), io, root: here });
    equal(code, 0, err.join("\n"));
    const product = JSON.parse(readFileSync(file, "utf8")).products[0];
    deepEqual(product.byKind.cli, { found: 25, declared: 3, weak: 1, undeclared: 21, unwalked: 5 });
    deepEqual(product.weak.find((g: { id: string }) => g.id === "cli:secret rotate").reasons, [
      "errors[0]: code bad-hex is never raised in walkers/fixtures/cli/cli-parse.ts",
      "effect: read, but the code mutates (others)",
    ]);
    deepEqual(JSON.parse(readFileSync(inventory, "utf8")), { cli: ["up", "stop", "friend list"] });
    ok(out[0]!.startsWith("harness: 25 found, 3 declared, 1 weak, 21 undeclared, 5 unwalked"), out.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("in-turn tools and their approval prompts: both kinds walked, unwalked and excluded counted, prompts declared by their tools", async () => {
  const dir = scratch();
  try {
    const first = capture();
    const probeFile = join(dir, "probe.json");
    await run({ argv: args("config-tools.json", baselineFile(dir, []), ["--out", probeFile]), io: first.io, root: here });
    const probed = JSON.parse(readFileSync(probeFile, "utf8")).products[0];
    const gaps = [...probed.undeclared, ...probed.weak, ...probed.unwalked].map((g: { id: string }) => g.id);
    const { out, err, io } = capture();
    const file = join(dir, "census.json");
    const inventory = join(dir, "inventory.json");
    equal(await run({ argv: args("config-tools.json", baselineFile(dir, gaps, "all.json"), ["--out", file, "--inventory", inventory]), io, root: here }), 0, err.join("\n"));
    const product = JSON.parse(readFileSync(file, "utf8")).products[0];
    deepEqual(product.walked.kinds, ["tool", "approval"]);
    deepEqual(product.byKind, {
      tool: { found: 14, declared: 5, weak: 3, undeclared: 6, unwalked: 9 },
      approval: { found: 4, declared: 2, weak: 1, undeclared: 1, unwalked: 0 },
    });
    deepEqual(product.summary.excluded, 1);
    deepEqual(product.excluded, [{ hit: `walkers/fixtures/tools/src/nested/passthrough.ts:${lineIn("walkers/fixtures/tools/src/nested/passthrough.ts", "mcp__")}`, category: "third-party-passthrough" }]);
    // The approval prompt shares its tool's card, so it isn't a near-duplicate of it, and its tool's weakness carries over.
    deepEqual(product.weak.find((g: { id: string }) => g.id === "approval:resume_queue").reasons, [
      "card: tool:resume_queue is weak",
      "effect: the code asks for approval here, but tool:resume_queue says write",
      "confirm: required for consequential",
    ]);
    ok(!product.weak.some((g: { id: string }) => g.id === "tool:restart_box"), JSON.stringify(product.weak));
    deepEqual(JSON.parse(readFileSync(inventory, "utf8")), {
      tool: ["restart_box", "list_contacts", "rest", "list_rows", "read_note"],
      approval: ["restart_box", "restart_box"],
    });
    ok(out[0]!.startsWith("harness: 18 found, 7 declared, 4 weak, 7 undeclared, 9 unwalked (tool 14, approval 4)"), out.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a source's server must be a name", async () => {
  const dir = scratch();
  try {
    await failsWith(args("config-bad-server.json", baselineFile(dir, [])), "a source's server must be the server's name under mcpServers");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a source's passthrough and approvals must be lists", async () => {
  const dir = scratch();
  try {
    await failsWith(args("config-bad-passthrough.json", baselineFile(dir, [])), "passthrough, approvals and reshape must be lists of <file>#<function>");
    await failsWith(args("config-bad-skip.json", baselineFile(dir, [])), "tool-schemas: skip is a list of folders, on an argv-entries or tool-schemas source only");
    await failsWith(args("config-skip-wrong-walker.json", baselineFile(dir, [])), "mcp-schemas: skip is a list of folders, on an argv-entries or tool-schemas source only");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a product's own walker adds its kinds: its doors are counted and walked, and the report hashes its file", async () => {
  const dir = scratch();
  try {
    const { out, err, io } = capture();
    const file = join(dir, "census.json");
    const gaps = ["mcp:ask", "mcp:status", "mcp:catchup", "skill:start-task", "skill:lesson-capture"];
    const code = await run({ argv: args("config-plugin.json", baselineFile(dir, gaps), ["--out", file]), io, root: here });
    equal(code, 0, err.join("\n"));
    const report = JSON.parse(readFileSync(file, "utf8"));
    const product = report.products[0];
    deepEqual(product.walked.kinds, ["skill", "mcp"]);
    equal(product.byKind.skill.found, 2);
    equal(product.undeclared.find((g: { id: string }) => g.id === "skill:start-task").walker, "skills");
    const sha256 = createHash("sha256").update(readFileSync(join(fixtures, "walker-skills.mts"))).digest("hex");
    deepEqual(report.checker.walkers, [{ name: "skills", module: "fixtures/walker-skills.mts", kinds: ["skill"], sha256 }]);
    ok(out.includes("desk: 5 found, 0 declared, 0 weak, 5 undeclared (skill 2, mcp 3)"), out.join("\n"));
    ok(out.includes("plugins/desk/skills/start-task/SKILL.md:1 skill:start-task"), out.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a census with only built-in walkers reports no product walkers", async () => {
  const dir = scratch();
  try {
    const { io } = capture();
    const file = join(dir, "census.json");
    await run({ argv: args("config-ok.json", baselineFile(dir, ["mcp:ask", "mcp:status", "mcp:catchup"]), ["--out", file]), io, root: here });
    deepEqual(JSON.parse(readFileSync(file, "utf8")).checker.walkers, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a product's walker can't take a built-in name, declares its kinds, exports walk and returns only its kinds", async () => {
  const dir = scratch();
  try {
    const empty = baselineFile(dir, []);
    await failsWith(args("config-plugin-builtin.json", empty), "mcp-schemas: a built-in walker's name. Fix: give the product's own walker another name in ax/census.config.json.");
    await failsWith(args("config-plugin-bad.json", empty), "each of walkers needs a module path and a non-empty list of door kinds");
    await failsWith(args("config-plugin-no-walk.json", empty), "skills: fixtures/walker-no-walk.mts exports no walk function");
    await failsWith(args("config-plugin-missing.json", empty), "skills: can't load fixtures/no-such-walker.mts");
    await failsWith(args("config-plugin-wrong-kind.json", empty), "skills: returned cli:up, a cli door, but declares only skill");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a product walker the base branch has may not be dropped or changed", async () => {
  const dir = scratch();
  try {
    const base = join(dir, "base-config.json");
    const config = JSON.parse(readFileSync(join(fixtures, "config-plugin.json"), "utf8"));
    writeFileSync(base, JSON.stringify({ ...config, walkers: { ...config.walkers, books: { module: "ax/books.mts", kinds: ["cli"] } } }));
    const gaps = ["mcp:ask", "mcp:status", "mcp:catchup", "skill:start-task", "skill:lesson-capture"];
    const argv = ["--config", join(fixtures, "config-plugin.json"), "--baseline", baselineFile(dir, gaps), "--base-baseline", "none", "--base-config", base];
    await failsWith(argv, "books: a product walker on the base branch is missing here.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a config's walkers must be an object of named walkers", async () => {
  const dir = scratch();
  try {
    const config = join(dir, "config.json");
    writeFileSync(config, JSON.stringify({ product: "desk", walkers: ["skills"], sources: [{ walker: "mcp-schemas", module: "m", source: "s" }] }));
    await failsWith(["--config", config, "--baseline", baselineFile(dir, []), "--base-baseline", "none", "--base-config", "absent"], "walkers must map each product walker's name to { module, kinds }");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a product walker doesn't walk the census's own unwalked kind or share another walker's module", async () => {
  const dir = scratch();
  try {
    const empty = baselineFile(dir, []);
    const write = (walkers: unknown) => {
      const file = join(dir, "config.json");
      writeFileSync(file, JSON.stringify({ product: "desk", walkers, sources: [{ walker: "mcp-schemas", module: "walkers/fixtures/mcp-ok.cjs", source: "walkers/fixtures/mcp-ok.ts" }], groups: [] }));
      return ["--config", file, "--baseline", empty, "--base-baseline", "none", "--base-config", "absent"];
    };
    await failsWith(write({ skills: { module: "fixtures/walker-skills.mts", kinds: ["skill", "unwalked"] } }), "skills: unwalked is the census's own kind. Fix: report code the walker can't walk as unwalked gaps instead.");
    await failsWith(write({ skills: { module: "fixtures/walker-skills.mts", kinds: ["skill"] }, more: { module: "./fixtures/walker-skills.mts", kinds: ["skill2"] } }), "more: fixtures/walker-skills.mts is already the skills walker's module. Fix: give each product walker its own module.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only a product walker new on the base branch seeds the baseline with its kind's gaps", async () => {
  const dir = scratch();
  try {
    const config = JSON.parse(readFileSync(join(fixtures, "config-plugin.json"), "utf8"));
    const mcpGaps = ["mcp:ask", "mcp:status", "mcp:catchup"];
    const gaps = [...mcpGaps, "skill:start-task", "skill:lesson-capture"];
    const baseBaseline = baselineFile(dir, mcpGaps, "base-baseline.json");
    const withBase = (baseConfig: unknown, current = join(fixtures, "config-plugin.json")) => {
      const file = join(dir, "base-config.json");
      writeFileSync(file, JSON.stringify(baseConfig));
      return ["--config", current, "--baseline", baselineFile(dir, gaps), "--base-baseline", baseBaseline, "--base-config", file];
    };
    // The pull request that adds the walker may list the doors it finds.
    const { err, io } = capture();
    equal(await run({ argv: withBase({ ...config, walkers: {}, sources: config.sources.filter((s: { walker: string }) => s.walker !== "skills") }), io, root: here }), 0, err.join("\n"));
    // A walker the base already has can't take on a new kind and list its doors as gaps.
    const current = join(dir, "config.json");
    writeFileSync(current, JSON.stringify({ ...config, walkers: { skills: { module: "fixtures/walker-skills.mts", kinds: ["older", "skill"] } } }));
    await failsWith(withBase({ ...config, walkers: { skills: { module: "fixtures/walker-skills.mts", kinds: ["older"] } } }, current), "skill:start-task: added to the baseline.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a product walker can't exclude a hit, and a walker name is never read from an object's prototype", async () => {
  const dir = scratch();
  try {
    const empty = baselineFile(dir, []);
    const file = join(dir, "config.json");
    writeFileSync(file, JSON.stringify({ product: "desk", walkers: { skills: { module: "fixtures/walker-excluded.mts", kinds: ["skill"] } }, sources: [{ walker: "skills", module: "", source: "skills" }], groups: [] }));
    await failsWith(["--config", file, "--baseline", empty, "--base-baseline", "none", "--base-config", "absent"], "skills: excluded skills/secret as vendored, but only the built-in walkers may exclude a hit");
    writeFileSync(file, JSON.stringify({ product: "desk", walkers: { constructor: { module: "fixtures/walker-skills.mts", kinds: ["skill"] } }, sources: [{ walker: "toString", module: "", source: "skills" }, { walker: "constructor", module: "", source: "skills" }], groups: [] }));
    await failsWith(["--config", file, "--baseline", empty, "--base-baseline", "none", "--base-config", "absent"], "toString: no such walker");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("booklet words: a product adopts the rule in one pull request, seeding its baseline, and can't drop it or grow its allowlist after", async () => {
  const dir = scratch();
  try {
    const config = (extra: Record<string, unknown>) => {
      const file = join(dir, `config-${Object.keys(extra).length}-${Math.random().toString(36).slice(2)}.json`);
      writeFileSync(file, JSON.stringify({ product: "harness", sources: [{ walker: "mcp-schemas", module: "walkers/fixtures/mcp-booklet.cjs", source: "walkers/fixtures/mcp-booklet.ts" }], groups: [{ id: "agent", when: "Talk to and steer a running Ouro agent from a coding tool." }], ...extra }));
      return file;
    };
    const off = config({});
    const on = config({ bookletWords: { allow: [] } });
    const argv = (current: string, gaps: string[], base: string | null, baseGaps: string[] = []) => ["--config", current, "--baseline", baselineFile(dir, gaps), "--base-baseline", base ? baselineFile(dir, baseGaps, "base-baseline.json") : "none", "--base-config", base ?? "absent"];
    const passes = async (args: string[]) => {
      const { err, out, io } = capture();
      equal(await run({ argv: args, io, root: here }), 0, err.join("\n"));
      return out;
    };
    // Without the rule the card is valid.
    await passes(argv(off, [], off));
    // The pull request that adopts the rule may put the doors it makes weak on the baseline.
    const out = await passes(argv(on, ["mcp:ask"], off));
    ok(out.some((line) => line.includes('description: says "always"')), out.join("\n"));
    // After that, a booklet word is a gap like any other: the baseline doesn't grow.
    await failsWith(argv(on, ["mcp:ask"], on), "mcp:ask: added to the baseline.");
    // Dropping the rule fails.
    await failsWith(argv(off, [], on), "bookletWords: the base branch checks booklet words. Fix: keep bookletWords in ax/census.config.json; the rule is never turned off.");
    // The allowlist only shrinks, and an entry that matches nothing fails.
    const allow = { door: "mcp:ask", field: "description", word: "always", reason: "Reviewed." };
    const allowed = config({ bookletWords: { allow: [allow] } });
    await failsWith(argv(allowed, [], on), "mcp:ask description always: added to the booklet allowlist. Fix: rewrite the text instead; the allowlist only shrinks.");
    await passes(argv(allowed, [], allowed));
    const stale = config({ bookletWords: { allow: [allow, { ...allow, word: "never" }] } });
    await failsWith(argv(stale, [], stale), "mcp:ask description never: on the booklet allowlist but the text doesn't say it. Fix: take it off bookletWords.allow.");
    await failsWith(argv(config({ bookletWords: { allow: [{ door: "mcp:ask", word: "always" }] } }), [], null), "bookletWords.allow: each entry needs a door, a field (description, when or fix), a booklet word and a reason");
    await failsWith(argv(config({ bookletWords: null }), [], null), "bookletWords: adopt the rule with an object that has an allow list");
    await failsWith(argv(config({ bookletWords: { allow: {} } }), [], null), "bookletWords.allow: each entry needs a door, a field (description, when or fix), a booklet word and a reason");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("booklet words: the adopting pull request seeds only the doors the rule alone makes weak", async () => {
  const dir = scratch();
  try {
    const config = (extra: Record<string, unknown>, name: string) => {
      const file = join(dir, name);
      writeFileSync(file, JSON.stringify({ product: "harness", sources: [{ walker: "mcp-schemas", module: "walkers/fixtures/mcp-booklet-mixed.cjs", source: "walkers/fixtures/mcp-booklet-mixed.ts" }], groups: [{ id: "agent", when: "Talk to and steer a running Ouro agent from a coding tool." }], ...extra }));
      return file;
    };
    const off = config({}, "off.json");
    const on = config({ bookletWords: { allow: [] } }, "on.json");
    const argv = (gaps: string[], baseGaps: string[]) => ["--config", on, "--baseline", baselineFile(dir, gaps), "--base-baseline", baselineFile(dir, baseGaps, "base-baseline.json"), "--base-config", off];
    // mcp:status was weak before the rule, so it is on the base baseline already; mcp:ask is the rule's alone.
    const { err, io } = capture();
    equal(await run({ argv: argv(["mcp:ask", "mcp:status"], ["mcp:status"]), io, root: here }), 0, err.join("\n"));
    // A door weak for another reason can't ride in on the adoption.
    await failsWith(argv(["mcp:ask", "mcp:status"], []), "mcp:status: added to the baseline.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
