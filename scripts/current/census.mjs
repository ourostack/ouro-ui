// An app's HX census (registry/ouro/census) holds the controls on each page to a baseline, which its census:update writes
// from a run. A release that renames an Ouro control without changing its ARIA role (such as Combobox's clear button
// becoming "Clear all selections") changes that baseline, and the update has to carry it: the app's main still draws the
// old label, so no pull request there can. The run after an update's push reads the census its own checks recorded and
// writes the baseline census:update would when every control that changed is one Ouro marks as its own and keeps its ARIA
// role. A change to any other control is the app's, and an ARIA role change on an Ouro control (such as spoonjoy-v2#1074,
// where Combobox's phone trigger shifted from button to combobox) stays for human review: the baseline stays and the pull
// request says so.
import { BASELINE_PATH, UNMARKED, diffMultisets, parseIdentity, stringifyCensus, updateBaseline } from "../../registry/ouro/census/census.mjs";

export { ARTIFACT_NAME as CENSUS_ARTIFACT, ACTUAL_FILE as CENSUS_FILE } from "../../registry/ouro/census/census.mjs";
export const CENSUS_BASELINE = BASELINE_PATH;

/**
 * Describes any ARIA role changes on Ouro-marked controls in one state's multiset diff.
 * Empty when every changed Ouro control keeps its ARIA role (for example, a same-role accessible-name rename).
 */
function roleChangesInState(beforeState, afterState, diff) {
  const reasons = [];
  for (const entry of diff.remarked) {
    const from = parseIdentity(entry.from);
    const to = parseIdentity(entry.to);
    if (from.role !== to.role) reasons.push(`[${from.control}/${from.part}] → [${to.control}/${to.part}]: ${from.role} → ${to.role}`);
  }

  // Signed count deltas per (control, part, context, role): same-role label renames on the same slot cancel to 0.
  const slotRoles = new Map();
  const bump = (identity, delta) => {
    if (delta === 0) return;
    const parsed = parseIdentity(identity);
    if (parsed.control === UNMARKED) return;
    const key = JSON.stringify([parsed.control, parsed.part, parsed.context, parsed.role]);
    const current = slotRoles.get(key) ?? { ...parsed, delta: 0 };
    current.delta += delta;
    slotRoles.set(key, current);
  };
  for (const entry of diff.added) bump(entry.identity, entry.count);
  for (const entry of diff.removed) bump(entry.identity, -entry.count);
  for (const entry of diff.recounted) bump(entry.identity, entry.to - entry.from);

  const net = [...slotRoles.values()].filter((entry) => entry.delta !== 0);
  const lost = net.filter((entry) => entry.delta < 0);
  const gained = net.filter((entry) => entry.delta > 0);

  const reportedParts = new Set();
  const byPart = (entries) => {
    const map = new Map();
    for (const entry of entries) {
      const partKey = `${entry.control}/${entry.part}`;
      const roles = map.get(partKey) ?? new Set();
      roles.add(entry.role);
      map.set(partKey, roles);
    }
    return map;
  };
  const lostByPart = byPart(lost);
  const gainedByPart = byPart(gained);
  for (const [partKey, lostRoles] of lostByPart) {
    const gainedRoles = gainedByPart.get(partKey);
    if (!gainedRoles) continue;
    if (![...lostRoles].some((from) => [...gainedRoles].some((to) => from !== to))) continue;
    reportedParts.add(partKey);
    const fromOnly = [...lostRoles].filter((role) => !gainedRoles.has(role)).sort();
    const toOnly = [...gainedRoles].filter((role) => !lostRoles.has(role)).sort();
    const left = (fromOnly.length ? fromOnly : [...lostRoles].sort()).join("/");
    const right = (toOnly.length ? toOnly : [...gainedRoles].sort()).join("/");
    reasons.push(`[${partKey}]: ${left} → ${right}`);
  }

  // Catch an existing marked [control/part] whose role set changed (for example, adding a second role without removing the first).
  const rolesByPart = (list) => {
    const map = new Map();
    for (const { identity, count } of list) {
      if (count <= 0) continue;
      const { control, part, role } = parseIdentity(identity);
      if (control === UNMARKED) continue;
      const partKey = `${control}/${part}`;
      const roles = map.get(partKey) ?? new Set();
      roles.add(role);
      map.set(partKey, roles);
    }
    return map;
  };
  const beforeParts = rolesByPart(beforeState);
  const afterParts = rolesByPart(afterState);
  for (const [partKey, beforeRoles] of beforeParts) {
    if (reportedParts.has(partKey)) continue;
    const afterRoles = afterParts.get(partKey);
    if (!afterRoles) continue;
    const same = beforeRoles.size === afterRoles.size && [...beforeRoles].every((role) => afterRoles.has(role));
    if (!same) {
      reportedParts.add(partKey);
      reasons.push(`[${partKey}]: ${[...beforeRoles].sort().join("/")} → ${[...afterRoles].sort().join("/")}`);
    }
  }

  // Catch cross-part or cross-control role shifts in the same state (for example, button [combobox/trigger] → combobox [combobox/input]).
  if (reasons.length === 0 && lost.length > 0 && gained.length > 0) {
    const lostRoles = [...new Set(lost.map((entry) => entry.role))].sort();
    const gainedRoles = [...new Set(gained.map((entry) => entry.role))].sort();
    if (lostRoles.some((from) => gainedRoles.some((to) => from !== to))) {
      reasons.push(`${lostRoles.join("/")} → ${gainedRoles.join("/")}`);
    }
  }

  return reasons;
}

