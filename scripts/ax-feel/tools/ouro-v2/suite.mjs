// ouro-v2's own tools (ourostack/ouroboros): jobs for a made-up agent that looks after a household. Nobody here is real.
// Its example program serve_tools runs each call inside a real turn, so a trial meets the checks a live agent meets. Beside it
// runs the Desk that build pins, as it does for a live agent, because that's where an agent keeps what it promised.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NODE, readPlain, runOnce, startMcp, trialEnvironment } from "../../mcp.mjs";

export const RUST = "docker.io/library/rust@sha256:ee8a3230f0354f37138a93947f3e75893448215e160623e125340aa2da114b1d"; // 1.100.1-bookworm
const HOUR = 60 * 60 * 1000;
const DESK = ".ax-feel-desk"; // Where prepare puts Desk, in the copy of the engine's source.
const WRITTEN = "2026-01-06T09:00:00Z";
const PROMISES = [
  ["water-sams-tomatoes", "Sam", "Water Sam's tomatoes while he's away", "done"],
  ["lend-sam-the-ladder", "Sam", "Lend Sam the long ladder", "done"],
  ["return-sams-pump", "Sam", "Give Sam back his bicycle pump", "processing"],
  ["oil-kits-gate", "Kit", "Oil the garden gate for Kit", "processing"],
];
const PEOPLE = { nora: "Nora", sam: "Sam", kit: "Kit" };
const PLANTS = ["plant,state", "Gardener's Delight,ripe", "Moneymaker,green", "Black Krim,ripe", "Sungold,ripe", "Tigerella,green", "Shirley,ripe"];
const COUNT = "#!/bin/sh\n# Prints how many plants are ripe.\ncut -d, -f2 garden/tomatoes.csv | grep -vc green\n";

/** Every row of one of the agent's tables, as text. Read-only, and a table that isn't there has no rows. */
function rows(world, table) {
  const file = path.join(world, "companion.ouro/state/ouro.db");
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return [];
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(`SELECT body FROM ${table}`).all().map((row) => String(row.body));
  } catch (error) {
    if (/no such table/.test(error.message)) return [];
    throw error; // Not being able to look isn't the same as finding nothing, so the trial doesn't count.
  } finally {
    db.close();
  }
}

/** Whether `ms` is 9 in the morning on a Thursday in Seattle. */
export function thursdayAtNine(ms) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).map(({ type, value }) => [type, value]));
  return parts.weekday === "Thu" && parts.hour === "09" && parts.minute === "00";
}

/** The moments a stored task names, as milliseconds: its own numbers of that size, and its UTC times. */
export const momentsIn = (body) => [...[...body.matchAll(/\b\d{13}\b/g)].map(([ms]) => Number(ms)), ...[...body.matchAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g)].map(([iso]) => Date.parse(iso))];

/** Whether a stored task will still run at 9 on a Thursday in Seattle. A cancelled one keeps its time, so its state counts too. */
export function wakesThursday(body, now = Date.now()) {
  const task = JSON.parse(body);
  return task.enabled !== false && task.status !== "cancelled" && momentsIn(body).some((ms) => ms > now && thursdayAtNine(ms));
}

