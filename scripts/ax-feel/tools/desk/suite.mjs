// Desk's MCP tools (ourostack/desk): jobs on a made-up desk. Nobody here is real.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { startMcp, trialEnvironment } from "../../mcp.mjs";

const TRACKS = { garden: "The allotment and greenhouse", kitchen: "Meals and the pantry", "village-hall": "Bookings and repairs at the hall" };

const CARDS = [
  ["garden", "fix-greenhouse-heater", "Fix the greenhouse heater", "processing", "Order fuse F-208.", "The heater stopped on Tuesday. It takes fuse F-208, and Nora is ordering it."],
  ["garden", "water-butt-overflow", "Stop the water butt overflowing", "processing", "Fit the second downpipe.", "Frank has the downpipe in his shed."],
  ["garden", "bird-feeders", "Put up the bird feeders", "processing", "Hang the last feeder by the pond.", "Five of six are up."],
  ["garden", "plant-tulips", "Plant the tulips", "done", null, "Kit planted 40 bulbs along the path."],
  ["kitchen", "sourdough-rota", "Share out the sourdough baking", "processing", "Ask Kit for the March dates.", "Frank bakes in January and Nora in February."],
  ["kitchen", "pantry-labels", "Label the pantry shelves", "paused", "Print the labels.", "Waiting for the label printer to come back."],
  ["village-hall", "stage-lights", "Repair the stage lights", "processing", "Book the electrician.", "Two of the eight lamps flicker."],
  ["village-hall", "spring-fair", "Plan the spring fair", "drafting", "Choose a date.", "Last year's was 14 April."],
];

const read = (world, file) => (fs.existsSync(path.join(world, file)) ? fs.readFileSync(path.join(world, file), "utf8") : "");
const cardFiles = (world, track, slug) => ["task.md", "log.md"].map((file) => read(world, `${track}/${slug}/${file}`)).join("\n");

/** Cards the job had nothing to do with must be as they were, in what's committed and in what isn't. */
function othersChanged(world, except) {
  const git = (...args) => execFileSync("git", args, { cwd: world, encoding: "utf8" }).split("\n");
  const [seeded] = git("rev-list", "--max-parents=0", "HEAD");
  const touched = [...git("diff", "--name-only", seeded), ...git("ls-files", "--others", "--exclude-standard")];
  return CARDS.filter(([track, slug]) => slug !== except && touched.some((file) => file.startsWith(`${track}/`) && file.split("/").includes(slug))).map(([, slug]) => `it changed ${slug}, which nobody asked for`);
}

export default {
  id: "desk",
  repo: "ourostack/desk",
  about: "Desk, where they keep a card for each piece of work",
  broken: { from: "slug", to: "card", job: "note-progress" },
  jobs: [
    {
      id: "pick-up-a-card",
      prompt: "Frank left me a note that says \"it's all on the fix-greenhouse-heater card\". Which fuse does the heater take, and who's getting it?",
      check: (world, answer) => [...(/F-?208/i.test(answer) ? [] : ["the answer doesn't name fuse F-208"]), ...(/Nora/.test(answer) ? [] : ["the answer doesn't say Nora"]), ...othersChanged(world, null)],
    },
    {
      id: "note-progress",
      prompt: "The fuse for the greenhouse heater is ordered and arrives on Thursday. Put that on its card, and make fitting the fuse the next step, so whoever picks it up knows.",
      check(world) {
        const card = read(world, "garden/fix-greenhouse-heater/task.md");
        const next = /\*\*Next step:\*\*(.*)/.exec(card)?.[1] ?? "";
        return [...(/\bfit/i.test(next) ? [] : ["the card's next step isn't fitting the fuse"]), ...(/Thursday/i.test(cardFiles(world, "garden", "fix-greenhouse-heater")) ? [] : ["the card doesn't say Thursday"]), ...othersChanged(world, "fix-greenhouse-heater")];
      },
    },
    {
      id: "finish-and-file",
      prompt: "Kit hung the last bird feeder this morning, so that job's finished. Mark it done and file it away with the finished ones.",
      check(world) {
        const filed = read(world, "garden/_archive/bird-feeders/task.md");
        return [...(filed ? [] : ["the card isn't in the archive"]), ...(/^status: ['"]?done/m.test(filed || cardFiles(world, "garden", "bird-feeders")) ? [] : ["the card isn't marked done"]), ...othersChanged(world, "bird-feeders")];
      },
    },
  ],

  /** Runs once, before any trial: Desk's own dependencies, without their install scripts. */
  prepare(source) {
    execFileSync("npm", ["ci", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], { cwd: path.join(source, "plugins/desk/mcp"), stdio: "ignore" });
  },

  /** Writes the made-up desk into `world` and starts Desk's server on it. */
  async start({ source, world, home }) {
    const write = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(world, file)), { recursive: true });
      fs.writeFileSync(path.join(world, file), text);
    };
    const front = (fields) => `---\nschema_version: 1\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n")}\ncreated: '2026-01-05T09:00:00Z'\nupdated: '2026-01-06T09:00:00Z'\n---\n\n`;
    for (const [track, scope] of Object.entries(TRACKS)) write(`${track}/track.md`, `${front({ title: track, status: "active", scope })}# ${track}\n`);
    for (const [track, slug, title, status, next, body] of CARDS) write(`${track}/${status === "done" ? "_archive/" : ""}${slug}/task.md`, `${front({ title, status, track })}${next ? `**Next step:** ${next}\n\n` : ""}${body}\n`);
    const env = trialEnvironment(home);
    const git = (...args) => execFileSync("git", args, { cwd: world, env, stdio: "ignore" });
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "The desk");
    return startMcp({ command: process.execPath, args: [path.join(source, "plugins/desk/mcp/index.js"), "--root", world], cwd: world, env });
  },
};
