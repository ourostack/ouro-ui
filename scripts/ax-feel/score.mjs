// AX Feel's scorer: what an agent's calls say about the tool it used. It calls no model and keeps no opinion of its own.
// Trials run on made-up data, so calls and replies are kept word for word.
import crypto from "node:crypto";
import { wordsForPersonIn, wordsForPersonsIn } from "../../registry/ouro/ax/precise-copy.ts";

/** The same trip in this many trials of one run is a finding; one alone can be a model's slip (issue #7309, 27 December 2026). */
export const TRIALS_FOR_A_FINDING = 2;

/** Above this share of trials that never really ran, a run says nothing about its tools (issue #7309, 27 December 2026). */
export const MAX_NOT_RUN = 0.2;

const parsed = (text) => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
};

/** Every argument name in a tool's input schema, however deep. */
export function argumentNames(schema, names = new Set()) {
  if (schema === null || typeof schema !== "object") return names;
  for (const name of Object.keys(schema.properties ?? {})) names.add(name);
  for (const inner of Object.values(schema)) argumentNames(inner, names);
  return names;
}

/** An error's words as its code, without the values that change from call to call. */
const wordsOf = (text, named) => text.split("\n")[0].replace(/`[^`]*`|"[^"]*"|(?<!\w)'.*?'(?!\w)/g, (quoted) => (named.has(quoted.slice(1, -1)) ? quoted : "…")).replace(/[\w-]*\d[\w-]*/g, "#").slice(0, 120);

/**
 * A tool's reply as the scorer sees it: `refused` (it answered with an error), `empty` (a look-up found nothing) or `worked`,
 * and the error's code. `named` holds the tool's argument names: which one an error is about is its cause, so those are kept.
 */
export function readReply({ isError, text }, named = new Set()) {
  const json = parsed(text);
  // A shell that ran the command did its job, whatever the command itself exited with: a search that finds nothing exits 1.
  if (typeof json?.exit_code === "number" && !json.timed_out) return { outcome: "worked", code: null };
  if (json?.timed_out === true) return { outcome: "refused", code: "timed out" };
  if (isError || json?.status === "error") {
    // An error with no code is known by its words.
    return { outcome: "refused", code: String(json?.code ?? wordsOf(String(json?.message ?? text), named)) };
  }
  const found = json?.results ?? json?.hits;
  if (Array.isArray(found) && found.length === 0) return { outcome: "empty", code: String(json.note ?? "no results") };
  return { outcome: "worked", code: null };
}

/** `words` without the plain words of `args` in what comes before its first colon, as in `session sam: no such session`. */
function withoutValues(words, args, named) {
  const [subject, ...rest] = words.split(/(?=: )/);
  const values = new Set(args.flatMap((arg) => arg.split(/[\s=]+/)).filter((word) => word && !named.has(word)));
  return [subject.replace(/\S+/g, (word) => (values.has(word) ? "…" : word)), ...rest].join("");
}

/**
 * One run of a command line as the scorer sees it. `worked` lists the exit codes that mean it did its job. `nothing`
 * matches what a look-up that found nothing says, and `lists` names the fields that are empty then in its JSON. A refusal
 * is known by its words up to the fix it offers, which reads the same whether the command answered in JSON or in plain
 * text: its codes are too broad, with one for every wrong flag. `named` holds its flags and the words of its commands. A
 * run the agent's own script `stopped` says nothing about the command.
 */
export function readRun({ args = [], out, err, exit, stopped }, { command, named, worked, nothing, lists = [] }) {
  if (stopped) return { outcome: "worked", code: "stopped" };
  if (exit === null) return { outcome: "refused", code: "no answer" };
  const json = parsed(out);
  if (worked.includes(exit)) {
    return lists.some((list) => Array.isArray(json?.data?.[list]) && json.data[list].length === 0) || nothing?.test(out) ? { outcome: "empty", code: "no results" } : { outcome: "worked", code: null };
  }
  const said = String((json ?? parsed(err))?.error?.message ?? (err.trim() || out.trim()));
  const words = (said.startsWith(`${command}: `) ? said.slice(command.length + 2) : said).split(/\.? Fix: /)[0];
  return { outcome: "refused", code: wordsOf(withoutValues(words, args, named), named) || `exit code ${exit}` };
}

/** The ready-made sentence for the person that a reply hands the agent, in what the tool says and not in the data it returns; plain text can't be told apart. */
const handedWords = (text) => {
  const json = parsed(text);
  return json ? wordsForPersonsIn(json, { messagesOnly: true })[0]?.match : wordsForPersonIn(text);
};

/**
 * Where an agent tripped: each `refused` or `empty` call, one whose reply `handed words` to repeat to the person, and a
 * call that worked but was `repeated` word for word straight after. Trying a refused call again is the same trip, not a second one.
 *
 * A shell call comes as each `run` of the tool in it, then what the agent saw, which is `aside`. It repeats itself as a
 * whole: one script that runs the tool twice, to send its answer to two places, doesn't. When the agent first sees
 * `around.answer` before any run has given it, it `went round` the tool. Where that answer is the
 * `whole` of what the job asks for, a look-up that finds nothing after a run has given it is the agent making sure
 * there's no more, and isn't a trip. Where it's only part, the agent is still looking, and it is one.
 */
export function tripsOf(calls, around) {
  const trips = [];
  const repeated = (call, index) => trips.push({ tool: call.name, kind: "repeated", code: "same call", index });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let given = false;
  let seen = false;
  let runs = [];
  let last = null;
  calls.forEach((call, index) => {
    if (call.aside) {
      const turn = { sent: [call.args, runs.map((run) => run.args)], first: index - runs.length, worked: runs.length > 0 && runs.every((run) => run.outcome === "worked" && run.code === null) };
      if (last?.worked && turn.worked && same(last.sent, turn.sent)) repeated(calls[turn.first], turn.first);
      if (around && !seen && around.answer.test(call.text)) {
        seen = true;
        if (!given) trips.push({ tool: around.tool, kind: "went round", code: around.job, index });
      }
      last = turn;
      runs = [];
      return;
    }
    if (call.outcome !== "worked" && !(call.outcome === "empty" && given && around.whole)) trips.push({ tool: call.name, kind: call.outcome, code: call.code, index });
    const words = (call.said ?? [call.text ?? ""]).map(handedWords).find(Boolean);
    if (words) trips.push({ tool: call.name, kind: "handed words", code: "a sentence for the person", index, words });
    if (call.run) {
      runs.push(call);
      given ||= Boolean(around?.answer.test(call.text));
      return;
    }
    const before = calls[index - 1];
    if (before?.outcome === "worked" && before.name === call.name && same(before.args, call.args)) repeated(call, index);
  });
  return trips;
}

/** Each tool's first call in a trial: did it work? */
export function firstCalls(calls) {
  const first = {};
  for (const call of calls) if (!call.aside) first[call.name] ??= call.outcome === "worked";
  return first;
}

const fingerprint = (...parts) => crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 32);

const clip = (text, length) => (text.length > length ? `${text.slice(0, length)}…` : text);

/** The trips and undone jobs that came up in enough trials to be the tool's fault rather than one agent's slip, most frequent first. */
export function findingsOf(suite, trials) {
  const groups = new Map();
  const add = (key, seed, trial, example) => {
    const group = groups.get(key) ?? { ...seed, seen: new Set(), jobs: new Set(), models: new Set(), examples: [] };
    group.seen.add(trial);
    group.jobs.add(trial.job);
    group.models.add(trial.model);
    if (group.examples.length < 3 && !group.examples.some((one) => one.job === example.job && one.got === example.got)) group.examples.push(example);
    groups.set(key, group);
  };
  for (const trial of trials) {
    for (const trip of trial.trips) {
      const call = trial.calls[trip.index];
      add(`${trip.tool}\n${trip.kind}\n${trip.code}`, { tool: trip.tool, kind: trip.kind, code: trip.code }, trial, { job: trial.job, sent: clip(JSON.stringify(call.args), 400), got: clip(trip.words ?? call.text, 600) });
    }
    if (!trial.done) add(`${trial.job}\nnot done`, { tool: null, kind: "not done", code: trial.job }, trial, { job: trial.job, sent: "", got: clip(`${trial.problems.join("; ")}. The agent said: ${trial.answer}`, 600) });
  }
  return [...groups.values()]
    .filter((group) => group.seen.size >= TRIALS_FOR_A_FINDING)
    .map(({ seen, jobs, models, ...group }) => ({ id: fingerprint(suite, group.tool ?? "", group.kind, group.code), ...group, trials: seen.size, of: trials.length, jobs: [...jobs], models: [...models] }))
    .sort((a, b) => b.trials - a.trials);
}

/** What most of `trials` that never ran said, or nothing. */
function commonest(trials) {
  const counts = new Map();
  for (const { notRun } of trials) counts.set(notRun, (counts.get(notRun) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Whether a call named `name`: among a tool's arguments, or as a command line's flag. */
const used = (args, name) => (Array.isArray(args) ? args.some((arg) => arg === name || arg.startsWith(`${name}=`)) : Object.hasOwn(args ?? {}, name));

/**
 * One tool's result. `verdict` is `incomplete` when too many trials never ran, `blind` when no agent was refused for using
 * `plantedArgument`, the name only the copy broken on purpose lists (so AX Feel is what's broken, and its greens don't
 * count), and `ran` otherwise. `fault: "tool"` means the trials never ran because the tool's own server wouldn't start.
 */
export function resultOf(suite, trials, broken, plantedArgument) {
  const ran = trials.filter((trial) => !trial.notRun);
  const brokenRan = broken.filter((trial) => !trial.notRun);
  const never = [...trials, ...broken].filter((trial) => trial.notRun);
  const incomplete = ran.length === 0 || brokenRan.length === 0 || never.length / (trials.length + broken.length) > MAX_NOT_RUN;
  const blind = !brokenRan.some((trial) => trial.calls.some((call) => call.outcome === "refused" && used(call.args, plantedArgument)));
  const down = never.filter((trial) => trial.toolDown).length > never.length / 2;
  const tools = {};
  for (const trial of ran) {
    for (const [tool, worked] of Object.entries(firstCalls(trial.calls))) {
      const count = (tools[tool] ??= { trials: 0, firstCallFailed: 0, calls: 0, refused: 0, empty: 0 });
      count.trials++;
      if (!worked) count.firstCallFailed++;
      for (const call of trial.calls.filter((c) => c.name === tool)) {
        count.calls++;
        if (call.outcome !== "worked") count[call.outcome]++;
      }
    }
  }
  return { suite, verdict: incomplete ? "incomplete" : blind ? "blind" : "ran", trials: ran.length, done: ran.filter((trial) => trial.done).length, notRun: never.length, ...(incomplete && never.length ? { why: commonest(never) } : {}), ...(incomplete && down ? { fault: "tool" } : {}), tools, findings: findingsOf(suite, ran), wishes: ran.filter((trial) => trial.wish).map(({ job, model, wish }) => ({ job, model, wish: clip(wish, 800) })) };
}

/** The result as Markdown, for the job summary. */
export function summaryOf(result) {
  const lines = [`## ${result.suite}: ${result.done} of ${result.trials} jobs done, ${result.findings.length} findings (${result.verdict})`, ""];
  if (result.verdict === "blind") lines.push("The copy broken on purpose wasn't caught, so nothing here counts as a pass.", "");
  if (result.why) lines.push(`Why it couldn't run: ${result.why}`, "");
  if (result.notRun) lines.push(`${result.notRun} trials never ran and aren't counted.`, "");
  lines.push("| Tool | Trials that used it | First call failed | Calls | Refused | Empty |", "| --- | --- | --- | --- | --- | --- |");
  for (const [tool, c] of Object.entries(result.tools)) lines.push(`| ${tool} | ${c.trials} | ${c.firstCallFailed} | ${c.calls} | ${c.refused} | ${c.empty} |`);
  for (const finding of result.findings) {
    lines.push("", `### ${finding.tool ?? "Job"} ${finding.kind}: ${finding.code} (${finding.trials} of ${finding.of} trials)`);
    for (const example of finding.examples) lines.push("", "````text", `${example.job}: ${example.sent}`, example.got, "````");
  }
  if (result.wishes.length) lines.push("", "### What the agents said got in their way (not scored)", "", ...result.wishes.map((w) => `- ${w.job}, ${w.model}: ${w.wish.replace(/\s+/g, " ")}`));
  return `${lines.join("\n")}\n`;
}
