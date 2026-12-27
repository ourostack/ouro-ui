import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { startMcp, trialEnvironment } from "./mcp.mjs";
import { firstCalls, findingsOf, readReply, resultOf, summaryOf, tripsOf } from "./score.mjs";
import { runTrial, signIn } from "./run.mjs";
import desk from "./tools/desk/suite.mjs";

const call = (name, args, outcome = "worked", code = null) => ({ name, args, text: outcome, outcome, code });
const trial = (over = {}) => {
  const calls = over.calls ?? [];
  return { job: "look", model: "m", broken: false, done: true, problems: [], answer: "", wish: "", notRun: null, calls, trips: tripsOf(calls), ...over };
};
const refused = () => trial({ calls: [call("look", { jar: "salt" }, "refused", "no_such_jar"), call("look", { shelf: "top", jar: "salt" })] });
const caught = trial({ broken: true, calls: [call("look", {}, "refused", "jar_missing")] });

test("AX Feel reads a reply: an error's code, an error's words without their values, an empty look-up, and a reply that worked", () => {
  assert.deepEqual(readReply({ isError: true, text: '{"status":"error","code":"no_such_jar","message":"x"}' }), { outcome: "refused", code: "no_such_jar" });
  assert.deepEqual(readReply({ isError: false, text: '{"status":"error","code":"soft"}' }), { outcome: "refused", code: "soft" });
  assert.equal(readReply({ isError: true, text: 'no column "a1" in 7 tables' }).code, readReply({ isError: true, text: 'no column "b2" in 9 tables' }).code);
  assert.deepEqual(readReply({ isError: false, text: '{"results":[],"note":"empty topic"}' }), { outcome: "empty", code: "empty topic" });
  assert.deepEqual(readReply({ isError: false, text: '{"results":[1]}' }), { outcome: "worked", code: null });
  assert.deepEqual(readReply({ isError: false, text: "plain words" }), { outcome: "worked", code: null });
});

test("AX Feel's trips: refused, repeated word for word, and given up on, but not a tool that worked in the end", () => {
  const kinds = (calls) => tripsOf(calls).map((trip) => trip.kind);
  assert.deepEqual(kinds([call("look", { a: 1 }, "refused", "x"), call("look", { a: 2 })]), ["refused"]);
  assert.deepEqual(kinds([call("look", { a: 1 }, "refused", "x")]), ["refused", "gave up"]);
  assert.deepEqual(kinds([call("look", { a: 1 }), call("look", { a: 1 })]), ["repeated"]);
  assert.deepEqual(kinds([call("look", { a: 1 }), call("other", {}), call("look", { a: 1 })]), []);
  assert.deepEqual(firstCalls([call("look", {}, "empty", "x"), call("look", {}), call("other", {})]), { look: false, other: true });
});

test("the same trip in two trials is a finding with what was sent and what came back; in one trial it isn't, however often", () => {
  assert.deepEqual(findingsOf("jars", [trial({ calls: [call("look", { a: 1 }, "refused", "x"), call("look", { a: 2 }, "refused", "x"), call("look", { a: 3 })] })]), []);
  const [finding, ...rest] = findingsOf("jars", [refused(), refused(), trial()]);
  assert.deepEqual(rest, []);
  assert.deepEqual([finding.tool, finding.kind, finding.code, finding.trials, finding.of], ["look", "refused", "no_such_jar", 2, 3]);
  assert.equal(finding.examples[0].sent, '{"jar":"salt"}');
  assert.equal(finding.id, findingsOf("jars", [refused(), refused()])[0].id, "a finding keeps its id from run to run");
  const undone = findingsOf("jars", [trial({ done: false, problems: ["no"] }), trial({ done: false, problems: ["no"] })]);
  assert.deepEqual([undone[0].kind, undone[0].code], ["not done", "look"]);
});

test("a run whose copy broken on purpose isn't caught is blind, and one whose trials never ran is incomplete, never a pass", () => {
  assert.equal(resultOf("jars", [trial()], [caught]).verdict, "ran");
  const blind = resultOf("jars", [trial()], [trial({ broken: true })]);
  assert.equal(blind.verdict, "blind");
  assert.match(summaryOf(blind), /nothing here counts as a pass/);
  const never = trial({ notRun: "rate limit", done: false });
  assert.equal(resultOf("jars", [never], [caught]).verdict, "incomplete");
  assert.equal(resultOf("jars", [trial()], [never]).verdict, "incomplete");
  assert.equal(resultOf("jars", [trial(), never], [caught]).verdict, "incomplete");
  assert.equal(resultOf("jars", [...Array(8).fill(trial()), never], [caught]).verdict, "ran");
});

test("the result counts each tool's first calls and all its calls, as real use is counted", () => {
  const result = resultOf("jars", [refused(), trial({ calls: [call("look", {})] })], [caught]);
  assert.deepEqual(result.tools.look, { trials: 2, firstCallFailed: 1, calls: 3, refused: 1, empty: 0 });
  assert.match(summaryOf(result), /\| look \| 2 \| 1 \| 3 \| 1 \| 0 \|/);
});

const jars = {
  broken: { from: "jar", to: "pot", job: "look" },
  start: ({ world, home }) => startMcp({ command: process.execPath, args: [fileURLToPath(new URL("./fixture-server.mjs", import.meta.url))], cwd: world, env: trialEnvironment(home) }),
};
const job = { id: "look", prompt: "How full is the salt?", check: (_world, answer) => (/half full/.test(answer) ? [] : ["wrong"]) };
/** A stand-in agent that sends what each listed argument asks for, by name. */
const obedient = async ({ server, call: use, judge }) => {
  const names = Object.keys(server.tools[0].inputSchema.properties);
  judge(await use("look", Object.fromEntries(names.map((name) => [name, name === "shelf" ? "top" : "salt"]))));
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
  assert.deepEqual(broken.trips.map((trip) => `${trip.kind} ${trip.code}`), ["refused jar_missing", "gave up jar_missing"]);
  assert.equal(broken.done, false);
  const start = ({ world }) => startMcp({ command: process.execPath, args: ["-e", "process.exit(3)"], cwd: world, env: {} });
  const never = await runTrial({ suite: { ...jars, start }, source: "", job, model: "stand-in", broken: false, converse: obedient });
  assert.match(never.notRun, /ended with 3/);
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
