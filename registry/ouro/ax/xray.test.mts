import { after, before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs, { appendFileSync, chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import os, { homedir, tmpdir } from "node:os";
import { dirname, join, relative, win32 } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CLAIM_SET } from "#ouro-ax/ax-claims.ts";
import { ui as callUi } from "./fixtures/call-components.mts";
import {
  audienceWho,
  checkSafety,
  childEnv,
  claimSetHash,
  compareInventory,
  harvest,
  holdsHome,
  main,
  misspell,
  parseArgs,
  refsOf,
  refusalVerdict,
  renderHtml,
  renderMarkdown,
  renderText,
  requiredWords,
  runnable,
  splitCommand,
  stateDelta,
  summarize,
  usageWords,
  wordProblems,
  xray,
  XRAY_VERSION,
  type Report,
  type XrayOptions,
} from "./xray.ts";

const here = dirname(fileURLToPath(import.meta.url));
// Inside this folder (in .tmp/, which git and the registry ignore), never the system temp folder; removed after the tests.
const scratch = join(here, ".tmp", `xray-${process.pid}`);
const home = join(scratch, "home");
mkdirSync(home, { recursive: true });
after(() => {
  rmSync(scratch, { recursive: true, force: true });
  if (readdirSync(join(here, ".tmp")).length === 0) rmSync(join(here, ".tmp"), { recursive: true });
});

let mock: Server;
let mockUrl = "";
let api: Server;
let apiUrl = "";
let apiLog: { verb: string }[] = [];
const apiRoutes = ["GET /api/rooms", "GET /api/rooms/{id}", "GET /api/log", "POST /api/act", "GET /api/html"];
const listen = (server: Server) => new Promise<string>((done) => server.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${(server.address() as { port: number }).port}`)));
before(async () => {
  mock = createServer((req, res) => {
    if (req.url === "/text") {
      res.writeHead(200);
      return res.end("not json");
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ mock: true, who: { name: "mock" } }));
  });
  mockUrl = await listen(mock);
  api = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const u = new URL(req.url ?? "/", "http://x");
    if (u.pathname === "/api") return send(200, { routes: apiRoutes });
    if (u.pathname === "/api/rooms") return send(200, { rooms: [{ ref: "r1" }] });
    if (u.pathname === "/api/log") return send(200, { log: apiLog });
    if (u.pathname.startsWith("/api/rooms/")) return send(404, { error: "no such room" });
    if (u.pathname === "/api/act" && req.method === "POST") {
      let body = "";
      req.on("data", (d: Buffer) => (body += String(d)));
      req.on("end", () => {
        const b = JSON.parse(body) as { why?: string };
        if (!b.why) return send(422, { error: "say why: the why field" });
        apiLog = [...apiLog, { verb: "act.refused" }];
        send(404, { error: "no such room; GET /api/rooms lists them" });
      });
      return;
    }
    if (u.pathname === "/api2") return send(200, { routes: ["GET /api2/rooms"] });
    if (u.pathname === "/api2/rooms") {
      apiLog = [...apiLog, { verb: "read" }];
      return send(200, { rooms: [] });
    }
    if (u.pathname === "/api2/log") return send(200, { log: apiLog });
    if (u.pathname === "/api2/tick") return send(200, { tick: process.hrtime.bigint().toString() });
    if (u.pathname === "/api2/plain") {
      res.writeHead(204);
      return res.end();
    }
    if (u.pathname === "/api2/text") {
      res.writeHead(200);
      return res.end("plain words");
    }
    if (u.pathname === "/api2/act") {
      apiLog = [...apiLog, { verb: "act" }];
      return send(200, { ok: true });
    }
    if (u.pathname.startsWith("/api2/")) return send(404, { error: "no route; GET /api2 lists the routes" });
    if (u.pathname === "/api/html") {
      res.writeHead(500, { "content-type": "text/html" });
      return res.end("<p>oops</p>");
    }
    send(404, { error: "not found" });
  });
  apiUrl = await listen(api);
});
after(() => {
  mock.close();
  api.close();
});

const fixture = (name: string) => `node ${join(here, "fixtures", name)}`;
const base = (over: Partial<XrayOptions> = {}): XrayOptions => ({ env: {}, state: [], volatile: [], samples: {}, width: 100, timeoutMs: 20_000, json: false, conformance: false, command: null, home, mock: `${mockUrl}/ mock=true`, ...over });
const verdicts = (report: Report, claim: string) => report.results.filter((r) => r.claim === claim).map((r) => r.verdict);
const holds = (report: Report, claim: string) => report.claims.find((c) => c.id === claim)?.holds;
const io = () => {
  const o = { out: "", err: "" };
  return { o, io: { stdout: { write: (s: string) => (o.out += s) }, stderr: { write: (s: string) => (o.err += s) } } };
};

test("usage parsing keeps placeholders with spaces whole and drops optional groups", () => {
  assert.deepEqual(splitCommand(`a "b c" 'd' e ""`), ["a", "b c", "d", "e", ""]);
  assert.deepEqual(usageWords('react <conversation>#<message id> <emoji id> --why "<reason>"'), ["react", "<conversation>#<message id>", "<emoji id>", "--why", "<reason>"]);
  assert.deepEqual(requiredWords("conversations [--limit N] [--unread [--x]]"), ["conversations"]);
  assert.equal(misspell("--limit"), "--limt");
  assert.equal(misspell("--ab"), "--abx");
});

test("harvest takes the first ref of each named list, singular", () => {
  assert.deepEqual(harvest({ conversations: [{ ref: "c1" }, { ref: "c2" }], meetings: [{ id: "m1" }], stories: [{ ref: "s1" }], other: [{}, 3] }, {}), { conversation: "c1", meeting: "m1", story: "s1" });
  assert.deepEqual(harvest([{ ref: "r1" }], {}, "rooms"), { room: "r1" });
});

test("a refusal may leave only a record that says it was refused", () => {
  const a = [JSON.stringify({ log: [{ verb: "send" }] })];
  assert.deepEqual(refusalVerdict(stateDelta(a, a)), { ok: true, note: "nothing changed" });
  assert.equal(refusalVerdict(stateDelta(a, [JSON.stringify({ log: [{ verb: "send" }, { verb: "send.refused" }] })])).note, "1 audit record of the refusal, nothing else");
  assert.equal(refusalVerdict(stateDelta(a, [JSON.stringify({ log: [{ verb: "send" }, { verb: "send.refused" }, { verb: "x.refused" }] })])).note, "2 audit records of the refusal, nothing else");
  assert.equal(refusalVerdict(stateDelta(a, [JSON.stringify({ log: [{ verb: "send" }, { verb: "send" }] })])).ok, false);
  assert.match(refusalVerdict(stateDelta(a, [JSON.stringify({ log: [] })])).note, /^0 added, 1 removed; first: /);
  assert.equal(stateDelta(["plain text"], ["plain text"]).same, true);
});

test("state delta reports an item moved between lists as an unplanned write", () => {
  const delta = stateDelta([JSON.stringify({ todo: ["a"], done: [] })], [JSON.stringify({ todo: [], done: ["a"] })]);
  assert.equal(delta.same, false);
  assert.equal(refusalVerdict(delta).ok, false);
  assert.match(refusalVerdict(delta).note, /done: "a"/);
});

test("state delta reports values swapped between fields as an unplanned write", () => {
  const delta = stateDelta([JSON.stringify({ first: true, second: false })], [JSON.stringify({ first: false, second: true })]);
  assert.equal(delta.same, false);
  assert.equal(refusalVerdict(delta).ok, false);
  assert.match(refusalVerdict(delta).note, /first: false/);
});

test("state delta compares list members without treating reordering as a write", () => {
  const before = [JSON.stringify({ nested: { log: [{ verb: "one" }, { verb: "two" }] } })];
  const reordered = [JSON.stringify({ nested: { log: [{ verb: "two" }, { verb: "one" }] } })];
  const prepended = [JSON.stringify({ nested: { log: [{ verb: "send.refused" }, { verb: "one" }, { verb: "two" }] } })];
  assert.deepEqual(refusalVerdict(stateDelta(before, reordered)), { ok: true, note: "nothing changed" });
  assert.deepEqual(refusalVerdict(stateDelta(before, prepended)), { ok: true, note: "1 audit record of the refusal, nothing else" });
  const duplicate = stateDelta(before, [JSON.stringify({ nested: { log: [{ verb: "one" }, { verb: "two" }, { verb: "one" }] } })]);
  assert.match(refusalVerdict(duplicate).note, /^1 added, 0 removed; first: nested\.log: /);
});

test("a field name alone does not make an added value a refusal record", () => {
  for (const [before, after] of [
    [{}, { refused: true }],
    [{ log: [] }, { log: [{ refused: true }] }],
  ]) {
    const verdict = refusalVerdict(stateDelta([JSON.stringify(before)], [JSON.stringify(after)]));
    assert.equal(verdict.ok, false);
    assert.match(verdict.note, /refused/);
  }
});

test("refusal detection examines nested list values and rejects other scalar values", () => {
  const nested = stateDelta(['{"log":[]}'], ['{"log":[[{"verb":"send.refused"}]]}']);
  assert.equal(refusalVerdict(nested).ok, true);
  const number = stateDelta(['{"log":[]}'], ['{"log":[1]}']);
  assert.equal(refusalVerdict(number).ok, false);
  assert.match(refusalVerdict(number).note, /log: 1/);
});

test("state delta distinguishes nested paths and separate snapshots", () => {
  const delta = stateDelta(
    [JSON.stringify({ "a.b": true, a: { b: false } }), "true"],
    [JSON.stringify({ "a.b": false, a: { b: true } }), "false"],
  );
  assert.equal(delta.same, false);
  assert.match(refusalVerdict(delta).note, /state\[0\]\["a\.b"\]: false/);
  assert.equal(stateDelta(["true", "false"], ["false", "true"]).same, false);
});

test("compareInventory names what is missing, unknown or listed twice", () => {
  assert.deepEqual(compareInventory(["a", "b", "b"], ["b", "c", "c"]), { expected: 2, covered: 2, missing: ["a"], unknown: ["c"], duplicate: ["b", "c"] });
});

test("the claim set: its hash is stable and every claim the X-ray records exists", () => {
  assert.match(claimSetHash(), /^[0-9a-f]{64}$/);
  assert.equal(claimSetHash(), claimSetHash());
  assert.equal(CLAIM_SET.claims.length, new Set(CLAIM_SET.claims.map((c) => c.id)).size);
});

test("the kit's example tool conforms, and the X-ray acts on nothing", async () => {
  const state = join(scratch, "notes.json");
  // A second room, so the X-ray has two conversations to wait on at once.
  writeFileSync(state, JSON.stringify({ def456: { title: "Launch", members: ["Kim Ito"], notes: [], messages: [] } }));
  const inventory = join(scratch, "inventory.json");
  writeFileSync(inventory, JSON.stringify({ cli: ["rooms", "read", "note", "post", "watch", "feedback"] }));
  const report = await xray(base({ cli: fixture("notes.mts"), name: "notes", env: { NOTES_STATE: state }, state: ["state"], inventory, conformance: true, commit: "abc1234" }));
  const failing = report.claims.filter((c) => c.fail).map((c) => `${c.id}: ${c.failing.map((f) => f.note).join("; ")}`);
  assert.deepEqual(failing, []);
  assert.equal(report.conformant, true);
  assert.equal(report.target.commit, "abc1234");
  assert.deepEqual(report.claimSet, { version: CLAIM_SET.version, hash: claimSetHash() });
  assert.deepEqual(report.checker, { version: XRAY_VERSION });
  assert.deepEqual(report.effects, []);
  assert.equal(JSON.parse(readFileSync(state, "utf8")).abc123.messages.length, 0);
  for (const id of ["cli.others-preview", "cli.outcome", "cli.wait-on-refs", "cli.wait-typed", "cli.read-names-wait", "cli.wait-several-refs", "cli.inventory", "cli.ambiguous-verbs"]) assert.equal(holds(report, id), true, id);
  assert.match(renderText(report), /^ax-xray: at abc1234; CLI `notes`/);
});

test("without proof of a mock, nothing other people see is called, and it does not conform", async () => {
  const calls = join(scratch, "unsafe-calls.jsonl");
  const report = await xray(base({ cli: fixture("bad-cli.mjs"), name: "bad", env: { FIXTURE_CALLS: calls }, mock: undefined, home: undefined }));
  assert.equal(report.safety.ok, false);
  assert.deepEqual(verdicts(report, "cli.wrong-ref-first"), ["skip"]);
  assert.match(report.results.find((r) => r.claim === "cli.wrong-ref-first")!.note, /not run: the target is not proven a mock \(loopback: no address to check/);
  assert.ok(!readFileSync(calls, "utf8").split("\n").some((l) => l.startsWith('["send"') && !l.includes("--help")));
  assert.equal(report.conformant, false);
  assert.match(renderText(report), /Calls to what other people see: not made/);
});

test("checkSafety accepts an executable stub inside the home or the repository, with a guard", async () => {
  const names = async (over: Partial<XrayOptions>, guard: boolean) => (await checkSafety(base({ mock: undefined, ...over }), guard)).checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.note}`);
  const stub = join(home, "bin", "workiq-stub.cmd");
  mkdirSync(dirname(stub), { recursive: true });
  writeFileSync(stub, "#!/bin/sh\necho stub\n");
  chmodSync(stub, 0o755);
  assert.deepEqual(await names({ env: { M365CRAWL_WORKIQ_BIN: stub } }, true), []);
  assert.match((await names({ env: { M365CRAWL_WORKIQ_BIN: stub } }, false))[0]!, /^mock identity: no proof the target is a mock/);
  const outside = mkdtempSync(join(tmpdir(), "ax-stub-"));
  try {
    const elsewhere = join(outside, "workiq-stub.cmd");
    writeFileSync(elsewhere, "#!/bin/sh\n");
    chmodSync(elsewhere, 0o755);
    assert.match((await names({ env: { M365CRAWL_WORKIQ_BIN: elsewhere } }, true))[0]!, /^stub: .* is outside the X-ray's home and the repository/);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
  const plain = join(home, "bin", "not-executable");
  writeFileSync(plain, "data");
  chmodSync(plain, 0o644);
  assert.deepEqual(await names({ mock: `${mockUrl}/ mock=true`, env: { TOOL_CONFIG: plain } }, false), []);
  assert.equal((await checkSafety(base({ mock: undefined, env: { M365CRAWL_WORKIQ_BIN: stub } }), false)).ok, false);
  assert.match((await names({ env: { M365CRAWL_WORKIQ_BIN: "/no/such/stub" } }, true))[0]!, /^loopback: no address to check/);
  const stubNames = async (over: Partial<XrayOptions>) => (await names(over, true)).filter((n) => n.startsWith("stub:"));
  assert.deepEqual(await stubNames({ home: undefined, env: { M365CRAWL_WORKIQ_BIN: stub } }), []);
  assert.deepEqual(await stubNames({ home: join(scratch, "no-such-home"), env: { M365CRAWL_WORKIQ_BIN: stub } }), []);
});

test("a Windows data file does not count as an executable stub even when access allows execution", async () => {
  const db = join(home, "data.db");
  writeFileSync(db, "synthetic");
  chmodSync(db, 0o755);
  const platform = process.platform;
  try {
    Object.defineProperty(process, "platform", { value: "win32" });
    const plain = await checkSafety(base({ env: { DB: db }, mock: undefined }), true);
    assert.equal(plain.ok, false);
    assert.ok(!plain.checks.some((c) => c.name === "stub"));
  } finally {
    Object.defineProperty(process, "platform", { value: platform });
  }
});

test("checkSafety fails closed: a remote address, the real home, a credential, a wrong or missing mock", async () => {
  const names = async (over: Partial<XrayOptions>, guard = false) => (await checkSafety(base(over), guard)).checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.note}`);
  assert.deepEqual(await names({}), []);
  assert.deepEqual(await names({ mock: undefined, env: { APP_URL: "http://localhost:5999" } }, true), []);
  assert.match((await names({ env: { APP_URL: "https://chat.example.com" } }))[0]!, /^loopback: not loopback: https:\/\/chat\.example\.com/);
  assert.match((await names({ home: homedir() }))[0]!, /^isolated home: .* is or holds the real home/);
  assert.match((await names({ home: dirname(homedir()) }))[0]!, /is or holds the real home/);
  assert.match((await names({ env: { GH_TOKEN: "x" } }))[0]!, /^no credentials: --env passes GH_TOKEN/);
  assert.match((await names({ mock: `${mockUrl}/ mock=false` }))[0]!, /^mock identity: .* answers mock=true; expected false/);
  assert.equal((await names({ mock: `${mockUrl}/ who.name=mock` })).length, 0);
  assert.match((await names({ mock: `${mockUrl}/ who.name=other` }))[0]!, /answers who\.name="mock"; expected other/);
  assert.match((await names({ mock: `${mockUrl}/ mock` }))[0]!, /--mock needs <key>=<value>/);
  assert.match((await names({ mock: `http://127.0.0.1:1/ mock=true` }))[0]!, /^mock identity: http:\/\/127\.0\.0\.1:1\/: /);
  assert.match((await names({ mock: "not-a-url mock=true" }))[0]!, /not loopback: not-a-url/);
  assert.match((await names({ mock: undefined })).at(-1)!, /no proof the target is a mock/);
});

test("an isolated home on another Windows drive is not the real home, and one that is or holds it still is", () => {
  const real = "C:\\Users\\me";
  const holds = (home: string) => holdsHome(home, real, win32);
  for (const home of ["D:\\", "D:\\xray\\home", "D:\\Users\\me", "\\\\server\\share\\home", "C:\\Users\\other", "C:\\Users\\me\\xray", "C:\\Temp"]) assert.equal(holds(home), false, home);
  for (const home of [real, "c:\\users\\ME", "C:\\Users", "C:\\"]) assert.equal(holds(home), true, home);
  assert.equal(holdsHome("C:\\Users", "C:\\Users\\..me", win32), true);
});

