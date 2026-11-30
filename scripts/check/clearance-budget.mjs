import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { check } from "../../registry/ouro/check/run.ts";

const part = Number(process.env.STATE_PART);
if (!Number.isInteger(part) || part < 1 || part > 4) throw new Error("STATE_PART must be 1 through 4");
const start = Date.now();
const report = await check({
  chromium,
  targets: ["site/dist"], pages: "/apple/reins/", out: `.tmp/clearance-budget-${part}`,
  sizes: [[1440, 900]], themes: ["light"], shard: [part, 4], measured: false,
  config: JSON.parse(readFileSync(".github/ouro-check.json", "utf8")),
});
mkdirSync(".tmp/budget-reports", { recursive: true });
writeFileSync(`.tmp/budget-reports/${part}.json`, JSON.stringify(report));
console.log(JSON.stringify({
  part,
  seconds: (Date.now() - start) / 1000,
  scanned: report.scanned,
  gated: report.gated.map(({ rule, element, state, detail }) => ({ rule, element, state, detail })),
}));
