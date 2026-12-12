// Run by `check-node-coverage.mjs merge` under node --test: merges every group's raw V8 coverage by offset into one
// canonical file in the directory the runner gave this process (NODE_V8_COVERAGE), so the runner judges the exact
// merged counts without Node's order-dependent range merger.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { included, mergeV8CoverageReports } from "./check-node-coverage.mjs";

test("the groups' raw coverage is in the runner's folder", () => {
  const from = process.env.OURO_CHECK_COVERAGE_DIR;
  const to = process.env.NODE_V8_COVERAGE;
  if (!from || !to || !existsSync(to)) throw new Error("run this through check-node-coverage.mjs merge");
  const required = process.env.OURO_CHECK_COVERAGE_INCLUDED ? JSON.parse(process.env.OURO_CHECK_COVERAGE_INCLUDED) : included;
  const reports = [];
  const seen = new Set();
  for (const group of readdirSync(from).sort()) {
    for (const file of readdirSync(join(from, group)).sort()) {
      const report = JSON.parse(readFileSync(join(from, group, file), "utf8"));
      for (const script of report.result) seen.add(script.url);
      reports.push(report);
    }
  }
  if (reports.length === 0) throw new Error(`no coverage files in ${from}`);
  // The runner leaves a file no test loaded out of its report; here that is a file the groups never ran.
  const unloaded = required.filter((file) => !seen.has(pathToFileURL(join(process.cwd(), file)).href));
  if (unloaded.length > 0) throw new Error(`no test loaded ${unloaded.join(", ")}`);
  // PID 0 with a 13-digit timestamp matches Node's coverage file pattern and never collides with this worker's own exit file.
  writeFileSync(join(to, "coverage-0-1000000000000-0.json"), JSON.stringify(mergeV8CoverageReports(reports)));
});
