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
import { focusState, markStateTargets, releaseStateFindings, rememberState, restoreState, settleStatePaint, stateChanges, statePoint, stateScrolled, stateTargetAvailable, stateTargetHovered, walkStates, type StatePartition } from "@/registry/ouro/check/state-check";
import { findTextIssues } from "@/registry/ouro/check/text-check";
import { findThemeIssues } from "@/registry/ouro/check/theme-check";
import { findOffThemeIssues } from "@/registry/ouro/check/token-check";
import { findWrapIssues } from "@/registry/ouro/check/wrap-check";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { settleStateTimers, startStateTimers, stopStateTimers } from "@/registry/ouro/check/state-timers.ts";
import { cleanupStories, renderStoryPage, setScheme, settle, type ComposedStory } from "./stories.tsx";
import type { StoryStateDriver } from "./check-commands.ts";
import type { StoryStateEvidence } from "./story-state-evidence.ts";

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
export async function checkStory(Story: ComponentType, layout: string = "centered", signal?: AbortSignal, mode: "all" | "rest" | "states" = "all", partition?: StatePartition, restBaseline = true, evidence?: StoryStateEvidence): Promise<PageIssue[]> {
  if (!signal) return trackStoryCheck((current) => checkStory(Story, layout, current, mode, partition, restBaseline, evidence));
  const holdIntervals = (Story as ComposedStory).parameters?.ouroCheck?.holdIntervals === true;
  let watchingRequests = false;
  try {
    if (holdIntervals) vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await commands.beginStoryRequests();
    watchingRequests = true;
    const mount = async () => {
      signal.throwIfAborted();
      const host = await renderStoryPage(Story);
      signal.throwIfAborted();
      const frame = host.parentElement!;
      if (layout !== "fullscreen") frame.style.padding = "1rem";
      await settle();
      signal.throwIfAborted();
      await decodeImages();
      signal.throwIfAborted();
      await act(async () => { await commands.settleStoryRequests(); });
      signal.throwIfAborted();
    };
    await mount();
    // The rest sweep already fails unknown findings. A state slice needs the full baseline only
    // when an existing rest finding may need to be distinguished from a new state finding.
    const rest = mode === "states" && !restBaseline ? findOffThemeIssues({ maxIssues: 100000 }) : [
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
    if (mode !== "states" || restBaseline) {
      const references = mode === "all" ? rest.flatMap(({ ref }) => {
        const element = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
        if (!element) return [];
        const path: number[] = [];
        for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
          if (!node.parentElement) return [];
          path.unshift([...node.parentElement.children].indexOf(node));
        }
        return [{ ref, path, tag: element.localName, id: element.id }];
      }) : [];
      const scheme = document.documentElement.classList.contains("dark") ? "dark" : "light";
      await cleanupStories();
      setScheme(scheme);
      await mount();
      for (const { ref, path, tag, id } of references) {
        const element = path.reduce<Element | null>((node, index) => node?.children.item(index) ?? null, document.body);
        if (element?.localName === tag && element.id === id) {
          element.setAttribute("data-ouro-check-ref", `${element.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
        }
      }
    }
    const states: PageIssue[] = [];
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const restore = async (keepScroll = false, refreshTargets = false) => {
      const needsFlush = restoreState(keepScroll, true);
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
      targets: async () => markStateTargets(),
      available: async (ref) => stateTargetAvailable(ref),
      prepare: async (control, state, visibleOnly) => {
        rememberState();
        const request = visibleOnly ? { ref: control.ref, visibleOnly: true as const } : control.ref;
        if (state !== "focus") {
          let point = statePoint(request);
          const relative = stateScrolled({ includeBaseline: true });
          const scrolled = relative && stateScrolled();
          if (scrolled) {
            await act(nextFrame);
            point = statePoint({ ref: control.ref, visibleOnly: true });
          }
          const changes = scrolled || (relative && !point) ? stateChanges({ relative: true, captureAfter: Boolean(scrolled && point) }) : undefined;
          if (changes?.revealed && !changes.targetsUnchanged) changes.targets = markStateTargets();
          const hoveredBeforeMove = Boolean(scrolled && point && changes &&
            (changes.revealed || changes.layout || changes.paint || changes.ring || changes.stylesheets) && stateTargetHovered(control.ref));
          return { point, focused: false, relative, scrolled, changes, hoveredBeforeMove };
        }
        findThemeIssues({ focusRef: control.ref, captureFocus: true });
        let focused = false;
        await act(async () => { focused = focusState(request); });
        const relative = stateScrolled({ includeBaseline: true });
        const scrolled = relative && stateScrolled();
        const changes = scrolled && !focused ? stateChanges({ relative: true }) : undefined;
        if (changes?.revealed && !changes.targetsUnchanged) changes.targets = markStateTargets();
        return { point: null, focused, relative, scrolled, changes };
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
      rebase: async () => { stateChanges({ capture: true, fast: true }); },
      point: async (ref, visibleOnly) => statePoint(visibleOnly ? { ref, visibleOnly: true } : ref),
      restore,
      settle: async () => {
        await act(async () => {
          await settleStateTimers();
          await settleStatePaint();
        });
      },
      inspect: async (control, state, context, relative, fast, judge, discoverBefore, observePaint, scrolled, after) => {
        const discoverOnly = judge === false && !observePaint && (state === "focus" || !relative || context.length > 0);
        const request = { finish: control.ref, relative, fast: Boolean(fast), hover: state === "hover" && !after, discoverOnly, captureAfter: Boolean(after) };
        let changes = stateChanges(request);
        for (let frames = 0; changes.awaitingExit; frames++) {
          if (frames === 20) throw new Error("Ouro check: an ending overlay did not settle");
          await act(nextFrame);
          changes = stateChanges(request);
        }
        if (scrolled) {
          if (state === "hover") changes.hoverChanged = changes.layout || changes.paint || changes.ring || changes.stylesheets;
          changes.layout = true;
        }
        const withTargets = () => {
          if ((discoverBefore || changes.revealed) && !changes.targetsUnchanged) changes.targets = markStateTargets();
          return changes;
        };
        if (judge === false) return withTargets();
        const current: PageIssue[] = [...findHiddenAnimations()];
        try {
          if (changes.layout || (changes.paint && !changes.focusStackOnly)) {
            const stackingOnly = Boolean(changes.focusStackChangeOnly && !changes.layout);
            current.push(
              ...findOverlaps({ currentOnly: true }),
              ...findOverlaps({ clearance: true, currentOnly: true }),
              ...(stackingOnly ? [] : await findSizeIssues({ measures: [] })),
              ...findImageFades(),
              ...findDesignIssues({ stackingOnly }),
              ...(stackingOnly ? [] : findLayoutIssues({ clearance: true })),
              ...(stackingOnly ? [] : findThemeIssues({ maxControls: 0 })),
              ...(stackingOnly ? [] : findPanelIssues({ clip: false })),
              ...findDeadZones({ currentOnly: true }),
            );
            if (changes.layout) current.push(...findTextIssues(), ...findWrapIssues({}), ...findFirstRunIssues());
            if (changes.layout || changes.reach) current.push(...findInteractionIssues());
            if (stackingOnly && changes.reach) current.push(...findPanelIssues({ clip: false }));
          } else {
            if (changes.ring) current.push(...findOverlaps({ clearance: true, currentOnly: true, focusOnly: true }));
            // Both surface finders already exclude a newly drawn focus-only outline.
            if (changes.ring && !changes.focusOutlineOnly) current.push(...findDesignIssues({}), ...findLayoutIssues({ clearance: true }));
            if (changes.reach) current.push(...findInteractionIssues(), ...findPanelIssues({ clip: false }), ...findDeadZones({ currentOnly: true }));
          }
          if (changes.added || changes.attributes || changes.stylesheets) current.push(...findOffThemeIssues({ maxIssues: 100000 }));
          if (state === "focus" && !after) current.push(...findThemeIssues({ focusRef: control.ref }));
          const label = `${after ? "after " : ""}${state} of ${control.element}${context.length ? ` (while ${context.join(" and ")})` : ""}`;
          states.push(...current.filter((issue) => !atRest.has(signature(issue))).map((issue) => ({
            ...issue,
            state: label,
            detail: `on ${label}: ${issue.detail}`,
          })));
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
      await commands.beginStoryStates();
      let timers = false;
      try {
        startStateTimers();
        timers = true;
        const proof = await walkStates({
          ...driver,
          batchedTargets: true,
          checkedRestore: true,
          hover: (point) => commands.hoverStoryState(point),
          park: () => commands.parkStoryState(),
          settle: async () => { await commands.settleStoryState(); },
          inspect: async (target, state, context, relative, _fast, judge, discoverBefore, observePaint, scrolled, after) => {
            const fast = await commands.settleStoryState(state === "hover" && Boolean(scrolled), true);
            return driver.inspect(target, state, context, relative, fast, judge, discoverBefore, observePaint, scrolled, after);
          },
        }, signal, partition);
        if (evidence) {
          if (!proof) throw new Error("Ouro check: a story state visit has no partition evidence");
          await commands.recordStoryStateProof(evidence, proof);
        }
        signal.throwIfAborted();
      } finally {
        try {
          if (timers) stopStateTimers();
        } finally {
          await commands.endStoryStates();
        }
      }
    } finally {
      delete page.__ouroCheckStoryDriver;
    }
    return mode === "states" ? states : [...rest, ...states];
  } finally {
    try {
      if (watchingRequests) await commands.endStoryRequests();
    } finally {
      if (holdIntervals) vi.useRealTimers();
    }
  }
}

/** One line a failing story names: the rule, the element and what the check measured. */
export const describeIssue = ({ rule, element, detail }: PageIssue): string => `${rule} ${element}: ${detail}`;