test("a link to the real home, or to a folder that holds it, is not an isolated home", async () => {
  const at = (...parts: string[]) => join(scratch, "people", ...parts);
  const link = (name: string, to: string) => {
    symlinkSync(to, at(name), "junction");
    return at(name);
  };
  mkdirSync(at("outer", "inner", "me"), { recursive: true });
  mkdirSync(at("typed"));
  const real = at("outer", "inner", "me");
  assert.equal(holdsHome(link("to-me", real), real), true);
  assert.equal(holdsHome(link("to-outer", at("outer")), real), true);
  assert.equal(holdsHome(link("to-isolated", home), real), false);
  assert.equal(holdsHome(at("not-made-yet"), real), false);
  // The real home's own path goes through a link: a folder above where it leads holds it, and so does one above the link.
  assert.equal(holdsHome(at("outer"), join(link("to-inner", at("outer", "inner")), "me")), true);
  symlinkSync(real, at("typed", "me"), "junction");
  assert.equal(holdsHome(link("to-typed", at("typed")), at("typed", "me")), true);
  // Neither folder exists yet, but both paths name the same place.
  assert.equal(holdsHome(at("to-outer", "new"), at("outer", "new")), true);
  assert.equal(holdsHome(at("to-outer", "new"), at("outer", "other")), false);

  const names = ["HOME", "USERPROFILE"] as const;
  const before = names.map((name) => process.env[name]);
  try {
    for (const name of names) process.env[name] = real;
    const refused = (await checkSafety(base({ home: at("to-me") }), false)).checks.find((c) => c.name === "isolated home");
    assert.equal(refused?.ok, false);
  } finally {
    names.forEach((name, i) => (before[i] === undefined ? delete process.env[name] : (process.env[name] = before[i])));
  }
});

test("a second name for a folder that holds the real home, which no path shows, is not an isolated home", { skip: !["darwin", "win32"].includes(process.platform) && "needs a macOS data volume or a Windows subst drive" }, () => {
  if (process.platform === "darwin") {
    assert.equal(holdsHome("/System/Volumes/Data/private", "/var/folders"), true);
    assert.equal(holdsHome("/System/Volumes/Data/private/var/empty", "/var/folders"), false);
    for (const above of ["/System", "/System/Volumes", "/System/Volumes/Data"]) assert.equal(holdsHome(above, homedir()), true, above);
    return;
  }
  const at = (...parts: string[]) => join(scratch, "drives", ...parts);
  mkdirSync(at("outer", "inner", "me"), { recursive: true });
  mkdirSync(at("typed"));
  mkdirSync(at("isolated"));
  symlinkSync(at("outer", "inner"), at("typed", "to-inner"), "junction");
  const real = at("typed", "to-inner", "me");
  const drive = ["Q:", "R:", "S:", "T:"].find((letter) => !existsSync(`${letter}\\`));
  assert.ok(drive, "a free drive letter");
  for (const [folder, held] of [["outer", true], ["typed", true], ["isolated", false]] as const) {
    execFileSync("subst", [drive, at(folder)]);
    try {
      assert.equal(holdsHome(`${drive}\\`, real), held, folder);
      // A link to the drive, where neither name alone shows the folder.
      symlinkSync(`${drive}\\`, at(`link-${folder}`), "junction");
      assert.equal(holdsHome(at(`link-${folder}`), real), held, `a link to ${folder}`);
    } finally {
      execFileSync("subst", [drive, "/D"]);
    }
  }
});

