import { test } from "node:test";
import assert from "node:assert/strict";
import { defineCli } from "#ouro-ax/ax-command.ts";
import { runCli } from "#ouro-ax/cli.ts";
import { feedbackCommand, feedbackText, feedbackToken } from "#ouro-ax/feedback-command.ts";
import { commandManifest } from "#ouro-ax/help.ts";

const facts = () => ({ runtime: "Node 24", lastError: "watch-timeout, exit 5" });

async function run(cli: ReturnType<typeof defineCli>, argv: string[]) {
  let out = "";
  let err = "";
  const code = await runCli(cli, argv, { stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } });
  return { code, out, err };
}

test("feedbackText is the person's words, then the tool, its version and its redacted facts", () => {
  assert.equal(feedbackText("  watch never ends\n", { tool: "notes", version: "1.2.0", facts }), "watch never ends\n\n---\nnotes 1.2.0\nruntime: Node 24\nlastError: watch-timeout, exit 5");
  assert.equal(feedbackText("x", { tool: "notes", version: "1.2.0" }), "x\n\n---\nnotes 1.2.0");
  assert.match(feedbackText("x", { tool: "notes", version: "1", facts: () => ({ log: "GET https://api.example.com/v1/me?token=abc" }) }), /^log: GET https:\/\/api\.example\.com\/…$/m);
  assert.match(feedbackText("x", { tool: "notes", version: "1", facts: () => ({ token: "hunter2" }) }), /^token: \[redacted\]$/m);
  assert.equal(feedbackToken("same"), feedbackToken("same"));
  assert.notEqual(feedbackToken("same"), feedbackToken("same."));
  assert.match(feedbackToken(""), /^[0-9a-f]{16}$/);
});

test("to a repository's issues: a filled-in link the person sends, listed in the overview and help --json", async () => {
  const cli = defineCli({ name: "notes", about: ["notes"], commands: [feedbackCommand({ tool: "notes", version: "1.2.0", to: { issues: "https://github.com/acme/notes/" }, facts })] });
  const r = await run(cli, ["feedback", "watch never ends after a reply", "--json"]);
  assert.equal(r.code, 0, r.err);
  const o = JSON.parse(r.out);
  assert.deepEqual([o.state, o.effect, o.audience.only], ["done", "private", true]);
  const [said, link] = (o.summary as string).split("\n");
  assert.equal(said, "Made a link to a new issue in acme/notes, filled with your words and notes 1.2.0's facts. Nothing was sent: open it, read it, and press Submit there. The link holds the words, so the browser keeps them in its history.");
  const url = new URL(link!);
  assert.equal(`${url.origin}${url.pathname}`, "https://github.com/acme/notes/issues/new");
  assert.equal(url.searchParams.get("title"), "watch never ends after a reply");
  assert.equal(url.searchParams.get("body"), "watch never ends after a reply\n\n---\nnotes 1.2.0\nruntime: Node 24\nlastError: watch-timeout, exit 5");
  assert.match((await run(cli, ["--help"])).out, /^ {2}feedback +Tell the people who make notes what went wrong: a filled-in issue the person sends\.$/m);
  assert.equal(commandManifest(cli, cli.commands[0]!).effect, "private");
});

