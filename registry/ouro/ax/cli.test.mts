import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { defineChecks } from "#ouro-ax/checks.ts";
import { doctorReport } from "#ouro-ax/doctor.ts";
import { dispatch, isEmptyResult, printResult, quietPipes, runCli } from "#ouro-ax/cli.ts";
import { checkOwner, defineCli, defineCommand, parse, switchStatus, type Cli, type Input, type Parsed, type RunContext } from "#ouro-ax/ax-command.ts";
import { commandManifest, helpJson } from "#ouro-ax/help.ts";
import { isGateSource, whyIn } from "#ouro-ax/effects.ts";
import { feedbackCommand } from "#ouro-ax/feedback-command.ts";
import { exampleCli as cli, exits, postMessage, resetRooms, rooms, setClock } from "#ouro-ax/example-cli.ts";
import { nextStep, outcome } from "#ouro-ax/outcome.ts";
import { wait } from "#ouro-ax/wait.ts";
import { hasAnsi, stripAnsi } from "#ouro-ax/terminal.ts";

async function run(argv: string[], stdin?: string) {
  let out = "";
  let err = "";
  const code = await runCli(cli, argv, { stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, ...(stdin === undefined ? {} : { stdin: [stdin] }) }, { topics: { refs: "how to name a room" } });
  return { code, out, err };
}
beforeEach(resetRooms);

test("one result, as text or --json", async () => {
  assert.deepEqual(await run(["rooms"]), { code: 0, out: "[abc123] Design sync\n", err: "" });
  assert.deepEqual(JSON.parse((await run(["rooms", "--json"])).out), [{ ref: "abc123", title: "Design sync" }]);
});

test("a private action says nothing was sent; an others action says who can see it", async () => {
  assert.equal((await run(["note", "abc123", "-"], "check dates\n")).out, 'Note added in "Design sync". Only you see it; nothing was sent.\n');
  const posted = await run(["post", "abc123", "Running late", "--why", "Jo asked"]);
  assert.equal(posted.code, 0);
  assert.equal(posted.out, 'Posted to "Design sync". Everyone in it can see it.\nChecked: read the room\'s last message back.\nReceipt: m1 (seen by everyone in "Design sync")\nNext: notes watch abc123 --cursor 1 --timeout 2m  (wait for a reply)\n');
});

test("messages and receipts carry the clock's time: a fixed one in tests, the real one by default", async () => {
  setClock(() => new Date("2026-10-31T09:00:00.000Z"));
  try {
    const posted = JSON.parse((await run(["post", "abc123", "Running late", "--why", "Jo asked", "--json"])).out);
    assert.equal(posted.receipt.at, "2026-10-31T09:00:00.000Z");
    assert.equal(rooms["abc123"]!.messages[0]!.at, "2026-10-31T09:00:00.000Z");
  } finally {
    setClock();
  }
  const before = Date.now();
  postMessage("abc123", "Jo Park", "On my way");
  const at = Date.parse(rooms["abc123"]!.messages[1]!.at);
  assert.ok(at >= before && at <= Date.now());
});

test("an error is one stderr line with the fix and its exit code; --json also prints the error shape", async () => {
  const r = await run(["rooms", "--limt", "5"]);
  assert.equal(r.code, 2);
  assert.equal(r.out, "");
  assert.match(r.err, /^notes: rooms.*Fix: notes rooms --limit 5\.\n$/);
  const j = await run(["note", "zzz", "x", "--json"]);
  assert.equal(j.code, 1);
  assert.equal(JSON.parse(j.out).error.fix, "notes rooms");
  assert.equal((await run(["note", "abc123", "x"])).code, 0);
});

test("a failure that is already a whole `<tool>: ...` line prints as it is, not prefixed again", async () => {
  const fails = (message: string) => defineCli({ name: "notes", about: ["a toy"], command: defineCommand({ name: "go", summary: "Fail.", effect: "private", run: () => { throw new Error(message); } }) });
  const once = async (message: string) => {
    let err = "";
    const code = await runCli(fails(message), [], { stdout: { write: () => undefined }, stderr: { write: (s) => (err += s) } });
    return { code, err };
  };
  assert.deepEqual(await once("desk: sync: the lock is held.\nFix: wait."), { code: 1, err: "desk: sync: the lock is held. Fix: wait.\n" });
  assert.equal((await once("ENOENT: no such file")).err, "notes: ENOENT: no such file.\n");
  assert.equal((await once("plain")).err, "notes: plain.\n");
});

test("an error the tool did not expect names its feedback command as the fix, when it has one", async () => {
  const broken = defineCommand({ name: "go", summary: "Fail.", effect: "private", run: () => { throw new Error("the cache is unreadable"); } });
  const feedback = feedbackCommand({ tool: "notes", version: "1", to: { issues: "https://github.com/acme/notes" } });
  const err = async (commands: Parameters<typeof defineCli>[0]["commands"] & object) => {
    let text = "";
    await runCli(defineCli({ name: "notes", about: ["a toy"], commands }), ["go"], { stdout: { write: () => undefined }, stderr: { write: (s) => (text += s) } });
    return text;
  };
  assert.equal(await err([broken, feedback]), 'notes: the cache is unreadable. Fix: notes feedback "<what you were doing when it failed>".\n');
  assert.equal(await err([broken]), "notes: the cache is unreadable.\n");
});

test("an answer with less than was asked names the feedback command as a next step, when the tool has one", async () => {
  const fresh = (state: string) => defineCommand({ name: "go", summary: "Read.", effect: "private", run: () => wait({ for: "a reply", state: "satisfied", since: "0", fresh: { state, asOf: "2026-01-01T00:00:00Z" }, next: [nextStep("notes read abc123", "the whole room")] }) });
  const feedback = feedbackCommand({ tool: "notes", version: "1", to: { issues: "https://github.com/acme/notes" } });
  const out = async (commands: Parameters<typeof defineCli>[0]["commands"] & object, args: string[] = []) => {
    let text = "";
    const exit = await runCli(defineCli({ name: "notes", about: ["a toy"], commands }), ["go", ...args], { stdout: { write: (s) => (text += s) }, stderr: { write: () => undefined } });
    return { text, exit };
  };
  const cached = await out([fresh("cached"), feedback]);
  assert.equal(cached.exit, 0);
  assert.match(cached.text, /^Next: notes read abc123 {2}\(the whole room\)\nNext: notes feedback "<what you asked for and what came back>" {2}\(this answer is cached, less than you asked for\)$/m);
  const next = JSON.parse((await out([fresh("cached"), feedback], ["--json"])).text).next;
  assert.deepEqual(next.map((n: { command: string }) => n.command), ["notes read abc123", 'notes feedback "<what you asked for and what came back>"']);
  assert.doesNotMatch((await out([fresh("live"), feedback])).text, /feedback/);
  assert.doesNotMatch((await out([fresh("cached")])).text, /feedback/);
});

