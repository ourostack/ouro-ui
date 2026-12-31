// What the Ouro check action says when check.ts exits 1, from the report it left:
//   node unjudged.mjs <report.json>
// A run whose runner was too slow to judge (the report's `unjudged`) found nothing about the pages
// it could not judge, but may have found something on the others. So the two are told apart here, and
// in this repository only the first is run again (scripts/ci-fail-fast.mjs and scripts/quarantine.mjs
// read the line). A page that ran out of time in such a run counts with the first: it can't be told
// from the slow runner's doing, and the rerun judges it again. The step fails either way.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The action's one error line for a report, or for none (the check stopped before it wrote one). */
export function unjudgedLine(report) {
  if (!report?.unjudged) return "Ouro check could not run: its log says why. This is no finding about your pages.";
  const gated = report.findings.filter((finding) => finding.gated);
  if (gated.some((finding) => !finding.timedOut)) return `Ouro check found what the job's summary lists: fix it, or waive it with a reason in ouro-check.json. It also could not judge every page: ${report.unjudged}.`;
  const late = gated.map((finding) => `${finding.page} at ${finding.width}×${finding.height} ${finding.theme}`);
  return `Ouro check could not judge every page: ${report.unjudged}.${late.length > 0 ? ` Out of time: ${late.join(", ")}.` : ""} Run this job again on another runner.`;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const file = process.argv[2];
  console.log(`::error::${unjudgedLine(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined)}`);
}