test("words shaped like a secret are taken out and named, and --as-written keeps them", async () => {
  const words = 'it said "try again" for jo@example.com';
  const note = 'Shaped like a secret, so replaced in your words: email. They now read "it said \\"try again\\" for [email]". To keep it, add --as-written. ';
  const link = async (...more: string[]) => {
    const issues = defineCli({ name: "notes", about: ["notes"], commands: [feedbackCommand({ tool: "notes", version: "1", to: { issues: "https://github.com/acme/notes" } })] });
    const [said, url] = (JSON.parse((await run(issues, ["feedback", words, "--json", ...more])).out).summary as string).split("\n");
    return { said, title: new URL(url!).searchParams.get("title"), body: new URL(url!).searchParams.get("body") };
  };
  const kept = await link("--as-written");
  assert.deepEqual([kept.title, kept.body, kept.said!.startsWith("Made a link")], [words, `${words}\n\n---\nnotes 1`, true]);
  const redacted = 'it said "try again" for [email]';
  assert.deepEqual(await link(), { said: note + kept.said, title: redacted, body: `${redacted}\n\n---\nnotes 1` });

  const sent: string[] = [];
  const intake = defineCli({ name: "notes", about: ["notes"], commands: [feedbackCommand({ tool: "notes", version: "1", to: { post: "https://feedback.example.com/notes", send: (t) => (sent.push(t), { id: "f1" }) } })] });
  const send = async (...more: string[]) => JSON.parse((await run(intake, ["feedback", "it broke for jo@example.com", "--json", ...more])).out);
  assert.match((await send("--dry-run")).summary, /^Shaped like a secret, .+ To keep it, add --as-written\. Would send this .+:\nit broke for \[email\]\n/);
  assert.match((await send("--dry-run", "--as-written")).next[0].command, /^notes feedback "it broke for jo@example\.com" --as-written --confirm \S+$/);
  assert.match((await send()).summary, /^Shaped like a secret, .+ They now read "it broke for \[email\]"\. To send it again as you wrote it, add --as-written\. Sent to /);
  assert.match((await send("--as-written")).summary, /^Sent to /);
  assert.deepEqual(sent, ["it broke for [email]\n\n---\nnotes 1", "it broke for jo@example.com\n\n---\nnotes 1"]);
});

test("an intake gets what the agent sends, with its reason on the receipt, and a token from a preview sends only those words", async () => {
  const sent: string[] = [];
  let lastError = "none";
  const cli = defineCli({
    name: "notes",
    about: ["notes"],
    commands: [feedbackCommand({ tool: "notes", version: "1.2.0", to: { post: "https://feedback.example.com/notes", send: async (text) => (sent.push(text), { id: "fb-7" }) }, facts: () => ({ lastError }) })],
  });
  const preview = JSON.parse((await run(cli, ["feedback", "watch never ends", "--why", "Jo asked: tell them", "--dry-run", "--json"])).out);
  assert.deepEqual([preview.state, preview.audience.who], ["planned", "the people at feedback.example.com who read notes's feedback"]);
  assert.equal(preview.summary, "Would send this to feedback.example.com, for the people at feedback.example.com who read notes's feedback:\nwatch never ends\n\n---\nnotes 1.2.0\nlastError: none");
  const token = feedbackToken("watch never ends\n\n---\nnotes 1.2.0\nlastError: none");
  assert.deepEqual(preview.next, [{ command: `notes feedback "watch never ends" --why "Jo asked: tell them" --confirm ${token}`, why: "send exactly this" }]);
  const changed = await run(cli, ["feedback", "watch never ends, ever", "--why", "Jo asked: tell them", "--confirm", token]);
  assert.match(changed.err, /what would go is not what the preview showed\. Fix: notes feedback "watch never ends, ever" --why "Jo asked: tell them" --dry-run\.\n$/);
  lastError = "watch-timeout";
  assert.equal((await run(cli, ["feedback", "watch never ends", "--why", "Jo asked: tell them", "--confirm", token])).code, 2);
  assert.deepEqual(sent, []);
  lastError = "none";
  const done = JSON.parse((await run(cli, ["feedback", "watch never ends", "--why", "Jo asked: tell them", "--confirm", token, "--json"])).out);
  assert.deepEqual([done.state, done.summary, done.receipt.id, done.receipt.why], ["done", "Sent to feedback.example.com, for the people at feedback.example.com who read notes's feedback.", "fb-7", "Jo asked: tell them"]);
  assert.deepEqual(sent, ["watch never ends\n\n---\nnotes 1.2.0\nlastError: none"]);
  const bare = JSON.parse((await run(cli, ["feedback", "the list is empty", "--dry-run", "--json"])).out);
  assert.match(bare.next[0].command, /^notes feedback "the list is empty" --confirm \S+$/);
  assert.equal(JSON.parse((await run(cli, ["feedback", "the list is empty", "--json"])).out).receipt.why, null);
  const direct = JSON.parse((await run(cli, ["feedback", "replies arrive twice", "--why", "Jo asked: tell them", "--json"])).out);
  assert.deepEqual([direct.state, direct.receipt.why], ["done", "Jo asked: tell them"]);
  assert.deepEqual(sent.at(-1), "replies arrive twice\n\n---\nnotes 1.2.0\nlastError: none");
});
