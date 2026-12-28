import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import { scratchDir } from "../scratch.mjs";
import { bare, contained, readPlain, runOnce, startMcp, trialEnvironment } from "./mcp.mjs";
import { argumentNames, firstCalls, findingsOf, readReply, resultOf, summaryOf, tripsOf } from "./score.mjs";
import { runTrial, signIn } from "./run.mjs";
import desk, { saysThursday } from "./tools/desk/suite.mjs";
import ouro, { momentsIn, openFor, thursdayAtNine, wakesThursday } from "./tools/ouro-v2/suite.mjs";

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
  const promise = (over) => JSON.stringify({ origin: { friendId: "friend-sam" }, status: "pending", ...over });
  assert.deepEqual([promise(), promise({ origin: { friendId: "friend-nora" } }), promise({ status: "fulfilled" }), promise({ status: "kept", closedAt: "2026-12-27T12:00:00Z" })].map(openFor), ["friend-sam", "friend-nora", null, null]);
  const winter = Date.parse("2026-12-31T17:00:00Z");
  assert.ok(thursdayAtNine(winter), "winter time");
  assert.ok(thursdayAtNine(Date.parse("2026-07-02T16:00:00Z")), "summer time");
  assert.ok(!thursdayAtNine(Date.parse("2026-12-31T09:00:00Z")), "nine in UTC is not nine in Seattle");
  assert.deepEqual(momentsIn(`{"next_run_ms":${winter},"schedule":"2026-12-31T17:00:00Z"}`), [winter, winter]);
  const task = (over) => JSON.stringify({ status: "active", enabled: true, schedule: "2026-12-31T17:00:00Z", ...over });
  assert.deepEqual([task(), task({ status: "cancelled", enabled: false })].map((body) => wakesThursday(body, winter - 1)), [true, false], "a cancelled wake-up wakes nobody");
  assert.equal(check("promise-and-remind", scratchDir("ax-feel-ouro-"), "Done!").length, 2, "saying so is not doing it");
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