test("help: the overview, a command, a topic, as text and --json; an unknown topic is usage", async () => {
  assert.match((await run(["--help"])).out, /^notes: a toy tool/);
  assert.match((await run(["help", "post"])).out, /notes post: Post a message/);
  assert.equal(JSON.parse((await run(["help", "post", "--json"])).out).name, "post");
  assert.equal(JSON.parse((await run(["help", "--json"])).out).tool, "notes");
  assert.equal((await run(["help", "refs"])).out, "how to name a room\n");
  const bad = await run(["help", "nope"]);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /Fix: notes --help\.\n$/);
});

test("--dry-run runs the plan, never run(): a planned outcome, exit 0, nothing posted", async () => {
  const r = await run(["post", "abc123", "hi", "--why", "Jo asked", "--dry-run", "--json"]);
  assert.equal(r.code, 0);
  const o = JSON.parse(r.out);
  assert.equal(o.ax, "outcome/1");
  assert.equal(o.state, "planned");
  assert.deepEqual(o.audience, { only: false, who: 'everyone in "Design sync"' });
  assert.equal(rooms["abc123"]!.messages.length, 0);
  assert.equal((await run(["post", "abc123", "hi", "--why", "x", "--dry-run"])).out, 'Would post to "Design sync". Everyone in it would see it.\n');
});

const io = () => {
  const o = { out: "", err: "" };
  return { o, io: { stdout: { write: (s: string) => (o.out += s) }, stderr: { write: (s: string) => (o.err += s) } } };
};

test("a refused or failed outcome is the one error line on stderr, its own exit; --json prints the outcome", async () => {
  const refuse = outcome({ action: "send", state: "refused", summary: "Writes are off.", error: { code: "writes-off", exit: 3, thing: "send", problem: "writes are off", fix: "t writes on" } });
  const t = defineCli({
    name: "t",
    about: ["t"],
    exits,
    commands: [
      defineCommand({ name: "send", summary: "Send.", effect: "others", run: () => refuse }),
      defineCommand({ name: "queue", summary: "Queue.", effect: "others", run: () => outcome({ action: "q", state: "uncertain", summary: "Maybe.", receipt: { id: "r", at: "t", by: "a", why: "w" }, next: [nextStep("t log", "check")] }) }),
      defineCommand({ name: "plain", summary: "No run.", effect: "private" }),
      defineCommand({ name: "boom", summary: "Throws.", effect: "private", run: () => { throw new Error("disk full"); } }),
      defineCommand({ name: "odd", summary: "Throws a string.", effect: "private", run: () => { throw "odd"; } }),
      defineCommand({ name: "two", summary: "Two stdin values.", effect: "private", args: [{ name: "a", description: "A.", stdin: true }], flags: { b: { type: "string", description: "B.", stdin: true } }, run: async (input, ctx) => [input["a"], await ctx.stdin()] }),
      defineCommand({ name: "again", summary: "Reads stdin twice.", effect: "private", args: [{ name: "a", description: "A.", stdin: true }], run: async (input, ctx) => [input["a"], await ctx.stdin()] }),
    ],
  });
  const a = io();
  assert.equal(await runCli(t, ["send", "--why", "x"], a.io), 3);
  assert.deepEqual(a.o, { out: "", err: "t: send: writes are off. Fix: t writes on.\n" });
  const b = io();
  assert.equal(await runCli(t, ["send", "--why", "x", "--json"], b.io), 3);
  assert.equal(JSON.parse(b.o.out).state, "refused");
  const c = io();
  assert.equal(await runCli(t, ["queue", "--why", "x"], c.io), 1);
  assert.equal(c.o.out, "Maybe.\nReceipt: r\nNext: t log  (check)\n");
  const d = io();
  assert.equal(await runCli(t, ["send", "--why", "x", "--dry-run"], d.io), 2);
  assert.equal(d.o.err, "t: send --dry-run: this command has no preview, so nothing was done.\n");
  const e = io();
  assert.equal(await runCli(t, ["plain"], e.io), 1);
  assert.match(e.o.err, /plain: this command has no run\(\) in its definition\./);
  const f = io();
  assert.equal(await runCli(t, ["boom", "--json"], f.io), 1);
  assert.equal(f.o.err, "t: disk full.\n");
  assert.equal(JSON.parse(f.o.out).error.code, "error");
  const g = io();
  assert.equal(await runCli(t, ["odd"], g.io), 1);
  assert.equal(g.o.err, "t: odd.\n");
  const h = io();
  assert.equal(await runCli(t, ["two", "-", "--b", "-"], { ...h.io, stdin: ["x"] }), 2);
  assert.match(h.o.err, /only one "-" \(stdin\) per command, and a and b both ask for it/);
  const i = io();
  assert.equal(await runCli(t, ["again", "-"], { ...i.io, stdin: [new TextEncoder().encode("x\n")] }), 2);
  assert.match(i.o.err, /stdin was already read/);
  const j = io();
  assert.equal(await runCli(t, ["two"], j.io), 0);
  assert.deepEqual(JSON.parse(j.o.out), [null, ""]);
});

test("a wait prints what happened or how to resume, with its state's exit code", async () => {
  const quiet = await run(["watch", "abc123", "--timeout", "20ms"]);
  assert.equal(quiet.code, 1);
  assert.match(quiet.out, /^Nothing yet: a message in "Design sync", waited until .+\.\nResume: notes watch abc123 --cursor 0 --timeout 20ms {2}\(keep waiting from where this wait stopped\)\n$/);
  setTimeout(() => postMessage("abc123", "Riley", "Lakeside room, 9:30"), 10);
  const heard = await run(["watch", "abc123", "--timeout", "5s", "--json"]);
  assert.equal(heard.code, 0);
  const w = JSON.parse(heard.out);
  assert.equal(w.state, "satisfied");
  assert.equal(w.events[0].summary, "Lakeside room, 9:30");
  const bad = await run(["watch", "abc123", "--timeout", "soon"]);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /Fix: notes watch abc123 --timeout 2m\./);
});

