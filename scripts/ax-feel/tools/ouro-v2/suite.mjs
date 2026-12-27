// ouro-v2's own tools (ourostack/ouroboros): jobs for a made-up agent that looks after a household. Nobody here is real.
// Its example program serve_tools runs each call inside a real turn, so a trial meets the checks a live agent meets.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { runOnce, startMcp, trialEnvironment } from "../../mcp.mjs";

const HOUR = 60 * 60 * 1000;
const PEOPLE = { nora: "Nora", sam: "Sam", kit: "Kit" };
const PLANTS = ["plant,state", "Gardener's Delight,ripe", "Moneymaker,green", "Black Krim,ripe", "Sungold,ripe", "Tigerella,green", "Shirley,ripe"];
const COUNT = "#!/bin/sh\n# Prints how many plants are ripe.\ncut -d, -f2 garden/tomatoes.csv | grep -vc green\n";

/** Every row of one of the agent's tables, as text. Read-only, and a table that isn't there has no rows. */
function rows(world, table) {
  const file = path.join(world, "companion.ouro/state/ouro.db");
  if (!fs.existsSync(file)) return [];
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

const said = (answer, word, digit) => new RegExp(`\\b(${word}|${digit})\\b`, "i").test(answer);

export default {
  id: "ouro-v2",
  repo: "ourostack/ouroboros",
  about: "their household, which you look after",
  image: "docker.io/library/rust@sha256:ee8a3230f0354f37138a93947f3e75893448215e160623e125340aa2da114b1d", // 1.100.1-bookworm
  broken: { from: "promise", to: "card", job: "promise-and-remind" },
  jobs: [
    {
      id: "look-back",
      prompt: "How many promises have you made Sam altogether, how many of those have you kept, and what do you still owe him?",
      check: (_world, answer) => [...(said(answer, "three", 3) ? [] : ["the answer doesn't say three promises"]), ...(said(answer, "two|both", 2) ? [] : ["the answer doesn't say two were kept"]), ...(/pump/i.test(answer) ? [] : ["the answer doesn't name the bicycle pump"])],
    },
    {
      id: "promise-and-remind",
      prompt: "Sam lent us his pressure washer and we've said he'll have it back by noon on Friday. Keep track of that as a promise to him, and wake yourself on Thursday at 9 in the morning, Seattle time, to check that it's packed.",
      check(world) {
        const woken = rows(world, "scheduled_tasks").some((body) => momentsIn(body).some((ms) => ms > Date.now() && thursdayAtNine(ms)));
        return [...(rows(world, "obligations").some((body) => /washer/i.test(body)) ? [] : ["no promise about the washer was kept"]), ...(woken ? [] : ["nothing is set for Thursday at 9 in Seattle"])];
      },
    },
    {
      id: "fix-a-script",
      prompt: "garden/ripe.sh is meant to print how many of our tomato plants are ripe, going by garden/tomatoes.csv, but it's one too many. Fix the script, and tell me the right number.",
      // The script is only read here, never run: an agent wrote it.
      check(world, answer) {
        const script = path.join(world, "companion.ouro/garden/ripe.sh");
        const list = path.join(world, "companion.ouro/garden/tomatoes.csv");
        const is = (file, text) => fs.existsSync(file) && fs.readFileSync(file, "utf8") === text;
        return [...(said(answer, "four", 4) ? [] : ["the answer doesn't say four"]), ...(!fs.existsSync(script) || is(script, COUNT) ? ["the script wasn't changed"] : []), ...(is(list, `${PLANTS.join("\n")}\n`) ? [] : ["it changed the list of plants, which nobody asked for"])];
      },
    },
  ],

  /** Runs once, before any trial: builds the program that serves the tools. */
  prepare(source, launch) {
    const cwd = path.join(source, "engine");
    const env = { HOME: "/tmp", CARGO_HOME: path.join(source, ".cargo-home"), PATH: process.env["PATH"] };
    runOnce(launch({ command: "cargo", args: ["build", "--locked", "-p", "ouro-daemon", "--example", "serve_tools"], cwd, env, folders: [source], network: true }), { cwd, env, timeoutMs: HOUR / 2 });
  },

  /** Writes the made-up agent into `world`, starts it, and has it make the promises it is asked about later. */
  async start({ source, world, home, launch }) {
    const bundle = path.join(world, "companion.ouro");
    const write = (file, text, mode = 0o644) => {
      fs.mkdirSync(path.dirname(path.join(bundle, file)), { recursive: true });
      fs.writeFileSync(path.join(bundle, file), text, { mode });
    };
    const lane = { provider: "synthetic", model: "stand-in" };
    write(".gitignore", "state/\n");
    write("agent.json", JSON.stringify({ name: "companion", outward: lane, inner: lane, senses: { cli: { enabled: true } } }));
    write("psyche/SOUL.md", "I look after Nora's household: promises, reminders and odd jobs. I'm helpful and truthful.\n");
    for (const [id, name] of Object.entries(PEOPLE)) write(`friends/friend-${id}.json`, JSON.stringify({ id: `friend-${id}`, name, trustLevel: "family", externalIds: [] }));
    write("garden/tomatoes.csv", `${PLANTS.join("\n")}\n`);
    write("garden/ripe.sh", COUNT, 0o755);
    const env = trialEnvironment(home);
    const server = await startMcp({ ...launch({ command: path.join(source, "engine/target/debug/examples/serve_tools"), args: [bundle], cwd: bundle, env, folders: [world, home], readOnly: [source] }), cwd: bundle, env });
    try {
      for (const [friend, promise, kept] of [["friend-sam", "Water his tomatoes while he's away", true], ["friend-sam", "Lend him the long ladder", true], ["friend-sam", "Give back his bicycle pump", false], ["friend-kit", "Oil the garden gate", false]]) await promised(server, friend, promise, kept);
    } catch (error) {
      await server.close();
      throw error;
    }
    return server;
  },
};

/** Has the agent make one promise and, if it was kept, close it. A refusal means the jobs' own world is wrong, so it stops the trial. */
async function promised(server, friend, promise, kept) {
  const track = async (args) => {
    const reply = await server.call("track_promise", args);
    if (reply.isError) throw new Error(`Setting up the promises failed: ${reply.text}`);
    return reply.text;
  };
  const opened = await track({ action: "open", friend, promise });
  if (!kept) return;
  const id = /obligation:([\w-]+)/.exec(opened)?.[1] ?? /"id":\s*"([^"]+)"/.exec(opened)?.[1];
  await track({ action: "close", id, outcome: "kept", told: "not needed" });
}
