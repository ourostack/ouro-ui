import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyReportShares } from "../registry/ouro/check/report-proof.ts";
import type { Report } from "../registry/ouro/check/run.ts";

export async function verifyDesignStateReports(dir: string, count: number): Promise<void> {
  if (!Number.isSafeInteger(count) || count < 4) throw new Error("Ouro check: invalid design shard count");
  const reports: Report[] = [];
  for (let index = 1; index <= count; index++) {
    const file = join(dir, `report-design-check-${index}-of-${count}`, "report.json");
    const report = JSON.parse(await readFile(file, "utf8")) as Report;
    if (report.shard !== `${index}/${count}`) throw new Error(`Ouro check: ${file} is not design shard ${index}/${count}`);
    reports.push(report);
  }
  if (!verifyReportShares(reports)) throw new Error("Ouro check: missing design state shards");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [dir, count] = process.argv.slice(2);
  if (!dir || !count) throw new Error("Usage: node scripts/check-state-shards.mts <artifact directory> <shard count>");
  await verifyDesignStateReports(dir, Number(count));
  console.log(`Ouro check: verified all ${count} design state shards`);
}
