// What the Ouro check action says when check.ts fails, from the report it left and its exit code (1 error, 3 findings):
//   node unjudged.mjs <report.json> <code>
// A run whose runner was too slow to judge (the report's `unjudged`) found nothing about the pages
// it could not judge, but may have found something on the others. So the two are told apart here, and
// in this repository only the first is run again (scripts/ci-fail-fast.mjs and scripts/quarantine.mjs
// read the line). A page that ran out of time in such a run counts with the first: it can't be told
// from the slow runner's doing, and the rerun judges it again. A run whose only findings are pages
// out of time counts with the first too: the runner's speed is measured after the page has run out,
// when a slow spell may be over. The step fails either way.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FOUND = "Ouro check found what the job's summary lists: fix it, or waive it with a reason in ouro-check.json.";
const where = (finding) => `${finding.page} at ${finding.width}×${finding.height} ${finding.theme}`;

/** The action's one error line for a check that ended on findings (exit 3). */
export function findingsLine(report) {
  const gated = report?.findings.filter((finding) => finding.gated) ?? [];
  if (gated.length === 0 || gated.some((finding) => !finding.timedOut)) return FOUND;
  return `Ouro check could not judge every page: ${gated.map((finding) => `${where(finding)} ${finding.detail}`).join("; ")}. Run this job again on another runner. A page that runs out of time there too is too slow for the check.`;
}

/** The action's one error line for a check that could not go on (exit 1), from its report, or from none (it stopped before it wrote one). */
export function unjudgedLine(report) {
  if (!report?.unjudged) return "Ouro check could not run: its log says why. This is no finding about your pages.";
  const gated = report.findings.filter((finding) => finding.gated);
  if (gated.some((finding) => !finding.timedOut)) return `${FOUND} It also could not judge every page: ${report.unjudged}.`;
  const late = gated.map(where);
  return `Ouro check could not judge every page: ${report.unjudged}.${late.length > 0 ? ` Out of time: ${late.join(", ")}.` : ""} Run this job again on another runner.`;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [file, code] = process.argv.slice(2);
  const report = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const line = code === "3" ? findingsLine(report) : unjudgedLine(report);
  console.log(`::error::${line.replaceAll("%", "%25").replaceAll("\n", " ")}`);
}
