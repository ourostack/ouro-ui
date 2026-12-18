// Ouro Feel's runner: builds the probe and the page, serves them through the probe service, opens
// the page in an engine, runs each case, and judges the measures against the cases' limits
// (feel/README.md).
//
//   node feel/run.mts --engine wkwebview      (the real engine on macOS; builds its host with swiftc)
//   node feel/run.mts --engine webkit         (Playwright's WebKit: a fast first pass, a lead only)
//
// It writes feel-report.json, feel-report.md and feel-report.html to --out (.tmp/feel/report), and
// exits 1 when a measure is over its limit or a case never came to rest.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { cases, type FeelCaseSpec } from "./cases.ts";
import { buildAll, engineNames, open, work } from "./engines.mts";
import { html, judge, markdown, type Engine, type ReportEntry, type Run } from "./report.ts";
import { serveWithProbe, type ProbeService } from "./service.mts";

const { values } = parseArgs({
  options: {
    engine: { type: "string", default: "webkit" },
    host: { type: "string", default: join(work, "ouro-feel-wkwebview") },
    case: { type: "string", multiple: true },
    runs: { type: "string", default: "1" },
    out: { type: "string", default: join(work, "report") },
    width: { type: "string", default: "1280" },
    height: { type: "string", default: "800" },
  },
});
const engine = values.engine as Engine;
if (!engineNames.includes(engine)) throw new Error(`--engine must be wkwebview, webkit or chromium, not "${engine}".`);
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error(`--runs must be a whole number of 1 or more, not "${values.runs}".`);
const out = resolve(values.out);
const size = { width: Number(values.width), height: Number(values.height) };
const selected = values.case?.length ? cases.filter((spec) => values.case!.includes(spec.name)) : cases;
if (selected.length === 0) throw new Error(`No case named ${values.case!.join(", ")}. Cases: ${cases.map((spec) => spec.name).join(", ")}.`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** Runs a case once on a freshly opened page. */
async function runOnce(spec: FeelCaseSpec, service: ProbeService, shot: string): Promise<Run> {
  const hello = service.hello();
  const opened = await open({ engine, url: service.url, service, size, host: values.host });
  try {
    await hello;
    const reply = await service.send({ type: "run", case: spec.name });
    if (!reply.ok) throw new Error(`${spec.name} failed in the page: ${reply.error}`);
    const { settled, measures, chrome, evidence, evidenceOmitted, motionDetails, unmeasured, details, userAgent } = reply.result!;
    await opened.shoot(shot);
    return {
      settled,
      measures,
      ...(chrome === undefined ? {} : { chrome }),
      ...(evidence === undefined ? {} : { evidence }),
      ...(evidenceOmitted === undefined ? {} : { evidenceOmitted }),
      ...(motionDetails === undefined ? {} : { motionDetails }),
      ...(unmeasured === undefined ? {} : { unmeasured }),
      ...(details === undefined ? {} : { details }),
      userAgent,
      engineVersion: opened.engineVersion,
      os: opened.os,
      shot,
    };
  } finally {
    await opened.close();
  }
}

const probe = await buildAll();
const service = await serveWithProbe(join(work, "page"), probe);
const entries: ReportEntry[] = [];
try {
  for (const spec of selected) {
    const done: Run[] = [];
    for (let run = 1; run <= runs; run++) {
      const result = await runOnce(spec, service, join(out, `${spec.name}-${engine}-${run}.png`));
      console.log(`${spec.name} on ${engine}, run ${run}: ${JSON.stringify(result.measures)}`);
      done.push(result);
    }
    entries.push(judge(spec, engine, done));
  }
} finally {
  service.close();
}

const does = Object.fromEntries(cases.map((spec) => [spec.name, spec.does]));
writeFileSync(join(out, "feel-report.json"), `${JSON.stringify(entries, null, 2)}\n`);
writeFileSync(join(out, "feel-report.md"), markdown(entries, does));
writeFileSync(join(out, "feel-report.html"), html(entries, does));
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, markdown(entries, does), { flag: "a" });
console.log(markdown(entries, does));
process.exitCode = entries.every((entry) => entry.pass) ? 0 : 1;