test("a data result exits with the code its command names in the tool's table, and --json prints the data unchanged", async () => {
  const t = defineCli({
    name: "t",
    about: ["t"],
    exits,
    commands: [
      defineCommand({ name: "found", summary: "Finds.", effect: "private", run: () => ({ ok: false, n: 2 }), exit: (r) => ((r as { ok: boolean }).ok ? "ok" : "unavailable") }),
      defineCommand({ name: "fine", summary: "Fine.", effect: "private", run: () => ({ ok: true, n: 1 }), exit: () => "ok" }),
      defineCommand({ name: "plain", summary: "Plain.", effect: "private", run: () => ({ ok: false }) }),
      defineCommand({ name: "wrong", summary: "Wrong.", effect: "private", run: () => ({}), exit: () => "missing" }),
    ],
  });
  const a = io();
  assert.equal(await runCli(t, ["found", "--json"], a.io), 3);
  assert.equal(a.o.out, '{\n  "ok": false,\n  "n": 2\n}\n');
  assert.equal(await runCli(t, ["found"], io().io), 3);
  assert.equal(await runCli(t, ["fine", "--json"], io().io), 0);
  assert.equal(await runCli(t, ["plain", "--json"], io().io), 0);
  const d = io();
  assert.equal(await runCli(t, ["wrong"], d.io), 1);
  assert.equal(d.o.out, "");
  assert.equal(d.o.err, 't: wrong: its exit "missing" is not one of the tool\'s exit codes. Fix: name one of ok, error, usage, unavailable.\n');
  const e = io();
  assert.equal(await runCli(t, ["wrong", "--json"], e.io), 1);
  assert.equal(JSON.parse(e.o.out).error.code, "bad-exit");
});

test("dispatch runs the plan or run() with the tool's own context, and prints nothing", async () => {
  interface Ctx extends RunContext {
    who: string;
  }
  const t = defineCli<Ctx>({
    name: "t",
    about: ["t"],
    commands: [
      defineCommand({ name: "send", summary: "S.", effect: "others", run: (_, ctx: Ctx) => `sent by ${ctx.who}`, plan: (_, ctx: Ctx) => outcome({ action: "send", effect: "others", audience: { only: false, who: "all" }, state: "planned", summary: `would send as ${ctx.who}` }) }),
    ],
  });
  const ctx: Ctx = { who: "agent:a", json: false, stdin: async () => "" };
  const parsed = parse(t, ["send", "--why", "x"]);
  assert.equal(parsed.kind, "run");
  assert.equal(await dispatch(t, parsed as Parsed, ctx), "sent by agent:a");
  const dry = (await dispatch(t, parse(t, ["send", "--why", "x", "--dry-run"]) as Parsed, ctx)) as { summary: string };
  assert.equal(dry.summary, "would send as agent:a");
  const o = io();
  assert.equal(printResult(t, (parsed as Parsed).command, {}, "sent", false, o.io), 0);
  assert.equal(o.o.out, '"sent"\n');
});

test("the wait a post names hears a reply that lands before the agent starts waiting", async () => {
  const posted = JSON.parse((await run(["post", "abc123", "Running late", "--why", "Jo asked", "--json"])).out);
  postMessage("abc123", "Jo Park", "On my way");
  const step = (posted.next as { command: string }[]).find((s) => s.command.startsWith("notes watch "));
  assert.ok(step, JSON.stringify(posted.next));
  const heard = await run([...step.command.split(" ").slice(1), "--json"]);
  assert.equal(heard.code, 0, heard.out);
  const w = JSON.parse(heard.out);
  assert.equal(w.state, "satisfied");
  assert.deepEqual(w.events.map((e: { summary: string }) => e.summary), ["On my way"]);
});

test("the wait a read names hears a message that lands before the agent starts waiting", async () => {
  postMessage("abc123", "Riley", "first");
  const read = JSON.parse((await run(["read", "abc123", "--json"])).out);
  assert.deepEqual([read.messages.map((m: { summary: string }) => m.summary), read.cursor], [["first"], "1"]);
  postMessage("abc123", "Jo Park", "On my way");
  const heard = await run([...(read.next[0].command as string).split(" ").slice(1), "--json"]);
  assert.equal(heard.code, 0, heard.out);
  assert.deepEqual(JSON.parse(heard.out).events.map((e: { summary: string }) => e.summary), ["On my way"]);
  assert.match((await run(["read", "abc123"])).out, /^.+ Riley: first\n.+ Jo Park: On my way\nNext: notes watch abc123 --cursor 2 --timeout 2m {2}\(wait for the next message\)\n$/);
  resetRooms();
  assert.equal((await run(["read", "abc123"])).out, 'Nothing in "Design sync" yet.\nNext: notes watch abc123 --cursor 0 --timeout 2m  (wait for the next message)\n');
});

test("a watch on several rooms ends on whichever moves first, and resumes them all from one cursor", async () => {
  rooms["def456"] = { title: "Launch", members: ["Kim Ito"], notes: [], messages: [] };
  const quiet = await run(["watch", "abc123", "def456", "--timeout", "20ms", "--json"]);
  assert.equal(quiet.code, 1);
  const w = JSON.parse(quiet.out);
  assert.deepEqual([w.for, w.target, w.cursor, w.resume.command], ['a message in any of "Design sync", "Launch"', null, "abc123:0,def456:0", "notes watch abc123 def456 --cursor abc123:0,def456:0 --timeout 20ms"]);
  setClock(() => new Date("2026-10-31T09:00:00.000Z"));
  postMessage("def456", "Kim Ito", "Shipping at 4");
  setClock(() => new Date("2026-10-31T09:01:00.000Z"));
  postMessage("abc123", "Jo Park", "On my way");
  setClock();
  const heard = await run([...(w.resume.command as string).split(" ").slice(1), "--json"]);
  assert.equal(heard.code, 0, heard.out);
  const h = JSON.parse(heard.out);
  assert.deepEqual(h.events.map((e: { target: { id: string }; summary: string }) => [e.target.id, e.summary]), [["def456", "Shipping at 4"], ["abc123", "On my way"]]);
  assert.equal(h.cursor, "abc123:1,def456:1");
  postMessage("def456", "Kim Ito", "Before this wait");
  const fresh = JSON.parse((await run(["watch", "abc123", "def456", "--cursor", "abc123:1", "--timeout", "20ms", "--json"])).out);
  assert.deepEqual([fresh.state, fresh.cursor], ["timed-out", "abc123:1,def456:2"]);
  const once = JSON.parse((await run(["watch", "abc123", "abc123", "--timeout", "20ms", "--json"])).out);
  assert.deepEqual([once.target.id, once.cursor], ["abc123", "1"]);
});

test("the example's reads and waits: a limit, the default time limit and a cursor", async () => {
  assert.equal((await run(["rooms", "--limit", "1"])).out, "[abc123] Design sync\n");
  postMessage("abc123", "Riley", "first");
  const resumed = await run(["watch", "abc123", "--cursor", "0", "--json"]);
  assert.equal(JSON.parse(resumed.out).events[0].summary, "first");
  const quiet = await run(["watch", "abc123"]);
  assert.equal(quiet.code, 1);
});