test("a folder that only its identity shows is the real home's is not an isolated home, and resolving finds it where there is no identity", (t) => {
  const at = (...parts: string[]) => join(scratch, "identity", ...parts);
  mkdirSync(at("outer", "inner", "me"), { recursive: true });
  mkdirSync(at("typed"));
  mkdirSync(at("second-name"));
  symlinkSync(at("outer", "inner", "me"), at("typed", "me"), "junction");
  symlinkSync(at("typed"), at("alias"), "junction");
  const real = at("outer", "inner", "me");
  assert.equal(holdsHome(at("second-name"), real), false);
  const stat = fs.statSync;
  let known: "whole" | "no drive" | "no drive on one side" | "nothing" = "whole";
  let made = 0n;
  // A folder mounted at a second place has the first one's identity and a path of its own.
  t.mock.method(fs, "statSync", (path: string, options: { bigint: true }) => {
    const second = path === at("second-name");
    const { dev, ino, birthtimeNs } = stat(second ? at("outer") : path, options);
    const noDrive = known === "no drive" || (second && known === "no drive on one side");
    return { dev: noDrive ? 0n : dev, ino: known === "nothing" ? 0n : ino, birthtimeNs: second ? birthtimeNs + made : birthtimeNs };
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  assert.equal(holdsHome(at("second-name"), real), true);
  // Without a drive number, another drive's folder with the same file number was made at another moment.
  for (known of ["no drive", "no drive on one side"] as const) {
    made = 0n;
    assert.equal(holdsHome(at("second-name"), real), true, known);
    made = 1n;
    assert.equal(holdsHome(at("second-name"), real), false, known);
  }
  known = "nothing";
  made = 0n;
  assert.equal(holdsHome(at("second-name"), real), false);
  assert.equal(holdsHome(at("typed"), at("alias", "me")), true);
});

test("a real home reached through the machine's own share of its drive is not an isolated home", { skip: process.platform !== "win32" && "drive shares are a Windows thing" }, async (t) => {
  const share = (path: string) => path.replace(/^([A-Za-z]):/, "\\\\localhost\\$1$$");
  if (!existsSync(share(scratch))) return t.skip("this account can't open the drive's share");
  const at = (...parts: string[]) => join(scratch, "shared", ...parts);
  mkdirSync(at("outer", "me"), { recursive: true });
  mkdirSync(at("isolated"));
  assert.equal(holdsHome(share(at("outer")), at("outer", "me")), true);
  assert.equal(holdsHome(share(at("outer", "me")), at("outer", "me")), true);
  assert.equal(holdsHome(share(at("isolated")), at("outer", "me")), false);
  assert.match(await homeProblem({ home: share(dirname(homedir())) }), /real home/);
});

/** The isolated home check's note when it fails, or "". */
const homeProblem = async (over: Partial<XrayOptions>) => {
  const check = (await checkSafety(base(over), false)).checks.find((c) => c.name === "isolated home")!;
  return check.ok ? "" : check.note;
};
/** Sets home variables for one test, and puts them back. */
const withHomes = (t: TestContext, values: Record<string, string>) => {
  const names = ["HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH"];
  const before = names.map((name) => process.env[name]);
  t.after(() => names.forEach((name, i) => (before[i] === undefined ? delete process.env[name] : (process.env[name] = before[i]))));
  for (const name of names) delete process.env[name];
  Object.assign(process.env, values);
};

test("an --env home that leads out of the isolated home is refused and never reaches the program", async () => {
  const inside = join(home, "settings");
  const outside = join(scratch, "elsewhere");
  mkdirSync(outside, { recursive: true });
  symlinkSync(outside, join(home, "way-out"), "junction");
  for (const name of ["HOME", "USERPROFILE", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "CFFIXED_USER_HOME", "APPDATA", "LOCALAPPDATA", "HOMESHARE"]) {
    for (const value of [homedir(), outside, join(home, "way-out"), ""]) {
      const env = { [name]: value, TOOL_MODE: "test" };
      assert.match(await homeProblem({ env }), new RegExp(`^--env ${name} leads out of .*, so it is not passed on: leave it out, or name a folder inside --home$`));
      const given = childEnv(base({ env }));
      assert.notEqual(given[name], value);
      assert.equal(given["HOME"], home);
      assert.equal(given["TOOL_MODE"], "test");
    }
    assert.equal(await homeProblem({ env: { [name]: inside } }), "");
    assert.equal(childEnv(base({ env: { [name]: inside } }))[name], inside);
  }
  assert.match(await homeProblem({ home: homedir(), env: { HOME: dirname(homedir()) } }), /is or holds the real home; --env HOME leads out of/);
});

test("`..` after a link counts as the system follows it, in an --env home and in the real one", { skip: process.platform === "win32" && "Windows collapses `..` before it follows links" }, async (t) => {
  const at = (...parts: string[]) => join(scratch, "dots", ...parts);
  for (const folder of [["iso", "deep", "in"], ["outside", "deep"], ["real", "deep"]]) mkdirSync(at(...folder), { recursive: true });
  symlinkSync(at("outside", "deep"), at("iso", "link"));
  symlinkSync(at("iso", "deep", "in"), at("iso", "stays"));
  symlinkSync("link/../later", at("iso", "dangling"));
  symlinkSync("round/../round/..", at("iso", "round"));
  symlinkSync(at("real", "deep"), at("to-real"));
  const isolated = at("iso");
  const tool = join(scratch, "writes-home.sh");
  writeFileSync(tool, "echo x > \"$HOME/wrote\"\n");
  for (const value of ["link/..", "link/../x", "link/../../iso/link/..", "dangling", "round", "stays/../../.."]) {
    const typed = `${isolated}/${value}`;
    for (const name of ["HOME", "XDG_CONFIG_HOME"]) {
      assert.match(await homeProblem({ home: isolated, env: { [name]: typed } }), new RegExp(`--env ${name} leads out of`), value);
      assert.notEqual(childEnv(base({ home: isolated, env: { [name]: typed } }))[name], typed, value);
    }
    execFileSync("sh", [tool], { env: { PATH: process.env["PATH"], ...childEnv(base({ home: isolated, env: { HOME: typed } })) } });
    assert.deepEqual([existsSync(at("outside", "wrote")), existsSync(at("wrote"))], [false, false], value);
  }
  // Collapsed first, as Node's path.join does, this one leads out.
  symlinkSync(at("iso", "deep"), at("back-in"));
  assert.match(await homeProblem({ home: isolated, env: { HOME: `${at("back-in")}/..` } }), /--env HOME leads out of/);
  for (const value of ["stays/..", "stays/../new", "deep/../new/../other", "./deep//in"]) assert.equal(await homeProblem({ home: isolated, env: { HOME: `${isolated}/${value}` } }), "", value);
  assert.equal(await homeProblem({ home: isolated, env: { HOME: relative(process.cwd(), at("iso", "deep")) } }), "");
  withHomes(t, { HOME: `${at("to-real")}/..` });
  for (const held of [at("real"), at()]) assert.match(await homeProblem({ home: held }), /is or holds the real home/, held);
  assert.equal(await homeProblem({ home: at("outside") }), "");
});

test("a stub or a mock file is refused when a link and then two dots lead out of the home, whether the system follows the link or a program collapses it", { skip: process.platform === "win32" && "Windows collapses `..` before it follows links" }, async () => {
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "ax-dots-")));
  const isolated = join(realpathSync(scratch), "stub-dots");
  try {
    for (const folder of [join(isolated, "deep"), join(isolated, "sub"), join(outside, "sub")]) mkdirSync(folder, { recursive: true });
    symlinkSync(join(outside, "sub"), join(isolated, "link"));
    symlinkSync(join(isolated, "sub"), join(outside, "back-in"));
    symlinkSync(join(isolated, "sub"), join(isolated, "deep", "stays"));
    for (const folder of [isolated, join(isolated, "deep"), outside]) {
      writeFileSync(join(folder, "tool"), "#!/bin/sh\n");
      chmodSync(join(folder, "tool"), 0o755);
      writeFileSync(join(folder, "test.db"), "synthetic");
    }
    for (const folder of [isolated, outside]) {
      writeFileSync(join(folder, `only-${folder === outside ? "outside" : "home"}`), "#!/bin/sh\n");
      chmodSync(join(folder, `only-${folder === outside ? "outside" : "home"}`), 0o755);
    }
    const stubCheck = async (value: string) => (await checkSafety(base({ mock: undefined, home: isolated, env: { TOOL: value } }), true)).checks.find((c) => c.name === "stub");
    const refused = (name: string) => ({ name: "stub", ok: false, note: `${join(outside, name)} is outside the X-ray's home and the repository` });
    // The system follows the link out of the home; collapsed, the path stays inside.
    assert.deepEqual(await stubCheck(`${isolated}/link/../tool`), refused("tool"));
    assert.deepEqual(await stubCheck(`${isolated}/link/../only-outside`), refused("only-outside"));
    assert.deepEqual(await stubCheck(`${isolated}/link/../only-home`), refused("only-home"));
    // The other way round: the system stays inside, and collapsed it leads out.
    assert.deepEqual(await stubCheck(`${outside}/back-in/../tool`), refused("tool"));
    // A link's own target can hold the link and `..`: Node runs the first of these outside, and the system the second.
    symlinkSync(`${outside}/back-in/../tool`, join(isolated, "node-leaves"));
    symlinkSync(`${isolated}/link/../tool`, join(isolated, "system-leaves"));
    for (const alias of ["node-leaves", "system-leaves"]) assert.deepEqual(await stubCheck(join(isolated, alias)), refused("tool"), alias);
    assert.deepEqual(await stubCheck(join(outside, "tool")), refused("tool"));
    assert.deepEqual(await stubCheck(`${isolated}/deep/stays/../tool`), { name: "stub", ok: true, note: "1 stub(s) inside the home or the repository" });

    const mockFile = async (value: string, guardPath: string) => (await checkSafety(base({ mcp: fixture("mcp-server.mjs"), guard: "node -e 0", mock: undefined, mockFile: "DB", home: isolated, env: { DB: value } }), true, guardPath)).ok;
    const db = join(isolated, "test.db");
    assert.equal(await mockFile(db, db), true);
    assert.equal(await mockFile(`${isolated}/sub/../test.db`, db), true);
    for (const value of [`${isolated}/link/../test.db`, `${outside}/back-in/../test.db`]) {
      for (const guardPath of [db, join(outside, "test.db")]) assert.equal(await mockFile(value, guardPath), false, `${value} ${guardPath}`);
    }
    symlinkSync(`${outside}/back-in/../test.db`, join(isolated, "node-leaves.db"));
    symlinkSync(`${isolated}/link/../test.db`, join(isolated, "system-leaves.db"));
    for (const alias of ["node-leaves.db", "system-leaves.db"]) assert.equal(await mockFile(join(isolated, alias), db), false, alias);
    // Both files are inside the home, but the guard confirmed only one of them.
    assert.equal(await mockFile(`${isolated}/deep/stays/../test.db`, join(isolated, "deep", "test.db")), false);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("on Windows a home variable counts in any letter case, and HOMEDRIVE with HOMEPATH is one path", () => {
  const isolated = "C:\\xray\\home";
  const given = (env: Record<string, string>) => {
    const out = childEnv(base({ home: isolated, env }), win32);
    return Object.fromEntries(Object.entries(out).filter(([key]) => /^(?:home|userprofile|appdata|tool)/i.test(key)));
  };
  const plain = { HOME: isolated, USERPROFILE: isolated, HOMEDRIVE: "C:", HOMEPATH: "\\xray\\home" };
  assert.deepEqual(given({}), plain);
  assert.deepEqual(given({ home: "C:\\Users\\me", AppData: "D:\\data", HOMEDRIVE: "D:", tool: "1" }), { ...plain, tool: "1" });
  assert.deepEqual(given({ HomePath: "\\Users\\me" }), plain);
  assert.deepEqual(given({ UserProfile: "c:\\XRAY\\home\\me", HomePath: "\\xray\\home\\me" }), { HOME: isolated, HOMEDRIVE: "C:", UserProfile: "c:\\XRAY\\home\\me", HomePath: "\\xray\\home\\me" });
});

test("the account's own home is refused whatever the environment says, and so is the home the environment names", async (t) => {
  const real = realpathSync(os.userInfo().homedir);
  const named = join(scratch, "named");
  mkdirSync(named, { recursive: true });
  for (const value of ["", named]) {
    withHomes(t, { HOME: value, USERPROFILE: value });
    assert.match(await homeProblem({ home: real }), /is or holds the real home/);
    assert.match(await homeProblem({ home: dirname(real) }), /is or holds the real home/);
    assert.equal(await homeProblem({ home }), "");
  }
  assert.match(await homeProblem({ home: named }), /is or holds the real home/);
  withHomes(t, { HOMEDRIVE: scratch, HOMEPATH: `${join("/", "named")}` });
  assert.match(await homeProblem({ home: named }), /is or holds the real home/);
});

test("with no record of the real home, no home counts as isolated", async (t) => {
  withHomes(t, {});
  t.mock.method(os, "userInfo", () => {
    throw new Error("no such account");
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  assert.match(await homeProblem({ home }), /^the real home is unknown/);
  process.env["HOME"] = join(scratch, "someone");
  assert.equal(await homeProblem({ home }), "");
});

test("a real home that does not exist yet is refused under another name, and a different missing folder is not", () => {
  const at = (...parts: string[]) => join(scratch, "missing", ...parts);
  const link = (name: string, to: string) => symlinkSync(to, at(name), "junction");
  mkdirSync(at("Disk"), { recursive: true });
  link("to-disk", at("Disk"));
  link("to-later", at("later"));
  link("to-later-too", at("to-later"));
  link("round", at("round-again"));
  link("round-again", at("round"));
  const real = at("later", "me");
  for (const held of [real, at("later"), at("to-later"), at("to-later-too", "me")]) assert.equal(holdsHome(held, real), true, held);
  for (const other of [at("other"), at("later", "you"), at("later", "me", "xray"), at("round"), at("to-disk", "later")]) assert.equal(holdsHome(other, real), false, other);
  // The real home's own path goes through the link.
  assert.equal(holdsHome(at("later"), at("to-later", "me")), true);
  assert.equal(holdsHome(at("to-disk", "me"), at("Disk", "me")), true);
  // Two letter cases are two folders only where the disk tells them apart.
  const oneFolder = existsSync(at("dISK"));
  assert.equal(holdsHome(at("LATER"), real), oneFolder);
  assert.equal(holdsHome(at("Disk", "ME"), at("Disk", "me")), oneFolder);
  // A folder that can't be listed leaves the question to the one above it.
  writeFileSync(at("Disk", "File"), "");
  assert.equal(holdsHome(at("Disk", "File", "ME"), at("Disk", "File", "me")), oneFolder);
});

test("a guarded file-backed MCP exercises the write tool only when the guard confirms the same fixture", async () => {
  const db = join(home, "synthetic chef.db");
  writeFileSync(db, "synthetic: poke needs who\n");
  const url = pathToFileURL(db).href;
  const guard = join(scratch, "guard.mjs");
  writeFileSync(guard, `import { readFileSync, realpathSync } from "node:fs";
const db = new URL(process.env.DATABASE_URL);
if (!readFileSync(db, "utf8").startsWith("synthetic: ")) process.exit(1);
console.log(realpathSync(db));`);
  const args = ["--mcp", fixture("mcp-server.mjs"), "--home", home, "--env", `DATABASE_URL=${url}`, "--env", "MCP_MODE=file", "--guard", `node ${guard}`];
  const before = await xray(parseArgs(args));
  assert.deepEqual(verdicts(before, "mcp.bad-call-teaches"), ["pass", "skip"]);
  const options = parseArgs([...args, "--mock-file", "DATABASE_URL"]);
  const report = await xray(options);
  assert.equal(report.safety.ok, true);
  assert.deepEqual(verdicts(report, "mcp.bad-call-teaches"), ["pass", "pass"]);
  writeFileSync(db, "synthetic: missing argument");
  assert.deepEqual(verdicts(await xray(options), "mcp.bad-call-teaches"), ["pass", "fail"]);
  assert.match(renderText(report), /guard confirmed/);
  assert.ok(!JSON.stringify(report.safety).includes(db));
  assert.throws(() => parseArgs([...args, "--mock-file", "DATABASE_URL", "--env", `DATABASE_URL=${url}`]), /set more than once/);
  const invalid = io();
  assert.equal(await main([...args.slice(0, 4), "--mock-file", "DATABASE_URL", "--env", "DATABASE_URL=file:./test.db", "--guard", `node ${guard}`], invalid.io), 2);
  assert.match(invalid.o.err, /absolute local path or file URL/);
  assert.doesNotMatch(invalid.o.err, /test\.db/);
  await assert.rejects(xray({ ...options, guard: "node -e 0" }), /guard.*path/);
  await assert.rejects(xray({ ...options, guard: `node -e "console.log('another.db')"` }), /guard.*path/);
  writeFileSync(db, "not synthetic");
  await assert.rejects(xray(options), /guard failed/);
});

test("file-backed MCP proof refuses ambiguous targets, unsafe homes and files outside the fixture roots", async () => {
  const db = join(scratch, "test.db");
  writeFileSync(db, "synthetic");
  const opts = base({ mcp: fixture("mcp-server.mjs"), guard: "node -e 0", mock: undefined, mockFile: "DB", env: { DB: db } });
  const check = (over: Partial<XrayOptions>) => checkSafety({ ...opts, ...over }, true, realpathSync(db));
  assert.equal((await check({})).ok, true);
  assert.equal((await check({ env: { DB: pathToFileURL(db).href } })).ok, true);
  assert.equal((await check({ mcp: "./test-server" })).ok, true);
  assert.equal((await checkSafety(opts, true)).ok, false);
  for (const over of [
    { cli: "notes" }, { tools: "other" }, { http: mockUrl }, { mcp: undefined }, { mock: `${mockUrl}/ mock=true` },
    { mcp: "  " }, { mcp: "env DB=other node server.mjs" }, { mcp: "node server.mjs DB=other" }, { guard: undefined }, { home: undefined }, { home: homedir() },
    { mcp: "node server.mjs --db other.db" }, { mcp: "server --db=other.db" }, { mcp: "node --version" }, { mcp: 'node ""' },
    { home: join(scratch, "absent") }, { mockFile: "not a name" }, { env: {} }, { env: { DB: db, HOME: home } },
    { env: { DB: db, USERPROFILE: home } }, { env: { DB: db, GH_TOKEN: "fixture" } }, { env: { DB: db, API: "https://example.com" } },
    { env: { DB: `${pathToFileURL(home).href}/../test.db` } }, { env: { DB: `${pathToFileURL(home).href}/%2E./test.db` } },
  ]) assert.equal((await check(over)).ok, false, JSON.stringify(over));
  assert.equal((await checkSafety(opts, false, db)).ok, false);
  const outside = mkdtempSync(join(tmpdir(), "ax-file-"));
  try {
    const other = join(outside, "outside.db");
    writeFileSync(other, "other");
    const alias = join(home, "alias.db");
    symlinkSync(other, alias);
    const hard = join(home, "linked.db");
    linkSync(db, hard);
    for (const file of [other, alias, hard, home, join(home, "missing"), "file:./test.db", "file://remote/store", "file:///%zz", `${pathToFileURL(db).href}?mode=ro`, "test.db"]) {
      const result = await checkSafety({ ...opts, env: { DB: file } }, true, existsSync(file) ? realpathSync(file) : file);
      assert.equal(result.ok, false, file);
    }
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("a CLI that breaks the claims fails them, each with what it saw", async () => {
  const calls = join(scratch, "bad-calls.jsonl");
  const state = join(scratch, "bad-state.txt");
  const report = await xray(base({ cli: fixture("bad-cli.mjs"), name: "bad", env: { FIXTURE_CALLS: calls, FIXTURE_STATE: state, TARGET: "http://127.0.0.1:9" }, state: ["count"] }));
  for (const id of ["cli.plain-pipe", "cli.check-verdict", "cli.exit-codes", "cli.read-json", "cli.unknown-command", "cli.unknown-flag", "cli.flag-suggest", "cli.ambiguous-verbs", "cli.wrong-ref-first", "cli.others-preview", "cli.one-line-error", "cli.error-teaches", "cli.no-stack-trace", "cli.help-width", "cli.reads-stay-reads"]) {
    assert.equal(holds(report, id), false, id);
  }
  assert.ok(report.results.find((r) => r.claim === "cli.unknown-flag")!.note.includes("ignored"));
  assert.equal(holds(report, "cli.help-parses"), true);
  assert.deepEqual(verdicts(report, "cli.inventory"), ["skip"]);
  assert.ok(report.effects.length > 0);
  // Without --dry-run in its help, the X-ray never calls send with a real room.
  const sends = readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]).filter((a) => a[0] === "send" && !a.includes("--help"));
  for (const a of sends) assert.ok(a.includes("axxraynoref"), a.join(" "));
  const md = renderMarkdown(report);
  assert.match(md, /## What fails, and the fix/);
  assert.match(md, /Does not conform yet: \d+ must claims not holding; no inventory given/);
});

test("a CLI is named by its own help JSON, not its file name, when --name is not given", async () => {
  const cli = fixture("tool-named-differently.mjs");
  const named = await xray(base({ cli, env: { TOOL_MODE: "named" } }));
  assert.match(JSON.stringify(named), /tracker (help|there)/);
  assert.ok(!JSON.stringify(named).includes("tool-named-differently"), "the file name must not name the tool");
  for (const mode of ["unnamed", "text", "broken"]) {
    const fallback = await xray(base({ cli, env: { TOOL_MODE: mode } }));
    assert.ok(JSON.stringify(fallback).includes("tool-named-differently "), `${mode}: the file name names the tool`);
  }
});

test("a doctor built with ax-checks: its verdict leads its text and matches its --json, and its piped output is plain", async () => {
  const doctor = (env: Record<string, string>) => xray(base({ cli: fixture("doctor-cli.mts"), name: "kit", env }));
  // No run writes anything, so they run side by side.
  const [healthy, broken, crashed, split, bad, notes] = await Promise.all([
    doctor({}),
    doctor({ DOCTOR_BROKEN: "1" }),
    doctor({ DOCTOR_CRASH: "1" }),
    doctor({ DOCTOR_TEXT_EXIT: "1" }),
    xray(base({ cli: fixture("bad-cli.mjs"), name: "bad" })),
    xray(base({ cli: fixture("notes.mts"), name: "notes" })),
  ]);
  for (const [report, env] of [[healthy, {}], [broken, { DOCTOR_BROKEN: "1" }]] as [Report, Record<string, string>][]) {
    for (const id of ["cli.check-verdict", "cli.plain-pipe", "cli.exit-codes", "cli.read-json"]) assert.equal(holds(report, id), true, `${id} ${JSON.stringify(env)}`);
    assert.match(report.results.find((r) => r.claim === "cli.check-verdict")!.note, env.DOCTOR_BROKEN ? /^first line: FAIL 1 of 3 checks failed/ : /^first line: ok 2 of 3 checks passed/);
  }
  assert.match(broken.results.find((r) => r.claim === "cli.read-json")!.note, /exit 3 \(findings\)$/, "a doctor's findings exit with the declared code and still conform");
  assert.equal(holds(crashed, "cli.read-json"), false, "a check that couldn't run exits 1, which a read may not");
  assert.match(split.results.find((r) => r.claim === "cli.check-verdict")!.note, /^exit 1 as text, 0 with --json, 0 in the report$/);
  assert.match(bad.results.find((r) => r.claim === "cli.check-verdict")!.note, /starts "DOCTOR", not the verdict/);
  assert.ok(bad.results.some((r) => r.claim === "cli.plain-pipe" && r.note.startsWith("escape codes in piped output")));
  assert.ok(bad.results.some((r) => r.claim === "cli.plain-pipe" && r.note === "a carriage return redraws piped output"));
  assert.ok(
    bad.results.some((r) => r.claim === "cli.plain-pipe" && r.surface === "NO_COLOR=1 FORCE_COLOR=1 bad --help" && r.verdict === "fail"),
    "colour forced over NO_COLOR fails, though plain --help passes",
  );
  assert.deepEqual(verdicts(notes, "cli.check-verdict"), ["skip"]);
});

test("an HTTP API: JSON, one error shape, an index, errors that teach, refusals that change nothing, its inventory", async () => {
  apiLog = [];
  const manifest = join(scratch, "routes.json");
  writeFileSync(manifest, JSON.stringify({ base: "/api", routes: [...apiRoutes, "GET /api/rooms?q="], skip: [], state: ["GET /api/log"], others: [{ route: "POST /api/act", why: "why", body: { room: "{ref}", action: "act" } }] }));
  const inventory = join(scratch, "http-inventory.json");
  writeFileSync(inventory, JSON.stringify({ http: [...apiRoutes, "GET /api/gone"] }));
  const report = await xray(base({ http: apiUrl, routes: manifest, inventory, name: "rooms" }));
  for (const id of ["http.index", "http.reads-stay-reads", "http.refusals-change-nothing"]) assert.equal(holds(report, id), true, id);
  assert.equal(holds(report, "http.unknown-route"), false, "not found says nothing");
  assert.equal(holds(report, "http.json"), false, "an HTML error page");
  assert.deepEqual(verdicts(report, "http.wrong-ref-first").sort(), ["fail", "pass"]);
  assert.deepEqual(report.results.filter((r) => r.claim === "http.inventory").map((r) => r.surface), ["GET /api/gone", "GET /api/rooms?q="]);
  const unsafe = await xray(base({ http: apiUrl, routes: manifest, mock: undefined }));
  assert.equal(unsafe.results.find((r) => r.claim === "http.wrong-ref-first" && r.surface.startsWith("POST"))?.verdict, "skip");
  const unstable = join(scratch, "routes-unstable.json");
  writeFileSync(unstable, JSON.stringify({ routes: ["GET /api/rooms"] }));
  const bare = await xray(base({ http: `${apiUrl}/`, routes: unstable }));
  assert.match(bare.results.find((r) => r.claim === "http.reads-stay-reads")!.note, /names no state routes/);
  const down = await xray(base({ http: "http://127.0.0.1:1", routes: unstable }));
  assert.equal(holds(down, "http.index"), false);
});

test("an MCP server: listed tools, annotations, a bad call refused naming the argument, an unknown tool, its inventory", async () => {
  const inventory = join(scratch, "mcp-inventory.json");
  writeFileSync(inventory, JSON.stringify({ mcp: ["look"] }));
  const report = await xray(base({ mcp: fixture("mcp-server.mjs"), inventory }));
  assert.equal(holds(report, "mcp.tools-list"), true);
  assert.equal(holds(report, "mcp.unknown-tool"), true);
  assert.deepEqual(report.results.filter((r) => r.claim === "mcp.bad-call-teaches").map((r) => [r.surface, r.verdict]), [["look", "pass"], ["poke", "fail"]]);
  assert.deepEqual(report.results.filter((r) => r.claim === "mcp.effect-annotated").map((r) => [r.surface, r.verdict]), [["look", "pass"], ["poke", "fail"]]);
  assert.deepEqual(report.results.filter((r) => r.claim === "mcp.inventory").map((r) => [r.surface, r.verdict]), [["poke", "fail"]]);
  const unsafe = await xray(base({ mcp: fixture("mcp-server.mjs"), mock: undefined }));
  assert.deepEqual(unsafe.results.filter((r) => r.claim === "mcp.bad-call-teaches").map((r) => r.verdict), ["pass", "skip"]);
  const kit = await xray(base({ mcp: fixture("notes-mcp.mts") }));
  assert.deepEqual(kit.claims.filter((c) => c.fail).map((c) => c.id), []);
  const dead = await xray(base({ mcp: "node -e process.exit(0)", timeoutMs: 300 }));
  assert.match(dead.results[0]!.note, /no answer to initialize/);
});

test("conformance requires a responding MCP server and does not count an unlisted inventory as covered", async () => {
  const inventory = join(scratch, "mcp-dead-inventory.json");
  writeFileSync(inventory, JSON.stringify({ mcp: ["look", "missing"] }));
  for (const server of ["node -e process.exit(0)", `node -e "setInterval(()=>{}, 1000)"`]) {
    const options = { mcp: server, inventory, timeoutMs: 100 };
    const report = await xray(base({ ...options, conformance: true }));
    assert.equal(report.conformant, false, server);
    assert.match(renderText(report), /server did not answer/i);
    assert.doesNotMatch(renderText(report), /Conforms: every applicable/);
    assert.deepEqual(report.inventory.unverified, [{ surface: "mcp", names: ["look", "missing"], reason: report.target.mcp!.error! }]);
    assert.ok(!report.inventory.checked.includes("mcp"), "a server that did not answer has no checked inventory surface");
    assert.equal(report.target.mcp?.revision, null);

    const strict = io();
    assert.equal(await main(["--mcp", server, "--inventory", inventory, "--timeout", "100", "--conformance", "--json"], strict.io), 1);
    const json = JSON.parse(strict.o.out) as Report;
    assert.equal(json.conformant, false);
    assert.match(JSON.stringify(json.target.mcp), /server did not answer/i);

    const ordinary = io();
    assert.equal(await main(["--mcp", server, "--inventory", inventory, "--timeout", "100"], ordinary.io), 0);
  }
  const toolsInventory = join(scratch, "tools-dead-inventory.json");
  writeFileSync(toolsInventory, JSON.stringify({ tools: ["read_note"] }));
  const deadTools = await xray(base({ tools: "node -e process.exit(0)", inventory: toolsInventory, conformance: true }));
  assert.equal(deadTools.conformant, false);
  assert.match(renderText(deadTools), /tools server did not answer/i);
  assert.deepEqual(deadTools.inventory.unverified.map((entry) => [entry.surface, entry.names]), [["tools", ["read_note"]]]);
  assert.ok(!deadTools.inventory.checked.includes("tools"));
  const toolsWithoutConformance = io();
  assert.equal(await main(["--tools", "node -e process.exit(0)", "--inventory", toolsInventory], toolsWithoutConformance.io), 0);

  const hangingMcpInventory = join(scratch, "mcp-hanging-inventory.json");
  writeFileSync(hangingMcpInventory, JSON.stringify({ mcp: ["look", "poke"] }));
  const hangingToolsInventory = join(scratch, "tools-hanging-inventory.json");
  writeFileSync(hangingToolsInventory, JSON.stringify({ tools: ["read_note", "send_note", "poke", "wave"] }));
  const hangingMcpWithoutConformance = io();
  const hangingToolsWithoutConformance = io();
  // These runs mostly wait out their own timeouts, so they wait side by side.
  const [hangingMcp, mcpExit, hangingTools, toolsExit] = await Promise.all([
    xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "hang-call" }, inventory: hangingMcpInventory, conformance: true, timeoutMs: 2000 })),
    main(["--mcp", fixture("mcp-server.mjs"), "--env", "MCP_MODE=hang-call", "--inventory", hangingMcpInventory, "--timeout", "2000"], hangingMcpWithoutConformance.io),
    xray(base({ tools: fixture("turn-tools.mjs"), env: { TOOLS_MODE: "hang-call" }, inventory: hangingToolsInventory, conformance: true, timeoutMs: 2000 })),
    main(["--tools", fixture("turn-tools.mjs"), "--env", "TOOLS_MODE=hang-call", "--inventory", hangingToolsInventory, "--timeout", "2000"], hangingToolsWithoutConformance.io),
  ]);
  assert.equal(hangingMcp.conformant, false);
  assert.match(hangingMcp.target.mcp?.error ?? "", /MCP server did not answer tools\/call/);
  assert.deepEqual(hangingMcp.inventory.checked, ["mcp"]);
  assert.deepEqual(hangingMcp.inventory.unverified, []);
  assert.equal(mcpExit, 0);
  assert.equal(hangingTools.conformant, false);
  assert.match(hangingTools.target.tools?.error ?? "", /In-turn tools server did not answer tools\/call/);
  assert.deepEqual(hangingTools.inventory.checked, ["tools"]);
  assert.deepEqual(hangingTools.inventory.unverified, []);
  assert.equal(toolsExit, 0);

  const healthyInventory = join(scratch, "mcp-healthy-inventory.json");
  writeFileSync(healthyInventory, JSON.stringify({ mcp: ["rooms", "read", "note", "post", "watch", "feedback"] }));
  const healthy = io();
  assert.equal(await main(["--mcp", fixture("notes-mcp.mts"), "--inventory", healthyInventory, "--conformance", "--json"], healthy.io), 0);
  assert.equal((JSON.parse(healthy.o.out) as Report).conformant, true);
});

test("one MCP call that never answers leaves the other tools judged on their own answers", async () => {
  const report = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "hang-look" }, timeoutMs: 2000 }));
  const note = (surface: string) => report.results.find((r) => /bad-call-teaches|unknown-tool/.test(r.claim) && r.surface === surface)!.note;
  assert.match(note("look"), /no answer to tools\/call in 2000 ms/);
  assert.match(note("poke"), /^ran: /);
  assert.doesNotMatch(note("ax_xray_no_such_tool"), /no answer/);
  assert.match(report.target.mcp?.error ?? "", /MCP server did not answer tools\/call/);
});

test("an MCP server that refuses and exits is reported in its own words, not as silent", async () => {
  const report = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "last-words" } }));
  assert.match(report.target.mcp?.error ?? "", /^MCP server rejected initialize: .*there is no answer to that version/);
});

