import { agentPresence } from "../../probe/chrome/agent-presence.ts";
import { textOffCenter } from "../../probe/chrome/text-off-center.ts";
import { badgeInconsistent } from "./badge-inconsistent.ts";
import type { ChromeFinding } from "./common.ts";
import { elevationMismatch } from "./elevation-mismatch.ts";
import { floatingPlaneTangent } from "./floating-plane-tangent.ts";
import { genericTitle } from "./generic-title.ts";
import { ghostAvatarGutter } from "./ghost-avatar-gutter.ts";
import { labelGrouping } from "./label-grouping.ts";
import { nestedSurface } from "./nested-surface.ts";
import { opaqueScrollShelf } from "./opaque-scroll-shelf.ts";
import { paneEdgeMismatch } from "./pane-edge-mismatch.ts";

export const chromeChecks = {
  paneEdgeMismatch,
  nestedSurface,
  labelGrouping,
  elevationMismatch,
  textOffCenter,
  agentPresence,
  opaqueScrollShelf,
  ghostAvatarGutter,
  floatingPlaneTangent,
  genericTitle,
  badgeInconsistent,
} as const;

export type ChromeMeasure = keyof typeof chromeChecks;

/** Each chrome measure's findings in the page now; a measure reads 0 when its list is empty. */
export function chromeFindings(): Record<ChromeMeasure, ChromeFinding[]> {
  const found = {} as Record<ChromeMeasure, ChromeFinding[]>;
  for (const name of Object.keys(chromeChecks) as ChromeMeasure[]) found[name] = chromeChecks[name]();
  return found;
}

/** The chrome measures by name, as the counts a Feel report holds. */
export function chromeMeasures(): Record<ChromeMeasure, number> {
  const found = chromeFindings();
  return Object.fromEntries(Object.entries(found).map(([name, list]) => [name, list.length])) as Record<ChromeMeasure, number>;
}
