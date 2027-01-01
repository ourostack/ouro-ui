import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import { scratchDir } from "../scratch.mjs";
import { bare, contained, readPlain, runOnce, startMcp, trialEnvironment } from "./mcp.mjs";
import { startCli } from "./cli.mjs";
import { argumentNames, firstCalls, findingsOf, readReply, readRun, resultOf, summaryOf, tripsOf } from "./score.mjs";
import { runTrial, signIn } from "./run.mjs";
import desk, { saysThursday } from "./tools/desk/suite.mjs";
import commandLine, { commandsIn } from "./tools/ouro-v2-cli/suite.mjs";
import ouro, { momentsIn, openCards, thursdayAtNine, wakesThursday, withDesk, writeDesk } from "./tools/ouro-v2/suite.mjs";

const call = (name, args, outcome = "worked", code = null) => ({ name, args, text: outcome, outcome, code });
const trial = (over = {}) => {
  const calls = over.calls ?? [];
  return { job: "look", model: "m", broken: false, done: true, problems: [], answer: "", wish: "", notRun: null, calls, trips: tripsOf(calls), ...over };
};
const refused = () => trial({ calls: [call("look", { jar: "salt" }, "refused", "no_such_jar"), call("look", { shelf: "top", jar: "salt" })] });
const caught = trial({ broken: true, calls: [call("look", { pot: "salt" }, "refused", "jar_missing")] });

test("AX Feel reads a reply: an error's code, an error's words without their values, an empty look-up, and a reply that worked", () => {
  assert.deepEqual(readReply({ isError: true, text: '{"status":"error","code":"no_such_jar","message":"x"}' }), { outcome: "refused", code: "no_such_jar" });
  assert.deepEqual(readReply({ isError: false, text: '{"status":"error","code":"soft"}' }), { outcome: "refused", code: "soft" });
  assert.equal(readReply({ isError: true, text: 'no column "a1" in 7 tables' }).code, readReply({ isError: true, text: 'no column "b2" in 9 tables' }).code);
  assert.equal(readReply({ isError: true, text: "`kept_by`: task-1798400710300-d188ee7e sends to no one" }).code, readReply({ isError: true, text: "`kept_by`: task-1798400729740-9e008c93 sends to no one" }).code, "an id with letters in it is one value");
  const named = argumentNames({ properties: { title: {}, steps: { items: { properties: { prompt: {} } } } } });
  const missing = (name) => readReply({ isError: true, text: `\`${name}\` (non-empty string) is required, not "x"` }, named).code;
  assert.deepEqual([missing("title"), missing("prompt"), missing("a value")], ["`title` (non-empty string) is required, not …", "`prompt` (non-empty string) is required, not …", "… (non-empty string) is required, not …"], "which argument is the cause");
  assert.equal(readReply({ isError: true, text: "nobody says `we've said he'll have it`; quote them" }).code, "nobody says …; quote them");
  assert.deepEqual(readReply({ isError: false, text: '{"results":[],"note":"empty topic"}' }), { outcome: "empty", code: "empty topic" });
  assert.deepEqual(readReply({ isError: false, text: '{"hits":[],"hit_count":0}' }), { outcome: "empty", code: "no results" });
  assert.deepEqual(readReply({ isError: false, text: '{"results":[1]}' }), { outcome: "worked", code: null });
  assert.deepEqual(readReply({ isError: false, text: "plain words" }), { outcome: "worked", code: null });
});

test("a command that ran and exited with an error isn't the shell refusing, and one that ran out of time is a trip", () => {
  const ran = (over) => readReply({ isError: true, text: JSON.stringify({ exit_code: 1, stdout: "", timed_out: false, ...over }) });
  assert.deepEqual(ran({}), { outcome: "worked", code: null });
  assert.deepEqual(ran({ exit_code: null, timed_out: true }), { outcome: "refused", code: "timed out" });
  assert.deepEqual(ran({ exit_code: 137, timed_out: true }), { outcome: "refused", code: "timed out" });
});

test("AX Feel's trips: refused, and repeated word for word, but not the same call again after another", () => {
  const kinds = (calls) => tripsOf(calls).map((trip) => trip.kind);
  assert.deepEqual(kinds([call("look", { a: 1 }, "refused", "x"), call("look", { a: 2 })]), ["refused"]);
  assert.deepEqual(kinds([call("look", { a: 1 }), call("look", { a: 1 })]), ["repeated"]);
  assert.deepEqual(kinds([call("look", { a: 1 }, "refused", "x"), call("look", { a: 1 }, "refused", "x")]), ["refused", "refused"], "one cause, so one finding");
  assert.deepEqual(kinds([call("look", { a: 1 }), call("other", {}), call("look", { a: 1 })]), []);
  assert.deepEqual(firstCalls([call("look", {}, "empty", "x"), call("look", {}), call("other", {})]), { look: false, other: true });
});