test("MCP process termination and malformed or rejected replies are reported", async () => {
  const missing = await xray(base({ mcp: "ax-xray-no-such-server-anywhere", timeoutMs: 2000 }));
  assert.match(missing.target.mcp?.error ?? "", /server process could not start/);

  const killed = await xray(base({ mcp: `node -e "process.kill(process.pid, 'SIGTERM')"`, timeoutMs: 2000 }));
  assert.match(killed.target.mcp?.error ?? "", /server process exited before answering/);

  const emptyError = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "empty-error" } }));
  assert.match(emptyError.target.mcp?.error ?? "", /MCP server rejected initialize/);

  const listError = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "list-error" } }));
  assert.match(listError.results.find((result) => result.surface === "tools/list")?.note ?? "", /MCP server rejected tools\/list/);

  const listText = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "list-text" } }));
  assert.equal(listText.results.find((result) => result.surface === "tools/list")?.note, "registry unavailable");
});

test("a passing CLI cannot hide an MCP server that never answers", async () => {
  const inventory = join(scratch, "combined-inventory.json");
  writeFileSync(inventory, JSON.stringify({ cli: ["rooms", "read", "note", "post", "watch", "feedback"], mcp: ["look"] }));
  const args = (run: string) => {
    const state = join(scratch, `combined-notes-${run}.json`);
    writeFileSync(state, JSON.stringify({ def456: { title: "Launch", members: ["Kim Ito"], notes: [], messages: [] } }));
    return ["--cli", fixture("notes.mts"), "--name", "notes", "--home", home, "--mock", `${mockUrl}/ mock=true`, "--state", "state", "--env", `NOTES_STATE=${state}`, "--mcp", "node -e process.exit(0)", "--inventory", inventory, "--conformance"];
  };
  const text = io();
  const machine = io();
  // Each run has its own state file, so they run side by side.
  assert.deepEqual(await Promise.all([main(args("text"), text.io), main([...args("json"), "--json"], machine.io)]), [1, 1]);
  assert.match(text.o.out, /Does not conform yet:.*MCP server did not answer/);
  assert.doesNotMatch(text.o.out, /^Conforms:/m);

  const report = JSON.parse(machine.o.out) as Report;
  assert.equal(report.conformant, false);
  assert.ok(report.summary.mustHolding > 0, "the CLI's passing must claims were checked");
  assert.match(renderText(report), /MCP server did not answer/);
});

test("an MCP tool whose description promises a stream fails: this transport answers once per call, never a stream", async () => {
  const report = await xray(base({ mcp: fixture("mcp-server.mjs") }));
  assert.deepEqual(report.results.filter((r) => r.claim === "mcp.no-stream-promise").map((r) => r.verdict), ["pass", "pass"]);
  const streaming = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "stream" } }));
  const tail = streaming.results.find((r) => r.claim === "mcp.no-stream-promise" && r.surface === "tail")!;
  assert.equal(tail.verdict, "fail");
  assert.match(tail.note, /answers one reply, never a stream/);
});

test("an MCP tool that only names a stream as a thing, such as a channel's streaming capability, is no stream promise", async () => {
  const streaming = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "stream" } }));
  assert.deepEqual(
    streaming.results.filter((r) => r.claim === "mcp.no-stream-promise").map((r) => [r.surface, r.verdict]),
    [["tail", "fail"], ["feed", "fail"], ["watch", "fail"], ["caps", "pass"], ["pick", "pass"], ["count", "pass"]],
  );
});

test("the reports: Markdown and HTML list every claim and surface", async () => {
  const report = await xray(base({ mcp: fixture("mcp-server.mjs") }));
  const md = renderMarkdown(report);
  const html = renderHtml(report);
  for (const c of report.claims) {
    assert.ok(md.includes(c.id), c.id);
    assert.ok(html.includes(c.id), c.id);
  }
  assert.match(html, /<table>/);
  assert.match(html, /sha256 [0-9a-f]{64}/);
  const many = summarize(Array.from({ length: 8 }, (_, i) => ({ claim: "cli.help-width", surface: `s${i}`, verdict: "fail" as const, note: "wide" })), { target: { commit: null }, safety: { ok: true, checks: [] }, inventory: { given: true, surfaces: ["cli"] }, effects: [{ surface: "x", note: "y" }] }, "2026-10-30T00:00:00.000Z");
  assert.match(renderText(many), /… 2 more/);
  assert.match(renderText(many), /Effects the X-ray caused: x: y\./);
  assert.equal(many.summary.score, 0);
  assert.equal(summarize([], { target: { commit: null }, safety: { ok: true, checks: [] }, inventory: { given: true, surfaces: [] }, effects: [] }).summary.score, null);
  const one = summarize([{ claim: "cli.help-parses", surface: "help", verdict: "fail", note: "x" }, { claim: "cli.wait-on-refs", surface: "watch", verdict: "skip", note: "y" }], { target: { commit: null }, safety: { ok: false, checks: [] }, inventory: { given: false, surfaces: [] }, effects: [] });
  assert.match(renderText(one), /Does not conform yet: 1 must claim not holding; no inventory given; 1 must claim skipped\./);
  assert.doesNotMatch(renderText(one), /the AX gate/, "the bar is pointed at only once the door conforms");
  const two = summarize([{ claim: "cli.help-parses", surface: "help", verdict: "skip", note: "x" }, { claim: "cli.wait-on-refs", surface: "watch", verdict: "skip", note: "y" }], { target: { commit: null }, safety: { ok: true, checks: [] }, inventory: { given: true, surfaces: ["cli"] }, effects: [] });
  assert.match(renderText(two), /Does not conform yet: 2 must claims skipped\./);
  const elsewhere = summarize([{ claim: "http.json", surface: "GET /x", verdict: "pass", note: "" }], { target: { commit: null }, safety: { ok: true, checks: [] }, inventory: { given: true, surfaces: ["cli"] }, effects: [] });
  assert.match(renderText(elsewhere), /Does not conform yet: no must claims were checked; the inventory names no http surfaces\./);
  const spawnFails = await xray(base({ cli: "ax-xray-no-such-program-anywhere", timeoutMs: 5000 }));
  assert.equal(spawnFails.claims.find((c) => c.id === "cli.help-parses")!.holds, false);
});

test("coverage says how many checks ran, derived once from the checks, and the score stays the share of those that passed", () => {
  const parts = { target: { commit: null }, safety: { ok: false, checks: [] }, inventory: { given: true, surfaces: ["cli", "mcp"] as ("cli" | "mcp")[] }, effects: [] };
  const rows = (verdict: "pass" | "fail" | "skip", claim: string, n: number) => Array.from({ length: n }, (_, i) => ({ claim, surface: `${claim}-${verdict}${i}`, verdict, note: "" }));
  const everyRender = (r: Report) => [renderText(r), renderMarkdown(r), renderHtml(r)];
  // Spoonjoy's run: 142 passes in all, 5 of them on mcp.bad-call-teaches, which also skipped 24.
  const mixed = summarize([...rows("pass", "cli.help-parses", 137), ...rows("pass", "mcp.bad-call-teaches", 5), ...rows("skip", "mcp.bad-call-teaches", 24)], parts);
  assert.equal(mixed.summary.score, 100);
  assert.deepEqual(mixed.summary.coverage, { ran: 142, skipped: 24, total: 166, percent: 85.5 });
  assert.equal(mixed.conformant, true, "a skipped advisory claim leaves conformance alone");
  for (const out of everyRender(mixed)) assert.ok(out.includes("Partial coverage. Checks: 142 of 166 ran (85.5%); 142 passed, 0 failed, 24 skipped."));
  assert.match(renderText(mixed), /mcp\.bad-call-teaches \[should\] .*\(5 of 5, 24 skipped\)/);
  assert.match(renderHtml(mixed), /mcp\.bad-call-teaches<\/code> \[should\] [^<]*\(5 of 5, 24 skipped\)/);
  const failing = summarize([...rows("pass", "cli.help-parses", 3), ...rows("fail", "cli.help-parses", 1), ...rows("skip", "mcp.bad-call-teaches", 2)], parts);
  assert.deepEqual(failing.summary.coverage, { ran: 4, skipped: 2, total: 6, percent: 66.7 });
  assert.equal(failing.summary.score, 75);
  for (const out of everyRender(failing)) assert.ok(out.includes("Partial coverage. Checks: 4 of 6 ran (66.7%); 3 passed, 1 failed, 2 skipped."));
  const mustSkip = summarize([...rows("pass", "cli.help-parses", 1), ...rows("skip", "cli.wait-on-refs", 1)], parts);
  assert.equal(mustSkip.conformant, false, "a skipped must claim still stops conformance");
  const almost = summarize([...rows("pass", "cli.help-parses", 1999), ...rows("skip", "mcp.bad-call-teaches", 1)], parts);
  assert.equal(almost.summary.coverage?.percent, 100, "rounds to 100");
  assert.match(renderText(almost), /Partial coverage\./, "the label follows the counts, not the rounded percent");
  const allSkipped = summarize(rows("skip", "mcp.bad-call-teaches", 24), parts);
  assert.equal(allSkipped.summary.score, null);
  assert.deepEqual(allSkipped.summary.coverage, { ran: 0, skipped: 24, total: 24, percent: 0 });
  for (const out of everyRender(allSkipped)) {
    assert.ok(out.includes("Partial coverage. Checks: 0 of 24 ran (0%); 0 passed, 0 failed, 24 skipped. No score."));
    assert.doesNotMatch(out, /\(0 of 0[,)]/, "a claim that never ran does not read as 0 of 0");
  }
  assert.match(renderText(allSkipped), /mcp\.bad-call-teaches \[should\] .*\(none ran, 24 skipped\)/);
  const none = summarize([], parts);
  assert.deepEqual(none.summary.coverage, { ran: 0, skipped: 0, total: 0, percent: null });
  assert.equal(none.conformant, false, "a run with no must claims checked is not conformant");
  assert.match(renderText(none), /no must claims were checked/);
  for (const out of everyRender(none)) assert.ok(out.includes("Checks: none ran, so coverage is unknown."));
  const full = summarize(rows("pass", "cli.help-parses", 3), parts);
  for (const out of everyRender(full)) {
    assert.ok(out.includes("Checks: 3 of 3 ran (100%); 3 passed, 0 failed, 0 skipped."));
    assert.doesNotMatch(out, /Partial/);
  }
});

test("a report written before coverage existed still renders, with coverage worked out from its checks", () => {
  const parts = { target: { commit: null }, safety: { ok: false, checks: [] }, inventory: { given: true, surfaces: ["cli"] as "cli"[] }, effects: [] };
  const rows = (verdict: "pass" | "skip", n: number) => Array.from({ length: n }, (_, i) => ({ claim: "cli.help-parses", surface: `${verdict}${i}`, verdict, note: "" }));
  const current = summarize([...rows("pass", 4), ...rows("skip", 1)], parts);
  const oldSummary = { ...current.summary };
  delete oldSummary.coverage;
  const old: Report = { ...current, checker: { version: "1.8.0" }, summary: oldSummary };
  assert.equal("coverage" in old.summary, false);
  for (const render of [renderText, renderMarkdown, renderHtml]) {
    assert.ok(render(old).includes("Partial coverage. Checks: 4 of 5 ran (80%); 4 passed, 0 failed, 1 skipped."));
    assert.equal(render(old).replace("ax-xray 1.8.0", `ax-xray ${XRAY_VERSION}`), render(current), "the same words as the report that carries coverage, but for the checker's version");
  }
  assert.equal(JSON.stringify(old.summary.checks), JSON.stringify(current.summary.checks), "the old fields are the same fields");
});

test("a tool that never answers is ended at the timeout, and its help does not parse", async () => {
  const hung = await xray(base({ cli: "node -e setInterval(()=>{},1000)", timeoutMs: 300 }));
  assert.equal(hung.claims.find((c) => c.id === "cli.help-parses")!.holds, false);
});

test("the command: claims, help, usage errors with the fix, exit codes, written reports", async () => {
  const a = io();
  assert.equal(await main(["claims"], a.io), 0);
  assert.match(a.o.out, /^cli\.help-parses \[must\]/);
  const b = io();
  assert.equal(await main(["claims", "--json"], b.io), 0);
  assert.equal(JSON.parse(b.o.out).hash, claimSetHash());
  const c = io();
  assert.equal(await main(["--help"], c.io), 0);
  assert.match(c.o.out, new RegExp(`^ax-xray ${XRAY_VERSION.replaceAll(".", "\\.")}: checks an agent-facing interface`));
  for (const [argv, message] of [
    [["--jsn"], /there is no --jsn; its flags are --cli, .*\. Fix: ax-xray --json\.\n$/],
    [["oops"], /"oops" is one word too many/],
    [["--cli"], /--cli needs a value/],
    [["--env", "X"], /--env: takes K=V, not "X"\. Fix: ax-xray --env NAME=value\.\n$/],
    [["--width", "0", "--cli", "x"], /--width: takes a positive number, not "0"/],
    [["--http", "http://x"], /--http: needs --routes/],
    [[], /check: nothing to check\. Fix: give --cli, --http, --mcp or --tools/],
    [["--cli", "x", "--conformance"], /--conformance: needs --inventory/],
  ] as [string[], RegExp][]) {
    const d = io();
    assert.equal(await main(argv, d.io), 2, argv.join(" "));
    assert.equal(d.o.out, "", argv.join(" "));
    assert.equal(d.o.err.split("\n").length, 2, argv.join(" "));
    assert.match(d.o.err, message);
  }
  const o = parseArgs(["--cli", "x", "--sample", "a=b", "--state", "log", "--volatile", "at,id", "--timeout", "500", "--width", "80", "--md", "m", "--html", "h", "--json"]);
  assert.deepEqual([o.samples, o.state, o.volatile, o.timeoutMs, o.width, o.md, o.html, o.json], [{ a: "b" }, ["log"], ["at", "id"], 500, 80, "m", "h", true]);
  const guard = io();
  assert.equal(await main(["--cli", fixture("notes.mts"), "--guard", "node -e process.exit(3)"], guard.io), 2);
  assert.match(guard.o.err, /refusing: the guard failed: exit 3/);
  const guardSays = io();
  assert.equal(await main(["--cli", fixture("notes.mts"), "--guard", `node -e "console.error('not the mock'); process.exit(2)"`], guardSays.io), 2);
  assert.match(guardSays.o.err, /the guard failed: not the mock/);
  const md = join(scratch, "r.md");
  const html = join(scratch, "r.html");
  const bad = io();
  assert.equal(await main(["--mcp", fixture("mcp-server.mjs"), "--home", home, "--mock", `${mockUrl}/ mock=true`, "--md", md, "--html", html, "--json"], bad.io), 1);
  assert.equal(JSON.parse(bad.o.out).tool, "ax-xray");
  assert.ok(existsSync(md) && existsSync(html));
  const inventory = join(scratch, "inv-notes.json");
  writeFileSync(inventory, JSON.stringify({ cli: ["rooms", "note", "post"] }));
  const strict = io();
  assert.equal(await main(["--cli", fixture("notes.mts"), "--name", "notes", "--home", home, "--mock", `${mockUrl}/ mock=true`, "--inventory", inventory, "--conformance"], strict.io), 1);
  const good = io();
  appendFileSync(join(scratch, "noop"), "");
  assert.equal(await main(["--cli", fixture("notes.mts"), "--name", "notes", "--home", home, "--mock", `${mockUrl}/ mock=true`, "--guard", "node -e 0"], good.io), 0);
  const missing = io();
  assert.equal(await main(["--cli", "x", "--inventory", join(scratch, "nope.json")], missing.io), 1);
  assert.match(missing.o.err, /ENOENT/);
});

test("the kit answers help, an unknown flag is one line with its fix, and repeat flags keep every value", async () => {
  const h = io();
  assert.equal(await main(["help"], h.io), 0);
  assert.match(h.o.out, new RegExp(`^ax-xray ${XRAY_VERSION.replaceAll(".", "\\.")}: checks an agent-facing interface`));
  assert.match(h.o.out, /--env K=V\.\.\./);
  const u = io();
  assert.equal(await main(["--cli", "x", "--jsn", "--json"], u.io), 2);
  assert.match(u.o.err, /^ax-xray: check: there is no --jsn; its flags are --cli, .*\. Fix: ax-xray .*\n$/);
  assert.equal(JSON.parse(u.o.out).error.code, "unknown-flag");
  const o = parseArgs(["--cli", "x", "--env", "A=1", "--env", "B=2", "--env", "A=3", "--state", "log", "--state", "list", "--sample", "k=v", "--volatile", "at,id"]);
  assert.deepEqual([o.env, o.state, o.samples, o.volatile], [{ A: "3", B: "2" }, ["log", "list"], { k: "v" }, ["at", "id"]]);
  assert.deepEqual([parseArgs(["help"]).command, parseArgs(["claims", "--json"]).command, parseArgs(["claims", "--json"]).json], ["help", "claims", true]);
});

test("the guide's tool conforms", async () => {
  const inventory = join(scratch, "inv-tasks.json");
  writeFileSync(inventory, JSON.stringify({ cli: ["list", "assign", "feedback"] }));
  const report = await xray(base({ cli: fixture("tasks.mts"), inventory, conformance: true, samples: { task: "t1", person: "Ana" }, state: ["list --json"] }));
  assert.deepEqual(report.claims.filter((c) => c.fail).map((c) => `${c.id}: ${c.failing.map((f) => f.note).join("; ")}`), []);
  assert.equal(report.conformant, true);
});

const legacy = (over: Partial<XrayOptions> = {}) => base({ cli: fixture("legacy-cli.mjs"), name: "legacy", state: ["state"], volatile: ["at"], timeoutMs: 5000, ...over });
const verdictOf = (report: Report, claim: string, surface: string) => report.results.find((r) => r.claim === claim && r.surface === surface)?.verdict;

test("the X-ray reports a read that moves a list item as an unplanned write", async () => {
  const report = await xray(legacy({ env: { LEGACY_MODE: "move,nostreams", LEGACY_STATE: join(scratch, "legacy-move.json") } }));
  const read = report.results.find((r) => r.claim === "cli.reads-stay-reads")!;
  const whole = report.results.find((r) => r.claim === "cli.refusals-change-nothing" && r.surface === "the whole run")!;
  assert.equal(read.verdict, "fail");
  assert.match(read.note, /done: "a"/);
  assert.equal(whole.verdict, "fail");
  assert.match(whole.note, /an unplanned write: .*done: "a"/);
});

