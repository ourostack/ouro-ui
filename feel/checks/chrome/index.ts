import { agentPresence } from "../../probe/chrome/agent-presence.ts";
import { textOffCenter } from "../../probe/chrome/text-off-center.ts";
import { badgeInconsistent } from "./badge-inconsistent.ts";
import type { ChromeFinding } from "./common.ts";
import { containerFit } from "./container-fit.ts";
import { elevationMismatch } from "./elevation-mismatch.ts";
import { genericTitle } from "./generic-title.ts";
import { labelGrouping } from "./label-grouping.ts";
import { nestedSurface } from "./nested-surface.ts";
import { paneEdgeMismatch } from "./pane-edge-mismatch.ts";
import { stackedAction } from "./stacked-action.ts";

export const chromeChecks = {
  paneEdgeMismatch,
  nestedSurface,
  labelGrouping,
  elevationMismatch,
  textOffCenter,
  agentPresence,
  genericTitle,
  badgeInconsistent,
  stackedAction,
  containerFit,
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