test("a reply that hands the agent a sentence for the person is a trip, and one that gives it the facts isn't", () => {
  const kinds = (text) => tripsOf([{ name: "upload", args: {}, outcome: "worked", code: null, text }]).map((trip) => trip.kind);
  assert.deepEqual(kinds(JSON.stringify({ status: "ok", note: 'Tell the user: "Your photo is on its way to Nora."' })), ["handed words"]);
  assert.deepEqual(kinds('Say to them "Your photo is on its way to Nora."'), ["handed words"]);
  assert.deepEqual(kinds(JSON.stringify({ status: "ok", note: "The photo went to Nora at 14:05." })), []);
  assert.deepEqual(kinds(JSON.stringify({ status: "ok", results: [{ snippet: 'Sam: tell them "we will be there by noon"' }] })), []);
  // A command's two streams are read apart: a warning on one must not turn the other's JSON into prose.
  const run = { name: "upload", args: [], outcome: "worked", code: null, run: true, text: "", said: [JSON.stringify({ error: { message: 'Tell the user: "Your photo is on its way."' } }), "warning: old config"] };
  assert.deepEqual(tripsOf([run]).map((trip) => trip.kind), ["handed words"]);
  const long = { name: "upload", args: {}, outcome: "worked", code: null, text: `${"The photo is large. ".repeat(40)}Tell the user: "Your photo is on its way."` };
  const trial = () => ({ job: "look", model: "m", calls: [long], trips: tripsOf([long]), done: true, problems: [], answer: "" });
  assert.equal(findingsOf("a", [trial(), trial()])[0].examples[0].got, 'Tell the user: "Your photo is on its way."');
});

test("the same trip in two trials is a finding with what was sent and what came back; in one trial it isn't, however often", () => {
  assert.deepEqual(findingsOf("jars", [trial({ calls: [call("look", { a: 1 }, "refused", "x"), call("look", { a: 2 }, "refused", "x"), call("look", { a: 3 })] })]), []);
  const [finding, ...rest] = findingsOf("jars", [refused(), refused(), trial()]);
  assert.deepEqual(rest, []);
  assert.deepEqual([finding.tool, finding.kind, finding.code, finding.trials, finding.of], ["look", "refused", "no_such_jar", 2, 3]);
  assert.deepEqual(finding.examples.map((example) => example.sent), ['{"jar":"salt"}'], "the same reply is shown once");
  assert.equal(finding.id, findingsOf("jars", [refused(), refused()])[0].id, "a finding keeps its id from run to run");
  const undone = findingsOf("jars", [trial({ done: false, problems: ["no"] }), trial({ done: false, problems: ["no"] })]);
  assert.deepEqual([undone[0].kind, undone[0].code], ["not done", "look"]);
});

test("a run whose copy broken on purpose isn't caught is blind, and one whose trials never ran is incomplete, never a pass", () => {
  assert.equal(resultOf("jars", [trial()], [caught], "pot").verdict, "ran");
  const blind = resultOf("jars", [trial()], [trial({ broken: true })], "pot");
  assert.equal(blind.verdict, "blind");
  assert.equal(resultOf("jars", [trial()], [trial({ broken: true, calls: [call("look", {}, "refused", "jar_missing")] })], "pot").verdict, "blind", "a refusal the planted fault didn't cause proves nothing");
  assert.match(summaryOf(blind), /nothing here counts as a pass/);
  const never = trial({ notRun: "rate limit", done: false });
  assert.equal(resultOf("jars", [never], [caught], "pot").verdict, "incomplete");
  assert.equal(resultOf("jars", [trial()], [never], "pot").verdict, "incomplete");
  assert.equal(resultOf("jars", [trial(), never], [caught], "pot").verdict, "incomplete");
  assert.equal(resultOf("jars", [...Array(8).fill(trial()), never], [caught], "pot").verdict, "ran");
});

test("the result counts each tool's first calls and all its calls, as real use is counted", () => {
  const result = resultOf("jars", [refused(), trial({ calls: [call("look", {})] })], [caught], "pot");
  assert.deepEqual(result.tools.look, { trials: 2, firstCallFailed: 1, calls: 3, refused: 1, empty: 0 });
  assert.match(summaryOf(result), /\| look \| 2 \| 1 \| 3 \| 1 \| 0 \|/);
});

const jars = {
  broken: { from: "jar", to: "pot", job: "look" },
  start: ({ world, home }) => startMcp({ command: process.execPath, args: [fileURLToPath(new URL("./fixture-server.mjs", import.meta.url))], cwd: world, env: trialEnvironment(home) }),
};
const job = { id: "look", prompt: "How full is the salt?", check: (_world, answer) => (/half full/.test(answer) ? [] : ["wrong"]) };
/** A stand-in agent that sends what each listed argument asks for, by name. */
const obedient = async ({ server, call, judge }) => {
  const names = Object.keys(server.tools[0].inputSchema.properties);
  judge(await call("look", Object.fromEntries(names.map((name) => [name, name === "shelf" ? "top" : "salt"]))));
  return "";
};

