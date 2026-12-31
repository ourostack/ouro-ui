// arms.mts <target> <runs> <arm,arm>: looks at a site once, then asks each wording about the same pictures.
import { mkdirSync, readFileSync, existsSync, writeFileSync, appendFileSync } from "node:fs";
import { critique, runModel } from "../feel/critic/critic.mts";
import { lookAtSite } from "../feel/critic/site.mts";
const [target = "", runs = "4", arms = "ship"] = process.argv.slice(2);
const at = JSON.parse(process.env.AT ?? "[]") as string[];
const ef = process.env.EXPECT ?? "";
const expect = existsSync(ef) ? JSON.parse(readFileSync(ef, "utf8")) : undefined;
mkdirSync("out/look", { recursive: true });
// Pictures saved by an earlier run are asked about again, so only the wording differs.
const look = existsSync("out/look/look.json") ? JSON.parse(readFileSync("out/look/look.json", "utf8")) : await lookAtSite(at, "out/look");
writeFileSync("out/look/look.json", JSON.stringify(look, null, 1));
const jobs = arms.split(",").flatMap((arm) => Array.from({ length: Number(runs) }, (_, i) => ({ arm, i: i + 1 })));
const say = (s: string) => { console.log(s); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + "\n"); };
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job; (job = jobs.shift()); ) {
    const swaps = job.arm === "ship" ? [] : (JSON.parse(readFileSync(`probe/arms/${job.arm}.json`, "utf8")) as [string, string][]);
    const models: typeof runModel = (o) => {
      let prompt = o.prompt;
      if (prompt.startsWith("Each attached picture is one page of a website")) for (const [from, to] of swaps) {
        if (!prompt.includes(from)) throw new Error(`the prompt no longer says: ${from.slice(0, 80)}`);
        prompt = prompt.replace(from, () => to);
      }
      return runModel({ ...o, prompt });
    };
    const out = `out/${job.arm}/${job.i}`; mkdirSync(out, { recursive: true });
    try {
      const ask = () => critique({ inputs: at, out, model: "claude-opus-5.5", timeoutS: 900, expect, models, look: async () => look });
      let { report, findings } = await ask();
      // The account's hourly limit refuses the sign-in: wait for it, rather than count a run that never happened.
      for (let n = 0; n < 6 && report.errors.some((e: { error: string }) => /rate limit|could not be validated/.test(e.error)); n++) {
        console.log(`${job.arm} ${job.i}: refused, waiting`);
        await new Promise((r) => setTimeout(r, 720000));
        ({ report, findings } = await ask());
      }
      say(`\n**${target} ${job.arm} ${job.i}**: ${report.recall ? `${report.recall.found}/${report.recall.expected}, missed ${report.recall.missed.map((m: { id: string }) => m.id).join(",")}` : "well made"}; ${report.findings} findings ${report.errors.map((e: { error: string }) => e.error).join("; ")}\n${findings.map((f) => `- ${f.confidence} ${f.title}`).join("\n")}`);
    } catch (e) { say(`\n**${target} ${job.arm} ${job.i}**: failed, ${(e as Error).message}`); }
  }
}));