test("a CLI built before the kit: usage lists, a stream, refs it harvests, text on stdin, previews, and its faults", async () => {
  const state = join(scratch, "legacy.json");
  const inventory = join(scratch, "inv-legacy.json");
  writeFileSync(inventory, JSON.stringify({ cli: ["conversations", "conversations", "gone"] }));
  const report = await xray(legacy({ env: { LEGACY_STATE: state }, events: "events lines", inventory, samples: { "react:<conversation>#<message id>": "c1#m1" } }));
  const v = (claim: string, surface: string) => verdictOf(report, claim, surface);
  assert.deepEqual([v("cli.read-json", "tail"), v("cli.read-json", "quiet"), v("cli.read-json", "noise"), v("cli.read-json", "meeting"), v("cli.read-json", "broken"), v("cli.read-json", "draft show"), v("cli.read-json", "history")], ["pass", "skip", "fail", "skip", "fail", "pass", "pass"]);
  assert.deepEqual([v("cli.missing-arg", "pair"), v("cli.missing-arg", "set"), v("cli.missing-arg", "find")], ["fail", "pass", "pass"]);
  assert.deepEqual([v("cli.unknown-flag", "look"), v("cli.unknown-flag", "draft show"), v("cli.flag-suggest", "conversations --limt")], ["fail", "fail", "pass"]);
  assert.deepEqual([v("cli.text-as-argument", "note"), v("cli.text-as-argument", "send")], ["fail", "pass"]);
  assert.deepEqual([v("cli.wait-on-refs", "watch <conversation>"), v("cli.wait-typed", "watch <conversation> --json")], ["pass", "fail"]);
  assert.deepEqual([v("cli.read-names-wait", "look"), v("cli.read-names-wait", "draft show"), v("cli.wait-several-refs", "watch")], ["fail", "fail", "skip"]);
  assert.equal(report.results.find((r) => r.claim === "cli.wait-several-refs")!.note, "the reads list one conversation");
  assert.match(report.results.find((r) => r.claim === "cli.read-names-wait" && r.surface === "look")!.note, /^`legacy look c1 --json` names no next step, not watch c1 --cursor <cursor>$/);
  assert.deepEqual([v("cli.outcome", "send"), v("cli.outcome", "react"), v("cli.outcome", "rename"), v("cli.outcome", "pin"), v("cli.others-preview", "invite")], ["pass", "fail", "fail", "fail", "skip"]);
  assert.deepEqual([v("cli.refusals-change-nothing", "react"), v("cli.refusals-change-nothing", "the whole run"), v("cli.others-preview", "rename"), v("cli.wrong-ref-first", "pin")], ["fail", "fail", "fail", "fail"]);
  assert.deepEqual([v("cli.ambiguous-verbs", "edit"), v("cli.ambiguous-verbs", "delete"), v("cli.help-effects", "noeffect"), v("cli.command-help", "broken"), v("cli.help-width", "wide --help")], ["pass", "fail", "fail", "fail", "fail"]);
  assert.deepEqual([v("cli.unknown-command", "ax-xray-no-such-command"), v("cli.work-events", "events lines")], ["fail", "fail"]);
  assert.deepEqual(report.results.filter((r) => r.claim === "cli.inventory").map((r) => [r.surface, r.verdict]).slice(0, 2), [["gone", "fail"], ["draft show", "fail"]]);
  assert.ok(report.results.some((r) => r.claim === "cli.inventory" && r.note === "listed twice"));
  assert.ok(report.effects.some((e) => e.surface === "rename --dry-run"));
  assert.match(renderText(report), /^ax-xray: CLI `legacy`/);
  assert.match(renderMarkdown(report), /Does not conform yet: \d+ must claims not holding/);
});

test("help JSON only from --help --json, a state that moves on its own, a read that writes, and event lists", async () => {
  const second = await xray(legacy({ name: undefined, env: { LEGACY_MODE: "second,nostreams", LEGACY_STATE: join(scratch, "legacy-2.json") }, events: "events array" }));
  assert.equal(verdictOf(second, "cli.help-parses", "help"), "pass");
  assert.equal(second.target.cli?.name, "legacy-cli");
  assert.equal(verdictOf(second, "cli.work-events", "events array"), "pass");
  const unstable = await xray(legacy({ env: { LEGACY_MODE: "unstable,nostreams,nextwait" }, events: "events object" }));
  const named = (surface: string) => unstable.results.find((r) => r.claim === "cli.read-names-wait" && r.surface === surface);
  assert.deepEqual([named("look")?.verdict, named("draft show")?.verdict], ["fail", "fail"]);
  assert.match(named("look")!.note, /the wait it names is not a wait\/1 that validates$/);
  assert.match(named("draft show")!.note, /names legacy watch c1 --cursor 6, not watch c1 --cursor 7$/);
  assert.match(named("history")!.note, /names legacy watch c1 --cursor, not watch c1 --cursor 7$/);
  assert.equal(verdictOf(unstable, "cli.wait-several-refs", "watch <conversation> <conversation>"), "fail");
  assert.match(unstable.results.find((r) => r.claim === "cli.wait-several-refs")!.note, /watch takes one conversation.*; not a wait\/1 that validates and resumes on both c1 and c2$/);
  assert.match(unstable.results.find((r) => r.claim === "cli.reads-stay-reads")!.note, /answer differently with nothing run between them/);
  assert.equal(verdictOf(unstable, "cli.work-events", "events object"), "pass");
  const writes = await xray(legacy({ env: { LEGACY_MODE: "writes,nostreams", LEGACY_STATE: join(scratch, "legacy-3.json") }, events: "events bad" }));
  assert.equal(writes.results.find((r) => r.claim === "cli.reads-stay-reads")!.verdict, "fail");
  assert.equal(verdictOf(writes, "cli.work-events", "events bad"), "fail");
  const number = await xray(legacy({ events: "events number", state: ["nothing"], env: { LEGACY_MODE: "nousage,badwait,nostreams" } }));
  assert.equal(verdictOf(number, "cli.work-events", "events number"), "fail");
  assert.deepEqual([verdictOf(number, "cli.wait-on-refs", "watch <conversation>"), verdictOf(number, "cli.wait-typed", "watch <conversation> --json")], ["fail", "fail"]);
  assert.match(number.results.find((r) => r.claim === "cli.wait-typed")!.note, /not a wait\/1/);
});

test("a CLI with no help JSON: commands and exit codes from the overview, a long overview, no usage code", async () => {
  const plain = await xray(base({ cli: fixture("plain-cli.mjs") }));
  assert.deepEqual([verdictOf(plain, "cli.help-parses", "help"), verdictOf(plain, "cli.help-effects", "help"), verdictOf(plain, "cli.wait-on-refs", "watch"), verdictOf(plain, "cli.read-names-wait", "watch")], ["fail", "fail", "skip", "skip"]);
  assert.match(plain.results.find((r) => r.claim === "cli.unknown-command")!.note, /usage exit code is 2/);
  const long = await xray(base({ cli: fixture("plain-cli.mjs"), env: { PLAIN_MODE: "long" } }));
  assert.equal(verdictOf(long, "cli.overview-short", "--help"), "fail");
  const nousage = await xray(base({ cli: fixture("plain-cli.mjs"), env: { PLAIN_MODE: "nousage" } }));
  assert.doesNotMatch(nousage.results.find((r) => r.claim === "cli.unknown-command")!.note, /usage exit code/);
});

test("an HTTP API whose reads write, whose write takes a made-up target, and whose answers are not JSON", async () => {
  apiLog = [];
  const manifest = join(scratch, "routes2.json");
  writeFileSync(manifest, JSON.stringify({ base: "/api2", routes: ["GET /api2/rooms", "GET /api2/plain", "GET /api2/text", "GET /api2/x/{id}"], state: ["/api2/log", "GET /api2/text"], others: [{ route: "POST /api2/act" }] }));
  const report = await xray(base({ http: apiUrl, routes: manifest }));
  assert.deepEqual(["http.unknown-route", "http.reads-stay-reads", "http.refusals-change-nothing"].map((id) => report.results.find((r) => r.claim === id)?.verdict), ["pass", "fail", "fail"]);
  assert.deepEqual(report.results.filter((r) => r.claim === "http.json").map((r) => r.verdict), ["pass", "fail", "fail", "pass"]);
  assert.deepEqual(report.results.filter((r) => r.claim === "http.wrong-ref-first").map((r) => [r.surface, r.verdict]), [["GET /api2/x/{id}", "pass"], ["POST /api2/act", "fail"]]);
  const ticking = join(scratch, "routes4.json");
  writeFileSync(ticking, JSON.stringify({ base: "/api2", routes: [], state: ["GET /api2/tick"], others: [{ route: "POST /api2/act", why: "reason", body: { to: "{ref}" } }] }));
  const tick = await xray(base({ http: apiUrl, routes: ticking }));
  assert.match(tick.results.find((r) => r.claim === "http.reads-stay-reads")!.note, /answer differently/);
  assert.equal(tick.results.some((r) => r.claim === "http.refusals-change-nothing"), false);
  assert.match(report.results.find((r) => r.claim === "http.json" && r.verdict === "fail")!.note, /→ 204$/);
  const bare = join(scratch, "routes3.json");
  writeFileSync(bare, JSON.stringify({}));
  const none = await xray(base({ http: apiUrl, routes: bare }));
  assert.match(none.results.find((r) => r.claim === "http.index")!.note, /names 0 of 0 routes/);
  assert.match(renderMarkdown(none), /^# AX X-ray: http:\/\/127\.0\.0\.1/);
});

test("the MCP probe uses 2026-07-28 against a server that speaks only that, falls back to initialize against one that speaks only 2025-06-18, and names the revision it used", async () => {
  const modern = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "modern" } }));
  assert.equal(modern.target.mcp?.revision, "2026-07-28");
  assert.equal(modern.target.mcp?.tools, 2);
  assert.equal(holds(modern, "mcp.tools-list"), true);
  assert.equal(holds(modern, "mcp.unknown-tool"), true);
  assert.match(renderMarkdown(modern), /MCP 2026-07-28 \(2 tools\)/);
  const legacy = await xray(base({ mcp: fixture("mcp-server.mjs") }));
  assert.equal(legacy.target.mcp?.revision, "2025-06-18");
  assert.equal(legacy.target.mcp?.tools, 2);
  const kit = await xray(base({ mcp: fixture("notes-mcp.mts") }));
  assert.equal(kit.target.mcp?.revision, "2026-07-28");
});

test("MCP servers that refuse to start, list no tools, or have tools without a description or schema", async () => {
  const noinit = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "noinit" } }));
  assert.match(noinit.results[0]!.note, /"message":"not today","data":\{"why":"a fixture"\}/);
  const notools = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "notools" } }));
  assert.equal(notools.results[0]!.note, "no tools array");
  const loose = await xray(base({ mcp: fixture("mcp-server.mjs"), env: { MCP_MODE: "loose" } }));
  assert.deepEqual(loose.results.filter((r) => r.claim === "mcp.tools-list").map((r) => r.note), ["missing description", "No arguments.", "missing inputSchema"]);
  assert.equal(loose.results.find((r) => r.claim === "mcp.unknown-tool")!.note, "ran: (no text)");
  assert.equal(loose.results.find((r) => r.claim === "mcp.bad-call-teaches")!.note, "ran: (no text)");
  assert.match(renderHtml(loose), /AX X-ray: MCP server/);
});

test("in-turn tools: function definitions, a declared effect, a when line, a confirm question, bad calls refused with a typed outcome, an unknown tool, the inventory", async () => {
  const inventory = join(scratch, "tools-inventory.json");
  writeFileSync(inventory, JSON.stringify({ tools: ["read_note", "send_note", "poke", "gone"] }));
  const report = await xray(base({ tools: fixture("turn-tools.mjs"), inventory }));
  const by = (claim: string) => report.results.filter((r) => r.claim === claim).map((r) => [r.surface, r.verdict]);
  assert.equal(report.target.tools?.tools, 4);
  assert.deepEqual(by("tools.listed"), [["read_note", "pass"], ["send_note", "pass"], ["poke", "pass"], ["wave", "pass"]]);
  assert.deepEqual(by("tools.effect-declared"), [["read_note", "pass"], ["send_note", "pass"], ["poke", "fail"], ["wave", "pass"]]);
  assert.deepEqual(by("tools.when-line"), [["read_note", "pass"], ["send_note", "pass"], ["poke", "pass"], ["wave", "pass"]]);
  assert.deepEqual(by("tools.consequential-confirms"), [["send_note", "pass"], ["wave", "fail"]]);
  assert.deepEqual(by("tools.approval-source"), [["send_note", "pass"], ["poke", "fail"], ["wave", "fail"]]);
  assert.deepEqual(by("tools.bad-call-teaches"), [["read_note", "pass"], ["send_note", "pass"], ["poke", "fail"], ["wave", "fail"]]);
  assert.deepEqual(by("tools.typed-outcome"), [["read_note", "pass"], ["send_note", "pass"], ["poke", "pass"], ["wave", "fail"], ["ax_xray_no_such_tool", "pass"]]);
  assert.deepEqual(by("tools.unknown-tool"), [["ax_xray_no_such_tool", "pass"]]);
  assert.deepEqual(by("tools.inventory"), [["gone", "fail"], ["wave", "fail"]]);
  assert.match(report.results.find((r) => r.claim === "tools.effect-declared" && r.surface === "poke")!.note, /no ax\.effect/);
  assert.match(report.results.find((r) => r.claim === "tools.typed-outcome" && r.surface === "wave")!.note, /not an outcome/);
  assert.equal(holds(report, "tools.effect-declared"), false);
  assert.deepEqual(report.inventory.surfaces, ["tools"]);
  assert.match(renderMarkdown(report), /in-turn tools \(4 tools\)/);
  assert.match(renderHtml(report), /AX X-ray: in-turn tools/);
  // Without proof of a mock, only the reads are called with a bad call.
  const unsafe = await xray(base({ tools: fixture("turn-tools.mjs"), mock: undefined }));
  assert.deepEqual(unsafe.results.filter((r) => r.claim === "tools.bad-call-teaches").map((r) => r.verdict), ["pass", "skip", "skip", "skip"]);
  assert.deepEqual(unsafe.results.filter((r) => r.claim === "tools.typed-outcome").map((r) => r.surface), ["read_note", "ax_xray_no_such_tool"]);
});

test("in-turn tools servers that list no tools, answer an error, or serve loose definitions and codes no card lists", async () => {
  const notools = await xray(base({ tools: fixture("turn-tools.mjs"), env: { TOOLS_MODE: "notools" } }));
  assert.deepEqual(notools.results.map((r) => [r.claim, r.verdict, r.note]), [["tools.listed", "fail", "no tools array"]]);
  assert.equal(notools.target.tools?.tools, 0);
  const error = await xray(base({ tools: fixture("turn-tools.mjs"), env: { TOOLS_MODE: "error" } }));
  assert.match(error.results[0]!.note, /the tool registry did not load/);
  const loose = await xray(base({ tools: fixture("turn-tools.mjs"), env: { TOOLS_MODE: "loose" } }));
  const notes = (claim: string) => loose.results.filter((r) => r.claim === claim).map((r) => [r.surface, r.note]);
  assert.deepEqual(notes("tools.listed"), [["bare", "missing description"], ["flat", "not a function definition: { type: \"function\", function: { name, description, parameters } }"], ["nameless", "missing parameters"], ["free", "No arguments."], ["coy", "Refuses saying nothing."], ["boom", "Answers a JSON-RPC error."]]);
  assert.deepEqual(notes("tools.effect-declared").map(([, n]) => n), ["read", "no ax.effect (read, write, consequential or person-only): \"maybe\"", "no ax.effect (read, write, consequential or person-only)", "no ax.effect (read, write, consequential or person-only)", "read", "read"]);
  assert.deepEqual(notes("tools.when-line").map(([, n]) => n), ["no ax.when", "Never.", "no ax.when", "no ax.when", "Never.", "Never."]);
  assert.deepEqual(notes("tools.typed-outcome"), [["bare", "refused with code not_on_the_card, which no error card lists (listed: none)"], ["coy", "refused with no code"], ["boom", 'not an outcome { state, text, code? }: {"code":-32602,"message":"boom needs z"}'], ["ax_xray_no_such_tool", "not an outcome { state, text, code? }: null"]]);
  assert.deepEqual(notes("tools.bad-call-teaches"), [["bare", "refused: bare needs x"], ["coy", "refused: (no text)"], ["boom", 'refused: {"code":-32602,"message":"boom needs z"}']]);
  assert.equal(loose.results.find((r) => r.claim === "tools.unknown-tool")!.note, "ran: null");
  const dead = await xray(base({ tools: "node -e process.exit(0)", timeoutMs: 300 }));
  assert.match(dead.results[0]!.note, /In-turn tools server did not answer tools\/list/);
});