/** Each state whose multiset differs between two censuses, as { label, marked, roleChanges }. */
function changes(before, after) {
  const out = [];
  const keys = (census) => Object.keys(census ?? {}).filter((key) => !key.startsWith("$"));
  for (const project of new Set([...keys(before), ...keys(after)])) {
    for (const journey of new Set([...keys(before?.[project]), ...keys(after?.[project])])) {
      for (const state of new Set([...keys(before?.[project]?.[journey]), ...keys(after?.[project]?.[journey])])) {
        const beforeState = before?.[project]?.[journey]?.[state] ?? [];
        const afterState = after?.[project]?.[journey]?.[state] ?? [];
        const diff = diffMultisets(beforeState, afterState);
        const identities = [...diff.added, ...diff.removed, ...diff.recounted].map((entry) => entry.identity).concat(diff.remarked.flatMap((entry) => [entry.from, entry.to]));
        if (identities.length === 0) continue;
        out.push({
          label: `${project} / ${journey} / ${state}`,
          marked: identities.every((identity) => parseIdentity(identity).control !== UNMARKED),
          roleChanges: roleChangesInState(beforeState, afterState, diff),
        });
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
 * only while every change in it is Ouro's and keeps its ARIA role.
 */
export function carryCensus({ base, actual, branch }) {
  if (base === null) return { file: null, note: null };
  const previous = JSON.parse(base);
  if (!actual) {
    if (branch === null || branch === base) return { file: null, note: null };
    const kept = changes(previous, JSON.parse(branch));
    return kept.length && kept.every((change) => change.marked && change.roleChanges.length === 0) ? { file: branch, note: null } : { file: null, note: null };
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
  const roleChanged = found.filter((change) => change.roleChanges.length > 0);
  if (roleChanged.length) {
    const detail = roleChanged.map((change) => `\`${change.label}\` (${change.roleChanges.join(", ")})`).join("; ");
    return {
      file: null,
      note: `The census baseline stays as it is: ${link} changed an Ouro control's ARIA role, in ${detail}. Ouro Current does not auto-carry ARIA role changes; review the change and run its census:update with that run once verified intentional.`,
    };
  }
  return { file: stringifyCensus(next), note: `The census baseline records the Ouro controls this release changed, from ${link}: ${list(found.map((change) => change.label))}.` };
}
