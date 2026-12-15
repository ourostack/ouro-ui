// An app's HX census (registry/ouro/census) holds the controls on each page to a baseline, which its census:update writes
// from a run. A release that renames an Ouro control or changes its role changes that baseline, and the update has to
// carry it: the app's main still draws the old controls, so no pull request there can (spoonjoy-v2#1074, where Combobox's
// phone trigger became a combobox and its clear action "Clear all selections"). The run after an update's push reads the
// census its own checks recorded and writes the baseline census:update would, when every control that changed is one
// Ouro marks as its own; a change to any other control is the app's, so the baseline stays and the pull request says so.
import { BASELINE_PATH, UNMARKED, diffMultisets, parseIdentity, stringifyCensus, updateBaseline } from "../../registry/ouro/census/census.mjs";

export { ARTIFACT_NAME as CENSUS_ARTIFACT, ACTUAL_FILE as CENSUS_FILE } from "../../registry/ouro/census/census.mjs";
export const CENSUS_BASELINE = BASELINE_PATH;

/** Each state whose multiset differs between two censuses, as { label, marked }: whether every control that changed is Ouro's. */
function changes(before, after) {
  const out = [];
  const keys = (census) => Object.keys(census ?? {}).filter((key) => !key.startsWith("$"));
  for (const project of new Set([...keys(before), ...keys(after)])) {
    for (const journey of new Set([...keys(before?.[project]), ...keys(after?.[project])])) {
      for (const state of new Set([...keys(before?.[project]?.[journey]), ...keys(after?.[project]?.[journey])])) {
        const diff = diffMultisets(before?.[project]?.[journey]?.[state] ?? [], after?.[project]?.[journey]?.[state] ?? []);
        const identities = [...diff.added, ...diff.removed, ...diff.recounted].map((entry) => entry.identity).concat(diff.remarked.flatMap((entry) => [entry.from, entry.to]));
        if (identities.length === 0) continue;
        out.push({ label: `${project} / ${journey} / ${state}`, marked: identities.every((identity) => parseIdentity(identity).control !== UNMARKED) });
      }
    }
  }
  return out;
}

const list = (labels) => labels.map((label) => `\`${label}\``).join(", ");

/**
 * The census baseline the update carries: { file, note }. `base` is the default branch's baseline text, `actual` the
 * census the update's own checks recorded with the run it came from ({ census, run: { id, url } }) or null, and `branch`
 * the baseline text on the update's branch. With no census of the branch's commit yet, what the branch recorded stays
 * while every change in it is Ouro's.
 */
export function carryCensus({ base, actual, branch }) {
  if (base === null) return { file: null, note: null };
  const previous = JSON.parse(base);
  if (!actual) {
    if (branch === null || branch === base) return { file: null, note: null };
    const kept = changes(previous, JSON.parse(branch));
    return kept.length && kept.every((change) => change.marked) ? { file: branch, note: null } : { file: null, note: null };
  }
  const link = `[its census run](${actual.run.url})`;
  let next;
  try {
    next = updateBaseline({ previous, actual: actual.census }).baseline;
  } catch (error) {
    return { file: null, note: `The census baseline stays as it is: ${link} could not be recorded (${String(error.message).split("\n")[0]}).` };
  }
  const found = changes(previous, next);
  if (found.length === 0) return { file: null, note: null };
  const theirs = found.filter((change) => !change.marked).map((change) => change.label);
  if (theirs.length) return { file: null, note: `The census baseline stays as it is: ${link} changed a control Ouro does not mark, in ${list(theirs)}. Run its census:update with that run once the change is checked.` };
  return { file: stringifyCensus(next), note: `The census baseline records the Ouro controls this release changed, from ${link}: ${list(found.map((change) => change.label))}.` };
}