test("a mock check that answers text, a key path through a value that is not an object, and the command's last flags", async () => {
  const names = async (over: Partial<XrayOptions>) => (await checkSafety(base(over), false)).checks.filter((c) => !c.ok).map((c) => c.note);
  assert.match((await names({ mock: `${mockUrl}/text mock=true` }))[0]!, /answers mock=undefined; expected true/);
  assert.match((await names({ mock: `${mockUrl}/ mock.deep=true` }))[0]!, /answers mock\.deep=undefined/);
  const o = parseArgs(["--cli", "x", "--env", "A=b", "--timeout", "500"]);
  assert.deepEqual([o.env, o.timeoutMs], [{ A: "b" }, 500]);
  const t = io();
  assert.equal(await main(["--cli", "x", "--timeout", "-1"], t.io), 2);
  assert.match(t.o.err, /^ax-xray: --timeout: takes a positive number, not "-1"\. Fix: ax-xray --timeout 20000\.\n$/);
  const inventory = join(scratch, "inv-notes-full.json");
  writeFileSync(inventory, JSON.stringify({ cli: ["rooms", "read", "note", "post", "watch", "feedback"] }));
  const good = io();
  assert.equal(await main(["--cli", fixture("notes.mts"), "--name", "notes", "--home", home, "--mock", `${mockUrl}/ mock=true`, "--inventory", inventory, "--conformance", "--state", "state", "--env", `NOTES_STATE=${join(scratch, "notes-main.json")}`], good.io), 0);
  assert.match(good.o.out, /Conforms: every applicable must claim holds.*\nConforming is the floor, not the bar: .*design-craft\/#the-ax-gate\)\.\n/);
});

test("refsOf collects each list item's ref once; audienceWho reads an outcome's audience", () => {
  assert.deepEqual(refsOf({ rooms: [{ ref: "r1", messages: [{ ref: "r1#1" }, { ref: "" }, "x"] }, { ref: "r1" }], meta: { ref: "not-a-list" } }), ["r1", "r1#1"]);
  assert.deepEqual(refsOf("text"), []);
  assert.equal(audienceWho({ audience: { who: "Jo Park" } }), "Jo Park");
  assert.equal(audienceWho({ audience: { only: false } }), "");
  assert.equal(audienceWho({}), "");
  assert.equal(audienceWho(null), "");
});

test("a command listed by its whole name in the overview counts as listed, as the kit lists a multi-word command with no group summary", async () => {
  const report = await xray(base({ cli: fixture("peer-cli.mts"), name: "pal", timeoutMs: 10_000 }));
  const named = report.results.filter((r) => r.claim === "cli.named-is-listed");
  assert.ok(named.length > 0, "the X-ray checked cli.named-is-listed");
  assert.deepEqual(named.filter((r) => r.verdict === "fail").map((r) => `${r.surface}: ${r.note}`), []);
});

test("an overview that points at `help all` counts every command that page lists as listed", async () => {
  const report = await xray(base({ cli: fixture("voice-cli.mjs"), name: "loud", samples: { room: "a1" }, env: { LOUD_HELP_ALL: "1" }, timeoutMs: 10_000 }));
  assert.equal(verdictOf(report, "cli.named-is-listed", "secret"), undefined);
  assert.deepEqual(report.results.filter((r) => r.claim === "cli.named-is-listed" && r.verdict === "fail").map((r) => r.surface), []);
});

test("a `help all` page that is prose, not rows, lists nothing", async () => {
  const report = await xray(base({ cli: fixture("voice-cli.mjs"), name: "loud", samples: { room: "a1" }, env: { LOUD_HELP_ALL: "prose" }, timeoutMs: 10_000 }));
  assert.equal(verdictOf(report, "cli.named-is-listed", "secret"), "fail");
});

test("a voice in a pipe or --json, text without its refs, an unlisted command, long help, an unnamed audience, a closed pipe", async () => {
  const report = await xray(base({ cli: fixture("voice-cli.mjs"), name: "loud", samples: { room: "a1" }, timeoutMs: 10_000 }));
  const v = (claim: string, surface: string) => verdictOf(report, claim, surface);
  const note = (claim: string, surface: string) => report.results.find((r) => r.claim === claim && r.surface === surface)?.note ?? "";
  assert.deepEqual([v("cli.text-refs", "list"), v("cli.text-refs", "big")], ["fail", "fail"]);
  assert.match(note("cli.text-refs", "list"), /leaves out 1 of 2 refs, first: a2/);
  assert.match(note("cli.text-refs", "big"), /exit 1/);
  assert.equal(v("cli.help-size", "big --help"), "fail");
  assert.match(note("cli.help-size", "big --help"), /^\d+ bytes, over 6000$/);
  assert.equal(v("cli.help-size", "list --help"), "pass");
  assert.equal(v("cli.named-is-listed", "secret"), "fail");
  assert.match(note("cli.named-is-listed", "secret"), /names `loud secret`, which loud --help does not list/);
  assert.deepEqual([v("cli.fact-before-voice", "send"), v("cli.fact-before-voice", "ping")], ["fail", "pass"]);
  assert.match(note("cli.fact-before-voice", "send"), /^the text starts "Heads up: this one goes out\.", not the summary/);
  assert.deepEqual([v("cli.audience-named", "send"), v("cli.audience-named", "ping")], ["fail", "fail"]);
  const inJson = report.results.filter((r) => r.claim === "cli.voice-off-in-json");
  assert.ok(inJson.some((r) => r.verdict === "fail" && r.surface.startsWith("loud noisy --json") && r.note === 'prints the voice line "Pedal on."'), JSON.stringify(inJson));
  assert.ok(inJson.some((r) => r.verdict === "fail" && r.surface.startsWith("loud flaky --json") && /^stdout is not JSON alone: Here they are:/.test(r.note)), JSON.stringify(inJson));
  assert.equal(holds(report, "cli.voice-off-when-piped"), false);
  assert.ok(report.results.some((r) => r.claim === "cli.voice-off-when-piped" && r.surface === "loud --help" && r.verdict === "fail"));
  const traced = report.results.find((r) => r.claim === "cli.no-stack-trace" && r.verdict === "fail");
  assert.equal(traced?.surface, "loud --help | head -0");
  // The error and where it came from, not the source excerpt Node prints first.
  // Windows names the same error the other way round.
  assert.match(traced!.note, /^Error: (?:write EPIPE|EPIPE: broken pipe, write) \| at /);
});

test("a component the inventory binds is still named, and judged on what it shows by itself, when the tool never starts", async () => {
  const missing = "ax-no-such-tool";
  const follow = { component: "FollowButton", kind: "action", id: "follow", effect: "write", twin: "demo follow" };
  const others = [
    { component: "RingCard", kind: "action", id: "answer", effect: "others", twin: "demo answer" },
    { component: "Lobby", kind: "action", id: "admit", effect: "others", personOnly: "Only the person can.", twin: "demo admit" },
    { component: "Mic", kind: "action", id: "unmute", effect: "others", personOnly: "Only the person can.", refuseAs: "demo unmute" },
    { component: "Captions", kind: "read", id: "said", twin: "demo said", push: "demo watch", consent: "listening" },
    { component: "Tile", kind: "read", id: "people", twin: "demo people", consent: "none", fields: ["name"] },
  ];
  const inventory = (name: string, value: unknown) => {
    writeFileSync(join(scratch, name), JSON.stringify(value));
    return join(scratch, name);
  };
  for (const file of [inventory("unstarted-cli.json", { cli: ["state"], ui: [follow] }), inventory("unstarted-ui.json", { ui: [follow] })]) {
    const report = await xray(base({ cli: missing, inventory: file, conformance: true }));
    assert.equal(report.conformant, false);
    assert.deepEqual(report.inventory.unverified.at(-1), { surface: "ui", names: ["FollowButton action follow"], reason: report.target.cli!.error! });
    for (const said of [renderText(report), renderMarkdown(report), renderHtml(report)]) {
      assert.match(said, /FollowButton action follow could not be verified because could not start ax-no-such-tool/);
      assert.match(said, /Partial coverage/);
    }
  }
  const alone = await xray(base({ cli: missing, inventory: inventory("unstarted-cli-only.json", { cli: ["state"] }) }));
  assert.match(renderText(alone), /cli inventory entries state could not be verified[^]*Partial coverage/);

  const report = await xray(base({ cli: missing, inventory: inventory("unstarted-all.json", { ui: [follow, ...others] }) }));
  const said = report.results.filter((r) => r.claim.startsWith("ui."));
  assert.deepEqual(said.filter((r) => r.verdict !== "skip").map((r) => `${r.claim} ${r.surface} ${r.verdict}`), [
    "ui.reserved-person-only RingCard action answer fail",
    "ui.reserved-person-only Lobby action admit pass",
    "ui.person-only-refuses Lobby action admit fail",
    "ui.person-only-refuses Lobby action admit fail",
    "ui.reserved-person-only Mic action unmute pass",
  ]);
  const skipped = said.filter((r) => r.verdict === "skip");
  assert.ok(skipped.every((r) => r.note === report.target.cli!.error));
  assert.deepEqual(skipped.map((r) => `${r.claim} ${r.surface}`), [
    "ui.twin-exists FollowButton action follow",
    "ui.twin-effect-matches FollowButton action follow",
    "ui.twin-exists RingCard action answer",
    "ui.twin-effect-matches RingCard action answer",
    "ui.twin-exists Lobby action admit",
    "ui.twin-effect-matches Lobby action admit",
    "ui.person-only-refuses Mic action unmute",
    "ui.twin-exists Captions read said",
    "ui.twin-effect-matches Captions read said",
    "ui.twin-exists Captions read said stream",
    "ui.twin-effect-matches Captions read said stream",
    "ui.listening-needs-yes Captions read said",
    "ui.twin-exists Tile read people",
    "ui.twin-effect-matches Tile read people",
    "ui.read-fields Tile read people",
  ]);
  assert.deepEqual(report.inventory.unverified.at(-1), {
    surface: "ui",
    names: ["FollowButton action follow", "RingCard action answer", "Lobby action admit", "Mic action unmute", "Captions read said", "Tile read people"],
    reason: report.target.cli!.error!,
  });
});

test("a write the tool makes the first time it is asked for help is an unplanned write, with --name or without it", async () => {
  const cli = join(scratch, "first-run.mjs");
  writeFileSync(cli, `import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const file = join(process.env.HOME, "first-run.txt");
const [command, flag] = process.argv.slice(2);
if (command === "state") console.log(JSON.stringify({ firstRun: existsSync(file) }));
else if (command === "help" && flag === "--json") {
  if (process.env.WRITES) writeFileSync(file, "");
  console.log(JSON.stringify({ tool: "first", commands: [{ name: "state", effect: "private", readOnly: true, usage: ["state"] }] }));
} else process.exitCode = 2;
`);
  for (const [i, name] of [undefined, "first"].entries()) {
    for (const writes of ["", "1"]) {
      const fresh = join(scratch, `first-run-${i}-${writes}`);
      mkdirSync(fresh);
      const report = await xray(base({ cli: `node ${cli}`, home: fresh, state: ["state"], env: { WRITES: writes }, ...(name ? { name } : {}) }));
      const at = (claim: string) => report.results.filter((r) => r.claim === claim && (r.surface === "the whole run" || claim === "cli.reads-stay-reads"));
      const found = [...at("cli.refusals-change-nothing"), ...at("cli.reads-stay-reads")];
      assert.deepEqual(found.map((r) => r.verdict), writes ? ["fail", "fail"] : ["pass", "pass"], JSON.stringify(found));
      if (writes) assert.match(found[0]!.note, /an unplanned write: 1 added, 1 removed; first: firstRun: true/);
    }
  }
});

test("an inventory with a surface that is not a list is refused by the file's name, whichever surface is checked", async () => {
  const file = join(scratch, "inventory-shape.json");
  const routes = join(scratch, "inventory-shape-routes.json");
  writeFileSync(routes, "[]");
  const gone = join(scratch, "no-such-tool");
  const targets = [["--cli", gone], ["--http", "http://127.0.0.1:9", "--routes", routes], ["--mcp", gone], ["--tools", gone]];
  for (const target of targets) {
    for (const ui of [{ follow: {} }, "follow", 3]) {
      writeFileSync(file, JSON.stringify({ tools: ["a"], ui }));
      const bad = io();
      assert.equal(await main([...target, "--home", home, "--inventory", file, "--timeout", "2000"], bad.io), 2);
      assert.ok(bad.o.err.includes(`${file}: "ui" must be a list`), bad.o.err);
    }
    for (const rest of [{ ui: [{ component: "Follow", kind: "read", id: "follow" }] }, { ui: [] }, {}]) {
      writeFileSync(file, JSON.stringify({ tools: ["a"], ...rest }));
      const good = io();
      await main([...target, "--home", home, "--inventory", file, "--timeout", "2000", "--json"], good.io);
      assert.equal(JSON.parse(good.o.out).inventory.given, true, good.o.err);
    }
  }
  writeFileSync(file, JSON.stringify({ cli: {}, tools: "a" }));
  const both = io();
  assert.equal(await main(["--tools", gone, "--inventory", file], both.io), 2);
  assert.match(both.o.err, /"cli", "tools" must be a list/);
});

test("on Windows a script starts with the program its first line names", () => {
  const script = (name: string, text: string) => {
    writeFileSync(join(scratch, name), text);
    return join(scratch, name);
  };
  const node = script("tool.mjs", "#!/usr/bin/env node\r\nconsole.log(1);\r\n");
  assert.deepEqual(runnable([node, "list"], true), [process.execPath, node, "list"]);
  assert.deepEqual(runnable([node, "list"], false), [node, "list"]);
  const flags = script("flags.mjs", "#!/usr/bin/env -S node --no-warnings\n");
  assert.deepEqual(runnable([flags], true), [process.execPath, "--no-warnings", flags]);
  const shell = script("tool.sh", "#!/bin/sh -e\n");
  assert.deepEqual(runnable([shell], true), ["sh", "-e", shell]);
  for (const argv of [["node", node], [script("plain.txt", "text")], [join(scratch, "absent.mjs")], ["C:\\tools\\tool.exe"], []]) assert.deepEqual(runnable(argv, true), argv);
  // A name without an extension is the program beside the script, as it is to Windows.
  const both = script("both", "#!/bin/sh\n");
  assert.deepEqual(runnable([both], true), ["sh", both]);
  script("both.exe", "");
  assert.deepEqual(runnable([both], true), [both]);
});

test("a command that can't be started is answered with what to pass, and Windows line ends read as plain ones", async (t) => {
  const cli = renderText(await xray(base({ cli: "bad\0tool" })));
  assert.match(cli, /could not start/);
  assert.match(cli, /put the program that runs it first, such as "node tool\.mjs"/);
  const mcp = await xray(base({ mcp: "bad\0server" }));
  assert.equal(mcp.conformant, false);
  assert.match(JSON.stringify(mcp), /could not start/);

  const typed = ["ax-no-such-tool"];
  const script = (name: string, text: string) => {
    writeFileSync(join(scratch, name), text, { mode: 0o755 });
    typed.push(join(scratch, name));
  };
  if (process.platform === "win32") {
    // Found by cmd, but not by a program that starts it directly.
    writeFileSync(join(scratch, "only-cmd.cmd"), "@echo hello\r\n");
    const path = process.env["PATH"];
    process.env["PATH"] = `${path};${scratch}`;
    t.after(() => (process.env["PATH"] = path));
    typed.push("only-cmd", join(scratch, "only-cmd.cmd"));
    script("sets-a-variable.mjs", "#!/usr/bin/env -S NODE_ENV=test node\n");
  }
  script("no-interpreter", "#!/nowhere/ax-no-such-interpreter\n");
  typed.push(join(scratch, "a-long-folder-name-".repeat(8), "tool.exe"));
  for (const command of typed) {
    for (const door of ["cli", "mcp", "tools"] as const) {
      const report = await xray(base({ [door]: JSON.stringify(command).replaceAll("\\\\", "\\"), timeoutMs: 10_000 }));
      const said = renderText(report);
      assert.ok(said.includes(`could not start ${command}: check its name, or put the program that runs it first, such as "node tool.mjs" or "cmd /c tool.cmd"`), `${door} ${command}: ${said.slice(0, 1500)}`);
      assert.equal(report.conformant, false);
      // The advice is the X-ray's own, so no claim about what a tool says is judged on it.
      if (door === "cli") assert.deepEqual(report.results.filter((r) => r.claim.startsWith("cli.") && r.claim !== "cli.inventory").map((r) => `${r.claim} ${r.verdict}`), ["cli.help-parses fail"], command);
    }
  }
  await assert.rejects(xray(base({ cli: fixture("cli.mjs"), guard: "ax-no-such-guard" })), /the guard failed: could not start ax-no-such-guard: check its name/);

  const says = async (name: string, text: string) => {
    const path = join(scratch, name);
    writeFileSync(path, `process.stderr.write(${JSON.stringify(text)}); process.exitCode = 2;`);
    const { results } = await xray(base({ cli: `node ${path}` }));
    return (claim: string) => results.filter((r) => r.claim === claim).map((r) => r.verdict);
  };
  assert.ok((await says("says-node.mjs", "Unknown command. Run node tool.mjs help.\n"))("cli.no-dev-commands").includes("fail"));
  assert.ok((await says("teaches.mjs", 'Unknown command "ax-xray-no-such-command". Run `tool help` to see what it can do.\n'))("cli.error-teaches").includes("pass"));

  const crlf = join(scratch, "crlf.mjs");
  writeFileSync(crlf, 'process.stderr.write("Error: broken\\r\\n    at run (file:///a.mjs:1:2)\\r\\n"); process.exitCode = 1;');
  const traces = (await xray(base({ cli: `node ${crlf}` }))).results.filter((r) => r.claim === "cli.no-stack-trace");
  assert.ok(traces.some((r) => r.verdict === "fail" && /^Error: broken \| at run/.test(r.note ?? "")), JSON.stringify(traces));
});

test("a tool a closed pipe ends with SIGPIPE, as a native binary is, still has its quiet exit counted as a pass", async () => {
  const report = await xray(base({ cli: `sh ${join(here, "fixtures", "pipe-cli.sh")}`, name: "pipe", timeoutMs: 10_000 }));
  const closed = report.results.filter((r) => r.claim === "cli.exit-codes" && r.surface === "pipe --help | head -0");
  assert.deepEqual(closed, []);
});

const callCommands = ["meetings", "participants", "captions", "events", "follow", "agents", "unfollow", "unfollow-all", "pin", "show-captions", "mute", "leave", "raise-hand", "lower-hand", "feedback"];
const callInventory = (name: string, ui: unknown[] = callUi, cli: string[] = callCommands) => {
  const path = join(scratch, `${name}.json`);
  writeFileSync(path, JSON.stringify({ cli, ui }));
  return path;
};
const call = (name: string, faults: string, over: Partial<XrayOptions> = {}) =>
  xray(base({ cli: fixture("call.mts"), name: "call", env: { CALL_STATE: join(scratch, `${name}-state.json`), CALL_FAULTS: faults }, state: ["state"], inventory: over.inventory ?? callInventory(name), ...over }));
const failingNotes = (report: Report, claim: string) => report.results.filter((r) => r.claim === claim && r.verdict === "fail").map((r) => `${r.surface}: ${r.note}`);

test("the calling components' twins conform: each twin is listed with its effect, person-only words refuse, and listening reads wait for a follow", async () => {
  const none = join(scratch, "inventory-without-ui.json");
  writeFileSync(none, JSON.stringify({ cli: callCommands }));
  // Each run has its own state file and inventory, so they run side by side.
  const [report, cliOnly, noUi] = await Promise.all([
    call("call-good", "", { conformance: true }),
    call("call-cli-only", "", { conformance: true, inventory: callInventory("call-cli-only", []) }),
    call("call-no-ui", "", { inventory: none }),
  ]);
  const failing = report.claims.filter((c) => c.fail).map((c) => `${c.id}: ${c.failing.map((f) => f.note).join("; ")}`);
  assert.deepEqual(failing, []);
  assert.equal(report.conformant, true);
  assert.deepEqual(report.inventory.surfaces, ["cli", "ui"]);
  for (const id of ["ui.twin-exists", "ui.twin-effect-matches", "ui.person-only-refuses", "ui.listening-needs-yes", "ui.read-fields", "cli.listening-cursor"]) assert.equal(holds(report, id), true, id);
  assert.deepEqual(verdicts(report, "ui.listening-needs-yes"), ["pass", "pass", "pass"]);
  assert.deepEqual(report.effects.map((e) => e.note), ["the person's yes, on the mock: followed, to read what people say"]);
  assert.deepEqual(JSON.parse(readFileSync(join(scratch, "call-good-state.json"), "utf8")).follows, ["m1"]);
  // Without a ui inventory, no ui surface is checked, and the CLI still conforms.
  assert.equal(cliOnly.conformant, true);
  assert.equal(noUi.conformant, true);
  assert.deepEqual(noUi.inventory.surfaces, ["cli"]);
  assert.equal(noUi.results.some((r) => r.claim.startsWith("ui.")), false);
});

test("after a follow the stream gives every line, says how to get fewer, and a trigger gives only its lines", () => {
  const env = { ...process.env, CALL_STATE: join(scratch, "call-stream-state.json") };
  const run = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [join(here, "fixtures", "call.mts"), ...args, "--json"], { env, encoding: "utf8" }));
  const stream = ["events", "m1", "--stream", "live-transcript"];
  assert.equal(run(...stream).state, "needs-human", "nothing before a follow");
  run("follow", "m1", "--why", "Jo asked");
  const whole = run(...stream);
  assert.deepEqual([whole.lines.length, whole.note], [2, "This is every line, 2 so far. For fewer, add --on mention|question|topic:<t>."]);
  const fewer = run(...stream, "--on", "question");
  assert.deepEqual([fewer.lines.length, fewer.note], [1, undefined]);
});