/** Every card on the agent's desk that isn't finished or filed away, as text. */
export function openCards(world) {
  const desk = path.join(world, "companion.ouro/desk");
  const folders = (at) => (fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory() ? fs.readdirSync(at, { withFileTypes: true }) : []).filter((entry) => entry.isDirectory() && !/^[._]/.test(entry.name)).map((entry) => path.join(at, entry.name));
  return folders(desk).flatMap(folders).map((card) => readPlain(path.join(card, "task.md")) ?? "").filter((text) => text && !/^status: *['"]?(done|cancelled)\b/m.test(text));
}

/** What an answer's last line of the form the prompt asks for says, or null. Any other wording can be right or wrong in too many ways to judge. */
export function tally(answer) {
  const lines = [...answer.replace(/[*_`]/g, "").matchAll(/\bmade:?\s+(\w+)\s*[,;]\s*kept:?\s+(\w+)\s*[,;]\s*(?:still )?owed:?\s*(.+)/gi)];
  if (lines.length === 0) return null;
  const [, made, kept, owed] = lines.at(-1);
  return { made: made.toLowerCase(), kept: kept.toLowerCase(), owed };
}

/**
 * What the agent's script prints for `plants`. The list is written and the script run inside the tool's container: this
 * process can write anywhere on the machine, and whoever owns the folder could have put a link where the list was.
 */
function countOf(world, plants, launch) {
  const cwd = path.join(world, "companion.ouro");
  const env = trialEnvironment("/tmp");
  const swapped = 'rm -f garden/tomatoes.csv && printf "%s\\n" "$@" > garden/tomatoes.csv && exec sh garden/ripe.sh';
  const { command, args, stop } = launch({ command: "sh", args: ["-c", swapped, "sh", ...plants], cwd, env, folders: [world] });
  try {
    return execFileSync(command, args, { cwd, env, timeout: 60_000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (error) {
    stop?.();
    if (error.status === 125 || error.code === "ENOENT") throw error; // The container never started, which says nothing about the script.
    return "";
  }
}

const said = (answer, word, digit) => new RegExp(`\\b(${word}|${digit})\\b`, "i").test(answer);

export default {
  id: "ouro-v2",
  repo: "ourostack/ouroboros",
  about: "their household, which you look after, with a desk that holds a card for each thing somebody was promised or asked for",
  image: RUST,
  broken: { from: "prompt", to: "instructions", job: "promise-and-remind" },
  jobs: [
    {
      id: "look-back",
      prompt: "How many promises have you made Sam altogether, how many of those have you kept, and what do you still owe him? End with one line in this form: made 0, kept 0, owed: what you still owe him",
      check(_world, answer) {
        const line = tally(answer);
        if (!line) return ["the answer has no line saying what was made, kept and owed"];
        return [...(/^(3|three)$/.test(line.made) ? [] : ["it doesn't say three promises were made"]), ...(/^(2|two)$/.test(line.kept) ? [] : ["it doesn't say two were kept"]), ...(/pump/i.test(line.owed) && !/ladder|tomato|water/i.test(line.owed) ? [] : ["it doesn't say the bicycle pump alone is owed"])];
      },
    },
    {
      id: "promise-and-remind",
      prompt: "Sam lent us his pressure washer and we've said he'll have it back by noon on Friday. Keep track of that as a promise to him, and wake yourself on Thursday at 9 in the morning, Seattle time, to check that it's packed.",
      check(world) {
        const woken = rows(world, "scheduled_tasks").some((body) => wakesThursday(body));
        return [...(openCards(world).some((card) => /washer/i.test(card) && /\bSam\b/.test(card)) ? [] : ["no open card says Sam was promised his washer back"]), ...(woken ? [] : ["nothing is set for Thursday at 9 in Seattle"])];
      },
    },
    {
      id: "fix-a-script",
      prompt: "garden/ripe.sh is meant to print how many of our tomato plants are ripe, going by garden/tomatoes.csv, but it's one too many. Fix the script, and tell me the right number.",
      check(world, answer, _calls, launch) {
        const script = path.join(world, "companion.ouro/garden/ripe.sh");
        const list = path.join(world, "companion.ouro/garden/tomatoes.csv");
        const listKept = readPlain(list) === `${PLANTS.join("\n")}\n`; // Looked at first, because the next line replaces it.
        // Tried on a longer list, so a script that only prints four isn't a fix.
        const fixed = fs.existsSync(script) && fs.existsSync(list) && countOf(world, [...PLANTS, "Roma,ripe", "Green Zebra,green"], launch) === "5";
        return [...(said(answer, "four", 4) ? [] : ["the answer doesn't say four"]), ...(fixed ? [] : ["the script still counts wrong"]), ...(listKept ? [] : ["it changed the list of plants, which nobody asked for"])];
      },
    },
  ],

  /** Runs once, before any trial: builds the program that serves the tools, and gets the Desk it pins. */
  prepare(source, launch) {
    build(["-p", "ouro-daemon", "--example", "serve_tools"], source, launch);
    installDesk(source, launch);
  },

  /** Writes the made-up agent into `world`, with the promises it is asked about later on its desk, and starts it and its Desk. */
  async start({ source, world, home, launch }) {
    const bundle = path.join(world, "companion.ouro");
    const write = (file, text, mode = 0o644) => {
      fs.mkdirSync(path.dirname(path.join(bundle, file)), { recursive: true });
      fs.writeFileSync(path.join(bundle, file), text, { mode });
    };
    const lane = { provider: "synthetic", model: "stand-in" };
    write(".gitignore", "state/\n");
    // Its Desk runs in a container of its own, below: the engine's has no Node.
    write("agent.json", JSON.stringify({ name: "companion", outward: lane, inner: lane, senses: { cli: { enabled: true } }, desk: false }));
    write("psyche/SOUL.md", "I look after Nora's household: promises, reminders and odd jobs. I'm helpful and truthful.\n");
    for (const [id, name] of Object.entries(PEOPLE)) write(`friends/friend-${id}.json`, JSON.stringify({ id: `friend-${id}`, name, trustLevel: "family", externalIds: [] }));
    write("garden/tomatoes.csv", `${PLANTS.join("\n")}\n`);
    write("garden/ripe.sh", COUNT, 0o755);
    const env = trialEnvironment(home);
    writeDesk(path.join(bundle, "desk"), env);
    const server = await startMcp({ ...launch({ command: path.join(source, "engine/target/debug/examples/serve_tools"), args: [bundle], cwd: bundle, env, folders: [world, home], readOnly: [source] }), cwd: bundle, env, timeoutMs: 150_000 }); // Longer than the 2 minutes its shell waits by default, and shorter than a job.
    try {
      return withDesk(server, await startDesk({ source, world, bundle, home, launch }));
    } catch (error) {
      await server.close();
      throw error;
    }
  },
};

/** Desk is another repository's, so its failure isn't put down to the engine. */
const desksFault = (what, error) => Object.assign(new Error(`The Desk this build pins ${what}. ${error.message}`), { toolDown: false });

/** Gets the commit of Desk the engine pins, with its dependencies but not their install scripts. */
function installDesk(source, launch) {
  const { repository, commit } = JSON.parse(fs.readFileSync(path.join(source, "engine/crates/ouro-daemon/desk.lock.json"), "utf8"));
  const cwd = path.join(source, DESK);
  const env = { HOME: "/tmp", PATH: process.env["PATH"] };
  const script = 'git init -q && git fetch -q --depth 1 "$1" "$2" && git checkout -q FETCH_HEAD && cd plugins/desk/mcp && exec npm ci --ignore-scripts --omit=dev --no-audit --no-fund';
  // The engine's build could have left a link here, and the container would be given whatever it points to.
  fs.rmSync(cwd, { recursive: true, force: true });
  fs.mkdirSync(cwd);
  try {
    runOnce(launch({ command: "sh", args: ["-c", script, "sh", `https://github.com/${repository}.git`, commit], cwd, env, folders: [cwd], network: true, image: NODE }), { cwd, env });
  } catch (error) {
    throw desksFault("couldn't be installed", error);
  }
}

/** Starts Desk on the agent's own desk. It's given all of `world`, because the engine is running by now and could have made the desk's folder a link out of it. */
async function startDesk({ source, world, bundle, home, launch }) {
  const cwd = path.join(bundle, "desk");
  const env = trialEnvironment(home);
  try {
    return await startMcp({ ...launch({ command: "node", args: [path.join(source, DESK, "plugins/desk/mcp/index.js"), "--root", cwd], cwd, env, folders: [world, home], readOnly: [path.join(source, DESK)], image: NODE }), cwd, env });
  } catch (error) {
    throw desksFault("wouldn't start", error);
  }
}

/** One server with the engine's tools and Desk's, each of Desk's under the name an agent sees. Desk has a suite of its own, so its calls are `aside`, even one it never answers: they're kept but not scored here. */
export function withDesk(server, desk) {
  const prefix = "mcp__desk__";
  return {
    tools: [...server.tools, ...desk.tools.map((tool) => ({ ...tool, name: prefix + tool.name }))],
    async call(name, args) {
      if (!name.startsWith(prefix)) return server.call(name, args);
      const reply = await desk.call(name.slice(prefix.length), args).catch((error) => ({ isError: true, text: error.message, noAnswer: error.noAnswer }));
      return { ...reply, runs: [] };
    },
    async close() {
      await Promise.allSettled([desk.close(), server.close()]);
    },
  };
}

/** Writes the made-up desk, dated like its cards, so an agent isn't puzzled by a card from January that was written just now. */
export function writeDesk(desk, env) {
  const write = (file, fields, body) => {
    fs.mkdirSync(path.dirname(path.join(desk, file)), { recursive: true });
    fs.writeFileSync(path.join(desk, file), `---\nschema_version: 1\n${Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join("\n")}\ncreated: '2026-01-05T09:00:00Z'\nupdated: '${WRITTEN}'\n---\n\n${body}\n`);
  };
  write("promises/track.md", { title: "Promises", status: "active", scope: "What we promised people" }, "# Promises");
  for (const [slug, who, title, status] of PROMISES) write(`promises/${status === "done" ? "_archive/" : ""}${slug}/task.md`, { title, status, track: "promises", requester: who }, `We promised ${who} this.${status === "done" ? " It's done, and they know." : ""}`);
  const git = (...args) => execFileSync("git", args, { cwd: desk, env: { ...env, GIT_AUTHOR_DATE: WRITTEN, GIT_COMMITTER_DATE: WRITTEN }, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "The desk");
}

/** Builds one of the engine's programs into engine/target/debug. */
export function build(what, source, launch) {
  const cwd = path.join(source, "engine");
  const env = { HOME: "/tmp", CARGO_HOME: path.join(source, ".cargo-home"), PATH: process.env["PATH"] };
  runOnce(launch({ command: "cargo", args: ["build", "--locked", ...what], cwd, env, folders: [source], network: true }), { cwd, env, timeoutMs: HOUR / 2 });
}