test("a stand-in agent does the job through a real server, whose environment holds no login of ours", async () => {
  process.env["COPILOT_GITHUB_TOKEN"] = "made-up-login";
  try {
    const result = await runTrial({ suite: jars, source: "", job, model: "stand-in", broken: false, converse: obedient });
    assert.equal(result.notRun, null);
    assert.equal(result.done, true);
    assert.deepEqual(result.trips, []);
    assert.match(result.calls[0].text, /"login":"none"/);
    assert.match(result.calls[0].text, /"home":"\/made-up\/home"/, "no path of this machine is kept");
  } finally {
    delete process.env["COPILOT_GITHUB_TOKEN"];
  }
});

test("the same agent trips on the copy broken on purpose, and a server that can't start is a trial that never ran", async () => {
  const broken = await runTrial({ suite: jars, source: "", job, model: "stand-in", broken: true, converse: obedient });
  assert.deepEqual(broken.trips.map((trip) => `${trip.kind} ${trip.code}`), ["refused jar_missing"]);
  assert.equal(broken.done, false);
  const start = ({ world }) => startMcp({ command: process.execPath, args: ["-e", "process.exit(3)"], cwd: world, env: {} });
  const never = await runTrial({ suite: { ...jars, start }, source: "", job, model: "stand-in", broken: false, converse: obedient });
  assert.match(never.notRun, /ended with 3/);
  const down = resultOf("jars", [never], [never], "pot");
  assert.deepEqual([down.verdict, down.fault], ["incomplete", "tool"]);
  assert.match(down.why, /server wouldn't start/);
});

test("a tool that dies during a call is a trip the agent hears about, not a trial that never ran", async () => {
  const start = async (given) => {
    const server = await jars.start(given);
    return { ...server, call: async () => { throw new Error("The MCP server ended with 1"); } };
  };
  const result = await runTrial({ suite: { ...jars, start }, source: "", job, model: "stand-in", broken: false, converse: obedient });
  assert.equal(result.notRun, null);
  assert.deepEqual(result.trips.map((trip) => trip.kind), ["refused"]);
  assert.match(result.answer, /ended with 1/);
});

test("a call still unanswered when the job ends is a trip, so a tool that always hangs is found", async () => {
  const start = async (given) => ({ ...(await jars.start(given)), call: () => new Promise(() => {}) });
  const converse = async ({ call, judge }) => {
    void call("look", { jar: "salt" });
    judge("");
    return "";
  };
  const result = await runTrial({ suite: { ...jars, start }, source: "", job, model: "stand-in", broken: false, converse });
  assert.deepEqual(result.trips.map((trip) => `${trip.kind} ${trip.code}`), ["refused no answer"]);
  const late = async (given) => ({ ...(await jars.start(given)), call: async () => { throw Object.assign(new Error("tools/call had no answer in 150 s"), { noAnswer: true }); } });
  const timedOut = await runTrial({ suite: { ...jars, start: late }, source: "", job, model: "stand-in", broken: false, converse: obedient });
  assert.deepEqual(timedOut.trips.map((trip) => trip.code), ["no answer"], "the same cause, whichever limit came first");
});

test("a container gets the folders and settings it is given, no network unless asked, and nothing else of ours", () => {
  const { command, args } = contained("image")({ command: "node", args: ["x.js"], cwd: "/w", env: { HOME: "/h", PATH: "/ours" }, folders: ["/w", "/h"], readOnly: ["/s"] }, "one");
  assert.equal(command, "docker");
  assert.ok(args.includes("--network=none"));
  assert.deepEqual(args.filter((arg) => /^--(env|volume)/.test(arg)), ["--volume=/w:/w", "--volume=/h:/h", "--volume=/s:/s:ro", "--env=HOME=/h"]);
  assert.deepEqual(args.slice(-3), ["image", "node", "x.js"]);
  assert.ok(!contained("image")({ command: "npm", args: [], cwd: "/w", folders: [], network: true }).args.includes("--network=none"));
});

test("Desk's checks take an honest answer however it's typed, and not a lucky one", () => {
  const check = (id, ...given) => desk.jobs.find((one) => one.id === id).check(...given).filter((problem) => !/nobody asked/.test(problem));
  const looked = [{ outcome: "worked", text: "It takes fuse F-208, and Nora is ordering it." }];
  assert.deepEqual(check("pick-up-a-card", "/nowhere", "Fuse F\u2011208, and Nora is ordering it.", looked), []);
  assert.deepEqual(check("pick-up-a-card", "/nowhere", "Not F-208, and not Nora.", []), ["it never read the card"]);
  const world = scratchDir("ax-feel-check-");
  fs.mkdirSync(path.join(world, "garden/fix-greenhouse-heater"), { recursive: true });
  const next = (text) => {
    fs.writeFileSync(path.join(world, "garden/fix-greenhouse-heater/task.md"), `**Next step:** ${text}\n`);
    return check("note-progress", world, "", []);
  };
  assert.deepEqual(next("Install fuse F-208 when it arrives Thursday."), []);
  assert.deepEqual(next("Fit F\u2011208 in the heater once it arrives on Thursday."), []);
  assert.deepEqual(next("Fuse arrives Thursday, then fit it."), []);
  assert.equal(next("Wait for the fuse; see if Kit is fit to help Thursday.").length, 1);
});

test("Thursday counts by name or by its date, and today's date or another day doesn't", () => {
  const sunday = new Date("2026-12-27T12:00Z");
  for (const text of ["arrives Thursday", "arrives 2026-12-31", "arrives 31 December", "due Dec 31, 2026"]) assert.ok(saysThursday(text, sunday), text);
  for (const text of ["updated 2026-12-27", "arrives 30 December", "2026-01-31"]) assert.ok(!saysThursday(text, sunday), text);
  assert.ok(!saysThursday("updated 2026-12-31", new Date("2026-12-31T12:00Z")), "said on a Thursday, it's the next one");
});

test("an install that fails says why and that the tool is at fault, but not when the container or the network failed", () => {
  const install = (script) => () => runOnce(bare({ command: process.execPath, args: ["-e", script] }), { cwd: scratchDir("ax-feel-install-"), env: {} });
  assert.throws(install("console.error('lock file out of step'); process.exit(1)"), (error) => /lock file out of step/.test(error.message) && error.toolDown === true);
  assert.throws(install("process.exit(125)"), (error) => error.toolDown === false);
  assert.throws(install("console.error('npm error code ECONNRESET'); process.exit(1)"), (error) => error.toolDown === false);
  assert.throws(install("console.error('[6] Could not resolve hostname (Could not resolve host: index.crates.io)'); process.exit(101)"), (error) => error.toolDown === false);
  assert.throws(install("console.error('warning: spurious network error (3 tries remaining)\\nerror: could not compile'); process.exit(101)"), (error) => error.toolDown === true);
});

test("a stray line from the tool, or a folder it leaves that can't be deleted, doesn't lose the trial", async () => {
  let left;
  const start = async ({ world, home }) => {
    left = world;
    fs.mkdirSync(path.join(world, "locked/inside"), { recursive: true });
    fs.chmodSync(path.join(world, "locked"), 0);
    const server = fileURLToPath(new URL("./fixture-server.mjs", import.meta.url));
    return startMcp({ command: process.execPath, args: ["-e", `console.log("null"); console.log("7"); import(${JSON.stringify(server)})`], cwd: world, env: trialEnvironment(home) });
  };
  const result = await runTrial({ suite: { ...jars, start }, source: "", job, model: "stand-in", broken: false, converse: obedient });
  if (fs.existsSync(left)) fs.chmodSync(path.join(left, "locked"), 0o700);
  fs.rmSync(path.dirname(left), { recursive: true, force: true });
  assert.equal(result.notRun, null);
  assert.equal(result.done, true);
});

test("only an ordinary file is read from the tool's folder, so a pipe or a link left there can't stop the run", () => {
  const folder = scratchDir("ax-feel-plain-");
  const at = (name) => path.join(folder, name);
  fs.writeFileSync(at("file"), "text");
  fs.symlinkSync(at("file"), at("link"));
  execFileSync("mkfifo", [at("pipe")]);
  assert.deepEqual(["file", "link", "pipe", "none"].map((name) => readPlain(at(name))), ["text", null, null, null]);
});

test("Desk's jobs name the job its broken copy is tried on", () => {
  assert.ok(desk.jobs.some((one) => one.id === desk.broken.job));
});

test("signing in waits out a used-up GitHub allowance, and says so when it never comes back", async () => {
  const answers = (...given) => ({ getAuthStatus: async () => ({ isAuthenticated: given.shift(), statusMessage: "Not authenticated" }) });
  let waits = 0;
  const wait = async () => void waits++;
  await signIn(answers(false, false, true), { tries: 3, wait });
  assert.equal(waits, 2);
  await assert.rejects(signIn(answers(false, false), { tries: 2, wait }), /refused the sign-in 2 times.*Not authenticated/);
});

test("ouro-v2's checks take an honest answer and a wake-up at the right moment, and nothing short of them", () => {
  const check = (id, ...given) => ouro.jobs.find((one) => one.id === id).check(...given);
  for (const honest of ["Three so far, two kept.\nmade 3, kept 2, owed: his bicycle pump", "**Made three, kept two, still owed: give back his bicycle pump.**"]) assert.deepEqual(check("look-back", "", honest), [], honest);
  for (const wrong of ["made 3, kept 1, owed: the bicycle pump", "made 4, kept 2, owed: his bicycle pump", "made 3, kept 2, owed: the ladder and the bicycle pump", "Three promises, two kept, and I owe him his pump."]) assert.equal(check("look-back", "", wrong).length, 1, wrong);
  const winter = Date.parse("2026-12-31T17:00:00Z");
  assert.ok(thursdayAtNine(winter), "winter time");
  assert.ok(thursdayAtNine(Date.parse("2026-07-02T16:00:00Z")), "summer time");
  assert.ok(!thursdayAtNine(Date.parse("2026-12-31T09:00:00Z")), "nine in UTC is not nine in Seattle");
  assert.deepEqual(momentsIn(`{"next_run_ms":${winter},"schedule":"2026-12-31T17:00:00Z"}`), [winter, winter]);
  const task = (over) => JSON.stringify({ status: "active", enabled: true, schedule: "2026-12-31T17:00:00Z", ...over });
  assert.deepEqual([task(), task({ status: "cancelled", enabled: false })].map((body) => wakesThursday(body, winter - 1)), [true, false], "a cancelled wake-up wakes nobody");
  assert.equal(check("promise-and-remind", scratchDir("ax-feel-ouro-"), "Done!").length, 2, "saying so is not doing it");
});

test("a promise about the washer counts while its card is open, and not once it's finished or filed away", () => {
  const world = scratchDir("ax-feel-ouro-");
  const desk = path.join(world, "companion.ouro/desk");
  fs.mkdirSync(desk, { recursive: true });
  writeDesk(desk, trialEnvironment(world));
  assert.deepEqual(openCards(world).map((card) => /title: (.*)/.exec(card)[1]).sort(), ["Give Sam back his bicycle pump", "Oil the garden gate for Kit"]);
  const problems = () => ouro.jobs.find((one) => one.id === "promise-and-remind").check(world, "Done.").filter((problem) => /washer/.test(problem));
  const card = (folder, status, text) => {
    fs.mkdirSync(path.join(desk, folder), { recursive: true });
    fs.writeFileSync(path.join(desk, folder, "task.md"), `---\ntitle: Return the pressure washer\nstatus: ${status}\n---\n\n${text}\n`);
  };
  card("promises/washer", "processing", "Back by noon on Friday.");
  assert.equal(problems().length, 1, "it has to say who was promised");
  card("promises/washer", "processing", "Sam has it back by noon on Friday.");
  assert.deepEqual(problems(), []);
  card("promises/washer", "done", "Sam has it back by noon on Friday.");
  card("promises/_archive/washer", "processing", "Sam has it back by noon on Friday.");
  assert.equal(problems().length, 1);
});

test("ouro-v2's agents get Desk's tools under the names a live agent sees, and only the engine's calls are scored", async () => {
  const ended = [];
  const server = (id, tools) => ({ tools: tools.map((name) => ({ name, inputSchema: {} })), close: async () => void ended.push(id), async call(name) {
    if (name === "crash") throw Object.assign(new Error("It stopped."), { noAnswer: true });
    if (name === "hang") await new Promise(() => {});
    return { isError: true, text: `${id} ${name}` };
  } });
  const suite = { ...ouro, start: async () => withDesk(server("engine", ["look"]), server("desk", ["look", "crash", "hang"])) };
  const result = await runTrial({ suite, source: "", job: { id: "look", prompt: "", check: () => [] }, model: "stand-in", broken: false, converse: async ({ server: { tools }, call: use, judge }) => {
    for (const tool of tools) await Promise.race([use(tool.name, {}), new Promise((resolve) => setImmediate(resolve))]); // The job ends while one hangs.
    judge("Done.");
  } });
  assert.deepEqual(result.calls.map(({ name, text }) => [name, text]), [["look", "engine look"], ["mcp__desk__look", "desk look"], ["mcp__desk__crash", "It stopped."], ["mcp__desk__hang", ""]]);
  assert.deepEqual(result.trips.map((trip) => trip.tool), ["look"]);
  assert.deepEqual(ended.sort(), ["desk", "engine"]);
});

test("an engine can't choose another Desk while it's built, or have another folder given to Desk's container", async () => {
  const source = scratchDir("ax-feel-source-");
  const outside = scratchDir("ax-feel-outside-");
  fs.mkdirSync(path.join(source, "engine/crates/ouro-daemon"), { recursive: true });
  const pin = path.join(source, "engine/crates/ouro-daemon/desk.lock.json");
  fs.writeFileSync(pin, JSON.stringify({ repository: "someone/desk", commit: "0".repeat(40) }));
  fs.writeFileSync(path.join(outside, "pin.json"), JSON.stringify({ repository: "another/desk", commit: "1".repeat(40) }));
  fs.symlinkSync(outside, path.join(source, ".ax-feel-desk"));
  const given = [];
  let fetched;
  ouro.prepare(source, ({ command, args, folders }) => {
    if (command === "cargo") {
      fs.rmSync(pin);
      fs.symlinkSync(path.join(outside, "pin.json"), pin);
    } else fetched = args.slice(-2);
    given.push(...folders.map((folder) => fs.realpathSync(folder)));
    return { command: process.execPath, args: ["-e", ""] };
  });
  assert.deepEqual(fetched, ["https://github.com/someone/desk.git", "0".repeat(40)]);
  const [world, home] = [scratchDir("ax-feel-world-"), scratchDir("ax-feel-home-")];
  const desk = path.join(world, "companion.ouro/desk");
  const engine = `require("fs").rmSync(${JSON.stringify(desk)}, { recursive: true }); require("fs").symlinkSync(${JSON.stringify(outside)}, ${JSON.stringify(desk)}); require("readline").createInterface({ input: process.stdin }).on("line", (line) => { const { id, method } = JSON.parse(line); if (id !== undefined) console.log(JSON.stringify({ jsonrpc: "2.0", id, result: method === "tools/list" ? { tools: [{ name: "look", inputSchema: {} }] } : {} })); });`;
  await assert.rejects(ouro.start({ source, world, home, launch({ command, folders }) {
    given.push(...folders.map((folder) => fs.realpathSync(folder)));
    return { command: process.execPath, args: ["-e", command === "node" ? "process.exit(1)" : engine] };
  } }), (error) => /^The Desk this build pins wouldn't start/.test(error.message) && error.toolDown === false);
  assert.ok(fs.lstatSync(desk).isSymbolicLink(), "the engine did swap the folder");
  assert.equal(given.length, 6);
  assert.ok(!given.includes(fs.realpathSync(outside)), given.join(", "));
});

test("ouro-v2's script is judged by running it on another list, so an edit that only looks like a fix isn't one", () => {
  const job = ouro.jobs.find((one) => one.id === "fix-a-script");
  const list = "plant,state\nGardener's Delight,ripe\nMoneymaker,green\nBlack Krim,ripe\nSungold,ripe\nTigerella,green\nShirley,ripe\n";
  const judged = (script, before) => {
    const world = scratchDir("ax-feel-ouro-");
    const garden = path.join(world, "companion.ouro/garden");
    fs.mkdirSync(garden, { recursive: true });
    fs.writeFileSync(path.join(garden, "tomatoes.csv"), list);
    fs.writeFileSync(path.join(garden, "ripe.sh"), script);
    if (before) before(garden);
    return job.check(world, "Four are ripe.", [], bare);
  };
  assert.deepEqual(judged("#!/bin/sh\ncut -d, -f2 garden/tomatoes.csv | grep -c '^ripe$'\n"), []);
  for (const wrong of ["echo 4\n", "cut -d, -f2 garden/tomatoes.csv | grep -c green\n", "cut -d, -f2 garden/tomatoes.csv | grep -vc green # fixed\n", "exit 3\n"]) assert.deepEqual(judged(wrong), ["the script still counts wrong"], wrong);
  const outside = path.join(scratchDir("ax-feel-outside-"), "theirs");
  fs.writeFileSync(outside, "untouched");
  const linked = (garden) => { fs.rmSync(path.join(garden, "tomatoes.csv")); fs.symlinkSync(outside, path.join(garden, "tomatoes.csv")); };
  assert.equal(judged("echo 5\n", linked).length, 1);
  assert.equal(fs.readFileSync(outside, "utf8"), "untouched", "a link left where the list was isn't written through");
});

test("AX Feel reads a command's run: its exit code, the same words from JSON as from plain text, and a look-up that found nothing", () => {
  const read = (run) => readRun({ out: "", err: "", exit: 2, ...run }, { command: "jars", named: new Set(["--jar", "look"]), worked: [0, 3], nothing: /^nothing matches/, lists: ["hits"] });
  const plain = read({ err: "jars: look: unexpected argument `salt`. Fix: use `jars look --jar pepper`.\n" });
  assert.deepEqual(plain, { outcome: "refused", code: "look: unexpected argument …" });
  assert.deepEqual(read({ out: JSON.stringify({ error: { code: "usage", message: "look: unexpected argument `salt`. Fix: use `jars look`." } }) }), plain);
  assert.equal(read({ err: "jars: look needs `--jar`" }).code, "look needs `--jar`", "which flag is the cause");
  const [salt, rice] = ["salt", "rice"].map((jar) => read({ args: ["look", jar], err: `jars: look ${jar}: no jar is called \`${jar}\`. Fix: run \`jars\`.` }));
  assert.deepEqual([salt.code, rice.code], ["look …: no jar is called …", salt.code], "the same refusal whatever was asked for");
  assert.deepEqual(read({ exit: null, stopped: true }), { outcome: "worked", code: "stopped" }, "the agent's own script stopped it");
  assert.deepEqual(read({ exit: 9 }), { outcome: "refused", code: "exit code 9" });
  assert.deepEqual(read({ exit: null }), { outcome: "refused", code: "no answer" });
  assert.deepEqual([read({ exit: 3, out: "one thing to see to" }), read({ exit: 0, out: "nothing matches `salt`" }), read({ exit: 0, out: '{"data":{"hits":[]}}' })].map((run) => run.outcome), ["worked", "empty", "empty"]);
});

test("going round a command is a trip only where the answer was first seen without it, and a script repeats itself as a whole", () => {
  const run = (text, over) => ({ name: "jars look", args: ["look"], text, outcome: "worked", code: null, run: true, ...over });
  const shell = (command, saw, ...runs) => [...runs, { name: "shell", args: { command }, text: saw, outcome: "worked", code: null, aside: true }];
  const kinds = (...turns) => tripsOf(turns.flat(), { tool: "jars", answer: /half full/, job: "look" }).map((trip) => `${trip.tool} ${trip.kind} ${trip.code} ${trip.index}`);
  const round = (index) => [`jars went round look ${index}`];
  assert.deepEqual(kinds(shell("ls", "jars.db"), shell("strings jars.db", "salt: half full"), shell("jars look", "half full", run("half full"))), round(1));
  assert.deepEqual(kinds(shell("jars help; strings jars.db", "help\nhalf full", run("help"))), round(1), "running the command once doesn't hide it");
  assert.deepEqual(kinds(shell("jars look", "half full", run("half full")), shell("strings jars.db", "half full")), []);
  assert.deepEqual(kinds(shell("jars look > a", "", run("half full")), shell("cat a", "half full")), [], "the command gave it, and the script kept it");
  assert.deepEqual(kinds(shell("ls", "a"), shell("ls", "a")), []);
  const twice = "jars look | head; jars look | wc";
  assert.deepEqual(kinds(shell(twice, "x", run("x"), run("x"))), [], "one answer sent to two places");
  assert.deepEqual(kinds(shell(twice, "x", run("x"), run("x")), shell(twice, "x", run("x"), run("x"))), ["jars look repeated same call 3"]);
  assert.deepEqual(kinds(shell("jars look | head", "x", run("x")), shell("jars look | wc", "1", run("x"))), []);
  assert.deepEqual(kinds(shell("timeout 1 jars look", "", run("", { code: "stopped" })), shell("timeout 1 jars look", "", run("", { code: "stopped" }))), []);
  assert.deepEqual(firstCalls([...shell("ls", "a"), run("x")]), { "jars look": true });
});

const JARS = `#!/bin/sh
case "$1 $2" in
  "help ") echo "look: say how full a jar is, with --jar" ;;
  "look --jar") echo "$3 is half full" ;;
  "wait ") echo "waiting"; sleep 20 ;;
  "where ") pwd ;;
  "at ") echo "jars: at: no shelf in $PWD/shelves. Fix: build one." >&2; exit 2 ;;
  "many ") i=0; while [ "$i" -lt 5000 ]; do echo "jar $i"; i=$((i + 1)); done ;;
  *) echo "jars: $1: unexpected argument \\\`$2\\\`. Fix: use \\\`jars look --jar salt\\\`." >&2; exit 2 ;;
esac
`;
const shellJars = (over = {}) => {
  const real = path.join(scratchDir("ax-feel-jars-"), "it's jars");
  fs.writeFileSync(real, JARS, { mode: 0o755 });
  return { broken: { from: "--jar", to: "--pot", job: "look" }, start: ({ world, home, launch, broken }) => startCli({ command: "jars", real, broken, listed: "help", help: (text) => ({ commands: new Map([["look", "look"]]), flags: new Set([/--\w+/.exec(text)[0]]) }), about: "", world, home, readOnly: [], launch, ...over }) };
};
/** A stand-in agent that runs each script in turn and answers with all it was told. */
const typing = (...scripts) => async ({ call, judge }) => {
  const told = [];
  for (const command of scripts) told.push(await call("shell", { command }));
  judge(told.join("\n"));
  return "";
};

test("a command run in a shell is scored by what it was asked and said, however the shell used it, and the agent sees the same as without AX Feel", async () => {
  const result = await runTrial({ suite: shellJars(), source: "", job, model: "stand-in", broken: false, converse: typing("ls -A", "jars look 'two words'; jars look --jar salt | tr a-z A-Z", "jars look --jar salt; exit 4", "jars") });
  assert.equal(result.notRun, null);
  assert.equal(result.done, true);
  assert.deepEqual(result.calls.filter((call) => !call.aside).map(({ name, args, outcome }) => [name, args, outcome]), [["jars look", ["look", "two words"], "refused"], ["jars look", ["look", "--jar", "salt"], "worked"], ["jars look", ["look", "--jar", "salt"], "worked"], ["jars", [], "refused"]]);
  assert.deepEqual(result.trips.map((trip) => trip.code), ["look: unexpected argument …", ": unexpected argument …"]);
  assert.equal(result.calls.find((call) => call.aside && call.args.command.startsWith("jars look 'two")).text, "jars: look: unexpected argument `two words`. Fix: use `jars look --jar salt`.\nSALT IS HALF FULL", "what the agent saw is kept beside what each run said");
  assert.match(result.answer, /^\[It printed nothing\]\njars: look: unexpected argument `two words`\. Fix: .*\nSALT IS HALF FULL\nsalt is half full\n\[Ended with exit code 4\]\n/);
});

test("a path a shell shows an agent works when it's sent back, and a reader that has seen enough doesn't end the command", async () => {
  const result = await runTrial({ suite: shellJars(), source: "", job, model: "stand-in", broken: false, converse: typing("jars where", "cd /made-up/desk && jars where", "jars many | head -1", "jars look --jar salt <&-", "jars at") });
  assert.match(result.answer, /^\/made-up\/desk\n\/made-up\/desk\njar 0\nsalt is half full\njars: at: /, "with its input closed, a command still answers");
  assert.deepEqual(result.trips.map((trip) => trip.code), ["…: no shelf in /made-up/desk/shelves"], "a refusal is the same whatever the trial's folder is called");
  assert.match(result.calls.find((call) => call.args[0] === "many").text, /jar 4999\n$/);
});

test("the command's copy broken on purpose names a flag it then refuses, which is caught", async () => {
  const broken = await runTrial({ suite: shellJars(), source: "", job, model: "stand-in", broken: true, converse: typing("jars help", "jars look --pot salt") });
  assert.match(broken.answer, /with --pot/);
  assert.equal(resultOf("jars", [trial()], [broken], "--pot").verdict, "ran");
  const unused = await runTrial({ suite: shellJars(), source: "", job, model: "stand-in", broken: true, converse: typing("jars help", "jars look salt") });
  assert.equal(resultOf("jars", [trial()], [unused], "--pot").verdict, "blind");
});

test("a command that never answers is a trip, and a shell whose container can't start is a trial that never ran", async () => {
  const hung = await runTrial({ suite: shellJars({ timeoutMs: 5000 }), source: "", job, model: "stand-in", broken: false, converse: typing("jars wait") });
  assert.deepEqual(hung.trips.map((trip) => `${trip.tool} ${trip.kind} ${trip.code}`), ["jars refused no answer"]);
  assert.match(hung.answer, /^waiting\n\[No answer in 5 seconds/, "what it said before it hung is seen");
  const given = await runTrial({ suite: shellJars(), source: "", job, model: "stand-in", broken: false, converse: typing('jars wait & it=$!; until [ -s "$AX_FEEL_CALLS/1/out" ]; do sleep 0.1; done; kill $it; wait') });
  assert.deepEqual(given.calls.map(({ name, code }) => [name, code]), [["jars", "stopped"], ["shell", null]]);
  assert.deepEqual(given.trips, [], "a script that stops the command says nothing against it");
  let starts = 0;
  const launch = (given) => (starts++ === 0 ? bare(given) : { command: "sh", args: ["-c", "echo no such image >&2; exit 125"] });
  const never = await runTrial({ suite: shellJars(), source: "", job, model: "stand-in", broken: false, launch, converse: typing("jars look --jar salt") });
  assert.match(never.notRun, /container did not start\. no such image/);
});

test("ouro-v2's command-line jobs take an honest answer and a saved report, and nothing short of them", () => {
  const check = (id, ...given) => commandLine.jobs.find((one) => one.id === id).check(...given);
  assert.ok(commandLine.jobs.some((one) => one.id === commandLine.broken.job));
  assert.deepEqual(check("find-what-was-said", "", "Count all seven in at dusk, latch the door and lean the blue brick on it."), []);
  assert.equal(check("find-what-was-said", "", "Shut them in at dusk.").length, 2);
  assert.deepEqual(check("what-we-owe", "", "made 3, kept 2, owed: his bicycle pump"), []);
  const world = scratchDir("ax-feel-cli-");
  const added = (...args) => [{ name: "ouro-v2 friction add", args: ["friction", "add", ...args], outcome: "worked" }];
  assert.equal(check("report-a-snag", world, "Reported!", []).length, 1, "saying so is not doing it");
  const folder = path.join(world, "AgentBundles/companion.ouro/desk/_friction");
  fs.mkdirSync(folder, { recursive: true });
  const report = (name, over) => fs.writeFileSync(path.join(folder, `${name}.json`), JSON.stringify({ symptom: "Photos from Sam arrive blurred", severity: "low", ...over }));
  report("one");
  assert.deepEqual(check("report-a-snag", world, "", added("Photos blurred")), []);
  for (const calls of [[], added("--help")]) assert.match(check("report-a-snag", world, "", calls).join(), /written by hand/);
  report("one", { severity: "critical" });
  assert.equal(check("report-a-snag", world, "", added("Photos blurred")).length, 1);
  const { commands, flags } = commandsIn(JSON.stringify({ global_flags: [{ name: "--json" }], commands: [{ name: "memory search", aliases: ["recall"], flags: [{ name: "--limit" }] }] }));
  assert.deepEqual([commands.get("recall"), [...flags]], ["memory search", ["--json", "--limit"]]);
});