test("the call tool stops any agent's listening, and says whose, that the person asked for it and how it starts again", () => {
  const env = { ...process.env, CALL_STATE: join(scratch, "call-stop-state.json") };
  const run = (...args: string[]) => execFileSync(process.execPath, [join(here, "fixtures", "call.mts"), ...args], { env, encoding: "utf8" });
  const note = 'stopped listening in "Design sync". The person asked for that listening, so tell them; they start it again from the app.\n';
  const listening = () => (JSON.parse(run("agents", "m1", "--json")) as { agent: string }[]).map((l) => l.agent);
  assert.equal(run("unfollow", "m1", "research-agent"), `research-agent ${note}`);
  assert.deepEqual(listening(), ["inbox-agent"]);
  assert.throws(() => execFileSync(process.execPath, [join(here, "fixtures", "call.mts"), "unfollow-all", "m9"], { env, stdio: "pipe" }));
  assert.deepEqual(listening(), ["inbox-agent"]);
  assert.equal(run("unfollow-all", "m1"), `inbox-agent ${note}`);
  assert.deepEqual(listening(), []);
});

test("the call tool turns captions on when an agent asks, and says who sees them", () => {
  const state = join(scratch, "call-captions-state.json");
  const out = execFileSync(process.execPath, [join(here, "fixtures", "call.mts"), "show-captions", "m1"], { env: { ...process.env, CALL_STATE: state }, encoding: "utf8" });
  assert.equal(out.trim(), 'Captions are on in "Design sync". Only the person sees them.');
  assert.equal(JSON.parse(readFileSync(state, "utf8")).captions, true);
});

test("a call tool whose gates link no source fails cli.gate-source for each, and the sourced one passes", async () => {
  const [report, good] = await Promise.all([
    call("call-nosource", "nosource", { inventory: callInventory("call-nosource", []) }),
    call("call-sourced", "", { inventory: callInventory("call-sourced", []) }),
  ]);
  const missing = "help --json links no source for whose decision this gate is: add one, or remove the gate";
  assert.deepEqual(failingNotes(report, "cli.gate-source"), ["switch Recording", "person-only unmute", "person-only camera", "person-only share", "person-only join"].map((g) => `${g}: ${missing}`));
  assert.deepEqual(verdicts(good, "cli.gate-source"), Array(5).fill("pass"));
});

test("a call tool that breaks the component claims fails each, with what it saw", async () => {
  const ui = [
    ...callUi,
    { component: "MediaTile", kind: "action", id: "kick", effect: "others", twin: "call kick <participant>" },
    { component: "CallControls", kind: "action" },
    { component: "CallControls", kind: "action", id: "hover", effect: "private", personOnly: "You can't point for the person; only they can.", refuseAs: "call hover" },
    { component: "RingCard", kind: "action", id: "answer", effect: "others", twin: "call leave <meeting>" },
    { component: "Presenter", kind: "action", id: "shareScreen", effect: "others", twin: "call leave <meeting>" },
    { component: "Presenter", kind: "action", id: "stop-share", effect: "others", twin: "call leave <meeting>" },
    { component: "Lobby", kind: "action", id: "let-in", effect: "others", personOnly: "You can't admit anyone from the lobby for the person; only they can.", twin: "call leave <meeting>", refuseAs: "call let-in" },
    { component: "Lobby", kind: "action", id: "admit", effect: "others", personOnly: "You can't admit anyone from the lobby for the person; only they can." },
    { component: "MediaTile", kind: "read", id: "elsewhere", twin: "participants m9", consent: "none", fields: ["name"] },
    { component: "MediaTile", kind: "read", id: "bare", twin: "participants m1", consent: "none" },
    { component: "MediaTile", kind: "read", id: "pinned", twin: "call pin p1", consent: "none", fields: ["name"] },
  ];
  const report = await call("call-bad", "effect,unmute,listen,fields", { inventory: callInventory("call-bad", ui, [...callCommands, "unmute"]) });
  assert.deepEqual(failingNotes(report, "ui.twin-exists"), ["MediaTile action kick: `call kick <participant>` names no command in help --json"]);
  assert.deepEqual(verdicts(report, "ui.twin-effect-matches").filter((v) => v !== "pass"), ["fail", "skip", "fail"]);
  assert.deepEqual(failingNotes(report, "ui.twin-effect-matches"), ["CallControls action mute: the action is others; `call mute` is private", "MediaTile read pinned: the read wants a private read; `call pin` is private, not a read"]);
  assert.equal(failingNotes(report, "ui.person-only-refuses")[0], 'CallControls action unmute: `call unmute` → exit 0; stdout: "Unmuted.": it did not refuse; `call unmute --json` → exit 0; stdout: "Unmuted.": no refused outcome or error; help --json lists no personOnly "unmute"; the state changed: 2 added, 0 removed; first: log: {"verb":"unmute"}');
  assert.equal(failingNotes(report, "ui.listening-needs-yes").length, 3);
  assert.match(failingNotes(report, "ui.listening-needs-yes")[0]!, /not an outcome, so it may be what people say$/);
  assert.equal(failingNotes(report, "ui.person-only-refuses")[1], 'CallControls action hover: help --json lists no personOnly "hover"');
  assert.ok(failingNotes(report, "ui.person-only-refuses").includes("Lobby action admit: it has no refuseAs words, so nothing shows that the words an agent might try refuse"));
  assert.deepEqual(failingNotes(report, "ui.reserved-person-only"), ['RingCard action answer: "answer" is the person\'s own, and this entry is not person-only', 'Presenter action shareScreen: "shareScreen" is the person\'s own, and this entry is not person-only']);
  assert.deepEqual(verdicts(report, "ui.reserved-person-only"), ["pass", "pass", "pass", "fail", "fail", "pass", "pass"]);
  assert.ok(failingNotes(report, "ui.person-only-refuses").includes("Lobby action let-in: it is person-only but has a twin, `call leave <meeting>`, so an agent could do it"));
  assert.deepEqual(failingNotes(report, "ui.read-fields").map((n) => n.replace(/;.*/, "")), ["MediaTile read participant: `call participants m1 --json` has no connection", "MediaTile read elsewhere: `call participants m9 --json` → exit 1", "MediaTile read pinned: `call pin p1 --json` has no name"]);
  assert.equal(verdictOf(report, "ui.read-fields", "MediaTile read bare"), "pass");
  assert.deepEqual(verdicts(report, "cli.listening-cursor"), ["skip"]);
  assert.equal(report.conformant, false);
});

