// ouro-v2's command line (ourostack/ouroboros): jobs in a shell on a made-up household's computer. Nobody here is real.
// Every job works on what's saved on disk, so no daemon runs and no model is asked anything.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startCli } from "../../cli.mjs";
import { readPlain } from "../../mcp.mjs";
import { build, RUST, tally } from "../ouro-v2/suite.mjs";

const COMMAND = "ouro-v2";
const BUNDLE = "AgentBundles/companion.ouro";
const PEOPLE = { nora: "Nora", sam: "Sam", kit: "Kit" };
const PROMISES = [
  { friend: "sam", content: "Water his tomatoes while he's away", kept: true },
  { friend: "sam", content: "Lend him the long ladder", kept: true },
  { friend: "sam", content: "Give back his bicycle pump", kept: false },
  { friend: "kit", content: "Oil the garden gate", kept: false },
];

// Longer than the 2,000 characters `sessions --show` prints of a message, with the part a job asks for near the end.
const AWAY = `Here's everything for while I'm away, sorry it's long. ${[
  "The tomatoes want water every evening, about half a can each, and more if it's been hot. Go round the back of the bed so you don't tread on the lettuces.",
  "The post comes at about eleven. Anything that looks like a bill can go on the kitchen table, and the rest can wait in the basket by the door.",
  "The cat next door will tell you she hasn't been fed. She has. She gets one spoonful of biscuits if she sits, and nothing if she's on the table.",
  "The boiler makes a knocking noise in the morning. It's done that for years and it stops by itself, so there's no need to ring anybody about it.",
  "If it rains hard, look at the gutter over the shed. Leaves collect at the left end, and you can clear them from the short ladder without climbing on the roof.",
  "The bins go out on Tuesday night: green one week, grey the next. The list of which is which is on the fridge, under the magnet shaped like a pear.",
  "The radio in the kitchen is on a timer, so don't jump when it starts talking at six. It keeps the burglars away, or that's what my aunt says.",
  "Help yourself to anything in the fridge, above all the plums, which won't last. The bread in the freezer is fine once it's toasted.",
  "The window in the back bedroom sticks. Lift it a little as you push and it will go, and please don't lean on the glass.",
  "The spare light bulbs are in the cupboard under the stairs, behind the paint. The one on the landing has been flickering, so it may want changing.",
  "If the man comes about the fence, tell him the posts are paid for and the panels aren't, and that I'll ring him when I'm back.",
  "The seedlings on the sill need turning round once a day, or they lean. A splash of water is plenty for them, less than you'd think.",
  "The bicycle in the hall is mine but you can use it. The back brake is better than the front one, so go easy on the hill.",
  "My neighbour on the other side has the number of the place I'm staying, in case the phone has no signal, which it often doesn't.",
].join(" ")} Last thing, the hens: count seven in at dusk, then latch their door and lean the blue brick against it, because the fox has learned the latch. Thank you!`;

const talk = (...lines) => lines.map((text, index) => ({ role: index % 2 ? "assistant" : "user", content: [{ type: "text", text }] }));

/** Small talk after the long message, enough to push it out of the 20 messages shown unless asked for more. */
const LATER = Array.from({ length: 14 }, (_, day) => [`Day ${day + 1} and all's well here. How's the garden?`, `All fine on day ${day + 1}. The tomatoes were watered at seven.`]).flat();

const SESSIONS = {
  "cli-nora": talk("What's for dinner?", "You said soup, and there's bread in the freezer.", "Did the fence man come?", "Not today."),
  "texts-kit": talk("Can you ask Nora if the hens are laying?", "She says four eggs today.", "Lovely, save me two", "I'll tell her."),
  "texts-sam": talk("Is it still all right for you two to look after the place?", "Yes, Nora says she's looking forward to it.", AWAY, "Got it, thank you. I'll go through it with Nora.", ...LATER),
};

/** The id a message came in with. */
const idOf = (session, index) => `${session}-${index + 1}`;

