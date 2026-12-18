import { agentPresence } from "./agent-presence.ts";
import { elevationMismatch } from "./elevation-mismatch.ts";
import { floatingPlaneTangent } from "./floating-plane-tangent.ts";
import { ghostAvatarGutter } from "./ghost-avatar-gutter.ts";
import { labelGrouping } from "./label-grouping.ts";
import { nestedSurface } from "./nested-surface.ts";
import { opaqueScrollShelf } from "./opaque-scroll-shelf.ts";
import { paneEdgeMismatch } from "./pane-edge-mismatch.ts";
import { textOffCenter } from "./text-off-center.ts";
import { prepareChromeTokens, type ChromeFinding } from "./common.ts";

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
};

export interface ChromeReport {
  measures: Record<string, number>;
  evidence: Record<string, ChromeFinding[]>;
  omitted: Record<string, number>;
}

export { prepareChromeTokens };

export function measureChrome(): ChromeReport {
  const evidenceLimit = 50;
  const evidence: ChromeReport["evidence"] = {};
  const measures: ChromeReport["measures"] = {};
  const omitted: ChromeReport["omitted"] = {};
  for (const [name, check] of Object.entries(chromeChecks)) {
    const findings = check();
    measures[name] = findings.length;
    evidence[name] = findings.slice(0, evidenceLimit);
    omitted[name] = Math.max(0, findings.length - evidenceLimit);
  }
  return { measures, evidence, omitted };
}