test("a failed outcome is the error line too, and a help topic that ends its own line gets no second newline", async () => {
  const t = defineCli({ name: "t", about: ["t"], commands: [defineCommand({ name: "send", summary: "S.", effect: "others", run: () => outcome({ action: "send", state: "failed", summary: "Not sent.", error: { code: "gone", exit: 1, thing: "send", problem: "the chat is gone", fix: "t chats" } }) })] });
  const a = io();
  assert.equal(await runCli(t, ["send", "--why", "x"], a.io), 1);
  assert.equal(a.o.err, "t: send: the chat is gone. Fix: t chats.\n");
  const b = io();
  assert.equal(await runCli(t, ["help", "refs"], b.io, { topics: { refs: "refs\n" } }), 0);
  assert.equal(b.o.out, "refs\n");
});

/** Runs a tool as a person at a terminal would see it (stdout a TTY), with the given environment. */
async function onTerminal(tool: Parameters<typeof runCli>[0], argv: string[], env: Record<string, string | undefined> = {}, tty = true, memory?: Parameters<typeof runCli>[3] extends infer O ? (O extends { voiceMemory?: infer M } ? M : never) : never) {
  let out = "";
  let err = "";
  const code = await runCli(tool, argv, { stdout: { write: (s) => (out += s), isTTY: tty }, stderr: { write: (s) => (err += s) } }, { env, ...(memory ? { voiceMemory: memory } : {}) });
  return { code, out, err };
}

test("the voice speaks only on a terminal: never under --json, --quiet, CI or a pipe, and never in an error", async () => {
  const posted = await onTerminal(cli, ["post", "abc123", "Running late", "--why", "Jo asked"]);
  assert.equal(posted.code, 0);
  const lines = posted.out.trimEnd().split("\n");
  assert.equal(lines[0], 'Posted to "Design sync". Everyone in it can see it.');
  assert.match(lines.at(-1)!, /^(Said once, said plainly\.|Posted; the room has it now\.)$/);
  assert.equal(posted.err, "");
  for (const [argv, env, tty] of [
    [["post", "abc123", "x", "--why", "Jo asked", "--json"], {}, true],
    [["post", "abc123", "x", "--why", "Jo asked", "--quiet"], {}, true],
    [["--quiet", "post", "abc123", "x", "--why", "Jo asked"], {}, true],
    [["post", "abc123", "x", "--why", "Jo asked"], { CI: "true" }, true],
    [["post", "abc123", "x", "--why", "Jo asked"], {}, false],
  ] as const) {
    const r = await onTerminal(cli, [...argv], env, tty);
    assert.ok(!/Said once|the room has it/.test(r.out + r.err), `${argv.join(" ")} ${JSON.stringify(env)} tty=${tty}: ${r.out}`);
  }
  const refused = await onTerminal(cli, ["post", "nope", "x", "--why", "Jo asked"]);
  assert.equal(refused.out, "");
  assert.equal(refused.err.split("\n").filter(Boolean).length, 1);
  const banner = await onTerminal(cli, ["--help"]);
  assert.equal(banner.out.split("\n")[0], "Rooms to talk in, notes to keep.");
  assert.equal(banner.out.split("\n")[1], "notes: a toy tool built from Ouro AX definitions.");
  for (const argv of [["--help", "--quiet"], ["post", "--help"]]) assert.ok(!(await onTerminal(cli, argv)).out.includes("Rooms to talk in"), argv.join(" "));
  // help --json lists the voice's lines as data, so a checker can prove none leak, and prints nothing else.
  assert.deepEqual(JSON.parse((await onTerminal(cli, ["help", "--json"])).out).voice, ["Rooms to talk in, notes to keep.", "Nothing yet. Rooms fill up."]);
  assert.ok(!(await onTerminal(cli, ["--help"], { CI: "1" })).out.includes("Rooms to talk in"));
  assert.ok((await onTerminal(cli, ["--help"], { CI: "false" })).out.includes("Rooms to talk in"));
  assert.ok(!(await run(["--help"])).out.includes("Rooms to talk in"));
});

test("a voice line follows the fact it adds to: a done outcome, an empty list, the summary, and one celebration at most", async () => {
  const told: string[] = [];
  const tool = defineCli({
    name: "t",
    about: ["t: a test tool."],
    voice: { done: (o) => [`Done: ${o.action}.`], empty: ["Quiet day."], summary: ["That is the day."] },
    commands: [
      defineCommand({ name: "list", summary: "L.", effect: "private", readOnly: true, flags: { none: { type: "boolean", description: "N." } }, run: (i) => (i["none"] ? [] : ["a"]), text: (r) => (r.length ? r.join("\n") : "Nothing listed.") }),
      defineCommand({ name: "page", summary: "P.", effect: "private", readOnly: true, run: () => ({ items: [], total: 0, nextCursor: null }), text: () => "Nothing on this page." }),
      defineCommand({ name: "today", summary: "T.", effect: "private", readOnly: true, summarizes: true, run: () => "Two meetings.", text: (r) => r }),
      defineCommand({ name: "both", summary: "B.", effect: "private", run: async () => {
        // Two done outcomes in one process: the second gets no celebration.
        const io = { stdout: { write: (s: string) => void told.push(s) }, stderr: { write: () => undefined } };
        const voice = (await import("#ouro-ax/voice.ts")).createVoice(tool.voice, { tty: true, json: false, quiet: false, env: {} });
        printResult(tool, tool.commands[3]!, {}, outcome({ action: "one", state: "done", summary: "One." }), false, io, voice);
        printResult(tool, tool.commands[3]!, {}, outcome({ action: "two", state: "queued", summary: "Two.", receipt: { id: "r", at: "x", by: "agent", why: null }, next: [nextStep("t list", "see it")] }), false, io, voice);
        printResult(tool, tool.commands[3]!, {}, outcome({ action: "three", state: "planned", summary: "Three." }), false, io, voice);
        return outcome({ action: "both", state: "done", summary: "Both." });
      } }),
    ],
  });
  assert.equal((await onTerminal(tool, ["list", "--none"])).out, "Nothing listed.\nQuiet day.\n");
  assert.equal((await onTerminal(tool, ["list"])).out, "a\n");
  assert.equal((await onTerminal(tool, ["page"])).out, "Nothing on this page.\nQuiet day.\n");
  assert.equal((await onTerminal(tool, ["today"])).out, "Two meetings.\nThat is the day.\n");
  assert.equal((await onTerminal(tool, ["--help"])).out.split("\n")[0], "t: a test tool.");
  assert.equal((await onTerminal(tool, ["both"])).out, "Both.\nDone: both.\n");
  assert.deepEqual(told, ["One.\n", "Done: one.\n", "Two.\nReceipt: r\nNext: t list  (see it)\n", "Three.\n"]);
  assert.equal(isEmptyResult(null), false);
  assert.equal(isEmptyResult({ items: "x" }), false);
  // A tool may print results itself with printResult and no voice, as before.
  let out = "";
  assert.equal(printResult(tool, tool.commands[0]!, {}, [], false, { stdout: { write: (s) => (out += s) }, stderr: { write: () => undefined } }), 0);
  assert.equal(out, "Nothing listed.\n");
});

