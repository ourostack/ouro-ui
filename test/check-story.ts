import type { ComponentType } from "react";
import { vi } from "vitest";
import { findAccessibleNameIssues } from "@/registry/ouro/check/accessible-name-check";
import { findClearanceIssues } from "@/registry/ouro/check/clearance-check";
import { findCornerIssues, findFocusRingIssues } from "@/registry/ouro/check/corner-check";
import { findDesignIssues } from "@/registry/ouro/check/design-check";
import { findEyeIssues } from "@/registry/ouro/check/eye-check";
import { findFirstRunIssues } from "@/registry/ouro/check/first-run-check";
import { findImageFades } from "@/registry/ouro/check/fade-check";
import { findHiddenAnimations } from "@/registry/ouro/check/animation-check";
import { findInteractionIssues } from "@/registry/ouro/check/interaction-check";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { findOverlaps } from "@/registry/ouro/check/overlap-check";
import { findPanelIssues } from "@/registry/ouro/check/panel-check";
import { decodeImages } from "@/registry/ouro/check/in-page";
import { findSizeIssues, type PageIssue } from "@/registry/ouro/check/size-check";
import { findTextIssues } from "@/registry/ouro/check/text-check";
import { findThemeIssues } from "@/registry/ouro/check/theme-check";
import { findOffThemeIssues } from "@/registry/ouro/check/token-check";
import { findWrapIssues } from "@/registry/ouro/check/wrap-check";
import { renderStoryPage, settle, type ComposedStory } from "./stories.tsx";

// Ouro check's rules, run in the browser over one story at rest: the same in-page finders `ouro-check` runs on each
// page of an app (registry/ouro/check/run.ts, `checkPage`), so a component Ouro check would fail fails here first.
// The story sits in a page's <main> with the frame Storybook gives it: 1rem of padding, unless its layout is
// fullscreen. Every finding is returned; a story's known findings are waived by the caller, not here.
export async function checkStory(Story: ComponentType, layout: string = "centered"): Promise<PageIssue[]> {
  const holdIntervals = (Story as ComposedStory).parameters?.ouroCheck?.holdIntervals === true;
  if (holdIntervals) vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const host = await renderStoryPage(Story);
    const frame = host.parentElement!;
    if (layout !== "fullscreen") frame.style.padding = "1rem";
    await settle();
    await decodeImages();
    return [
      ...findHiddenAnimations(),
      ...(await findOverlaps({})),
      ...(await findSizeIssues({ measures: [] })),
      ...(await findImageFades()),
      ...(await findDesignIssues({ legacyCorners: false })),
      ...(await findCornerIssues()),
      ...findFocusRingIssues(),
      ...(await findTextIssues()),
      ...findAccessibleNameIssues(),
      ...(await findLayoutIssues({})),
      ...findClearanceIssues(),
      ...(await findThemeIssues({})),
      ...(await findOffThemeIssues({ maxIssues: 100000 })),
      ...(await findInteractionIssues()),
      ...(await findWrapIssues({})),
      ...(await findPanelIssues({ clip: false })),
      ...(await findFirstRunIssues()),
      ...findEyeIssues(),
    ];
  } finally {
    if (holdIntervals) vi.useRealTimers();
  }
}

/** One line a failing story names: the rule, the element and what the check measured. */
export const describeIssue = ({ rule, element, detail }: PageIssue): string => `${rule} ${element}: ${detail}`;