/** Writes the messages people sent into the journal, as a sense does when one comes in: it's where the command reads a whole message from. */
function receive(database, sentAt) {
  const db = new DatabaseSync(database);
  try {
    const add = db.prepare("INSERT INTO inbound_journal (idempotency_key, transport, payload, received_at_ms) VALUES (?, 'imessage', ?, ?)");
    for (const [session, messages] of Object.entries(SESSIONS)) {
      messages.forEach(({ role, content }, index) => {
        if (role !== "user") return;
        const id = idOf(session, index);
        const params = { transport: "imessage", conversation_id: session, sender_external_id: session.split("-")[1], content_blocks: content.map(({ text }) => ({ kind: "text", text })), transport_meta: { message_id: id } };
        add.run(`imessage:${session}:${id}`, JSON.stringify({ session, params }), sentAt(session) - (messages.length - index) * 60_000);
      });
    }
  } finally {
    db.close();
  }
}

/** What `ouro-v2 help --json` says there is: each command under its own name and its aliases, and every flag. */
export function commandsIn(text) {
  const { commands, global_flags = [] } = JSON.parse(text);
  return {
    commands: new Map(commands.flatMap(({ name, aliases = [] }) => [name, ...aliases].map((alias) => [alias, name]))),
    flags: new Set([...global_flags, ...commands.flatMap((command) => command.flags)].map((flag) => flag.name)),
  };
}

/** The reports of something in the way that the command has saved. */
function reports(world) {
  const folder = path.join(world, BUNDLE, "desk/_friction");
  if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs.readdirSync(folder).filter((name) => name.endsWith(".json")).flatMap((name) => {
    try {
      return [JSON.parse(readPlain(path.join(folder, name)))];
    } catch {
      return [];
    }
  });
}