test("a satisfied wait gets the voice's waited line after its events, and a wait that is still open gets none", async () => {
  const tool = defineCli({
    name: "t",
    about: ["t."],
    voice: { waited: ["It came."] },
    commands: [
      defineCommand({ name: "got", summary: "G.", effect: "private", readOnly: true, run: () => wait({ for: "a reply", state: "satisfied", since: "2026-01-01T00:00:00Z", events: [{ cursor: "1", type: "reply", at: "2026-01-01T00:01:00Z", by: "Priya", target: null, summary: "replied" }] }), }),
      defineCommand({ name: "open", summary: "O.", effect: "private", readOnly: true, run: () => wait({ for: "a reply", state: "gone", since: "2026-01-01T00:00:00Z", reason: "closed" }) }),
    ],
  });
  const got = (await onTerminal(tool, ["got"])).out.trimEnd().split("\n");
  assert.equal(got.at(-1), "It came.");
  assert.ok(got[0]!.startsWith("Happened: a reply."));
  assert.ok(!(await onTerminal(tool, ["open"])).out.includes("It came."));
  assert.ok(!(await onTerminal(tool, ["got", "--json"])).out.includes("It came."));
});

test("voice variants rotate from the memory a tool keeps between runs", async () => {
  const kept = new Map<string, number>();
  const memory = { last: (slot: string) => kept.get(slot) ?? null, remember: (slot: string, i: number) => void kept.set(slot, i) };
  const tool = defineCli({ name: "t", about: ["t."], voice: { banner: ["One.", "Two."] }, commands: [defineCommand({ name: "x", summary: "X.", effect: "private", run: () => 1 })] });
  const first = (await onTerminal(tool, ["--help"], {}, true, memory)).out.split("\n")[0];
  const second = (await onTerminal(tool, ["--help"], {}, true, memory)).out.split("\n")[0];
  assert.notEqual(first, second);
  assert.deepEqual([first, second].sort(), ["One.", "Two."]);
});

/** Runs the example tool, with or without quietPipes, its stdout already closed, as `notes --help | head -0` leaves it. */
function closedPipe(argv: string[], quiet = true) {
  const url = (file: string) => JSON.stringify(import.meta.resolve(`#ouro-ax/${file}`));
  const program = `import { quietPipes, runCli } from ${url("cli.ts")}; import { exampleCli } from ${url("example-cli.ts")};${quiet ? " quietPipes(process);" : ""} process.exitCode = await runCli(exampleCli, process.argv.slice(1), process);`;
  return new Promise<{ code: number | null; err: string }>((done) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", program, "--", ...argv], { stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.destroy();
    let err = "";
    child.stderr.on("data", (d: Buffer) => (err += String(d)));
    child.on("close", (code) => done({ code, err }));
  });
}

test("a closed pipe ends the tool quietly with the exit code so far, and any other stream error still throws", async () => {
  assert.deepEqual(await closedPipe(["--help"]), { code: 0, err: "" });
  assert.deepEqual(await closedPipe(["help", "--json"]), { code: 0, err: "" });
  const loud = await closedPipe(["--help"], false);
  assert.equal(loud.code, 1);
  assert.match(loud.err, /EPIPE/);
  const handlers: ((e: { code?: string }) => void)[] = [];
  const exits: unknown[] = [];
  const stream = { on: (_: "error", h: (e: { code?: string }) => void) => handlers.push(h) };
  const proc = { stdout: stream, stderr: stream, exitCode: 2 as number | undefined, exit: (code?: number) => exits.push(code) };
  quietPipes(proc);
  assert.equal(handlers.length, 2);
  handlers[0]!({ code: "EPIPE" });
  proc.exitCode = undefined;
  handlers[1]!({ code: "EPIPE" });
  assert.deepEqual(exits, [2, 0]);
  assert.throws(() => handlers[0]!({ code: "EIO" }), (e: unknown) => (e as { code?: string }).code === "EIO");
});

test("a person-only word refuses with its reason and how the person does it, as a refused outcome under --json", async () => {
  const call = defineCli({
    name: "call",
    about: ["call: the person's call."],
    commands: [defineCommand({ name: "mute", summary: "Mute.", effect: "private", run: () => "Muted." })],
    personOnly: { unmute: { reason: "You can't turn on the person's microphone; only they can.", how: "with the microphone button in the call's toolbar" } },
  });
  const io = () => {
    const o = { out: "", err: "" };
    return { o, io: { stdout: { write: (s: string) => (o.out += s) }, stderr: { write: (s: string) => (o.err += s) } } };
  };
  const line = "call: unmute: You can't turn on the person's microphone; only they can. Ask the person, who does it with the microphone button in the call's toolbar.\n";
  const text = io();
  assert.equal(await runCli(call, ["unmute", "now"], text.io), 2);
  assert.deepEqual(text.o, { out: "", err: line });
  const json = io();
  assert.equal(await runCli(call, ["unmute", "--json"], json.io), 2);
  const answer = JSON.parse(json.o.out);
  assert.equal(answer.state, "refused");
  assert.equal(answer.action, "unmute");
  assert.equal(answer.error.code, "person-only");
  assert.equal(`call: ${answer.error.message}\n`, line);
  assert.equal(json.o.err, line);
  const topic = io();
  assert.equal(await runCli(call, ["help", "unmute"], topic.io), 0);
  assert.equal(topic.o.out, "call unmute: only the person does this, never you.\n  Why: You can't turn on the person's microphone; only they can.\n  How the person does it: with the microphone button in the call's toolbar\n");
  const topicJson = io();
  assert.equal(await runCli(call, ["help", "unmute", "--json"], topicJson.io), 0);
  assert.deepEqual(JSON.parse(topicJson.o.out), { name: "unmute", reason: "You can't turn on the person's microphone; only they can.", how: "with the microphone button in the call's toolbar" });
});

