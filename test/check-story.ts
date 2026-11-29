import type { ComponentType } from "react";
import { vi } from "vitest";
import { commands } from "vitest/browser";
import { findDesignIssues } from "@/registry/ouro/check/design-check";
import { findFirstRunIssues } from "@/registry/ouro/check/first-run-check";
import { findImageFades } from "@/registry/ouro/check/fade-check";
import { findInteractionIssues } from "@/registry/ouro/check/interaction-check";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { findOverlaps } from "@/registry/ouro/check/overlap-check";
import { findPanelIssues } from "@/registry/ouro/check/panel-check";
import { findDeadZones } from "@/registry/ouro/check/reach-check";
import { decodeImages } from "@/registry/ouro/check/in-page";
import { findSizeIssues, type PageIssue } from "@/registry/ouro/check/size-check";
import { focusState, markStateTargets, rememberState, restoreState, stateChanges, statePoint, stateScrolled } from "@/registry/ouro/check/state-check";
import { findTextIssues } from "@/registry/ouro/check/text-check";
import { findThemeIssues } from "@/registry/ouro/check/theme-check";
import { findOffThemeIssues } from "@/registry/ouro/check/token-check";
import { findWrapIssues } from "@/registry/ouro/check/wrap-check";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { renderStoryPage, settle, type ComposedStory } from "./stories.tsx";
import type { StoryStateDriver } from "./check-commands.ts";

let running: { controller: AbortController; done: Promise<void> } | undefined;

export async function trackStoryCheck<T>(check: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (running) throw new Error("Ouro check: a story state walk is already running");
  const controller = new AbortController();
  let finish!: () => void;
  const done = new Promise<void>((resolve) => { finish = resolve; });
  running = { controller, done };
  try {
    return await check(controller.signal);
  } finally {
    running = undefined;
    finish();
  }
}

export async function stopStoryCheck(): Promise<void> {
  const check = running;
  if (!check) return;
  check.controller.abort();
  try {
    await commands.cancelStoryStates();
  } finally {
    await check.done;
  }
}

