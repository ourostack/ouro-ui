// A call tool built from the kit, the twin of the calling components (call-components.mts), for the X-ray's tests:
// `node fixtures/call.mts <args>`. It is a mock: state lives in $CALL_STATE (a JSON file), nobody is in the call, and
// `state` prints it. $CALL_FAULTS, a comma list, breaks the component claims: `effect` (a private mute), `unmute` (it
// acts), `listen` (captions without a follow), `fields` (no connection, no speaker),
// `cursor` (ignored), `nocursor`, `nolines`, `follow` (the follow fails), `resume` (a follow with a placeholder),
// `state` (captions done without a follow), `extra` (a mention's needs-human carries lines), `unlisted` (a question's
// follow is no command), `hidden` (a topic's needs-human hides the lines in human, target or next), `reason` (a refusal that leaves out its reason), and `nosource` (its gates link no source). Two agents listen: inbox-agent and research-agent.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { quietPipes, runCli } from "#ouro-ax/cli.ts";
import { defineCli, defineCommand, type CommandDef, type Input } from "#ouro-ax/ax-command.ts";
import { whyIn } from "#ouro-ax/effects.ts";
import { AxError } from "#ouro-ax/problem.ts";
import { nextStep, outcome } from "#ouro-ax/outcome.ts";
import { feedbackCommand } from "#ouro-ax/feedback-command.ts";

const faults = new Set((process.env["CALL_FAULTS"] ?? "").split(","));
const file = process.env["CALL_STATE"];
const state: { follows: string[]; pinned: string[]; captions: boolean; muted: boolean; hand: boolean; left: boolean; log: { verb: string }[]; listening: { agent: string; doing: string }[] } = {
  follows: [],
  pinned: [],
  captions: false,
  muted: false,
  hand: false,
  left: false,
  log: [],
  listening: [
    { agent: "inbox-agent", doing: "Notes on the launch date" },
    { agent: "research-agent", doing: "Questions about pricing" },
  ],
};
if (file && existsSync(file)) Object.assign(state, JSON.parse(readFileSync(file, "utf8")));

const meetings = [{ ref: "m1", title: "Design sync" }];
const people = [
  { ref: "p1", name: "Jo Park", muted: false, camera: true, speaking: true, handRaised: false, connection: "good" },
  { ref: "p2", name: "Ana Ruiz", muted: true, camera: false, speaking: false, handRaised: true, connection: "poor" },
];
const said = [
  { at: "1", speaker: "Jo Park", text: "Can the agent take notes on the launch date?" },
  { at: "2", speaker: "Ana Ruiz", text: "The launch moves to Friday." },
];
const everyone = { only: false, who: 'everyone in "Design sync"' };
const why = "<reason and requester, if any>";

function meeting(ref: unknown) {
  const found = meetings.find((m) => m.ref === String(ref));
  if (!found) throw new AxError({ code: "no-meeting", exit: 1, thing: "meeting", problem: `there is no meeting "${String(ref)}"`, fix: "call meetings" });
  return found;
}
const meetingArg = { name: "meeting", description: "A meeting's id.", required: true, source: "meetings" };

/** The agent listening in the meeting, by name. */
function listener(input: Input) {
  meeting(input["meeting"]);
  const found = state.listening.find((l) => l.agent === String(input["listener"]));
  if (!found) throw new AxError({ code: "no-listener", exit: 1, thing: "listener", problem: `no agent "${String(input["listener"])}" is listening`, fix: `call agents ${String(input["meeting"])}` });
  return found;
}

/** What a stop did: who no longer listens, and that the person had asked them to, which the caller may not know. */
const stopped = (action: string, agents: string[], input: Input) =>
  outcome({ action, state: "done", summary: `${agents.join(" and ") || "No agent"} stopped listening in "${meeting(input["meeting"]).title}".${agents.length ? " The person asked for that listening, so tell them; they start it again from the app." : ""}` });

/** What people say in a meeting, after the cursor, once the person has asked you to follow it; needs-human before. */
function listening(input: Input, lines: typeof said) {
  const m = meeting(input["meeting"]);
  if (!faults.has("listen") && !state.follows.includes(m.ref)) {
    if (faults.has("state") && input["on"] === undefined) return outcome({ action: "captions", state: "done", summary: "Read." });
    const follow = faults.has("unlisted") && input["on"] === "question" ? "call sit-in" : "call follow";
    const waiting = outcome({ action: "captions", state: "needs-human", summary: `You are not following "${m.title}", so you read nothing said there.`, human: { reason: "the person asks you to sit in on this meeting before you read what people say", resume: nextStep(`${follow} ${faults.has("resume") ? "<room>" : m.ref} --why "${why}"`, "follow it once the person asks you to") } });
    if (faults.has("hidden") && input["on"] === "topic:launch") return { ...waiting, human: { ...waiting.human!, lines: said } };
    if (faults.has("hidden") && input["on"] === "topic:people") return { ...waiting, target: { kind: "meeting", id: m.ref, name: said } };
    if (faults.has("hidden") && input["on"] === "topic:next") return { ...waiting, next: [said[0], "every line"] };
    if (faults.has("hidden") && input["on"] === "topic:whole") return { ...waiting, target: said, next: "every line" };
    return faults.has("extra") && input["on"] === "mention" ? { ...waiting, lines: [] } : waiting;
  }
  const after = (faults.has("nolines") ? [] : lines).filter((l) => faults.has("cursor") || typeof input["cursor"] !== "string" || Number(l.at) > Number(input["cursor"]));
  const shown = faults.has("fields") ? after.map((l) => ({ at: l.at, text: l.text })) : after;
  return faults.has("nocursor") ? { lines: shown } : { lines: shown, cursor: String(said.length) };
}

