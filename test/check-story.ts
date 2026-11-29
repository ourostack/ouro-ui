import type { ComponentType } from "react";
import { vi } from "vitest";
import { commands } from "vitest/browser";
import { findDesignIssues } from "@/registry/ouro/check/design-check";
import { findFirstRunIssues } from "@/registry/ouro/check/first-run-check";
import { findImageFades } from "@/registry/ouro/check/fade-check";
import { findHiddenAnimations } from "@/registry/ouro/check/animation-check";
import { findInteractionIssues } from "@/registry/ouro/check/interaction-check";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { findOverlaps } from "@/registry/ouro/check/overlap-check";
import { findPanelIssues } from "@/registry/ouro/check/panel-check";
import { findDeadZones } from "@/registry/ouro/check/reach-check";
import { decodeImages } from "@/registry/ouro/check/in-page";
import { findSizeIssues, type PageIssue } from "@/registry/ouro/check/size-check";
import { focusState, markStateTargets, releaseStateFindings, rememberState, restoreState, stateChanges, statePoint, stateScrolled, stateTargetAvailable, type StatePartition } from "@/registry/ouro/check/state-check";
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
export async function checkStory(Story: ComponentType, layout: string = "centered", signal?: AbortSignal, mode: "all" | "rest" | "states" = "all", partition?: StatePartition): Promise<PageIssue[]> {
  if (!signal) return trackStoryCheck((current) => checkStory(Story, layout, current, mode, partition));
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
      ...findHiddenAnimations(),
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
    if (mode === "states") releaseStateFindings(rest.map((issue) => issue.ref));
    const states: PageIssue[] = [];
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const restore = async (keepScroll = false, refreshTargets = false) => {
      const needsFlush = restoreState(keepScroll, true);
      const profile = (window as unknown as { __ouroCheckProfile?: Record<string, number> }).__ouroCheckProfile;
      if (profile) {
        const key = needsFlush ? "restoreFlush" : "restoreNoop";
        profile[key] = (profile[key] ?? 0) + 1;
      }
      if (needsFlush) {
        await act(async () => {
          if (restoreState(keepScroll)) await nextFrame();
        });
      } else {
        restoreState(keepScroll);
      }
      return refreshTargets ? markStateTargets() : undefined;
    };
    await act(async () => {});
    await commands.prepareStoryPointer();
    signal.throwIfAborted();
    const driver: StoryStateDriver = {
      cancelled: () => signal.aborted,
      targets: async () => markStateTargets(),
      available: async (ref) => stateTargetAvailable(ref),
      prepare: async (control, state, visibleOnly) => {
        rememberState();
        const request = visibleOnly ? { ref: control.ref, visibleOnly: true as const } : control.ref;
        if (state !== "focus") {
          const point = statePoint(request);
          const relative = stateScrolled({ includeBaseline: true });
          const scrolled = relative && stateScrolled();
          const changes = relative && !point ? stateChanges({ relative: true }) : undefined;
          if (changes?.revealed && !changes.targetsUnchanged) changes.targets = markStateTargets();
          return { point, focused: false, relative, scrolled, changes };
        }
        findThemeIssues({ focusRef: control.ref, captureFocus: true });
        let focused = false;
        await act(async () => { focused = focusState(request); });
        const relative = stateScrolled();
        const changes = relative && !focused ? stateChanges({ relative: true }) : undefined;
        if (changes?.revealed && !changes.targetsUnchanged) changes.targets = markStateTargets();
        return { point: null, focused, relative, changes };
      },
      beginFocus: async () => {
        rememberState();
        stateChanges({ capture: true, fast: true });
      },
      endFocus: (refreshTargets) => restore(false, refreshTargets),
      beginHover: async () => {
        rememberState();
        stateChanges({ capture: true, fast: true });
      },
      endHover: restore,
      point: async (ref, visibleOnly) => statePoint(visibleOnly ? { ref, visibleOnly: true } : ref),
      restore,
      settle: async () => { await act(nextFrame); },
      inspect: async (control, state, context, relative, fast, judge, discoverBefore, observePaint) => {
        const discoverOnly = judge === false && !observePaint && (state === "focus" || !relative || context.length > 0);
        const profile = (window as unknown as { __ouroCheckProfile?: Record<string, number> }).__ouroCheckProfile;
        const endingSnapshot = () => {
          const previous = (window as unknown as { __ouroCheckEnding?: Set<Element> }).__ouroCheckEnding;
          return [...document.querySelectorAll("[data-ending-style]")].map((element) => ({
            tag: element.tagName, previous: previous?.has(element), animations: element.getAnimations({ subtree: true }).map((animation) => animation.playState),
          }));
        };
        const trace = [{ phase: "before", ending: endingSnapshot() }];
        const start = profile ? performance.now() : 0;
        const request = { finish: control.ref, relative, fast: Boolean(fast), hover: state === "hover", discoverOnly };
        let changes = stateChanges(request);
        for (let frames = 0; changes.awaitingExit; frames++) {
          if (frames === 20) throw new Error("Ouro check: an ending overlay did not settle");
          await act(nextFrame);
          changes = stateChanges(request);
        }
        trace.push({ phase: "after", ending: endingSnapshot() });
        if (profile) {
          profile.stateChangesMs = (profile.stateChangesMs ?? 0) + performance.now() - start;
          profile.stateChangesCount = (profile.stateChangesCount ?? 0) + 1;
        }
        const withTargets = () => {
          if ((discoverBefore || changes.revealed) && !changes.targetsUnchanged) changes.targets = markStateTargets();
          return changes;
        };
        if (judge === false) return withTargets();
        const timed = <T>(name: string, work: () => T): T => {
          if (!profile) return work();
          const started = performance.now();
          try { return work(); }
          finally { profile[name] = (profile[name] ?? 0) + performance.now() - started; }
        };
        const current: PageIssue[] = [...timed("hiddenMs", () => findHiddenAnimations())];
        try {
          if (changes.layout || (changes.paint && !changes.focusStackOnly)) {
            current.push(
              ...timed("overlapMs", () => findOverlaps({ currentOnly: true })),
              ...timed("clearanceMs", () => findOverlaps({ clearance: true, currentOnly: true })),
              ...await findSizeIssues({ measures: [] }),
              ...timed("fadeMs", () => findImageFades()),
              ...timed("designMs", () => findDesignIssues({})),
              ...timed("layoutMs", () => findLayoutIssues({ clearance: true })),
              ...timed("themeMs", () => findThemeIssues({ maxControls: 0 })),
              ...timed("panelMs", () => findPanelIssues({ clip: false })),
              ...timed("reachMs", () => findDeadZones({ currentOnly: true })),
            );
            if (changes.layout) current.push(...findTextIssues(), ...findWrapIssues({}), ...findFirstRunIssues());
            if (changes.layout || changes.reach) current.push(...findInteractionIssues());
          } else {
            if (changes.ring) current.push(...timed("clearanceMs", () => findOverlaps({ clearance: true, currentOnly: true, focusOnly: true })));
            // Both surface finders already exclude a newly drawn focus-only outline.
            if (changes.ring && !changes.focusOutlineOnly) current.push(...timed("designMs", () => findDesignIssues({})), ...timed("layoutMs", () => findLayoutIssues({ clearance: true })));
            if (changes.reach) current.push(...findInteractionIssues(), ...findPanelIssues({ clip: false }), ...findDeadZones({ currentOnly: true }));
          }
          if (changes.added || changes.attributes || changes.stylesheets) current.push(...timed("tokensMs", () => findOffThemeIssues({ maxIssues: 100000 })));
          if (state === "focus") current.push(...findThemeIssues({ focusRef: control.ref }));
          const label = `${state} of ${control.element}${context.length ? ` (while ${context.join(" and ")})` : ""}`;
          states.push(...current.filter((issue) => !atRest.has(signature(issue))).map((issue) => {
            const panel = issue.rule === "panel-off-screen" ? document.querySelector(`[data-ouro-check-ref~="${issue.ref}"]`) : null;
            const chain = [];
            for (let node = panel; node && node !== document.body; node = node.parentElement) {
              const style = getComputedStyle(node);
              const box = node.getBoundingClientRect();
              chain.push({ tag: node.tagName, attrs: [...node.attributes].map(({ name, value }) => [name, value]), top: box.top, bottom: box.bottom,
                position: style.position, transform: style.transform, translate: style.translate, visibility: style.visibility, opacity: style.opacity,
                animations: node.getAnimations().map((animation) => ({ state: animation.playState, timing: animation.effect?.getTiming() })) });
            }
            return { ...issue, state: label, detail: `on ${label}: ${issue.detail}${panel ? ` ${JSON.stringify({ trace, chain, active: document.activeElement?.outerHTML.slice(0, 400), scrollY })}` : ""}` };
          }));
          return withTargets();
        } finally {
          releaseStateFindings(current.map((issue) => issue.ref));
        }
      },
    };
    const page = window as unknown as { __ouroCheckStoryDriver?: StoryStateDriver };
    if (page.__ouroCheckStoryDriver) throw new Error("Ouro check: a story state walk is already running");
    page.__ouroCheckStoryDriver = driver;
    try {
      await commands.walkStoryStates(partition);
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