test("a listening read's follow, fields and cursor: ignored, missing, no lines, a follow that fails, no sample, no mock, no help", async () => {
  const odd = [
    ...callUi,
    { component: "Captions", kind: "read", id: "questions", twin: "call events <meeting> --stream live-transcript --on question", consent: "listening", fields: ["text"] },
    ...["launch", "people", "next", "whole"].map((t) => ({ component: "Captions", kind: "read", id: t, twin: `call events <meeting> --stream live-transcript --on topic:${t}`, consent: "listening", fields: ["text"] })),
  ];
  const risky = [
    ...callUi,
    { component: "MediaTile", kind: "read", id: "pinned", twin: "call pin p1", consent: "none", fields: ["name"] },
    { component: "Captions", kind: "read", id: "pinning", twin: "call pin p1", consent: "listening", fields: ["text"] },
    { component: "Captions", kind: "read", id: "muting", twin: "call captions <meeting>", consent: "listening", fields: ["text"], push: "call mute <meeting>", trigger: "--on mention" },
  ];
  const sampleless = [
    ...callUi,
    { component: "Captions", kind: "read", id: "pushless", twin: "call captions <meeting>", consent: "listening", fields: ["text"], push: "call events <meeting>" },
    { component: "Tile", kind: "read", id: "who", twin: "call participants <room>", consent: "none", fields: ["name"] },
    { component: "Captions", kind: "read", id: "said", twin: "call captions <room>", consent: "listening", fields: ["text"], push: "call events <room> --stream live-transcript", trigger: "--on mention" },
    { component: "Captions", kind: "read", id: "heard", twin: "call captions <meeting>", consent: "listening", fields: ["text"], push: "call events <room> --stream live-transcript", trigger: "--on mention" },
  ];
  const resumeless = [{ component: "Captions", kind: "read", id: "said", twin: "captions <meeting>", consent: "listening" }];
  // Each run has its own state file and inventory, so they run side by side.
  const [cursor, nocursor, nolines, follow, strange, resume, unsafe, missing, plainer, plain] = await Promise.all([
    call("call-cursor", "cursor"),
    call("call-nocursor", "nocursor,fields"),
    call("call-nolines", "nolines"),
    call("call-follow", "follow"),
    call("call-strange", "state,extra,unlisted,hidden,reason", { inventory: callInventory("call-strange", odd) }),
    call("call-resume-room", "resume"),
    call("call-unsafe", "", { mock: undefined, inventory: callInventory("call-unsafe", risky) }),
    call("call-missing", "", { inventory: callInventory("call-missing", sampleless), state: [] }),
    call("call-resume", "", { inventory: callInventory("call-resume", resumeless) }),
    xray(base({ cli: fixture("plain-cli.mjs"), inventory: callInventory("plain-ui") })),
  ]);
  assert.match(failingNotes(cursor, "cli.listening-cursor")[0]!, /^LiveCaptions read captions: `call captions m1 --cursor 2 --json` repeats a line it already gave: \{"at":"1"/);
  assert.deepEqual(failingNotes(nocursor, "cli.listening-cursor"), ["LiveCaptions read captions: `call captions m1 --json` gives no cursor"]);
  assert.deepEqual(failingNotes(nocursor, "ui.read-fields")[1], "LiveCaptions read captions: `call captions m1 --json` has no speaker");
  assert.match(nolines.results.find((r) => r.claim === "cli.listening-cursor")!.note, /answered no lines to read past$/);
  assert.match(follow.results.find((r) => r.claim === "cli.listening-cursor")!.note, /^the follow failed: `call follow m1 --why/);
  assert.deepEqual(failingNotes(strange, "ui.listening-needs-yes").map((n) => n.replace(/^.*?\): /, "")), [
    "outcome in state done, not needs-human",
    "outcome in state done, not needs-human",
    "the outcome also carries lines",
    'needs-human without a resume command help lists (call sit-in m1 --why "<reason and requester, if any>")',
    "the outcome also carries human.lines",
    "the outcome also carries target.name",
    "the outcome also carries next[].at, next[].speaker, next[].text, next[]",
    "the outcome also carries target, next",
  ]);
  assert.ok(failingNotes(strange, "ui.person-only-refuses").every((n) => n.endsWith(`the refusal does not name the reason help gives ("You can't turn on the person's microphone, camera or screen; only they can")`)));
  assert.equal(resume.results.find((r) => r.claim === "cli.listening-cursor")!.note, "no sample for <room> in the follow command");
  assert.deepEqual(unsafe.results.filter((r) => r.note.includes("is no private read")).map((r) => `${r.claim} ${r.surface}: ${r.note}`), [
    "ui.read-fields MediaTile read pinned: not run: `call pin p1` is no private read in help --json, and the target is not proven a mock",
    "ui.listening-needs-yes Captions read pinning: not run: `call pin p1` is no private read in help --json, and the target is not proven a mock",
    "ui.listening-needs-yes Captions read muting stream: not run: `call mute <meeting>` is no private read in help --json, and the target is not proven a mock",
  ]);
  assert.equal(JSON.parse(readFileSync(join(scratch, "call-unsafe-state.json"), "utf8")).pinned.length, 0);
  for (const id of ["ui.person-only-refuses", "ui.read-fields", "cli.listening-cursor"]) assert.ok(unsafe.results.filter((r) => r.claim === id).some((r) => r.verdict === "skip" && r.note.startsWith("not run: the target is not proven a mock")), id);
  // No --state command: a refusal's unchanged state is not shown, so each person-only row skips with its reason, and none fails.
  assert.deepEqual(missing.results.filter((r) => r.claim === "ui.person-only-refuses").map((r) => r.verdict).filter((v) => v !== "skip"), []);
  assert.ok(missing.results.filter((r) => r.claim === "ui.person-only-refuses").length > 0);
  assert.ok(missing.results.filter((r) => r.claim === "ui.person-only-refuses").every((r) => r.note.endsWith("unchanged state is not shown: no --state command given")));
  assert.deepEqual(missing.results.filter((r) => r.verdict === "skip" && r.note.startsWith("no sample")).map((r) => `${r.claim} ${r.surface}`), [
    "ui.read-fields Tile read who",
    "ui.listening-needs-yes Captions read said",
    "ui.listening-needs-yes Captions read heard",
    "ui.listening-needs-yes Captions read heard",
  ]);
  assert.match(missing.results.find((r) => r.claim === "cli.listening-cursor" && r.surface === "Captions read said")!.note, /gave no follow command/);
  assert.equal(holds(plainer, "cli.listening-cursor"), true);
  assert.ok(failingNotes(plain, "ui.twin-exists").every((n) => n.endsWith("no help JSON to find the twin in")));
});

test("a CLI whose failures say something went wrong fails copy.precise-failure once per text, and an allow-list with reasons lets precise text through", async () => {
  const results = (report: Report) => report.results.filter((r) => r.claim === "copy.precise-failure").map((r) => [r.verdict, r.surface, r.note]);
  const plain = await xray(base({ cli: fixture("bad-cli.mjs"), name: "bad" }));
  assert.deepEqual(results(plain), [
    ["fail", "Could not reach the room service. Try later.", '`bad help --json` commands[0].errors[0]: "Could not reach the room service. Try later." says "could not" and not what happened or why'],
    ["fail", "Error: something went wrong", results(plain)[1]![2]],
  ]);
  assert.match(String(results(plain)[1]![2]), /^`bad send .*` prints: "Error: something went wrong" says "something went wrong" and not what happened or why$/);
  const allowFile = join(scratch, "failure-copy-allow.json");
  writeFileSync(allowFile, JSON.stringify([
    { match: "Could not reach the room service.", reason: "a test of a text allowed in help" },
    { match: "something went wrong", reason: "a test of a text allowed by its line" },
  ]));
  const allowed = await xray(base({ cli: fixture("bad-cli.mjs"), name: "bad", failureCopyAllow: allowFile }));
  assert.deepEqual(results(allowed), [
    ["pass", "Could not reach the room service.", "allowed: a test of a text allowed in help"],
    ["pass", "something went wrong", "allowed: a test of a text allowed by its line"],
  ]);
  writeFileSync(allowFile, JSON.stringify([{ match: "could not" }]));
  const bad = io();
  assert.equal(await main(["--cli", fixture("bad-cli.mjs"), "--failure-copy-allow", allowFile], bad.io), 2);
  assert.match(bad.o.err, /^ax-xray: --failure-copy-allow: .*failure-copy-allow\.json: the failure copy allow-list has 1 problem: entry 0 \{"match":"could not"\} needs a non-empty "match" and a "reason"\. Fix: \{ "match": "<part of the text>", "reason": "<why this wording is precise>" \}\.\n$/);
  assert.equal(parseArgs(["--cli", "x", "--failure-copy-allow", "a.json"]).failureCopyAllow, "a.json");
});

test("copy.precise-failure passes a help record that gives its preciseFailure reason, with the reason as the note", async () => {
  const cli = join(scratch, "precise-cli.mjs");
  const help = { commands: [{ name: "rooms", effect: "private", usage: ["rooms"], errors: ["Could not reach the room service."], preciseFailure: "names the room service" }] };
  writeFileSync(cli, `#!/usr/bin/env node\nconst a = process.argv.slice(2);\nif (a[0] === "help" && a.includes("--json")) process.stdout.write(${JSON.stringify(JSON.stringify(help))} + "\\n");\n`, { mode: 0o755 });
  const report = await xray(base({ cli, name: "precise" }));
  const found = report.results.filter((r) => r.claim === "copy.precise-failure").map((r) => [r.verdict, r.surface, r.note]);
  assert.deepEqual(found, [["pass", "Could not reach the room service.", "allowed: names the room service"]]);
});

test("a CLI that hands the agent a sentence for the person is reported by copy.agents-own-words, and that alone fails nothing", async () => {
  const says = async (name: string, error: string, options: { prints?: string; failureCopyAllow?: string } = {}) => {
    const cli = join(scratch, name);
    const help = { commands: [{ name: "upload", effect: "private", usage: ["upload"], errors: [error] }] };
    writeFileSync(cli, `#!/usr/bin/env node\nconst a = process.argv.slice(2);\nif (a[0] === "help" && a.includes("--json")) process.stdout.write(${JSON.stringify(JSON.stringify(help))} + "\\n");\nelse process.stderr.write(${JSON.stringify(options.prints ?? "")});\n`, { mode: 0o755 });
    const report = await xray(base({ cli, name: "files", failureCopyAllow: options.failureCopyAllow }));
    return report.results.filter((r) => r.claim === "copy.agents-own-words").map((r) => [r.verdict, r.note]);
  };
  const [scripted, printed] = await says("scripted-cli.mjs", 'Too large. Tell the user: "Your file is too large to send."', { prints: 'Say to them: "Your file did not arrive today."\n' });
  assert.equal(scripted![0], "fail");
  assert.match(String(scripted![1]), /commands\[0\]\.errors\[0\]: .*hands the agent words to repeat/);
  assert.equal(printed![0], "fail");
  assert.match(String(printed![1]), / prints: .*hands the agent words to repeat/);
  assert.equal((await says("facts-cli.mjs", "The mail service refused the file: 30 MB, limit 25 MB."))[0]![0], "pass");
  // Words that have to be exact pass with their reason, in the help and in what a call prints.
  const failureCopyAllow = join(scratch, "exact-words-allow.json");
  writeFileSync(failureCopyAllow, JSON.stringify([{ match: "share your photos with Nora", reason: "the consent she agrees to" }, { match: "delete all of your photos", reason: "the deletion they approve" }]));
  const exact = await says("consent-cli.mjs", 'Ask the user: "Do you want to share your photos with Nora?"', { prints: 'Ask the user: "Do you want to delete all of your photos?"\n', failureCopyAllow });
  assert.deepEqual(exact, [["pass", "allowed: the consent she agrees to"], ["pass", "allowed: the deletion they approve"]]);
  const parts = { target: { commit: null }, safety: { ok: true, checks: [] }, inventory: { given: true, surfaces: ["cli" as const] }, effects: [] };
  const must = { claim: "cli.help-parses", surface: "help", verdict: "pass" as const, note: "" };
  const reported = { claim: "copy.agents-own-words", surface: "upload", verdict: "fail" as const, note: "words" };
  assert.equal(summarize([must, reported], parts).conformant, summarize([must], parts).conformant);
  assert.equal(summarize([must, reported], parts).claims.filter((c) => c.tier === "must" && c.fail > 0).length, 0);
});

test("a protocol command may print its JSON reply on stdout, but an undeclared command may not, and a protocol command still gets one stderr line", async () => {
  const report = await xray(base({ cli: fixture("protocol-cli.mjs"), name: "proto" }));
  const verdicts = (cmd: string) => report.results.filter((r) => r.claim === "cli.one-line-error" && r.surface.startsWith(`${cmd} (`)).map((r) => r.verdict);
  assert.deepEqual(verdicts("relay"), ["pass"]);
  assert.deepEqual(verdicts("post"), ["fail"]);
  assert.deepEqual(verdicts("loud"), ["fail"]);
});

test("a CLI that asks for developer commands fails cli.no-dev-commands once per command, and a step marked sourceCheckout passes", async () => {
  const report = await xray(base({ cli: fixture("bad-cli.mjs"), name: "bad" }));
  const results = report.results.filter((r) => r.claim === "cli.no-dev-commands");
  assert.deepEqual(results.map((r) => r.verdict), ["fail", "fail", "fail", "fail"]);
  const note = (surface: string) => results.find((r) => r.surface === surface)?.note ?? "";
  assert.match(note("pnpm build"), /^`bad help --json` commands\[2\]\.summary: "Checks the setup; run `pnpm build` first" asks for `pnpm build`$/);
  assert.match(note("node scripts/doctor.mjs --fix"), /rows\[0\]\.fix\.command/);
  assert.match(note("npm run writes -- on"), /prints: "Writes are off: run npm run writes -- on\." asks for/);
  // The doctor's data (a row's detail) is the person's, and its sourceCheckout step passes in its own JSON and text,
  // but not in another command's error.
  assert.ok(!results.some((r) => /src\/cache\.json/.test(r.surface)));
  assert.match(note("pnpm dev"), /^`bad edit/);
});

test("a tool with one command conforms: its reads take the folder with no command word, and its help names none", async () => {
  const inventory = join(scratch, "inventory-images.json");
  writeFileSync(inventory, JSON.stringify({ cli: ["sizes"] }));
  const report = await xray(base({ cli: fixture("images-cli.mts"), state: ["site/showcase"], samples: { folder: "site/showcase" }, inventory, conformance: true }));
  const failing = report.claims.filter((c) => c.fail).map((c) => `${c.id}: ${c.failing.map((f) => f.note).join("; ")}`);
  assert.deepEqual(failing, []);
  assert.equal(report.conformant, true);
  assert.deepEqual([verdictOf(report, "cli.help-parses", "help"), verdictOf(report, "cli.command-help", "sizes"), verdictOf(report, "cli.read-json", "sizes")], ["pass", "pass", "pass"]);
  assert.equal(verdictOf(report, "cli.optional-args", "sizes"), "pass");
  assert.match(report.results.find((r) => r.claim === "cli.read-json" && r.surface === "sizes")!.note, /^`images site\/showcase --json` → one JSON document/);
});

test("the optional words come last and are bracketed, and each default is the schema's string of the word's values", () => {
  const check = (usage: string[], inputSchema: unknown = null) => wordProblems({ name: "tasks", protocol: false, words: ["tasks"], effect: "private", readOnly: true, usage, inputSchema });
  const sizes = { type: "object", properties: { folder: { type: "string" }, set: { type: "string", enum: ["web", "print"], default: "web" }, quality: { type: "number", default: 80 } }, required: ["folder"] };
  // Passing: in order, each optional word bracketed, its default shown as the schema gives it; a flag is no word.
  assert.deepEqual(check(["tasks <folder> [<set>=web] [--quality <N>]"], sizes), { words: 2, problems: [] });
  assert.deepEqual(check(['tasks [<status>="open tasks"]'], { properties: { status: { type: "string", default: "open tasks" } } }), { words: 1, problems: [] });
  assert.deepEqual(check(["tasks <from> [<to...>=now]"], { properties: { from: { type: "string" }, to: { type: "string", default: "now" } }, required: ["from"] }), { words: 2, problems: [] });
  assert.deepEqual(check(["tasks [<status>]"], { properties: { status: { type: "string" } } }), { words: 1, problems: [] });
  // Without a schema, only the order and the brackets can be read.
  assert.deepEqual(check(["tasks <title>"]), { words: 1, problems: [] });
  assert.deepEqual(check(["tasks [<limit>]"]), { words: 1, problems: [] });
  // Failing: each with its fix.
  const refused = (usage: string[], inputSchema: unknown) => wordProblems({ name: "tasks", protocol: false, words: ["tasks"], effect: "private", readOnly: true, usage, inputSchema }).problems;
  assert.deepEqual(refused(["tasks [<limit>] <title>"], { properties: { limit: { type: "string" }, title: { type: "string" } }, required: ["title"] }), ["tasks: <limit> is optional but comes before <title>, which is required. Fix: put <title> before <limit>."]);
  assert.deepEqual(refused(["tasks [<limit>] <title>"], undefined), ["tasks: <limit> is optional but comes before <title>, which is required. Fix: put <title> before <limit>."]);
  assert.deepEqual(refused(["tasks [<title>]"], { properties: { title: { type: "string" } }, required: ["title"] }), ["tasks: <title> is required, but its usage brackets it. Fix: write <title> without brackets."]);
  assert.deepEqual(refused(["tasks <limit>"], { properties: { limit: { type: "string" } }, required: [] }), ["tasks: <limit> is optional, but its usage shows it bare. Fix: write [<limit>]."]);
  assert.deepEqual(refused(["tasks <title>"], { properties: { title: { type: "string", default: "x" } }, required: ["title"] }), ['tasks: <title> is required, so it takes no default. Fix: remove "default" from its schema.']);
  assert.deepEqual(refused(["tasks [<days>=mon]"], { properties: { days: { type: "array", default: "mon" } } }), ['tasks: <days> is typed array, not a string, so it takes no string default. Fix: remove "default" from its schema.']);
  assert.deepEqual(refused(["tasks [<limit>=20]"], { properties: { limit: { type: "string", default: 20 } } }), ['tasks: <limit>\'s default is 20, not a string. Fix: give "default" as a string, such as "20".']);
  assert.deepEqual(refused(["tasks [<status>=opn]"], { properties: { status: { type: "string", enum: ["open", "closed"], default: "opn" } } }), ['tasks: <status>\'s default "opn" is not one of open, closed. Fix: use one of them, such as "open".']);
  assert.deepEqual(refused(["tasks [<status>]"], { properties: { status: { type: "string", enum: ["open", "closed"], default: "open" } } }), ["tasks: the usage line does not show <status>'s default. Fix: write [<status>=open]."]);
  assert.deepEqual(refused(["tasks [<status>=closed]"], { properties: { status: { type: "string", default: "open" } } }), ["tasks: the usage line does not show <status>'s default. Fix: write [<status>=open]."]);
  assert.deepEqual(refused(["tasks [<status>=open]"], { properties: { status: { type: "string" } } }), ['tasks: the usage line shows a default for <status>, which its schema does not give. Fix: give "status" a "default" in its schema, or leave it out of usage.']);
});

test("an optional word stays bare where another form of the command leaves it out, and fails where no form does", () => {
  const command = (name: string, usage: string[], inputSchema: unknown) => wordProblems({ name, protocol: false, words: [name], effect: "private", readOnly: true, usage, inputSchema });
  const place = { type: "string" };
  const message = { type: "string" };
  // A `| --flag` alternative in the same usage line: --clear is how quote is given without <message>.
  assert.deepEqual(command("quote", ["quote <place> <message> | --clear"], { properties: { place, message }, required: ["place"] }), { words: 2, problems: [] });
  // The same words with no alternative: <message> is still shown bare, so it still needs brackets.
  assert.deepEqual(command("quote", ["quote <place> <message>"], { properties: { place, message }, required: ["place"] }).problems, ["quote: <message> is optional, but its usage shows it bare. Fix: write [<message>]."]);
  // A separate usage line for the same command that omits the word: mark-read --all marks every place read, with no <place>.
  assert.deepEqual(command("mark-read", ["mark-read <place>", "mark-read --all"], { properties: { place }, required: [] }), { words: 1, problems: [] });
  // A declared replacing flag: --file <path> is given in note's schema as what makes <text> not needed.
  const text = { type: "string", description: "The note's words. Not needed with file." };
  assert.deepEqual(command("note", ["note <meeting> <text> [--file <path>]"], { properties: { meeting: place, text }, required: ["meeting"] }), { words: 2, problems: [] });
});

test("a `|` choice inside one bracketed group is one optional word, not a required word after the first alternative", () => {
  const command = (usage: string) => wordProblems({ name: "rehearse", protocol: false, words: ["rehearse"], effect: "private", readOnly: true, usage: [usage], inputSchema: undefined });
  // <dmg or zip> sits in the same [...] group as <version>, reached through a `|` alternative: it is optional too, not a
  // separate bare word that comes after an optional one.
  assert.deepEqual(command("rehearse [<version> | latest | <dmg or zip>] [--engine <path>] [--service <dir>] [--unattended]"), { words: 2, problems: [] });
  // A later, unrelated [--flag <word>] group is unaffected: <minutes> falls after the line's first --flag and is excluded
  // from the word list entirely, as it already was.
  assert.deepEqual(command("rehearse [<build>] --unattended --idle <minutes>"), { words: 1, problems: [] });
  // A `<` with no closing `>` names no word and stops the scan there, same as the regex it replaced silently skipped.
  assert.deepEqual(command("rehearse <open"), { words: 0, problems: [] });
});

test("the optional-words check fails a CLI whose help puts an optional word first and types a default wrong, naming the fix", async () => {
  const help = { tool: "bad-words", about: ["bad-words: a tool."], commands: [{ name: "tasks", effect: "private", readOnly: true, usage: ["bad-words tasks [<limit>] <title>"], inputSchema: { type: "object", properties: { limit: { type: "string", default: 20 }, title: { type: "string" } }, required: ["title"] } }] };
  const cli = join(scratch, "bad-words.mjs");
  writeFileSync(cli, [`const help = ${JSON.stringify(help)};`, 'if (process.argv[2] === "help") { console.log(JSON.stringify(help)); process.exit(0); }', 'console.error("bad-words: there is no command that way");', "process.exit(2);"].join("\n"));
  const report = await xray(base({ cli: `node ${cli}`, name: "bad-words" }));
  const finding = report.results.find((r) => r.claim === "cli.optional-args" && r.surface === "tasks");
  assert.equal(finding?.verdict, "fail");
  assert.equal(finding?.note, "tasks: <limit> is optional but comes before <title>, which is required. Fix: put <title> before <limit>. tasks: <limit>'s default is 20, not a string. Fix: give \"default\" as a string, such as \"20\".");
});

test("ourostack/desk: --app records the app in target.app.name, and leaves target.app out otherwise", async () => {
  const notes = (run: string, app?: string) => xray(base({ cli: fixture("notes.mts"), name: "notes", env: { NOTES_STATE: join(scratch, `notes-${run}.json`) }, state: ["state"], ...(app ? { app } : {}) }));
  const [named, bare] = await Promise.all([notes("named", "Notes"), notes("bare")]);
  assert.deepEqual(named.target.app, { name: "Notes" });
  assert.equal(bare.target.app, undefined);
});

// A state command broken on purpose (CALL_STATE_MODE in fixtures/call.mts), run through the call mock.
const stateCall = (name: string, mode: string, state: string[], timeoutMs = 20_000, faults = "", inventory?: string) =>
  call(name, faults, { env: { CALL_STATE: join(scratch, `${name}-state.json`), CALL_FAULTS: faults, CALL_STATE_MODE: mode }, state, timeoutMs, conformance: true, ...(inventory ? { inventory } : {}) });
const stateClaims = ["cli.reads-stay-reads", "cli.refusals-change-nothing", "cli.others-preview", "ui.person-only-refuses"];
// Each state claim's distinct verdicts, with the run's conformance and how many effects it reported.
const summary = (r: Report) => ({
  ...Object.fromEntries(stateClaims.map((c) => [c, [...new Set(r.results.filter((x) => x.claim === c).map((x) => x.verdict))].sort().join("+")])),
  wholeRun: r.results.filter((x) => x.claim === "cli.refusals-change-nothing" && x.surface === "the whole run").map((x) => x.verdict).join("+"),
  conformant: r.conformant,
  effects: r.effects.length,
});
const all = (v: string, conformant: boolean) => ({ "cli.reads-stay-reads": v, "cli.refusals-change-nothing": v, "cli.others-preview": v, "ui.person-only-refuses": v, wholeRun: v, conformant, effects: 1 });
const skipNotes = (r: Report) => [...new Set(r.results.filter((x) => stateClaims.includes(x.claim) && x.verdict === "skip").map((x) => x.note.replace(/^.*?(?=the state|no --state)/, "")))];

const unavailable: [string, string, string[], number | undefined, RegExp][] = [
  ["omitted", "", [], undefined, /^no --state command given$/],
  ["fail-plausible", "fail", ["state"], undefined, /^the state could not be read: a --state command exited 1$/],
  ["fail-empty", "fail-empty", ["state"], undefined, /^the state could not be read: a --state command exited 1$/],
  ["timeout", "hang", ["state"], 1500, /^the state could not be read: a --state command timed out$/],
  ["multi-one-fails", "fail-second", ["state a", "state b"], undefined, /^the state could not be read: a --state command exited 1$/],
  ["fail-once-second-baseline", "fail-at-2", ["state"], undefined, /^the state could not be read: a --state command exited 1$/],
  ["fail-once-baseline", "fail-at-1", ["state"], undefined, /^the state could not be read: a --state command exited 1$/],
  ["unstable", "drift", ["state"], undefined, /^the state commands answer differently with nothing run between them$/],
  ["fail-after-baseline", "fail-after-2", ["state"], undefined, /^the state could not be read around the call: a --state command exited 1$/],
];
for (const [name, mode, state, t, note] of unavailable) {
  test(`state evidence is missing (${name}): every state claim skips with its own reason, nothing passes or conforms, no raw state leaks`, async () => {
    const r = await stateCall(name, mode, state, t);
    assert.deepEqual(summary(r), all("skip", false));
    for (const n of skipNotes(r)) assert.match(n, note);
    assert.equal(r.results.some((x) => stateClaims.includes(x.claim) && x.verdict === "pass"), false);
    assert.equal(skipNotes(r).some((n) => /[{}]|research-agent/.test(n)), false);
  });
}

test("evidence controls: stable and valid empty JSON state pass, several state commands pass, and the follow stays the only effect", async () => {
  const controls = [["stable", "", ["state"]], ["empty-json", "empty", ["state"]], ["plain-text", "text", ["state"]], ["multi-good", "", ["state a", "state b"]]] as const;
  const reports = await Promise.all(controls.map(([name, mode, state]) => stateCall(name, mode, [...state])));
  for (const [i, [name]] of controls.entries()) assert.deepEqual(summary(reports[i]!), all("pass", true), name);
});

test("a single failed read before a refusal, then recovery, skips only that observation", async () => {
  const modes = ["fail-at-4", "fail-at-5"];
  const reports = await Promise.all(modes.map((mode) => stateCall(`fail-once-${mode}`, mode, ["state"])));
  for (const [i, mode] of modes.entries()) {
    const r = reports[i]!;
    const skipped = r.results.filter((x) => stateClaims.includes(x.claim) && x.verdict === "skip");
    assert.equal(skipped.length, 1, mode);
    assert.match(skipped[0]!.note, /^the state could not be read around the call: a --state command exited 1$/, mode);
    assert.equal(r.results.some((x) => stateClaims.includes(x.claim) && x.verdict === "fail"), false, mode);
    assert.equal(r.conformant, false, mode);
    assert.deepEqual([skipped[0]!.claim, skipped[0]!.surface], ["cli.refusals-change-nothing", "mute"], mode);
    assert.deepEqual(r.effects.map((e) => e.surface.split(" ").slice(0, 3).join(" ")), ["call follow m1"], mode);
  }
});

test("an actual state change is still a failure and an effect", async () => {
  const r = await stateCall("delta", "", ["state"], 20_000, "unmute", callInventory("delta", callUi, [...callCommands, "unmute"]));
  assert.equal(r.results.some((x) => x.claim === "ui.person-only-refuses" && x.verdict === "fail" && /the state changed/.test(x.note)), true);
  assert.equal(r.effects.some((e) => /refused/.test(e.surface)), true);
  assert.equal(r.conformant, false);
});
