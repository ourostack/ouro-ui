// Ouro Feel's settled-stillness check: after a click or a keypress in a story, nothing moves. It renders a story, acts on its
// controls, waits for its transitions and animations to finish (nothing running for three frames in a row), then reads every
// element's box on each frame for 300 ms. A box that changes with no input is jank, and the report names the element, how far it
// moved and the frame (feel/README.md#settled-stillness).
//
//   node feel/settled.mts                         (each component's first story, in Playwright's WebKit and Chromium)
//   node feel/settled.mts --story sidebar         (one component's stories file; --story sidebar/Items for one story)
//   node feel/settled.mts --all --shard 2/4       (every story, the second of four even shares)
//   node feel/settled.mts --engine wkwebview      (the system's own WebKit)
//
// It writes settled-report.json and settled-report.md to --out (.tmp/feel/settled), and exits 1 when an element moves that
// --known (feel/settled-known.json) does not list, when an entry there matches nothing, or when nothing was measured.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildAll, engineNames, open, work, type EngineName } from "./engines.mts";
import { serveWithProbe, type ProbeService } from "./service.mts";
import { findings as findingsOf, judge, readKnown, type Finding } from "./settled-known.mts";
import type { SettledRun, Interaction } from "./fixture/settled.tsx";

const { values } = parseArgs({
  options: {
    engine: { type: "string", multiple: true },
    story: { type: "string", multiple: true },
    all: { type: "boolean", default: false },
    shard: { type: "string", default: "1/1" },
    // The made-up stories the check's own test runs: one that snaps after it settles, and one that does not.
    fixtures: { type: "boolean", default: false },
    out: { type: "string", default: join(work, "settled") },
    known: { type: "string", default: "feel/settled-known.json" },
    width: { type: "string", default: "900" },
    height: { type: "string", default: "700" },
  },
});
const engines = (values.engine ?? ["webkit", "chromium"]) as EngineName[];
for (const name of engines) if (!engineNames.includes(name)) throw new Error(`--engine must be ${engineNames.join(", ")}, not "${name}".`);
const [shardIndex, shardCount] = values.shard.split("/").map(Number) as [number, number];
if (!(shardCount >= 1 && shardIndex >= 1 && shardIndex <= shardCount)) throw new Error(`--shard takes <index>/<count>, such as 2/3, not "${values.shard}".`);
const out = resolve(values.out);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** What a story is acted on with, in order: a click on its first control, a key on it, a click on its second. */
const plan: [Interaction, number][] = [["click", 0], ["key", 0], ["click", 1]];

async function call<T>(service: ProbeService, name: string, ...args: unknown[]): Promise<T> {
  const reply = await service.send({ type: "call", name, args });
  if (!reply.ok) throw new Error(`settled.${name} failed in the page: ${reply.error}`);
  return reply.value as T;
}

const probe = await buildAll();
const service = await serveWithProbe(join(work, "page"), probe);
const found: Finding[] = [];
const measured: { engine: string; story: string }[] = [];
const unsettled: { engine: string; story: string; interaction: string; target: string }[] = [];
let runs = 0;
const versions: string[] = [];
try {
  for (const name of engines) {
    const hello = service.hello();
    const opened = await open({ engine: name, url: `${service.url}settled.html`, service, size: { width: Number(values.width), height: Number(values.height) } });
    versions.push(`${name} ${opened.engineVersion}`);
    try {
      await hello;
      const { stories } = await call<{ stories: string[] }>(service, "info");
      const known = readKnown(resolve(values.known));
      const listed = new Set(known.map((entry) => entry.story));
      // Each component's first story, and every story the known file lists, so an entry is always measured. --all takes every one.
      const real = stories.filter((story) => !story.startsWith("feel-fixture/"));
      const firsts = real.filter((story, i) => values.all || story.split("/")[0] !== real[i - 1]?.split("/")[0] || listed.has(story));
      const named = values.fixtures
        ? stories.filter((story) => story.startsWith("feel-fixture/"))
        : values.story?.length
          ? real.filter((story) => values.story!.some((part) => story === part || story.split("/")[0] === part))
          : firsts;
      for (const story of named.filter((_, i) => i % shardCount === shardIndex - 1)) {
        let measuredStory = false;
        for (const [interaction, index] of plan) {
          if (process.env.FEEL_VERBOSE) console.log(`${name} ${story} ${interaction} ${index}`);
          const run = await call<SettledRun>(service, "run", story, interaction, index);
          if (!run.target) continue;
          measuredStory = true;
          runs++;
          if (!run.settled) unsettled.push({ engine: name, story, interaction, target: run.target });
          found.push(...findingsOf(name, run));
        }
        if (measuredStory) measured.push({ engine: name, story });
      }
      console.log(`${name}: ${measured.filter((run) => run.engine === name).length} stories acted on`);
    } finally {
      await opened.close();
    }
  }
} finally {
  service.close();
}

const known = readKnown(resolve(values.known));
const { fresh, stale } = judge(known, found, measured);
const pass = fresh.length === 0 && stale.length === 0 && runs > 0;
const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const row = (f: Finding) => `| ${f.story} | ${f.engine} | ${f.interaction} on \`${f.target}\` | \`${f.element}\` | ${sign(f.dx)}, ${sign(f.dy)} | ${sign(f.dw)}, ${sign(f.dh)} | ${f.frame} (${f.atMs} ms) | ${f.moves} |`;
const head = ["| Story | Engine | Input | Element | Moved x, y (px) | Resized w, h (px) | First frame | Moves |", "| --- | --- | --- | --- | --- | --- | --- | --- |"];
const md = [
  `## Ouro Feel settle-shift: ${pass ? "pass" : "fail"}`,
  "",
  `${versions.join(", ")}: ${runs} interactions in ${new Set(measured.map((run) => run.story)).size} stories; ${found.length} elements moved after settling, ${fresh.length} of them not in \`${values.known}\`.`,
  fresh.length ? `Moved with no input after the story settled (fix the move, or list it in \`${values.known}\` with its reason and an open issue):\n\n${[...head, ...fresh.map(row)].join("\n")}\n` : "",
  stale.length ? `Listed in \`${values.known}\` but no longer seen (remove the entry):\n\n${stale.map((entry) => `- ${entry.story} \`${entry.element}\` (#${entry.issue})`).join("\n")}\n` : "",
  unsettled.length ? `Never settled within four seconds, so nothing was judged after the input:\n\n${unsettled.map((u) => `- ${u.story} in ${u.engine}: ${u.interaction} on \`${u.target}\``).join("\n")}\n` : "",
].filter(Boolean).join("\n");
writeFileSync(join(out, "settled-report.json"), `${JSON.stringify({ versions, runs, pass, found, fresh, stale, unsettled }, null, 2)}\n`);
writeFileSync(join(out, "settled-report.md"), md);
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, md, { flag: "a" });
console.log(md);
if (runs === 0) console.error("No story had a control to act on, so nothing was measured.");
process.exitCode = pass ? 0 : 1;