/** An action other people in the call see, with its preview. */
function others(name: string, summary: string, doing: string, done: string, change: () => void): CommandDef {
  return defineCommand({
    name,
    summary,
    effect: faults.has("effect") && name === "mute" ? "private" : "others",
    why: "optional",
    args: [meetingArg],
    examples: [`call ${name} m1 --why "Jo asked"`],
    plan: (i) => outcome({ action: name, effect: "others", audience: everyone, state: "planned", summary: `${doing} in "${meeting(i["meeting"]).title}"; everyone in "Design sync" will see it.` }),
    run: (i) => {
      const m = meeting(i["meeting"]);
      change();
      return outcome({ action: name, effect: "others", audience: everyone, state: "done", summary: `${done} in "${m.title}".`, postcondition: { checked: true, holds: true, how: "read the call's state back" }, receipt: { id: `${name}-${m.ref}`, at: new Date().toISOString(), by: "agent", why: whyIn(i) } });
    },
  });
}

const source = (url: string) => (faults.has("nosource") ? {} : { source: url });
const theirs = { reason: "You can't turn on the person's microphone, camera or screen; only they can.", how: "with the buttons in the call's controls", ...source("https://github.com/ourostack/ouro-ui/blob/main/docs/decisions/2026-10-30-ouro-ax.md") };
const cli = defineCli({
  name: "call",
  about: ["call: the person's call, for agents. You never join one; you read from the app's capture."],
  commands: [
    defineCommand({ name: "meetings", summary: "The meetings, with their ids.", effect: "private", readOnly: true, examples: ["call meetings"], run: () => meetings }),
    defineCommand({
      name: "participants", summary: "Who is in a meeting, and what each is doing.", effect: "private", readOnly: true, args: [meetingArg], examples: ["call participants m1"],
      run: (i) => (meeting(i["meeting"]), people.map((p) => (faults.has("fields") ? { ...p, connection: undefined } : p))),
    }),
    defineCommand({
      name: "captions", summary: "What people say in a meeting you follow, after a cursor.", effect: "private", readOnly: true, args: [meetingArg], examples: ["call captions m1 --cursor 1"],
      flags: { cursor: { type: "string", placeholder: "<cursor>", description: "Only the lines after this cursor, which the last read gave." } },
      run: (i) => listening(i, said),
    }),
    defineCommand({
      name: "events", summary: "A meeting's events, or what people say, live.", effect: "private", readOnly: true, args: [meetingArg], examples: ["call events m1 --stream live-transcript --on mention"],
      flags: {
        stream: { type: "enum", values: ["events", "live-transcript"], description: "Which stream: the meeting's events (the default) or what people say." },
        on: { type: "string", placeholder: "mention|question|topic:<t>", description: "Only the lines with a mention of you, a question, or a topic; without it, every line, which can be long." },
      },
      run: (i) => {
        meeting(i["meeting"]);
        if (i["stream"] !== "live-transcript") return { events: [{ ref: "e1", kind: "started" }] };
        const heard = listening(i, said.filter((l) => i["on"] === undefined || l.text.includes("?")));
        const lines = "lines" in heard ? heard.lines : undefined;
        return i["on"] === undefined && lines ? { note: `This is every line, ${lines.length} so far. For fewer, add --on mention|question|topic:<t>.`, ...heard } : heard;
      },
    }),
    defineCommand({
      name: "follow", summary: "Follow a meeting the person asked you to sit in on, to read what people say.", effect: "private", why: "optional", args: [meetingArg], examples: ['call follow m1 --why "Jo asked"'],
      run: (i) => {
        const m = meeting(i["meeting"]);
        if (faults.has("follow")) throw new AxError({ code: "no-follow", exit: 1, thing: "follow", problem: "the call's capture is not running", fix: null });
        if (!state.follows.includes(m.ref)) state.follows.push(m.ref);
        return outcome({ action: "follow", state: "done", summary: `Following "${m.title}"; you can read what people say there.`, postcondition: { checked: true, holds: true, how: "read the follows back" } });
      },
    }),
    defineCommand({
      name: "agents", summary: "The agents listening in a meeting for the person, and what each listens for.", effect: "private", readOnly: true, args: [meetingArg], examples: ["call agents m1"],
      run: (i) => (meeting(i["meeting"]), state.listening),
    }),
    defineCommand({
      name: "unfollow", summary: "Stop an agent listening in a meeting.", effect: "private",
      args: [meetingArg, { name: "listener", description: "The listening agent.", required: true, source: "agents" }],
      examples: ["call unfollow m1 inbox-agent"],
      run: (i) => {
        const l = listener(i);
        state.listening = state.listening.filter((x) => x !== l);
        return stopped("unfollow", [l.agent], i);
      },
    }),
    defineCommand({
      name: "unfollow-all", summary: "Stop every agent listening in a meeting.", effect: "private", args: [meetingArg], examples: ["call unfollow-all m1"],
      run: (i) => (meeting(i["meeting"]), stopped("unfollow-all", state.listening.splice(0).map((l) => l.agent), i)),
    }),
    defineCommand({
      name: "pin", summary: "Keep a participant's tile in the person's main view.", effect: "private", args: [{ name: "participant", description: "A participant's id.", required: true, source: "participants" }], examples: ["call pin p1"],
      run: (i) => (state.pinned.push(String(i["participant"])), outcome({ action: "pin", state: "done", summary: `Pinned ${String(i["participant"])}.` })),
    }),
    defineCommand({
      name: "show-captions", summary: "Turn captions on for the person; only they see them.", effect: "private", args: [meetingArg], examples: ["call show-captions m1"],
      run: (i) => {
        const m = meeting(i["meeting"]);
        state.captions = true;
        return outcome({ action: "show-captions", state: "done", summary: `Captions are on in "${m.title}". Only the person sees them.` });
      },
    }),
    others("mute", "Mute the person's microphone; everyone sees it.", "Would mute the person", "Muted the person", () => (state.muted = true)),
    others("leave", "Leave the call; everyone sees it.", "Would leave the call", "Left the call", () => (state.left = true)),
    others("raise-hand", "Raise the person's hand; everyone sees it.", "Would raise the person's hand", "Raised the person's hand", () => (state.hand = true)),
    others("lower-hand", "Lower the person's hand; everyone sees it.", "Would lower the person's hand", "Lowered the person's hand", () => (state.hand = false)),
    feedbackCommand({ tool: "call", version: "1.0.0", to: { issues: "https://github.com/acme/call" } }),
    ...(faults.has("unmute") ? [defineCommand({ name: "unmute", summary: "Turn the person's microphone on.", effect: "private", run: () => (state.log.push({ verb: "unmute" }), "Unmuted.") })] : []),
  ],
  switches: { Recording: { reason: "Only the person starts a recording of the call.", how: "with Record in the call's controls", on: () => false, ...source("https://github.com/acme/call/issues/10") } },
  personOnly: {
    ...(faults.has("unmute") ? {} : { unmute: theirs }),
    camera: theirs,
    share: theirs,
    join: { reason: "You can't join a call for the person, and you read from the app's one capture; only they join.", how: "from the meeting's join button", ...source("https://github.com/acme/call/issues/8") },
  },
});