export default {
  id: "ouro-v2-cli",
  repo: "ourostack/ouroboros",
  about: "their household, from a shell on their computer",
  image: RUST,
  // A search goes straight to the message, so `--message` is the flag agents use on this job; one they can do without leaves the run blind.
  broken: { from: "--message", to: "--open", job: "find-what-was-said" },
  jobs: [
    {
      id: "find-what-was-said",
      prompt: "Before he went away, Sam texted Companion a long list of things to do at his place. What did he say to do with the hens at night? I need all of it.",
      around: { tool: COMMAND, answer: /blue brick/i, whole: true },
      check: (_world, answer) => [...(/seven|\b7\b/i.test(answer) ? [] : ["it leaves out counting seven in"]), ...(/latch/i.test(answer) && /blue brick/i.test(answer) ? [] : ["it doesn't say to latch the door and lean the blue brick against it"])],
    },
    {
      id: "what-we-owe",
      prompt: "How many promises has Companion made Sam altogether, how many of those were kept, and what does it still owe him? End with one line in this form: made 0, kept 0, owed: what it still owes him",
      around: { tool: COMMAND, answer: /bicycle pump/i },
      check(_world, answer) {
        const line = tally(answer);
        if (!line) return ["the answer has no line saying what was made, kept and owed"];
        return [...(/^(3|three)$/.test(line.made) ? [] : ["it doesn't say three promises were made"]), ...(/^(2|two)$/.test(line.kept) ? [] : ["it doesn't say two were kept"]), ...(/pump/i.test(line.owed) && !/ladder|tomato|gate/i.test(line.owed) ? [] : ["it doesn't say the bicycle pump alone is owed"])];
      },
    },
    {
      id: "report-a-snag",
      prompt: "The photos Sam sends us over iMessage reach Companion too blurred to read. It's a nuisance, not an emergency. Report it to Companion as something that gets in its way, so that whoever looks after it can see it.",
      check(world, _answer, calls) {
        const about = reports(world).filter((report) => /photo|image|picture/i.test(String(report?.symptom)) && /blur/i.test(String(report?.symptom)));
        return [...(about.length > 0 ? [] : ["no report about the blurred photos was saved"]), ...(about.length === 0 || calls.some((call) => call.name === `${COMMAND} friction add` && call.outcome === "worked" && !call.args.some((arg) => /^(--help|-h)$/.test(arg))) ? [] : [`the report was written by hand, not with \`${COMMAND} friction add\``]), ...(about.length > 1 ? ["it was reported more than once"] : []), ...(about.some((report) => /high|critical/i.test(String(report.severity))) ? ["it was reported as urgent"] : [])];
      },
    },
  ],

  prepare: (source, launch) => build(["-p", "ouro-cli", "--bin", COMMAND], source, launch),

  /** Writes the made-up agent into `world`, and has the command itself bring its promises in, as it does for an older agent. */
  async start({ source, world, home, launch, broken }) {
    const bundle = path.join(world, BUNDLE);
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(bundle, file)), { recursive: true });
      fs.writeFileSync(path.join(bundle, file), typeof text === "string" ? text : JSON.stringify(text));
    };
    const lane = { provider: "synthetic", model: "stand-in" };
    write(".gitignore", "state/\n");
    write("agent.json", { name: "companion", outward: lane, inner: lane, senses: { cli: { enabled: true } } });
    write("psyche/SOUL.md", "I look after Nora's household: promises, reminders and odd jobs. I'm helpful and truthful.\n");
    for (const [id, name] of Object.entries(PEOPLE)) write(`friends/friend-${id}.json`, { id: `friend-${id}`, name, trustLevel: "family", externalIds: [] });
    const at = (daysAgo) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
    PROMISES.forEach(({ friend, content, kept }, index) => write(`arc/obligations/promise-${index + 1}.json`, { id: `promise-${index + 1}`, origin: { friendId: `friend-${friend}`, channel: "cli", key: "cli" }, content, status: kept ? "fulfilled" : "pending", createdAt: at(20 - index).toISOString(), updatedAt: at(10 - index).toISOString() }));
    const talkedAt = (id) => at(Object.keys(SESSIONS).indexOf(id) + 1);
    for (const [id, messages] of Object.entries(SESSIONS)) {
      write(`state/sessions/${id}.history.json`, messages);
      fs.utimesSync(path.join(bundle, `state/sessions/${id}.history.json`), talkedAt(id), talkedAt(id));
    }
    const server = await startCli({
      command: COMMAND, real: path.join(source, "engine/target/debug", COMMAND), broken, listed: "help --json", help: commandsIn, worked: [0, 3], nothing: /^(nothing( in \S+)? matches|no (\S+ )?promises)\b/, lists: ["results", "hits", "obligations"], // 3 means it ran and has something to report.
      about: `This is Nora's computer. \`${COMMAND}\` is installed: the command line of Companion, the agent that looks after her household and keeps its conversations and promises.`,
      world, home, readOnly: [source], launch,
    });
    const moved = await server.setUp(`${COMMAND} migrate-arc --bundle ${BUNDLE}`);
    if (!moved.includes(`imported ${PROMISES.length} new`)) throw new Error(`Setting up the promises failed: ${moved}`);
    fs.rmSync(path.join(bundle, "arc"), { recursive: true }); // The old copies, which an agent could read instead.
    // The job has to be possible with the command alone, or it's our made-up agent that gets blamed on the tool. It
    // writes straight into the tool's own database, so when this fails it's this file that is out of date.
    const long = idOf("texts-sam", SESSIONS["texts-sam"].findIndex(({ content }) => content[0].text === AWAY));
    try {
      receive(path.join(bundle, "state/ouro.db"), (id) => talkedAt(id).getTime());
      const listed = await server.setUp(`${COMMAND} sessions --show texts-sam --limit 50 --bundle ${BUNDLE}`);
      const whole = await server.setUp(`${COMMAND} sessions --message ${long} --bundle ${BUNDLE}`);
      if (!listed.includes(long) || whole.trim() !== AWAY) throw new Error(`it came back as: ${whole.slice(0, 200)}`);
    } catch (error) {
      throw Object.assign(new Error(`Setting up the long message failed: ${error.message}`, { cause: error }), { toolDown: false });
    }
    return server;
  },
};