test("a self-scoped command runs on the calling agent's own item and refuses another agent's before plan() or run(), naming both", async () => {
  // Two agents listen for the person; each may stop only its own listening, and the person, in the app, stops any.
  let listening = ["inbox-agent", "research-agent"];
  const ran: string[] = [];
  const owner = (i: Input) => (listening.includes(String(i["listener"])) ? String(i["listener"]) : null);
  const listenerArg = { name: "listener", description: "The listening agent: you.", required: true };
  const tool = defineCli({
    name: "call",
    about: ["call: the person's call."],
    commands: [
      defineCommand({
        name: "unfollow", summary: "Stop your own listening.", effect: "private", args: [listenerArg],
        self: { owner, instead: "unfollow <agent> --agent <agent>" },
        run: (i) => (ran.push(`unfollow ${String(i["listener"])}`), (listening = listening.filter((a) => a !== i["listener"])), outcome({ action: "unfollow", state: "done", summary: `${String(i["listener"])} stopped listening.` })),
      }),
      defineCommand({
        name: "announce", summary: "Tell everyone you stopped.", effect: "others", args: [listenerArg],
        self: { owner },
        plan: (i) => (ran.push("plan"), outcome({ action: "announce", effect: "others", audience: { only: false, who: "everyone in the call" }, state: "planned", summary: `Would tell everyone ${String(i["listener"])} stopped.` })),
        run: () => (ran.push("announce"), "Told."),
      }),
      defineCommand({ name: "agents", summary: "Who listens.", effect: "private", readOnly: true, run: () => listening }),
    ],
  });
  const go = async (argv: string[]) => {
    const o = { out: "", err: "" };
    const code = await runCli(tool, argv, { stdout: { write: (s: string) => (o.out += s) }, stderr: { write: (s: string) => (o.err += s) } });
    return { code, ...o };
  };
  // Another agent's row is refused, naming whose it is and who called, with the command for the caller's own.
  const theirs = "call: unfollow: that one is research-agent's, and you are inbox-agent; only research-agent or the person may do it. Do it on your own instead. Fix: call unfollow inbox-agent --agent inbox-agent.\n";
  assert.deepEqual(await go(["unfollow", "research-agent", "--agent", "inbox-agent"]), { code: 2, out: "", err: theirs });
  const json = await go(["unfollow", "research-agent", "--agent", "inbox-agent", "--json"]);
  const answer = JSON.parse(json.out);
  assert.deepEqual([json.code, answer.state, answer.action, answer.error.code, answer.error.fix], [2, "refused", "unfollow", "not-yours", "call unfollow inbox-agent --agent inbox-agent"]);
  assert.deepEqual(listening, ["inbox-agent", "research-agent"]);
  // A row no agent owns, a command with no instead, and --dry-run are refused before plan() or run() too.
  assert.equal((await go(["unfollow", "nobody", "--agent", "inbox-agent"])).err, "call: unfollow: that one is no agent's, and you are inbox-agent; only the person may do it. Do it on your own instead. Fix: call unfollow inbox-agent --agent inbox-agent.\n");
  assert.equal((await go(["announce", "research-agent", "--agent", "inbox-agent", "--why", "Jo asked", "--dry-run"])).err, "call: announce: that one is research-agent's, and you are inbox-agent; only research-agent or the person may do it. Ask the person if it should be done.\n");
  assert.equal((await go(["unfollow", "research-agent", "--agent", " "])).err, "call: unfollow --agent: it is empty, so the call does not say who you are. Fix: call unfollow <listener> --agent <you>.\n");
  assert.match((await go(["unfollow", "research-agent"])).err, /^call: unfollow: needs --agent: Who you are/);
  assert.deepEqual(ran, []);
  // The agent's own row runs, as a plan or for real.
  assert.equal((await go(["announce", "inbox-agent", "--agent", "inbox-agent", "--why", "Jo asked", "--dry-run"])).code, 0);
  assert.deepEqual(await go(["unfollow", "inbox-agent", "--agent", "inbox-agent"]), { code: 0, out: "inbox-agent stopped listening.\n", err: "" });
  assert.deepEqual(ran, ["plan", "unfollow inbox-agent"]);
  assert.deepEqual(listening, ["research-agent"]);
  // dispatch, for a tool that prints its own way, refuses the same; checkOwner passes a command without self.
  const parsed = parse(tool, ["unfollow", "research-agent", "--agent", "inbox-agent"]) as Parsed;
  await assert.rejects(dispatch(tool, parsed, { stdin: async () => "", json: false }), { message: /^unfollow: that one is research-agent's/ });
  const agents = tool.commands.find((c) => c.name === "agents")!;
  await checkOwner(tool, agents, {}, { stdin: async () => "", json: false });
  await assert.rejects(checkOwner(tool, tool.commands[0]!, { listener: "research-agent" }, { stdin: async () => "", json: false }), { message: /^unfollow --agent: it is empty/ });
  // help --json marks the scoped commands, and only them.
  assert.deepEqual(tool.commands.map((c) => commandManifest(tool, c).scope), ["self", "self", undefined]);
  assert.equal(Object.hasOwn(commandManifest(tool, agents), "scope"), false);
  // A scope without an owner, an instead on two lines, and an argument named agent are definition errors.
  const define = (self: unknown, args = [listenerArg]) => () => defineCli({ name: "call", about: ["call."], commands: [defineCommand({ name: "unfollow", summary: "Stop.", effect: "private", args, self: self as never })] });
  assert.throws(define({}), { message: "call unfollow: self needs owner, which says whose item a call names. Fix: self: { owner: (input) => <the agent that owns the item> }." });
  assert.throws(define({ owner, instead: "unfollow\n<agent>" }), { message: 'call unfollow: self.instead needs one line. Fix: instead: "unfollow <agent> --agent <agent>", or leave it out.' });
  assert.throws(define({ owner, instead: " " }), /self\.instead needs one line/);
  assert.throws(define({ owner, instead: 3 }), /self\.instead needs one line/);
  assert.throws(define({ owner }, [{ name: "agent", description: "The agent.", required: true }]), { message: "call unfollow: <agent> and --agent share one input key. Fix: rename one." });
});

test("a command that returns a checks report prints its verdict first, styled for stdout, and exits with its code", async () => {
  const doctor = defineChecks<null>({
    command: "kit doctor",
    checks: [
      { id: "config", label: "The config file reads", run: () => ({ state: "passed" }) },
      { id: "later", label: "Share with a colleague", run: () => (process.env["KIT_LATER"] ? { state: "skipped", detail: "by hand", fix: { byHand: "Share it." } } : { state: "passed" }) },
      { id: "cache", label: "Cache freshness", run: () => ({ state: process.env["KIT_BROKEN"] ? "failed" : "passed", detail: "3 days old", fix: { byHand: "Delete the cache." } }) },
    ],
  });
  const kit = defineCli({
    name: "kit",
    about: ["kit: a doctor built from the kit."],
    voice: { healthy: ["All clear. Go make something."] },
    commands: [
      defineCommand({
        name: "doctor",
        summary: "Checks the kit is ready.",
        effect: "private",
        readOnly: true,
        flags: { verbose: { type: "boolean", description: "Show the passing checks too." } },
        output: "{ ax, verdict, summary, counts, rows, next, exitCode }",
        examples: ["kit doctor --verbose"],
        run: () => doctor.run(null),
      }),
      defineCommand({
        name: "health",
        summary: "The same checks, without a --verbose flag.",
        effect: "private",
        readOnly: true,
        output: "{ ax, verdict, summary, counts, rows, next, exitCode }",
        examples: ["kit health"],
        run: () => doctor.run(null),
      }),
    ],
  });
  const call = async (argv: string[], tty: boolean, env: Record<string, string> = {}) => {
    let out = "";
    const code = await runCli(kit, argv, { stdout: { write: (s) => (out += s), isTTY: tty }, stderr: { write: () => {} } }, { env });
    return { code, out };
  };
  const piped = await call(["doctor"], false);
  assert.equal(piped.code, 0);
  assert.match(piped.out, /^ok All 3 checks passed in [^\n]+s\.\n$/, "a pipe gets words and no voice");
  const coloured = (await call(["doctor"], true)).out;
  assert.ok(hasAnsi(coloured));
  assert.match(stripAnsi(coloured), /^✓ All 3 checks passed in [^\n]+\nAll clear\. Go make something\.\n$/, "a healthy report on a terminal gets the voice's healthy line");
  process.env["KIT_LATER"] = "1";
  try {
    const later = stripAnsi((await call(["doctor"], true)).out);
    assert.match(later, /Still to check\n {2}○ Share with a colleague\n {4}by hand\n {4}Share it\.\n$/, "no healthy line while something is left to check by hand");
  } finally {
    delete process.env["KIT_LATER"];
  }
  assert.match((await call(["doctor", "--verbose"], false)).out, /\nPassed\n {2}ok The config file reads/);
  process.env["KIT_BROKEN"] = "1";
  try {
    const failed = await call(["doctor"], true, { NO_COLOR: "1" });
    assert.equal(failed.code, 3);
    assert.match(failed.out, /^✗ 1 of 3 checks failed: Cache freshness\./);
    assert.ok(!failed.out.includes("All clear"), "no healthy line on a failure");
    assert.match(failed.out, /kit doctor --verbose/);
    assert.ok(!(await call(["health"], true)).out.includes("--verbose"), "a command without a --verbose flag is never told to use one");
    const json = await call(["doctor", "--json"], false);
    assert.equal(json.code, 3);
    assert.equal(JSON.parse(json.out).verdict, "failed");
    let out = "";
    const report = await doctor.run(null);
    assert.equal(printResult(kit, kit.commands[0]!, {}, report, false, { stdout: { write: (s) => (out += s) }, stderr: { write: () => {} } }), 3);
    assert.match(out, /^FAIL 1 of 3/);
  } finally {
    delete process.env["KIT_BROKEN"];
  }
});

async function runTool(tool: Cli, argv: string[]) {
  let out = "";
  let err = "";
  const code = await runCli(tool, argv, { stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } });
  return { code, out, err };
}
const imagesTool = () =>
  defineCli({
    name: "ouro-images",
    about: ["Writes the sizes of a folder of pictures."],
    command: defineCommand({
      name: "images",
      summary: "Write each picture at the sizes the site uses.",
      effect: "private",
      examples: ["ouro-images site/showcase --out site/public/showcase"],
      args: [{ name: "folder", description: "The folder of pictures.", required: true }],
      flags: { out: { type: "string", description: "Where the sizes go." } },
      run: (i) => ({ folder: i["folder"], out: i["out"] ?? "." }),
      text: (r) => `Wrote the sizes of ${String((r as { folder: string }).folder)} to ${String((r as { out: string }).out)}.`,
    }),
  });

test("a tool with one command runs with no command word, and its output, help and refusals name none", async () => {
  const tool = imagesTool();
  assert.deepEqual(await runTool(tool, ["site/showcase", "--out", "public"]), { code: 0, out: "Wrote the sizes of site/showcase to public.\n", err: "" });
  assert.deepEqual(JSON.parse((await runTool(tool, ["site/showcase", "--json"])).out), { folder: "site/showcase", out: "." });
  const help = await runTool(tool, ["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.out, /^ouro-images: Write each picture at the sizes the site uses\./);
  assert.match(help.out, /ouro-images <folder> \[--out <out>\]/);
  assert.doesNotMatch(help.out, /ouro-images images/);
  const missing = await runTool(tool, []);
  assert.deepEqual([missing.code, missing.out], [2, ""]);
  assert.equal(missing.err, "ouro-images: images: needs <folder>. Fix: ouro-images <folder>.\n");
});

test("help answers for a one-command tool as for any tool: the overview, and help --json", async () => {
  const tool = imagesTool();
  const overview = await runTool(tool, ["help"]);
  assert.equal(overview.code, 0);
  assert.match(overview.out, /Only you see these\n {2}<folder> \[--out <out>\] +Write each picture/);
  assert.match(overview.out, /Details: ouro-images --help/);
  const json = JSON.parse((await runTool(tool, ["help", "--json"])).out);
  assert.equal(json.commands[0].single, true);
  assert.equal(json.commands[0].usage, "ouro-images <folder> [--out <out>]");
  assert.deepEqual(await runTool(tool, ["help", "images"]), { code: 2, out: "", err: 'ouro-images: help: there is no help for "images". Fix: ouro-images --help.\n' });
});

test("a tool with one command that other people see runs without --why, and its receipt says no reason was given", async () => {
  const tool = defineCli({
    name: "ouro-post",
    about: ["Posts a line for the team."],
    command: defineCommand({
      name: "post",
      summary: "Post a line the team sees.",
      effect: "others",
      examples: ['ouro-post "Running late" --why "Jo asked"'],
      args: [{ name: "text", description: "The line.", required: true }],
      run: (i) =>
        outcome({ action: "post", state: "done", summary: "Posted.", effect: "others", audience: { only: false, who: "the team" }, postcondition: { checked: true, holds: true, how: "read it back" }, receipt: { id: "p1", at: "2026-12-25T00:00:00.000Z", by: "agent", why: whyIn(i) } }),
    }),
  });
  const ran = await runTool(tool, ["Running late"]);
  assert.equal(ran.code, 0);
  assert.match(ran.out, /^Posted\.\n[^]*Receipt: p1 \(seen by the team; no reason given\)/);
  const reasoned = await runTool(tool, ["Running late", "--why", "Jo asked", "--json"]);
  assert.equal(JSON.parse(reasoned.out).receipt.why, "Jo asked");
});

test("a tool with a default command runs it for a bare target, and a command word runs that command", async () => {
  const tool = defineCli({
    name: "ouro-check",
    about: [],
    command: defineCommand({
      name: "check",
      summary: "Checks.",
      effect: "private",
      args: [{ name: "target", description: "T.", rest: "list", required: true }],
      flags: { ready: { type: "string", description: "R.", repeat: true } },
      run: (input) => ({ ran: "check", input }),
    }),
    commands: [defineCommand({ name: "merge", summary: "Merges.", effect: "private", run: () => ({ ran: "merge" }) })],
  });
  assert.deepEqual(JSON.parse((await runTool(tool, ["site", "--ready", "a", "--ready=b", "--json"])).out), { ran: "check", input: { target: ["site"], ready: ["a", "b"], json: true } });
  assert.deepEqual(JSON.parse((await runTool(tool, ["merge", "--json"])).out), { ran: "merge" });
  assert.deepEqual(JSON.parse((await runTool(tool, ["--json", "--", "merge"])).out), { ran: "check", input: { target: ["merge"], json: true } });
});

test("a command that returns a doctor report prints the doctor's text, with the state under the verdict, and the report as --json", async () => {
  const at = Date.UTC(2026, 10, 17, 20, 0, 0);
  const checks = defineChecks<null>({ command: "kit doctor", checks: [{ id: "service", label: "Service", run: () => ({ state: "failed", detail: "the service took the connection and never answered", fix: { command: "kit restart", why: "Restart it" } }) }] });
  const kit = defineCli({
    name: "kit",
    about: ["kit: a doctor built from the kit."],
    commands: [
      defineCommand({
        name: "doctor",
        summary: "Says what runs and what is wrong.",
        effect: "private",
        readOnly: true,
        output: "{ ax, doctor, at, state, verdict, summary, counts, rows, next, exitCode }",
        examples: ["kit doctor"],
        run: async () => doctorReport(await checks.run(null), [{ id: "processes", label: "Processes", lines: [{ label: "Service", value: "stuck", state: "stuck", since: at - 120_000 }] }], at),
      }),
    ],
  });
  const call = async (argv: string[]) => {
    let out = "";
    const code = await runCli(kit, argv, { stdout: { write: (s) => (out += s) }, stderr: { write: () => {} } }, { env: {} });
    return { code, out };
  };
  const text = await call(["doctor"]);
  assert.equal(text.code, 3);
  assert.equal(text.out.split("\n").slice(0, 5).join("\n"), "FAIL The check failed: Service, in under 0.1s.\n\nProcesses\n  Service  stuck, since 2 min ago\n");
  const json = await call(["doctor", "--json"]);
  assert.equal(json.code, 3);
  assert.deepEqual(JSON.parse(json.out).state[0].lines[0], { label: "Service", value: "stuck", state: "stuck", since: at - 120_000 });
});

test("a command that needs a switch the person owns is refused while it is off, before plan() or run(), and runs when it is on", async () => {
  let sending = false;
  let ran = 0;
  const tool = defineCli({
    name: "mail",
    about: ["Mail."],
    switches: { Sending: { reason: "You can't turn Sending on; only the person can.", how: "in Settings, under Sending", on: () => sending } },
    commands: [
      defineCommand({ name: "archive", summary: "Archive a thread.", effect: "private", needs: "Sending", run: () => (ran += 1) }),
      defineCommand({ name: "list", summary: "List threads.", effect: "private", readOnly: true, run: () => [] }),
    ],
  });
  const go = async (argv: string[]) => {
    const o = { out: "", err: "" };
    const code = await runCli(tool, argv, { stdout: { write: (s: string) => (o.out += s) }, stderr: { write: (s: string) => (o.err += s) } });
    return { code, ...o };
  };
  assert.deepEqual(await go(["archive"]), { code: 2, out: "", err: "mail: archive: Sending is off, and only the person turns it on. You can't turn Sending on; only the person can. Ask the person, who does it in Settings, under Sending.\n" });
  const json = JSON.parse((await go(["archive", "--json"])).out);
  assert.deepEqual([json.state, json.error.code], ["refused", "switch-off"]);
  assert.equal(ran, 0);
  assert.equal((await go(["list"])).code, 0);
  assert.deepEqual(await switchStatus(tool, { stdin: async () => "", json: false }), [{ name: "Sending", on: false, how: "in Settings, under Sending", commands: ["archive"] }]);
  sending = true;
  assert.equal((await go(["archive"])).code, 0);
  assert.equal(ran, 1);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [defineCommand({ name: "x", summary: "X.", effect: "private", needs: "Sending" })] }), /needs "Sending", which is not one of the tool's switches/);
  assert.throws(() => defineCli({ name: "t", about: [], switches: { Sending: { reason: "r", how: "h", on: () => false } }, commands: [defineCommand({ name: "x", summary: "X.", effect: "private", needs: "Posting" })] }), /needs "Posting", which is not one of the tool's switches. Fix: needs: "Sending"/);
});

test("a gate's source is one https link to a page, and defineCli refuses anything else with the fix", () => {
  for (const ok of ["https://github.com/acme/call/issues/12", "https://example.test/#rule"]) assert.equal(isGateSource(ok), true, ok);
  for (const bad of [undefined, "", "someone asked", "http://example.test/policy", "https://example.test/", "https://example.test/a b", "https://u:p@example.test/policy"]) assert.equal(isGateSource(bad), false, String(bad));
  const page = "https://github.com/acme/mail/issues/3";
  const tool = defineCli({
    name: "mail",
    about: ["Mail."],
    switches: { Sending: { reason: "r", how: "h", on: () => false, source: page } },
    personOnly: { unmute: { reason: "r", how: "h", source: page } },
    commands: [defineCommand({ name: "stop", summary: "Stop.", effect: "private", self: { owner: () => "a", source: page } })],
  });
  const help = helpJson(tool);
  assert.deepEqual([help.switches[0]!.source, help.personOnly[0]!.source, help.commands[0]!.scopeSource], [page, page, page]);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [], switches: { Sending: { reason: "r", how: "h", on: () => false, source: "the owner asked" } } }), /^Error: t: switch "Sending" source is "the owner asked", not a link to who asked for the gate\. Fix: source: "https:\/\/<the decision, issue or policy that asked for it>", or remove the gate\.$/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [], personOnly: { share: { reason: "r", how: "h", source: "https://example.test/" } } }), /person-only "share" source is/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [defineCommand({ name: "stop", summary: "S.", effect: "private", self: { owner: () => "a", source: "" } })] }), /t stop: self\.source is ""/);
});