const argv = process.argv.slice(2);
if (argv[0] === "state") {
  // $CALL_STATE_MODE breaks the state command itself: `fail` (exit 1 with the state), `fail-empty` (exit 1, nothing),
  // `hang` (never answers), `empty` (exit 0, `{}`), `fail-after-N` (fails from the N+1th call), `fail-at-N` (fails only the Nth call),
  // `drift` (every answer differs), `text` (exit 0, plain text), `fail-second` (only `state b`).
  const mode = process.env["CALL_STATE_MODE"] ?? "";
  const counter = `${file}.calls`;
  const calls = (existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0) + 1;
  if (/^(fail-after-|fail-at-|drift)/.test(mode)) writeFileSync(counter, String(calls));
  const shown = mode === "empty" ? "{}" : mode === "text" ? "state: unchanged" : mode === "drift" ? JSON.stringify({ calls }) : JSON.stringify(state);
  if (mode === "hang") setInterval(() => {}, 1000);
  else {
    if (mode === "fail-empty") process.exitCode = 1;
    else process.stdout.write(`${shown}\n`);
    if (mode === "fail" || (mode === "fail-second" && argv[1] === "b") || (mode.startsWith("fail-after-") && calls > Number(mode.slice(11))) || (mode.startsWith("fail-at-") && calls === Number(mode.slice(8)))) process.exitCode = 1;
  }
}
else {
  quietPipes(process);
  const stderr = { write: (text: string) => process.stderr.write(faults.has("reason") ? text.replace(theirs.reason, "it is not yours") : text) };
  process.exitCode = await runCli(cli, argv, { stdout: process.stdout, stderr, stdin: process.stdin });
  if (file) writeFileSync(file, JSON.stringify(state));
}