// Ouro check's rules, run in the browser over one story at rest and in its hover and focus states: the same in-page finders `ouro-check` runs on each
// page of an app (registry/ouro/check/run.ts, `checkPage`), so a component Ouro check would fail fails here first.
// The story sits in a page's <main> with the frame Storybook gives it: 1rem of padding, unless its layout is
// fullscreen. Every finding is returned; a story's known findings are waived by the caller, not here.
export async function checkStory(Story: ComponentType, layout: string = "centered", signal?: AbortSignal, mode: "all" | "rest" | "states" = "all"): Promise<PageIssue[]> {
  if (!signal) return trackStoryCheck((current) => checkStory(Story, layout, current, mode));
  const holdIntervals = (Story as ComposedStory).parameters?.ouroCheck?.holdIntervals === true;
  try {
    if (holdIntervals) vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    signal.throwIfAborted();
    const host = await renderStoryPage(Story);
    signal.throwIfAborted();
    const frame = host.parentElement!;
    if (layout !== "fullscreen") frame.style.padding = "1rem";
    await settle();
    signal.throwIfAborted();
    await decodeImages();
    signal.throwIfAborted();
    const rest = [
      ...(await findOverlaps({})),
      ...(await findOverlaps({ clearance: true })),
      ...(await findSizeIssues({ measures: [] })),
      ...(await findImageFades()),
      ...(await findDesignIssues({})),
      ...(await findTextIssues()),
      ...(await findLayoutIssues({ clearance: true })),
      ...(await findThemeIssues({})),
      ...(await findOffThemeIssues({ maxIssues: 100000 })),
      ...(await findInteractionIssues()),
      ...(await findWrapIssues({})),
      ...(await findPanelIssues({ clip: false })),
      ...(await findFirstRunIssues()),
      ...(await findDeadZones()),
    ];
    signal.throwIfAborted();
    if (mode === "rest") return rest;
    const signature = (issue: PageIssue) => JSON.stringify([issue.rule, issue.element, issue.detail]);
    const atRest = new Set(rest.map(signature));
    const states: PageIssue[] = [];
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const profile = (window as unknown as { __ouroCheckProfile?: { kind: string; elapsed: number; changes?: unknown }[] }).__ouroCheckProfile;
    const measure = <T,>(kind: string, run: () => T): T => {
      const start = performance.now();
      const result = run();
      profile?.push({ kind, elapsed: performance.now() - start });
      return result;
    };
    const restore = () => act(async () => {
      if (restoreState()) await nextFrame();
    });
    await act(async () => {});
    await commands.prepareStoryPointer();
    signal.throwIfAborted();
    const driver: StoryStateDriver = {
      cancelled: () => signal.aborted,
      targets: async () => markStateTargets(),
      prepare: async (control, state) => {
        rememberState();
        if (state !== "focus") {
          const point = statePoint(control.ref);
          const relative = stateScrolled();
          return { point, focused: false, relative, changes: relative && !point ? stateChanges({ relative: true }) : undefined };
        }
        findThemeIssues({ focusRef: control.ref, captureFocus: true });
        let focused = false;
        await act(async () => { focused = focusState(control.ref); });
        const relative = stateScrolled();
        return { point: null, focused, relative, changes: relative && !focused ? stateChanges({ relative: true }) : undefined };
      },
      beginFocus: async () => {
        const start = performance.now();
        rememberState();
        stateChanges({ capture: true, fast: true });
        profile?.push({ kind: "capture focus", elapsed: performance.now() - start });
      },
      endFocus: restore,
      beginHover: async () => {
        const start = performance.now();
        rememberState();
        stateChanges({ capture: true, fast: true });
        profile?.push({ kind: "capture hover", elapsed: performance.now() - start });
      },
      endHover: restore,
      point: async (ref) => statePoint(ref),
      restore,
      settle: async () => { await act(nextFrame); },
      inspect: async (control, state, context, relative, fast) => {
        const start = performance.now();
        const changes = stateChanges({ finish: control.ref, relative, fast: Boolean(fast) });
        const snapshotTime = performance.now() - start;
        const current: PageIssue[] = [];
        if (changes.layout || (changes.paint && !changes.focusStackOnly)) {
          current.push(
            ...measure("overlap", () => findOverlaps({ currentOnly: true })),
            ...measure("clearance", () => findOverlaps({ clearance: true, currentOnly: true })),
            ...await measure("size", () => findSizeIssues({ measures: [] })),
            ...await measure("fades", () => findImageFades()),
            ...measure("design", () => findDesignIssues({})),
            ...measure("layout", () => findLayoutIssues({ clearance: true })),
            ...measure("theme", () => findThemeIssues({ maxControls: 0 })),
            ...measure("panel", () => findPanelIssues({ clip: false })),
            ...measure("reach", () => findDeadZones({ currentOnly: true })),
          );
          if (changes.layout) current.push(...findTextIssues(), ...findWrapIssues({}), ...findFirstRunIssues());
          if (changes.layout || changes.reach) current.push(...findInteractionIssues());
        } else {
          if (changes.ring) current.push(...findOverlaps({ clearance: true, currentOnly: true, focusOnly: true }));
          // Both surface finders already exclude a newly drawn focus-only outline.
          if (changes.ring && !changes.focusOutlineOnly) current.push(...findDesignIssues({}), ...findLayoutIssues({ clearance: true }));
          if (changes.reach) current.push(...findInteractionIssues(), ...findPanelIssues({ clip: false }), ...findDeadZones({ currentOnly: true }));
        }
        if (changes.added || changes.attributes || changes.stylesheets) current.push(...findOffThemeIssues({ maxIssues: 100000 }));
        if (state === "focus") current.push(...findThemeIssues({ focusRef: control.ref }));
        profile?.push({ kind: `${state} snapshot`, elapsed: snapshotTime, changes });
        profile?.push({ kind: `${state} rules`, elapsed: performance.now() - start - snapshotTime, changes });
        const label = `${state} of ${control.element}${context.length ? ` (while ${context.join(" and ")})` : ""}`;
        states.push(...current.filter((issue) => !atRest.has(signature(issue))).map((issue) => ({ ...issue, state: label, detail: `on ${label}: ${issue.detail}` })));
        return changes;
      },
    };
    const page = window as unknown as { __ouroCheckStoryDriver?: StoryStateDriver };
    if (page.__ouroCheckStoryDriver) throw new Error("Ouro check: a story state walk is already running");
    page.__ouroCheckStoryDriver = driver;
    try {
      await commands.walkStoryStates();
      signal.throwIfAborted();
    } finally {
      delete page.__ouroCheckStoryDriver;
    }
    return mode === "states" ? states : [...rest, ...states];
  } finally {
    if (holdIntervals) vi.useRealTimers();
  }
}

/** One line a failing story names: the rule, the element and what the check measured. */
export const describeIssue = ({ rule, element, detail }: PageIssue): string => `${rule} ${element}: ${detail}`;
