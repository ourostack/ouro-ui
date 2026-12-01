export { focusState, markStateTargets, releaseStateFindings, rememberState, restoreState, settleStatePaint, stateChanges, statePoint, stateScrolled, stateTargetAvailable, stateTargetHovered, walkStates };
export type { StateChanges, StateDriver, StateKind, StatePartition, StateTarget };

import type { FocusRingBaseline } from "./theme-check.ts";
import { stateGroupCount, type StateProof } from "./state-proof.ts";

// These functions run in the page after it has loaded. They share no module state because Playwright serializes each
// one separately; the saved focus and scroll positions stay on the page until the current state has been judged.

interface StateTarget {
  ref: string;
  element: string;
  identity?: string;
  ownerKey?: string;
  route?: string;
  overlay?: string;
  focus: boolean;
  row: boolean;
  ancestors?: string[];
}

interface StatePartition {
  index: number;
  count: number;
}

type StateKind = "hover" | "focus";

interface StateChanges {
  layout: boolean;
  paint: boolean;
  ring: boolean;
  equivalent?: boolean;
  targetsUnchanged?: boolean;
  focusOutlineOnly?: boolean;
  focusStackOnly?: boolean;
  focusStackChangeOnly?: boolean;
  hoverChanged?: boolean;
  awaitingExit?: boolean;
  reach: boolean;
  added: boolean;
  revealed: boolean;
  attributes: boolean;
  stylesheets: boolean;
  targets?: StateTarget[] | undefined;
}

interface StatePreparation {
  point: { x: number; y: number } | null;
  focused: boolean;
  revealed?: boolean;
  changes?: StateChanges | undefined;
  relative?: boolean | undefined;
  scrolled?: boolean | undefined;
  hoveredBeforeMove?: boolean | undefined;
}

interface StateDriver {
  batchedTargets?: boolean;
  checkedRestore?: boolean;
  targets: () => Promise<StateTarget[]>;
  available?: (ref: string) => Promise<boolean>;
  prepare: (target: StateTarget, state: StateKind, visibleOnly?: boolean) => Promise<StatePreparation>;
  beginFocus: () => Promise<void>;
  endFocus: (refreshTargets?: boolean) => Promise<StateTarget[] | void>;
  beginHover: () => Promise<void>;
  endHover: () => Promise<StateTarget[] | void>;
  rebase?: () => Promise<void>;
  point: (ref: string, visibleOnly?: boolean) => Promise<{ x: number; y: number } | null>;
  hover: (point: { x: number; y: number }) => Promise<void>;
  settle: () => Promise<void>;
  /** Settles the current state before judging it. */
  inspect: (target: StateTarget, state: StateKind, context: readonly string[], relative?: boolean, fast?: boolean, judge?: boolean, discoverBefore?: boolean, observePaint?: boolean, scrolled?: boolean, after?: boolean) => Promise<StateChanges>;
  park: () => Promise<void>;
  restore: (keepScroll?: boolean, refreshTargets?: boolean) => Promise<StateTarget[] | void>;
}

function settleStatePaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

async function walkStates(driver: StateDriver, signal?: AbortSignal, partition?: StatePartition): Promise<StateProof | undefined> {
  signal?.throwIfAborted();
  if (partition && (!Number.isInteger(partition.index) || !Number.isInteger(partition.count) ||
    partition.index < 0 || partition.count < 1 || partition.index >= partition.count)) {
    throw new Error("Ouro check: invalid state partition");
  }
  await driver.park();
  await driver.settle();
  const initial = await driver.targets();
  signal?.throwIfAborted();
  // Every render must assign the same target to the same group, even when other targets mount later.
  const groupCount = partition ? stateGroupCount(partition.count) : 1;
  const group = partition ? partition.index % groupCount : 0;
  const groupSize = partition ? Math.ceil((partition.count - group) / groupCount) : 1;
  const groupPart = partition ? Math.floor(partition.index / groupCount) : 0;
  const shareGroup = groupSize > 1;
  const keyOf = (target: StateTarget) => target.ownerKey ?? target.identity ?? target.element;
  const fields = (target: StateTarget) => [
    target.route ?? target.element, target.identity ?? target.element, keyOf(target),
    target.focus, target.row, target.overlay ?? null,
  ] as const;
  const inventory = (targets: readonly StateTarget[]) => targets.map((target) => JSON.stringify(fields(target)));
  const initialFields = partition ? initial.map(fields) : [];
  const proof: StateProof | undefined = partition ? { partition, targets: initialFields.map((entry) => JSON.stringify(entry)), shared: [] } : undefined;
  const sharedInventory = (targets: readonly StateTarget[]) => {
    const unchanged = targets.length === initialFields.length && targets.every((candidate, index) => {
      const [route, identity, ownerKey, focus, row, overlay] = initialFields[index]!;
      return (candidate.route ?? candidate.element) === route && (candidate.identity ?? candidate.element) === identity &&
        keyOf(candidate) === ownerKey && candidate.focus === focus && candidate.row === row && (candidate.overlay ?? null) === overlay;
    });
    return unchanged ? null : inventory(targets);
  };
  const siblings = new Map<string, StateTarget[]>();
  for (const target of initial) {
    const key = keyOf(target);
    const group = siblings.get(key) ?? [];
    group.push(target);
    siblings.set(key, group);
  }
  const distinctSibling = (target: StateTarget) => {
    const group = siblings.get(keyOf(target));
    if (!target.identity || !group || group.length < 2) return undefined;
    const identities = group.map((member) => member.identity);
    return identities.every(Boolean) && new Set(identities).size === identities.length && identities.includes(target.identity)
      ? target.identity : undefined;
  };
  const hashOf = (target: StateTarget, state: StateKind, route: readonly string[], member?: string) => {
    let hash = 0x811c9dc5;
    for (const character of JSON.stringify([...route, state, member ?? keyOf(target)])) {
      hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193) >>> 0;
    }
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
    return (hash ^ (hash >>> 16)) >>> 0;
  };
  // Dense roots are shared only within their group, so large reveals can be split without every partition walking every root.
  const owns = (target: StateTarget, state: StateKind, route: readonly string[], root: boolean) => {
    if (!partition || partition.count === 1) return true;
    const hash = hashOf(target, state, route);
    const member = distinctSibling(target);
    const memberHash = member ? hashOf(target, state, route, member) : undefined;
    const groupHash = root ? memberHash ?? hash : hash;
    const part = memberHash === undefined ? Math.floor(hash / groupCount) % groupSize
      : root ? Math.floor(memberHash / groupCount) % groupSize : memberHash % groupSize;
    if (shareGroup) return root
      ? groupHash % groupCount === group && part === groupPart
      : (member ? part : hash % groupSize) === groupPart;
    return hash % partition.count === partition.index;
  };
  const replacement = (target: StateTarget, state: StateKind, before: readonly StateTarget[], after: readonly StateTarget[]) => {
    const same = (candidate: StateTarget) => (target.identity ?? target.element) === (candidate.identity ?? candidate.element) &&
      (state !== "focus" || candidate.focus);
    const previousMatches = before.filter(same);
    const matches = after.filter(same);
    const routed = target.route && after.filter((candidate) => candidate.route === target.route && same(candidate));
    if (routed && routed.length === 1 && (previousMatches.length <= 1 || previousMatches.length === matches.length)) return routed[0];
    for (const ancestor of [...(target.ancestors ?? []), ""]) {
      const inScope = (candidate: StateTarget) => !ancestor || candidate.ancestors?.includes(ancestor);
      const previous = before.filter((candidate) => same(candidate) && inScope(candidate));
      const next = after.filter((candidate) => same(candidate) && inScope(candidate));
      const index = previous.findIndex((candidate) => candidate.ref === target.ref);
      if (index >= 0 && next.length === previous.length) return next[index];
    }
    if (matches.length === 1 && previousMatches.length <= 1) return matches[0];
    return undefined;
  };
  // A remount may repeat the same restored transition with fresh element refs.
  const restoredKey = (target: StateTarget, state: StateKind) =>
    `\0${JSON.stringify([state, target.route ?? keyOf(target), target.identity ?? target.element])}`;
  type VisitResult = { revealed: boolean; rebase?: boolean; targets?: StateTarget[]; recovered?: StateTarget[]; missing?: boolean; visited?: boolean; judged?: boolean };
  const visit = async (target: StateTarget, state: StateKind, parentHover: StateTarget | null, context: string[], route: string[], ancestors: ReadonlySet<string>, visible: ReadonlyMap<string, StateTarget>, owner?: number, origins?: Map<string, StateTarget>, before: readonly StateTarget[] = [], replayed = false, visibleOnly = false, refreshAfter = false, localRoot = false): Promise<VisitResult> => {
    signal?.throwIfAborted();
    const outcome: VisitResult = { revealed: false };
    if ((ancestors.has(target.ref) && !(state === "focus" && parentHover?.ref === target.ref)) || ancestors.has(restoredKey(target, state))) return outcome;
    if ([...ancestors].filter((ancestor) => !ancestor.startsWith("\0")).length >= 32) throw new Error(`Ouro check: state traversal exceeded 32 nested reveals at ${target.element}; make the reveal stable while it is inspected`);
    const path = new Set([...ancestors, target.ref]);
    let keepScroll = false;
    let prepared = true;
    try {
      const judge = owner === undefined ? owns(target, state, route, !ancestors.size && !localRoot) : true;
      const preparation = await driver.prepare(target, state, visibleOnly);
      let { point } = preparation;
      const { focused, revealed = false, changes, relative, scrolled } = preparation;
      signal?.throwIfAborted();
      // Scrolling can mount controls before the pointer reaches the row; they are not its hover reveal.
      const beforeHover = state === "hover" && (revealed || changes?.revealed)
        ? new Map((changes?.targets ?? (changes?.targetsUnchanged ? [...visible.values()] : await driver.targets())).map((candidate) => [candidate.ref, candidate]))
        : visible;
      signal?.throwIfAborted();
      const scrollTargets = state === "hover" && (revealed || changes?.revealed)
        ? [...beforeHover.values()].filter((candidate) => {
          const previous = visible.get(candidate.ref);
          return !previous || (candidate.focus && !previous.focus) || (candidate.row && !previous.row);
        })
        : [];
      if (scrollTargets.length) {
        const splitScroll = Boolean(partition && partition.count > 1 && owner === undefined && shareGroup);
        await visitAll(scrollTargets, parentHover, context, route, ancestors,
          splitScroll ? undefined : owner ?? partition?.index, false, [...beforeHover.values()], true, splitScroll);
        point = await driver.point(target.ref, true);
      }
      let visited = false;
      if (state === "hover" && point) {
        await driver.hover(point);
        visited = true;
      } else if (state === "focus" && focused) visited = true;
      outcome.visited = visited;
      signal?.throwIfAborted();
      const missing = !visited && !replayed && (!parentHover || !changes?.revealed)
        ? !(driver.available ? await driver.available(target.ref) : (await driver.targets()).some((candidate) => candidate.ref === target.ref))
        : false;
      if (missing && !parentHover) {
        outcome.missing = true;
        return outcome;
      }
      if (missing && parentHover) {
        prepared = false;
        await driver.restore();
        signal?.throwIfAborted();
        let parent = parentHover;
        let anchor = await driver.point(parent.ref, visibleOnly);
        if (!anchor) {
          const current = await driver.targets();
          signal?.throwIfAborted();
          const nextParent = replacement(parent, "hover", before, current);
          if (nextParent) {
            parent = nextParent;
            anchor = await driver.point(parent.ref, visibleOnly);
          }
        }
        if (anchor) {
          signal?.throwIfAborted();
          await driver.park();
          signal?.throwIfAborted();
          await driver.hover(anchor);
          signal?.throwIfAborted();
          await driver.settle();
          signal?.throwIfAborted();
          const current = await driver.targets();
          signal?.throwIfAborted();
          const next = replacement(target, state, before, current);
          if (next) {
            const known = new Set(before.flatMap((candidate) => {
              const found = replacement(candidate, candidate.focus ? "focus" : "hover", before, current);
              return found ? [found.ref] : [];
            }));
            const result = await visit(next, state, parent, context, route, ancestors, new Map(current.map((candidate) => [candidate.ref, candidate])), owner, origins, before, true, visibleOnly, refreshAfter, localRoot);
            return { ...result, recovered: [...current.filter((candidate) => known.has(candidate.ref)), ...(result.recovered ?? [])] };
          }
        }
        return outcome;
      }
      const shareHover = Boolean(partition && partition.count > 1 && owner === undefined && state === "hover");
      const splitHover = shareHover && shareGroup;
      const inspected = visited ? await driver.inspect(target, state, context, relative, undefined, judge, revealed || Boolean(changes?.revealed), splitHover, scrolled) : changes;
      outcome.judged = visited && judge;
      const changed = Boolean(visited && inspected?.revealed);
      signal?.throwIfAborted();
      const sameReveal = state === "hover" && inspected?.equivalent && !revealed && !changes?.revealed;
      const paintedHover = visited && state === "hover" && Boolean(inspected &&
        (inspected.hoverChanged ?? (inspected.layout || inspected.paint || inspected.ring || inspected.stylesheets)));
      const scrolledHover = visited && state === "hover" && preparation.hoveredBeforeMove && Boolean(
        revealed || changes?.revealed || changes?.layout || changes?.paint || changes?.ring || changes?.stylesheets,
      );
      const scrolledControls = state === "hover" && scrollTargets.some((candidate) =>
        candidate.focus && (candidate.ref === target.ref || candidate.ancestors?.includes(target.ref)));
      // Scrolling may reveal a whole virtual list, so its targets need their own shares.
      const shareScroll = Boolean(partition && partition.count > 1 && owner === undefined && state === "focus" && (scrolled ?? relative));
      const discover = judge || shareScroll || shareHover;
      const stableHoverScroll = state === "hover" && !parentHover && context.length === 0 && Boolean(relative) && Boolean(inspected
        && !revealed && !changes?.revealed && !changes?.layout && !changes?.paint && !changes?.ring && !changes?.stylesheets);
      const hoverChanged = Boolean(inspected && (
        (inspected.hoverChanged ?? inspected.layout) || inspected.paint || inspected.ring || inspected.reach ||
        inspected.added || inspected.revealed || inspected.attributes || inspected.stylesheets
      ));
      keepScroll = (state === "focus" && Boolean(relative)) ||
        (stableHoverScroll && (!hoverChanged || Boolean(driver.rebase)));
      outcome.rebase = state === "focus" ? Boolean(visited && scrolled && keepScroll && driver.rebase) : stableHoverScroll && keepScroll && hoverChanged;
      const discovered = revealed || Boolean(changes?.revealed) || changed;
      const persistentControls = state === "hover" && target.row && Boolean(origins?.size) && [...visible.values()].some((candidate) => {
        const origin = origins?.get(candidate.ref);
        return candidate.focus && origin && origin.ref !== target.ref && !target.ancestors?.includes(origin.ref);
      });
      const needsCurrent = discovered || ((paintedHover || scrolledHover || persistentControls) && discover);
      const current = needsCurrent
        ? !discovered ? persistentControls ? [...visible.values()] : before
          : inspected?.targets ?? (inspected?.targetsUnchanged ? changes?.targets : undefined)
            ?? (inspected?.targetsUnchanged && (!changes || changes.targetsUnchanged) ? before : await driver.targets())
        : undefined;
      if (proof && shareGroup && owner === undefined && visited) {
        const observed = inspected?.targetsUnchanged && (!changes || changes.targetsUnchanged)
          ? [...visible.values()]
          : discovered ? current ?? await driver.targets() : await driver.targets();
        proof.shared.push({ path: JSON.stringify([...route, state, target.route ?? keyOf(target)]), targets: sharedInventory(observed) });
      }
      if (current) {
        const newlyVisible = discovered ? current.filter((candidate) => {
          const previous = (state === "hover" ? beforeHover : visible).get(candidate.ref);
          return !previous || (candidate.focus && !previous.focus) || (candidate.row && !previous.row);
        }) : [];
        const splitScroll = shareScroll && shareGroup;
        const descend = judge || splitScroll || splitHover;
        if (visited && state === "hover") for (const candidate of newlyVisible) {
          if (candidate.focus && !beforeHover.get(candidate.ref)?.focus) origins?.set(candidate.ref, target);
        }
        if (newlyVisible.length && !sameReveal && descend) {
          await visitAll(
            newlyVisible,
            visited && state === "hover" ? target : parentHover,
            visited ? [...context, `${state} of ${target.element}`] : context,
            visited ? [...route, `${state}:${keyOf(target)}`] : route,
            path,
            splitScroll || splitHover ? undefined : partition?.index,
            false,
            current,
            // An incidental scroll can mount an unbounded virtual list. Check the newly painted
            // viewport, but let a later hover or focus reveal its own offscreen controls normally.
            Boolean((scrolled ?? relative) && visited),
            splitHover,
          );
        }
        if (visited && state === "hover" && descend && (changed || paintedHover || scrolledHover || scrolledControls || persistentControls)) {
          const existingControls = current.filter((candidate) => {
            const origin = origins?.get(candidate.ref);
            return candidate.focus && (!discovered || beforeHover.get(candidate.ref)?.focus) && (
              candidate.ref === target.ref ||
              candidate.ancestors?.includes(target.ref) ||
              (target.row && origin && origin.ref !== target.ref && !target.ancestors?.includes(origin.ref))
            );
          });
          if (existingControls.length) {
            await visitAll(existingControls, target, [...context, `hover of ${target.element}`], [...route, `hover:${keyOf(target)}`], path, splitHover ? undefined : partition?.index, true, newlyVisible.length && !sameReveal ? undefined : current, false, splitHover);
          }
        }
      }
      outcome.revealed = revealed || Boolean(changes?.revealed) || changed;
      return outcome;
    } finally {
      if (prepared) {
        const targets = await driver.restore(keepScroll && !signal?.aborted, Boolean(driver.batchedTargets && outcome.revealed && !outcome.rebase && refreshAfter && !signal?.aborted));
        if (targets) outcome.targets = targets;
      }
    }
  };
  const visitAll = async (targets: readonly StateTarget[], parentHover: StateTarget | null, context: string[], route: string[], ancestors: ReadonlySet<string>, owner?: number, focusOnly = false, snapshot?: readonly StateTarget[], visibleOnly = false, splitTargets = false) => {
    signal?.throwIfAborted();
    const partitionRoots = Boolean(partition && partition.count > 1 && !ancestors.size && owner === undefined);
    const localRoot = splitTargets && !ancestors.size;
    const belongs = (candidate: StateTarget, state: StateKind) => partitionRoots && shareGroup && !splitTargets
      ? hashOf(candidate, state, route, distinctSibling(candidate)) % groupCount === group
      : owns(candidate, state, route, !ancestors.size && !localRoot);
    const focusTargets = targets.filter((candidate) => candidate.focus &&
      (!(splitTargets || partitionRoots) || belongs(candidate, "focus")));
    // Every member of the group follows a revealed row, so a deeper reveal can be shared too.
    const hoverTargets = focusOnly ? [] :
      targets.filter((candidate) => !(splitTargets || partitionRoots) || (splitTargets && candidate.row) || belongs(candidate, "hover"));
    if (!focusTargets.length && !hoverTargets.length) return;
    const before = snapshot ?? await driver.targets();
    const visitOwner = splitTargets ? partition?.index : owner;
    const recover = async (
      result: VisitResult, target: StateTarget, state: StateKind, previous: readonly StateTarget[],
      currentOwner: number | undefined, origins: Map<string, StateTarget> | undefined, more: boolean,
      restart: () => Promise<void>,
    ) => {
      if (!result.missing || parentHover) return { result };
      let current = await driver.targets();
      let next = replacement(target, state, previous, current);
      if (!next) {
        await restart();
        current = await driver.targets();
        next = replacement(target, state, previous, current);
      }
      const visible = new Map(current.map((candidate) => [candidate.ref, candidate]));
      if (!next) return { result, visible };
      return {
        visible,
        result: await visit(next, state, parentHover, context, route, ancestors, visible, currentOwner, origins, current, true, visibleOnly, more, localRoot),
      };
    };
    const checkRestore = async (target: StateTarget, state: StateKind, previous: Map<string, StateTarget>, judge: boolean, shared: boolean) => {
      let visible = previous;
      for (let pass = 0; ; pass++) {
        if (pass === 32) throw new Error(`Ouro check: restored ${state} kept revealing controls at ${target.element}; make the reveal stable while it is inspected`);
        const restored = await driver.inspect(target, state, context, false, undefined, judge, true, true, false, true);
        signal?.throwIfAborted();
        const current = restored.targets ?? (restored.targetsUnchanged ? [...visible.values()] : await driver.targets());
        if (proof && shared && pass === 0) {
          proof.shared.push({ path: JSON.stringify([...route, `after-${state}`, target.route ?? keyOf(target)]), targets: sharedInventory(current) });
        }
        // A restored row can remount controls that disappeared during an earlier visit.
        // The pending visits still reach them; only new targets need another traversal.
        const known = new Map(before.map((candidate) => [candidate.ref, candidate]));
        for (const candidate of visible.values()) known.set(candidate.ref, candidate);
        const previous = [...known.values()];
        const present = new Set(current.map((candidate) => candidate.ref));
        const replacements = new Map<string, StateTarget>();
        for (const candidate of previous) {
          if (present.has(candidate.ref)) continue;
          const next = replacement(candidate, "hover", previous, current);
          if (next && !known.has(next.ref) && !replacements.has(next.ref)) replacements.set(next.ref, candidate);
        }
        const newlyVisible = current.filter((candidate) => {
          const prior = known.get(candidate.ref) ?? replacements.get(candidate.ref);
          return !prior || (candidate.focus && !prior.focus) || (candidate.row && !prior.row);
        });
        visible = new Map(current.map((candidate) => [candidate.ref, candidate]));
        if (!judge || !newlyVisible.length) return visible;
        await visitAll(newlyVisible, parentHover, [...context, `after ${state} of ${target.element}`],
          [...route, `after-${state}:${keyOf(target)}`], new Set([...ancestors, target.ref, restoredKey(target, state)]),
          visitOwner ?? partition?.index, false, current, visibleOnly);
      }
    };
    let afterFocus: StateTarget[] | void = undefined;
    if (focusTargets.length) {
      await driver.beginFocus();
      let active = true;
      try {
        signal?.throwIfAborted();
        let visible = new Map(before.map((candidate) => [candidate.ref, candidate]));
        for (const [index, target] of focusTargets.entries()) {
          const more = index < focusTargets.length - 1;
          let result = await visit(target, "focus", parentHover, context, route, ancestors, visible, visitOwner, undefined, before, false, visibleOnly, more, localRoot);
          const retried = await recover(result, target, "focus", before, visitOwner, undefined, more, async () => {
            active = false;
            await driver.endFocus();
            await driver.beginFocus();
            active = true;
          });
          result = retried.result;
          if (retried.visible) visible = retried.visible;
          if (result.recovered) {
            visible = new Map(visible);
            for (const candidate of result.recovered) visible.set(candidate.ref, candidate);
          }
          const shared = shareGroup && visitOwner === undefined;
          if (driver.checkedRestore && result.visited && (result.judged || shared)) {
            visible = await checkRestore(target, "focus", visible, Boolean(result.judged), shared);
          } else if (result.rebase && more && driver.rebase) {
            // The retained scroll was judged; compare the next focus against that position.
            await driver.rebase();
            visible = new Map((await driver.targets()).map((candidate) => [candidate.ref, candidate]));
          } else if (result.revealed && more) {
            visible = new Map((result.targets ?? await driver.targets()).map((candidate) => [candidate.ref, candidate]));
          }
        }
      } finally {
        if (active) afterFocus = await driver.endFocus(Boolean(driver.batchedTargets && !focusOnly && !signal?.aborted));
      }
    }
    signal?.throwIfAborted();
    if (focusOnly) return;
    if (!parentHover) {
      await driver.park();
      await driver.settle();
    }
    const hoverBefore = focusTargets.length ? afterFocus ?? await driver.targets() : before;
    let visible = new Map(hoverBefore.map((candidate) => [candidate.ref, candidate]));
    const origins = new Map<string, StateTarget>();
    await driver.beginHover();
    let active = true;
    let parked = !parentHover;
    try {
      signal?.throwIfAborted();
      for (const [index, target] of hoverTargets.entries()) {
        const more = index < hoverTargets.length - 1;
        const currentOwner = splitTargets && target.row ? owner : visitOwner;
        parked = false;
        let result = await visit(target, "hover", parentHover, context, route, ancestors, visible, currentOwner, origins, hoverBefore, false, visibleOnly, more, localRoot);
        const retried = await recover(result, target, "hover", hoverBefore, currentOwner, origins, more, async () => {
          active = false;
          await driver.endHover();
          await driver.park();
          await driver.settle();
          await driver.beginHover();
          active = true;
        });
        result = retried.result;
        if (retried.visible) visible = retried.visible;
        const shared = shareGroup && currentOwner === undefined;
        const check = Boolean(driver.checkedRestore && result.visited && (result.judged || shared));
        let restored = !parentHover;
        if (!parentHover) {
          await driver.park();
          parked = true;
          if (!check) await driver.settle();
        } else if (check) {
          const point = await driver.point(parentHover.ref, true);
          if (point) {
            await driver.hover(point);
            restored = true;
          }
        }
        if (check && restored) {
          visible = await checkRestore(target, "hover", visible, Boolean(result.judged), shared);
        } else if (result.rebase && more && driver.rebase) {
          await driver.rebase();
          visible = new Map((await driver.targets()).map((candidate) => [candidate.ref, candidate]));
        } else if (result.revealed && more) {
          visible = new Map((result.targets ?? await driver.targets()).map((candidate) => [candidate.ref, candidate]));
        }
      }
    } finally {
      if (active) await driver.endHover();
      const point = !signal?.aborted && parentHover && await driver.point(parentHover.ref, visibleOnly);
      if (point) await driver.hover(point);
      else if (!parked) await driver.park();
    }
  };
  const overlays = [...new Set(initial.map((target) => target.overlay).filter((overlay): overlay is string => overlay !== undefined))].reverse();
  for (const overlay of overlays) {
    await visitAll(initial.filter((target) => target.overlay === overlay), null, [], [], new Set(), undefined, false, initial);
  }
  const page = initial.filter((target) => target.overlay === undefined);
  if (page.length) await visitAll(page, null, [], [], new Set(), undefined, false, initial);
  return proof;
}

interface SavedState {
  active: HTMLElement | SVGElement | null;
  modality: string | null;
  focusRings: FocusRingBaseline | undefined;
  looks: Map<Element, StateLook> | undefined;
  animations: Set<Animation> | undefined;
  ending: Set<Element> | undefined;
  sheets: string | undefined;
  fast: FastState | undefined;
  scrolls: { el: Element; left: number; top: number }[];
  pressed: { el: Element; focus: string | null; within: string | null }[];
}

interface StateLook {
  parent: Element | null;
  layout: string;
  scrollLayout: string;
  paint: string;
  paintWithoutStack: string;
  ring: string;
  pseudoRing: string;
  outline: string;
  shadow: string;
  attributes: string;
  themeAttributes: string;
  tabIndex: string | null;
  visible: boolean;
  target: string;
  targetName: string;
}

interface FastState {
  nodes: { element: Element; parent: Element | null; stable: string; value: string; relative: string }[];
  selectors: { query: string; matches: Element[]; hoverSubjects?: Set<Element> | undefined }[];
  media: { query: string; matches: boolean }[];
  animations: { animation: Animation; effect: KeyframeEffect; target: Element; timeline: AnimationTimeline | null; value: string }[];
  active: Element | null;
  hovered: Element[];
  ignoreModality: boolean;
  selection: { anchor: Node | null; anchorOffset: number; focus: Node | null; focusOffset: number } | null;
  location: string;
  fonts: FontFaceSetLoadStatus;
  hover?: { state: FastState; sheets: string; revealed: boolean } | undefined;
}

interface SelectorCache {
  sheets: string;
  mentionsModality: boolean;
  selectors: { query: string; possible: string | null; hoverSubject: string | null }[];
  media: string[];
  usable: boolean;
}

type TargetKind = (el: Element, style?: CSSStyleDeclaration, rect?: DOMRect, candidate?: boolean) => { focus: boolean; row: boolean } | null;

function stateChanges(request: boolean | { capture?: boolean; captureAfter?: boolean; discoverOnly?: boolean; fast?: boolean; finish?: string; hover?: boolean; relative?: boolean | undefined }): StateChanges {
  const saved = window as unknown as { __ouroCheckLooks?: Map<Element, StateLook>; __ouroCheckAnimations?: Set<Animation>; __ouroCheckEnding?: Set<Element>; __ouroCheckSheets?: string; __ouroCheckFast?: FastState; __ouroCheckThemeAttributes?: Set<string>; __ouroCheckFocusRings?: FocusRingBaseline; __ouroCheckSelectorCache?: SelectorCache; __ouroCheckTargetKind?: TargetKind };
  if (typeof request !== "boolean" && request.finish) {
    const el = document.querySelector(`[data-ouro-check-ref~="${request.finish}"]`);
    const marked = [...document.querySelectorAll("[data-ending-style]")];
    const endingAnimations = new Map(marked.map((element) => [element, element.getAnimations({ subtree: true })]));
    const running = marked.filter((element) => saved.__ouroCheckEnding?.has(element) &&
      endingAnimations.get(element)!.some((animation) => animation.playState !== "finished" && animation.playState !== "idle" &&
        animation.effect?.getTiming().iterations !== Infinity));
    if (running.length && saved.__ouroCheckEnding) {
      saved.__ouroCheckEnding = new Set([...saved.__ouroCheckEnding].filter((element) => !running.includes(element)));
    }
    const ending = marked.filter((element) => !saved.__ouroCheckEnding?.has(element));
    const animations = new Set([
      ...(el?.getAnimations({ subtree: true }) ?? []),
      ...document.getAnimations().filter((animation) => !saved.__ouroCheckAnimations?.has(animation)),
      ...ending.flatMap((element) => endingAnimations.get(element)!),
    ]);
    for (const animation of animations) {
      if (animation.effect?.getTiming().iterations === Infinity || animation.playState === "finished") continue;
      if (typeof ScrollTimeline !== "undefined" && animation.timeline instanceof ScrollTimeline) continue;
      try {
        animation.finish();
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
      }
    }
    if (ending.length) {
      return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false, awaitingExit: true };
    }
  }
  const capture = request === true || (typeof request !== "boolean" && request.capture === true);
  const captureAfter = typeof request !== "boolean" && request.captureAfter === true;
  const sheets = [...new Set([...document.styleSheets, ...document.adoptedStyleSheets])].map((sheet) => {
    let rules = "";
    try {
      rules = [...sheet.cssRules].map((rule) => rule.cssText).join("\n");
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
    }
    return [sheet.href, sheet.disabled, sheet.media.mediaText, rules];
  });
  const stylesheetLook = JSON.stringify(sheets);
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (element: Element) => {
    let style = styles.get(element);
    if (!style) {
      style = getComputedStyle(element);
      styles.set(element, style);
    }
    return style;
  };
  const fixedContainers = new Map<Element, boolean>();
  const hasFixedContainer = (element: Element): boolean => {
    const cached = fixedContainers.get(element);
    if (cached !== undefined) return cached;
    const parent = element.parentElement;
    if (!parent) return false;
    const style = styleOf(parent);
    const property = (name: string) => style.getPropertyValue(name);
    const establishes = style.display !== "contents" && style.display !== "none" && (
      [style.transform, style.perspective, style.filter, property("backdrop-filter"), property("translate"), property("rotate"), property("scale")]
        .some((value) => value && value !== "none") ||
      /(?:^|\s)(?:layout|paint|strict|content)(?:\s|$)/.test(style.contain) ||
      property("content-visibility") === "auto" ||
      /(?:^|,\s*)(?:transform|perspective|filter|backdrop-filter|translate|rotate|scale|contain)(?:\s*,|$)/.test(style.willChange)
    );
    const result = establishes || hasFixedContainer(parent);
    fixedContainers.set(element, result);
    return result;
  };
  const relativeBox = (element: Element, box: DOMRect, boxes: Map<Element, DOMRect>) => {
    const parent = element.parentElement;
    const parentBox = parent ? boxes.get(parent) ?? parent.getBoundingClientRect() : undefined;
    if (!box.width && !box.height && !element.getClientRects().length) return { x: 0, y: 0, parentBox };
    if (styleOf(element).position === "fixed" && !hasFixedContainer(element)) return { x: box.x, y: box.y, parentBox };
    return {
      x: parentBox ? box.x - parentBox.x + (parent !== document.scrollingElement ? parent?.scrollLeft ?? 0 : 0) : box.x + window.scrollX,
      y: parentBox ? box.y - parentBox.y + (parent !== document.scrollingElement ? parent?.scrollTop ?? 0 : 0) : box.y + window.scrollY,
      parentBox,
    };
  };
  const quickNode = (element: Element, boxes: Map<Element, DOMRect>, ignoreModality: boolean) => {
    const box = element.getBoundingClientRect();
    boxes.set(element, box);
    const parent = element.parentElement;
    const relative = capture || captureAfter || (typeof request !== "boolean" && request.relative) ? relativeBox(element, box, boxes) : undefined;
    const attributes = [...element.attributes].filter(({ name }) => name !== "data-ouro-check-ref" &&
      !(ignoreModality && element === document.documentElement && name === "data-ouro-modality")).map(({ name, value }) => [name, value]);
    const text = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent);
    const value = element instanceof HTMLInputElement ? [element.value, element.checked, element.indeterminate, element.validity.valid]
      : element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement ? [element.value, element.validity.valid]
        : element instanceof HTMLOptionElement ? [element.selected]
          : element instanceof HTMLImageElement ? [element.currentSrc, element.complete, element.naturalWidth, element.naturalHeight] : [];
    const stable = JSON.stringify([attributes, text, value]);
    const common = [stable, box.width, box.height];
    return {
      element,
      parent,
      stable,
      value: JSON.stringify([...common, box.x, box.y, element.scrollLeft, element.scrollTop]),
      relative: relative ? JSON.stringify([...common, relative.x, relative.y]) : "",
    };
  };
  const quickState = (baseline?: FastState): FastState | undefined => {
    const running = document.getAnimations();
    if (document.compatMode !== "CSS1Compat" || document.querySelector("animate, animateMotion, animateTransform, set")) return undefined;
    const ScrollTimeline = (window as unknown as { ScrollTimeline?: new (...args: never[]) => AnimationTimeline }).ScrollTimeline;
    const animations: FastState["animations"] = [];
    for (const animation of running) {
      const effect = animation.effect;
      const timeline = animation.timeline;
      if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof Element) ||
        (effect.pseudoElement && !["::before", "::after"].includes(effect.pseudoElement)) ||
        (animation.playState === "running" && !(ScrollTimeline && timeline instanceof ScrollTimeline))) {
        return undefined;
      }
      const timing = Object.entries(effect.getTiming()).map(([key, value]) => [key, typeof value === "number" ? value : String(value)]);
      const computed = effect.getComputedTiming();
      animations.push({
        animation, effect, target: effect.target, timeline,
        value: JSON.stringify([animation.playState, animation.pending, animation.playbackRate, String(animation.currentTime),
          String(animation.startTime), effect.composite, effect.pseudoElement, timing, effect.getKeyframes(), computed.progress, computed.currentIteration]),
      });
    }
    const watched = saved.__ouroCheckThemeAttributes;
    const cached = !baseline && saved.__ouroCheckSelectorCache?.sheets === stylesheetLook ? saved.__ouroCheckSelectorCache : undefined;
    const css = baseline || cached ? "" : sheets.map((sheet) => sheet[3]).join("\n").replace(
      /\\(?:([0-9a-f]{1,6})(?:\r\n|[\t\n\f\r ])?|([^\n\r\f]))/gi,
      (_escape, hex: string | undefined, char: string | undefined) => hex
        ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff))
        : char ?? "",
    );
    const mentionsModality = cached?.mentionsModality ?? /data-ouro-modality/i.test(css);
    const ignoreModality = baseline?.ignoreModality ??
      (!watched?.has("*") && !watched?.has("data-ouro-modality") && !mentionsModality);
    const boxes = new Map<Element, DOMRect>();
    const nodes = [document.documentElement, document.body, ...document.body.querySelectorAll("*")].map((element) => quickNode(element, boxes, ignoreModality));
    const media: { query: string; matches: boolean }[] = [];
    const queries: string[] = [];
    let withoutState: ((selector: string) => string | null) | undefined;
    if (baseline) {
      queries.push(...baseline.selectors.map(({ query }) => query));
      media.push(...baseline.media.map(({ query }) => ({ query, matches: matchMedia(query).matches })));
    } else if (cached) {
      if (!cached.usable) return undefined;
      queries.push(...cached.selectors.map(({ query }) => query));
      const possible = new Map(cached.selectors.map(({ query, possible }) => [query, possible]));
      withoutState = (selector) => possible.get(selector) ?? null;
      media.push(...cached.media.map((query) => ({ query, matches: matchMedia(query).matches })));
    } else {
      const structural = new Set(["is", "where", "not", "has", "root", "scope", "empty", "first-child", "last-child", "only-child", "nth-child", "nth-last-child", "first-of-type", "last-of-type", "only-of-type", "nth-of-type", "nth-last-of-type", "lang", "dir", "before", "after", "first-line", "first-letter"]);
      const stateful = (selector: string) => {
        let bracket = 0, quote = "", escaped = false;
        for (let i = 0; i < selector.length; i++) {
          const char = selector[i]!;
          if (escaped) { escaped = false; continue; }
          if (char === "\\") { escaped = true; continue; }
          if (quote) { if (char === quote) quote = ""; continue; }
          if (char === '"' || char === "'") { quote = char; continue; }
          if (char === "[") bracket++;
          else if (char === "]") bracket--;
          else if (!bracket && char === ":" && selector[i - 1] !== ":" && selector[i + 1] !== ":") {
            const name = /^[\w-]+/.exec(selector.slice(i + 1))?.[0]?.toLowerCase();
            if (name && !structural.has(name)) return true;
          }
        }
        return false;
      };
      withoutState = (selector: string): string | null => {
        let bracket = 0, depth = 0, quote = "", escaped = false, start = 0;
        const parts: string[] = [];
        for (let i = 0; i < selector.length; i++) {
          const char = selector[i]!;
          if (escaped) { escaped = false; continue; }
          if (char === "\\") { escaped = true; continue; }
          if (quote) { if (char === quote) quote = ""; continue; }
          if (char === '"' || char === "'") { quote = char; continue; }
          if (char === "[") bracket++;
          else if (char === "]") bracket--;
          else if (!bracket && char === "(") depth++;
          else if (!bracket && char === ")") depth--;
          else if (!bracket && char === ":" && selector[i - 1] !== ":" && selector[i + 1] !== ":") {
            const name = /^[\w-]+/.exec(selector.slice(i + 1))?.[0]?.toLowerCase();
            if (!name) return null;
            if (!structural.has(name)) {
              if (depth || selector[i + name.length + 1] === "(") return null;
              parts.push(selector.slice(start, i));
              i += name.length;
              start = i + 1;
            }
          }
        }
        return parts.length ? parts.join("") + selector.slice(start) : null;
      };
      const hoverSubject = (selector: string): string | null => {
        let bracket = 0, depth = 0, quote = "", escaped = false, hover = -1;
        for (let i = 0; i < selector.length; i++) {
          const char = selector[i]!;
          if (escaped) { escaped = false; continue; }
          if (char === "\\") { escaped = true; continue; }
          if (quote) { if (char === quote) quote = ""; continue; }
          if (char === '"' || char === "'") { quote = char; continue; }
          if (char === "[") bracket++;
          else if (char === "]") bracket--;
          else if (!bracket && char === "(") depth++;
          else if (!bracket && char === ")") depth--;
          else if (!bracket && char === ":" && selector[i - 1] !== ":" && selector[i + 1] !== ":") {
            const name = /^[\w-]+/.exec(selector.slice(i + 1))?.[0]?.toLowerCase();
            if (!name || name === "scope") return null;
            if (!structural.has(name)) {
              if (name !== "hover" || depth || hover !== -1 || selector[i + name.length + 1] === "(") return null;
              hover = i;
            }
          }
        }
        if (hover < 0) return null;
        let subject = selector.slice(0, hover);
        if (!subject || /[\s>+~]$/.test(subject)) subject += "*";
        return subject;
      };
      const split = (selector: string) => {
        const parts: string[] = [];
        let start = 0, depth = 0, bracket = 0, quote = "", escaped = false;
        for (let i = 0; i < selector.length; i++) {
          const char = selector[i]!;
          if (escaped) { escaped = false; continue; }
          if (char === "\\") { escaped = true; continue; }
          if (quote) { if (char === quote) quote = ""; continue; }
          if (char === '"' || char === "'") { quote = char; continue; }
          if (char === "[") bracket++;
          else if (char === "]") bracket--;
          else if (!bracket && char === "(") depth++;
          else if (!bracket && char === ")") depth--;
          else if (!bracket && !depth && char === ",") { parts.push(selector.slice(start, i).trim()); start = i + 1; }
        }
        parts.push(selector.slice(start).trim());
        return parts;
      };
      const withParent = (selector: string, parent: string) => {
        let bracket = 0, quote = "", escaped = false, used = false, result = "";
        for (const char of selector) {
          if (escaped) { result += char; escaped = false; continue; }
          if (char === "\\") { result += char; escaped = true; continue; }
          if (quote) { result += char; if (char === quote) quote = ""; continue; }
          if (char === '"' || char === "'") { result += char; quote = char; continue; }
          if (char === "[") bracket++;
          else if (char === "]") bracket--;
          if (char === "&" && !bracket) { result += `:is(${parent})`; used = true; }
          else result += char;
        }
        return used ? result : `:is(${parent}) ${result}`;
      };
      const pseudoElement = (selector: string) => {
        let bracket = 0, depth = 0, quote = "", escaped = false;
        for (let i = 0; i < selector.length; i++) {
          const char = selector[i]!;
          if (escaped) { escaped = false; continue; }
          if (char === "\\") { escaped = true; continue; }
          if (quote) { if (char === quote) quote = ""; continue; }
          if (char === '"' || char === "'") { quote = char; continue; }
          if (char === "[") bracket++;
          else if (char === "]") bracket--;
          else if (!bracket && char === "(") depth++;
          else if (!bracket && char === ")") depth--;
          else if (!bracket && char === ":") {
            const pseudo = /^(?:::([\w-]+)|:(before|after|first-line|first-letter)(?![\w-]))/i.exec(selector.slice(i))?.[0];
            if (!pseudo) continue;
            // WebKit retains discarded pseudo-elements in forgiving lists; only skip ones the engine cannot match there.
            if (!depth || selector[i + pseudo.length] === "(" || CSS.supports(`selector(:is(*${pseudo}))`)) return i;
            if (pseudo.startsWith("::")) i++;
          }
        }
        return -1;
      };
      const visit = (rules: CSSRuleList, parent?: string): boolean => {
        for (const rule of rules) {
          if (rule instanceof CSSImportRule) return false;
          if (rule.cssText.startsWith("@scope")) return false;
          if (rule instanceof CSSStyleRule) {
            const selector = parent ? split(rule.selectorText).map((part) => withParent(part, parent)).join(", ") : rule.selectorText;
            const dynamicSelectors = split(selector).filter(stateful);
            for (const selector of dynamicSelectors) {
              const pseudo = pseudoElement(selector);
              if (pseudo >= 0 && !/^:{1,2}[\w-]+$/.test(selector.slice(pseudo))) return false;
              const query = pseudo < 0 ? selector : selector.slice(0, pseudo);
              if (!query) return false;
              queries.push(query);
            }
            if ("cssRules" in rule && !visit((rule as CSSStyleRule & { cssRules: CSSRuleList }).cssRules, selector)) return false;
          } else if ("cssRules" in rule) {
            if (rule instanceof CSSMediaRule) media.push({ query: rule.conditionText, matches: matchMedia(rule.conditionText).matches });
            if (!visit((rule as CSSGroupingRule).cssRules, parent)) return false;
          }
        }
        return true;
      };
      for (const sheet of new Set([...document.styleSheets, ...document.adoptedStyleSheets])) {
        try {
          if (!visit(sheet.cssRules)) {
            saved.__ouroCheckSelectorCache = { sheets: stylesheetLook, mentionsModality, selectors: [], media: [], usable: false };
            return undefined;
          }
        } catch (error) {
          if (error instanceof DOMException && error.name === "SecurityError") {
            saved.__ouroCheckSelectorCache = { sheets: stylesheetLook, mentionsModality, selectors: [], media: [], usable: false };
            return undefined;
          }
          throw error;
        }
      }
      queries.push(":is(a, area, button, input, select, option, optgroup, textarea, summary, progress, meter):hover");
      saved.__ouroCheckSelectorCache = {
        sheets: stylesheetLook,
        mentionsModality,
        selectors: [...new Set(queries)].map((query) => ({ query, possible: withoutState!(query), hoverSubject: hoverSubject(query) })),
        media: [...new Set(media.map(({ query }) => query))],
        usable: true,
      };
    }
    const selectors: FastState["selectors"] = [];
    const subjects = new Map(saved.__ouroCheckSelectorCache?.selectors.map(({ query, hoverSubject }) => [query, hoverSubject]));
    const subjectElements = new Map<string, Set<Element>>();
    const hovered = [...document.querySelectorAll(":hover")];
    const changedHover = baseline && [
      ...hovered.filter((element) => !baseline.hovered.includes(element)),
      ...baseline.hovered.filter((element) => !hovered.includes(element)),
    ];
    const stableNodes = baseline && nodes.length === baseline.nodes.length &&
      nodes.every((node, index) => node.element === baseline.nodes[index]!.element &&
        node.parent === baseline.nodes[index]!.parent && node.stable === baseline.nodes[index]!.stable);
    for (const query of new Set(queries)) {
      try {
        if (withoutState) {
          const possible = withoutState(query);
          if (possible) {
            try {
              if (!document.querySelector(possible)) continue;
            } catch (error) {
              if (!(error instanceof DOMException) || error.name !== "SyntaxError") throw error;
            }
          }
        }
        const previous = baseline?.selectors[selectors.length];
        let hoverSubjects = previous?.hoverSubjects;
        const subject = subjects.get(query);
        if (!baseline && subject) {
          hoverSubjects = subjectElements.get(subject);
          if (!hoverSubjects) {
            try {
              hoverSubjects = new Set(document.querySelectorAll(subject));
              subjectElements.set(subject, hoverSubjects);
            } catch (error) {
              if (!(error instanceof DOMException) || error.name !== "SyntaxError") throw error;
            }
          }
        }
        const unchanged = stableNodes && previous && hoverSubjects && changedHover &&
          changedHover.every((element) => !hoverSubjects!.has(element));
        selectors.push({ query, matches: unchanged ? previous.matches : [...document.querySelectorAll(query)], hoverSubjects });
      } catch (error) {
        if (error instanceof DOMException && error.name === "SyntaxError") return undefined;
        throw error;
      }
    }
    const selection = document.getSelection();
    return {
      nodes, selectors, media, animations, active: document.activeElement, hovered, ignoreModality,
      selection: selection ? { anchor: selection.anchorNode, anchorOffset: selection.anchorOffset, focus: selection.focusNode, focusOffset: selection.focusOffset } : null,
      location: location.href, fonts: document.fonts.status,
    };
  };
  const sameAnimations = (a: FastState, b: FastState) =>
    a.animations.length === b.animations.length && a.animations.every((animation, index) => {
      const other = b.animations[index]!;
      return animation.animation === other.animation && animation.effect === other.effect && animation.target === other.target &&
        animation.timeline === other.timeline && animation.value === other.value;
    });
  let hoverLook: FastState | undefined;
  if (!capture && typeof request !== "boolean" && request.hover && saved.__ouroCheckFast) {
    const previous = saved.__ouroCheckFast.hover;
    if (request.fast && previous && previous.sheets === stylesheetLook) {
      const now = quickState(previous.state);
      if (now && now.nodes.length === previous.state.nodes.length &&
        now.nodes.every((node, index) => node.element === previous.state.nodes[index]!.element &&
          node.parent === previous.state.nodes[index]!.parent && node.value === previous.state.nodes[index]!.value)) {
        hoverLook = now;
        const same = sameAnimations(now, previous.state) && now.active === previous.state.active &&
          now.media.every(({ matches }, index) => matches === previous.state.media[index]!.matches) &&
          now.location === previous.state.location && now.fonts === previous.state.fonts &&
          now.selection?.anchor === previous.state.selection?.anchor && now.selection?.anchorOffset === previous.state.selection?.anchorOffset &&
          now.selection?.focus === previous.state.selection?.focus && now.selection?.focusOffset === previous.state.selection?.focusOffset &&
          now.selectors.every(({ matches }, index) => {
            const before = previous.state.selectors[index]!.matches;
            return matches.length === before.length && matches.every((element, position) => element === before[position]);
          });
        if (same) {
          delete saved.__ouroCheckLooks;
          delete saved.__ouroCheckAnimations;
          delete saved.__ouroCheckEnding;
          delete saved.__ouroCheckSheets;
          delete saved.__ouroCheckFast;
          return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: previous.revealed, attributes: false, stylesheets: false, equivalent: true };
        }
      }
    }
    if (!request.fast) saved.__ouroCheckFast.hover = undefined;
  }
  let affected: Set<Element> | undefined;
  let fastAfter: FastState | undefined;
  if (!capture && typeof request !== "boolean" && request.fast && saved.__ouroCheckFast && saved.__ouroCheckLooks && saved.__ouroCheckSheets === stylesheetLook) {
    const before = saved.__ouroCheckFast;
    const now = quickState(before);
    const comparable = now && sameAnimations(now, before) && now.nodes.length === before.nodes.length &&
      now.nodes.every((node, index) => node.element === before.nodes[index]!.element &&
        node.parent === before.nodes[index]!.parent && node.stable === before.nodes[index]!.stable) &&
      now.media.every(({ matches }, index) => matches === before.media[index]!.matches) &&
      now.location === before.location && now.fonts === before.fonts &&
      now.selection?.anchor === before.selection?.anchor && now.selection?.anchorOffset === before.selection?.anchorOffset &&
      now.selection?.focus === before.selection?.focus && now.selection?.focusOffset === before.selection?.focusOffset;
    if (comparable) {
      fastAfter = now;
      const changed = new Set<Element>();
      for (const [index, node] of now.nodes.entries()) {
        const previous = before.nodes[index]!;
        if (request.relative ? node.relative !== previous.relative : node.value !== previous.value) changed.add(node.element);
      }
      for (const [index, { matches }] of now.selectors.entries()) {
        const previous = before.selectors[index]!.matches;
        const was = new Set(previous);
        const is = new Set(matches);
        for (const element of matches) if (!was.has(element)) changed.add(element);
        for (const element of previous) if (!is.has(element)) changed.add(element);
      }
      if (now.active !== before.active) for (const element of [before.active, now.active]) {
        if (element && element !== document.body && element !== document.documentElement) changed.add(element);
      }
      if (!changed.size) {
        if (captureAfter) {
          saved.__ouroCheckFast = now;
          saved.__ouroCheckAnimations = new Set(document.getAnimations());
          saved.__ouroCheckEnding = new Set(document.querySelectorAll("[data-ending-style]"));
        } else {
          delete saved.__ouroCheckLooks;
          delete saved.__ouroCheckAnimations;
          delete saved.__ouroCheckEnding;
          delete saved.__ouroCheckSheets;
          delete saved.__ouroCheckFast;
        }
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false, targetsUnchanged: Boolean(saved.__ouroCheckTargetKind) };
      }
      affected = new Set(changed);
      for (const element of changed) for (const descendant of element.querySelectorAll("*")) affected.add(descendant);
    }
  }
  const transient = new Set(["tabindex", "data-tabindex", "data-focus", "data-focus-visible", "data-focused", "data-hover", "data-hovered", "data-highlighted", "data-popup-open", "data-ouro-modality", "data-ouro-pressed-focus", "data-ouro-pressed-within"]);
  const targetOf = (el: Element, style: CSSStyleDeclaration, rect: DOMRect) => {
    if (el === document.documentElement || el === document.body) return "";
    const target = saved.__ouroCheckTargetKind?.(el, style, rect);
    return target ? `${Number(target.focus)}${Number(target.row)}` : "";
  };
  const targetName = (el: Element) =>
    (el.getAttribute("aria-label") || (el instanceof HTMLElement ? el.innerText : el.textContent) || "").trim().replace(/\s+/g, " ");
  const names = new Map<Element, string>();
  const targetNameChanged = (el: Element, before: Map<Element, StateLook>) => {
    if (!el.textContent?.trim()) return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const previous = before.get(node);
      if (!previous?.target) continue;
      if (!names.has(node)) names.set(node, targetName(node));
      if (previous.targetName !== names.get(node)) return true;
    }
    return false;
  };
  if (!capture && typeof request !== "boolean" && request.discoverOnly) {
    const before = saved.__ouroCheckLooks;
    const elements = affected ? [...affected] : [document.documentElement, document.body, ...document.body.querySelectorAll("*")];
    let revealed = Boolean(before && !affected && before.size > elements.length);
    let targetsUnchanged = Boolean(before && saved.__ouroCheckTargetKind && (affected || before.size === elements.length));
    const previousNodes = !affected && before ? [...before.keys()] : [];
    for (const [index, el] of elements.entries()) {
      const previous = before?.get(el);
      const style = styleOf(el);
      const rect = el.getBoundingClientRect();
      const attributes = [style.display, ...[...el.attributes].filter(({ name }) => name !== "data-ouro-check-ref" && !transient.has(name)).map(({ name, value }) => `${name}=${value}`)].sort().join("|");
      const visible = rect.width > 1 && rect.height > 1 && Number(style.opacity) > 0.05 && !el.closest('[hidden], [inert], [aria-hidden=true]') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const target = targetOf(el, style, rect);
      if (!previous || target !== previous.target ||
        (affected && before && targetNameChanged(el, before)) ||
        (!affected && (previousNodes[index] !== el || el.parentElement !== previous.parent || attributes !== previous.attributes ||
          (previous.target && targetName(el) !== previous.targetName)))) targetsUnchanged = false;
      if (!previous || visible !== previous.visible || (visible && (attributes !== previous.attributes || target !== previous.target ||
        (!saved.__ouroCheckTargetKind && el.getAttribute("tabindex") !== previous.tabIndex)))) {
        revealed = true;
        if (!targetsUnchanged) break;
      }
    }
    if (request.hover && request.fast && saved.__ouroCheckFast && !document.querySelector("canvas, video")) {
      const state = hoverLook ?? quickState();
      saved.__ouroCheckFast.hover = state ? { state, sheets: stylesheetLook, revealed } : undefined;
    }
    delete saved.__ouroCheckLooks;
    delete saved.__ouroCheckAnimations;
    delete saved.__ouroCheckEnding;
    delete saved.__ouroCheckSheets;
    delete saved.__ouroCheckFast;
    return { layout: false, paint: false, ring: false, reach: false, added: false, revealed, attributes: false, stylesheets: false, targetsUnchanged };
  }
  const looks = new Map<Element, StateLook>();
  const values = (style: CSSStyleDeclaration, names: string[]) => names.map((name) => style.getPropertyValue(name)).join("|");
  const layoutProperties = ["display", "visibility", "position", "transform", "overflow-x", "overflow-y", "clip", "clip-path", "contain", "mask-image", "mask-position", "mask-size", "mask-repeat", "font", "letter-spacing", "line-height", "white-space", "text-transform", "text-overflow", "-webkit-line-clamp", "box-sizing", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "cursor", "--spacing"];
  const paintProperties = ["opacity", "color", "background-color", "background-image", "background-position", "background-size", "background-repeat", "background-clip", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-radius", "corner-shape", "text-decoration", "text-shadow", "filter", "backdrop-filter", "object-fit", "object-position", "isolation", "mix-blend-mode", "pointer-events"];
  const vectorProperties = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-opacity", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "vector-effect"];
  const ringProperties = ["outline", "outline-offset", "box-shadow"];
  const watched = saved.__ouroCheckThemeAttributes;
  const range = document.createRange();
  const boxes = new Map<Element, DOMRect>();
  for (const el of affected ?? [document.documentElement, document.body, ...document.body.querySelectorAll("*")]) {
    const style = styleOf(el);
    const rect = el.getBoundingClientRect();
    boxes.set(el, rect);
    const textNodes = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
    const text = textNodes.map((node) => node.textContent).join("");
    const textBoxes = textNodes.filter((node) => node.textContent?.trim()).flatMap((node) => {
      range.selectNodeContents(node);
      return [...range.getClientRects()];
    });
    const ink = textBoxes.map((box) => [box.x, box.y, box.width, box.height].join(",")).join("|");
    const relative = relativeBox(el, rect, boxes);
    let inkAnchor = el;
    if (!rect.width && !rect.height && !el.getClientRects().length) {
      while (inkAnchor.parentElement && !inkAnchor.getClientRects().length) inkAnchor = inkAnchor.parentElement;
    }
    const inkBox = inkAnchor === el ? rect : boxes.get(inkAnchor) ?? inkAnchor.getBoundingClientRect();
    const relativeInk = textBoxes.map((box) => [box.x - inkBox.x + inkAnchor.scrollLeft, box.y - inkBox.y + inkAnchor.scrollTop, box.width, box.height].join(",")).join("|");
    const value = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : "";
    const attrs = [...el.attributes].filter(({ name }) => name !== "data-ouro-check-ref");
    const attributes = [style.display, ...attrs.filter(({ name }) => !transient.has(name)).map(({ name, value }) => `${name}=${value}`)].sort().join("|");
    const themeAttributes = attrs.filter(({ name }) => !watched || watched.has("*") || watched.has(name) || name === "style").map(({ name, value }) => `${name}=${value}`).sort();
    if (watched?.has("$form") && (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el instanceof HTMLOptionElement)) {
      themeAttributes.push(`form=${el.matches(":checked")},${el.matches(":disabled")},${el.matches(":valid")},${el.matches(":invalid")},${el.matches(":required")},${el.matches(":placeholder-shown")}`);
    }
    const semantic = attrs.filter(({ name }) => !transient.has(name)).map(({ name, value }) => `${name}=${value}`).sort().join("|");
    const pseudos = ["::before", "::after"].map((pseudo) => {
      const s = getComputedStyle(el, pseudo);
      if (s.content === "none" || s.content === "normal" || s.display === "none") return { layout: "", paint: "", ring: "", shadow: "" };
      return {
        layout: [s.content, s.position, s.inset, s.width, s.height, values(s, layoutProperties)].join("|"),
        paint: `${values(s, paintProperties)}|${s.zIndex}`,
        ring: values(s, ringProperties),
        shadow: s.boxShadow,
      };
    });
    const layoutStyle = values(style, layoutProperties);
    const pseudoLayout = pseudos.map((pseudo) => pseudo.layout);
    const paintWithoutStack = [values(style, paintProperties), el instanceof SVGElement ? values(style, vectorProperties) : "", ...pseudos.map((pseudo) => pseudo.paint)].join("|");
    const target = targetOf(el, style, rect);
    looks.set(el, {
      parent: el.parentElement,
      layout: [rect.x, rect.y, rect.width, rect.height, text, ink, value, semantic, layoutStyle, ...pseudoLayout].join("|"),
      scrollLayout: [relative.x, relative.y, rect.width, rect.height, text, relativeInk, value, semantic, layoutStyle, ...pseudoLayout].join("|"),
      paint: `${paintWithoutStack}|${style.zIndex}`,
      paintWithoutStack,
      ring: [values(style, ringProperties), ...pseudos.map((pseudo) => pseudo.ring)].join("|"),
      pseudoRing: pseudos.map((pseudo) => pseudo.ring).join("|"),
      outline: values(style, ["outline", "outline-offset"]),
      shadow: [style.boxShadow, ...pseudos.map((pseudo) => pseudo.shadow)].join("|"),
      attributes,
      themeAttributes: themeAttributes.join("|"),
      tabIndex: el.getAttribute("tabindex"),
      visible: rect.width > 1 && rect.height > 1 && Number(style.opacity) > 0.05 && !el.closest('[hidden], [inert], [aria-hidden=true]') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      target,
      targetName: target ? targetName(el) : "",
    });
  }
  if (capture) {
    saved.__ouroCheckLooks = looks;
    saved.__ouroCheckAnimations = new Set(document.getAnimations());
    saved.__ouroCheckEnding = new Set(document.querySelectorAll("[data-ending-style]"));
    saved.__ouroCheckSheets = stylesheetLook;
    const fast = typeof request !== "boolean" && request.fast ? quickState() : undefined;
    if (fast) saved.__ouroCheckFast = fast;
    else delete saved.__ouroCheckFast;
    return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
  }
  const before = saved.__ouroCheckLooks;
  const changed: StateChanges = { layout: !before || (!affected && before.size !== looks.size), paint: false, ring: false, reach: false, added: false, revealed: Boolean(before && !affected && before.size > looks.size), attributes: watched?.has("$dynamic") ?? false, stylesheets: saved.__ouroCheckSheets !== stylesheetLook };
  const focusBaseline = saved.__ouroCheckFocusRings?.control.contains(document.activeElement) ? saved.__ouroCheckFocusRings.looks : undefined;
  let targetsUnchanged = Boolean(before && saved.__ouroCheckTargetKind && (affected || before.size === looks.size));
  const previousNodes = !affected && before ? [...before.keys()] : [];
  let nodeIndex = 0;
  let focusOutlineOnly = true;
  let stackOnly = Boolean(focusBaseline && document.activeElement);
  for (const [el, now] of looks) {
    const was = before?.get(el);
    if (!was || now.target !== was.target || (affected && before && targetNameChanged(el, before)) ||
      (!affected && (previousNodes[nodeIndex] !== el || now.parent !== was.parent || now.attributes !== was.attributes || now.targetName !== was.targetName))) targetsUnchanged = false;
    nodeIndex++;
    if (!was) changed.added = true;
    const layout = typeof request !== "boolean" && request.relative ? "scrollLayout" : "layout";
    if (!was || now[layout] !== was[layout] || now.visible !== was.visible) changed.layout = true;
    if (!was || now.paint !== was.paint) {
      changed.paint = true;
      if (!was || now.paintWithoutStack !== was.paintWithoutStack || el !== document.activeElement) stackOnly = false;
    }
    if (!was || now.ring !== was.ring) {
      changed.ring = true;
      const previousOutline = focusBaseline?.get(el)?.[0].split("|")[0];
      if (!was || now.shadow !== was.shadow || now.pseudoRing !== was.pseudoRing ||
        (now.outline !== was.outline && !["none", "hidden"].includes(previousOutline ?? ""))) focusOutlineOnly = false;
    }
    if (!was || now.tabIndex !== was.tabIndex) changed.reach = true;
    if (!was || now.themeAttributes !== was.themeAttributes) changed.attributes = true;
    if (!was || now.visible !== was.visible || (now.visible && (now.attributes !== was.attributes || now.target !== was.target ||
      (!saved.__ouroCheckTargetKind && now.tabIndex !== was.tabIndex)))) changed.revealed = true;
  }
  if (stackOnly && changed.paint && !changed.layout && !changed.stylesheets && document.activeElement) {
    changed.focusStackChangeOnly = !changed.ring || focusOutlineOnly;
    const control = document.activeElement;
    type Box = { left: number; right: number; top: number; bottom: number };
    const painted = (el: Element): Box[] | null => {
      const style = getComputedStyle(el);
      if (style.boxShadow !== "none" || style.textShadow !== "none" || style.filter !== "none" ||
        parseFloat(style.getPropertyValue("-webkit-text-stroke-width")) > 0 ||
        style.borderImageOutset.split(" ").some((outset) => parseFloat(outset) > 0) ||
        (style.display === "list-item" && style.listStylePosition === "outside" && style.listStyleType !== "none")) return null;
      if (el instanceof SVGElement) {
        const svg = el.closest("svg");
        if (svg && !/hidden|clip/.test(getComputedStyle(svg).overflow)) return null;
      }
      const rect = el.getBoundingClientRect();
      const boxes: Box[] = [rect];
      if (el !== control && !/none|hidden/.test(style.outlineStyle)) {
        if (style.transform !== "none" || style.scale !== "none" || style.rotate !== "none") return null;
        const edge = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
        if (!Number.isFinite(edge)) return null;
        boxes.push({ left: rect.left - edge, right: rect.right + edge, top: rect.top - edge, bottom: rect.bottom + edge });
      }
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
        range.selectNodeContents(node);
        boxes.push(...range.getClientRects());
      }
      for (const pseudo of ["::before", "::after"]) {
        const part = getComputedStyle(el, pseudo);
        if (part.content === "none" || part.content === "normal" || part.display === "none" || part.visibility === "hidden" || Number(part.opacity) <= 0.05) continue;
        if (!/none|hidden/.test(part.outlineStyle) && parseFloat(part.outlineWidth) + parseFloat(part.outlineOffset) > 0) return null;
        const empty = /^(['"])\1$/.test(part.content);
        const transparent = (color: string) => color === "transparent" || /\/\s*0(?:\.0+)?\s*\)$/.test(color) ||
          /^rgba\([^,]*,[^,]*,[^,]*,\s*0(?:\.0+)?\s*\)$/.test(color);
        const border = [part.borderTopWidth, part.borderRightWidth, part.borderBottomWidth, part.borderLeftWidth].some((width) => parseFloat(width) > 0);
        if (empty && transparent(part.backgroundColor) && part.backgroundImage === "none" && !border && part.boxShadow === "none") continue;
        if (!empty) return null;
        if (part.position !== "absolute" || style.position === "static" || style.transform !== "none" || style.scale !== "none" ||
          style.rotate !== "none" || style.translate !== "none" || part.transform !== "none" || part.scale !== "none" ||
          part.rotate !== "none" || part.translate !== "none" ||
          part.filter !== "none" || part.boxShadow !== "none" || part.textShadow !== "none") return null;
        const width = parseFloat(part.width) + (part.boxSizing === "border-box" ? 0 : parseFloat(part.paddingLeft) + parseFloat(part.paddingRight) + parseFloat(part.borderLeftWidth) + parseFloat(part.borderRightWidth));
        const height = parseFloat(part.height) + (part.boxSizing === "border-box" ? 0 : parseFloat(part.paddingTop) + parseFloat(part.paddingBottom) + parseFloat(part.borderTopWidth) + parseFloat(part.borderBottomWidth));
        const left = rect.left + el.clientLeft + (part.left !== "auto" ? parseFloat(part.left) : rect.width - el.clientLeft - parseFloat(part.right) - width);
        const top = rect.top + el.clientTop + (part.top !== "auto" ? parseFloat(part.top) : rect.height - el.clientTop - parseFloat(part.bottom) - height);
        if (![left, top, width, height].every(Number.isFinite)) return null;
        boxes.push({ left, right: left + width, top, bottom: top + height });
      }
      return boxes;
    };
    const own: Box[] = [];
    const other: Box[] = [];
    let safe = true;
    for (const el of document.body.querySelectorAll("*")) {
      if (el !== control && el.contains(control)) continue;
      const boxes = painted(el);
      if (!boxes) { safe = false; break; }
      (control.contains(el) ? own : other).push(...boxes);
    }
    changed.focusStackOnly = safe && !own.some((a) => other.some((b) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
  }
  if (typeof request !== "boolean" && request.hover && request.fast && saved.__ouroCheckFast &&
    !document.querySelector("canvas, video")) {
    const state = hoverLook ?? quickState();
    saved.__ouroCheckFast.hover = state ? { state, sheets: stylesheetLook, revealed: changed.revealed } : undefined;
  }
  if (captureAfter) {
    saved.__ouroCheckLooks = affected && before ? new Map([...before, ...looks]) : looks;
    saved.__ouroCheckAnimations = new Set(document.getAnimations());
    saved.__ouroCheckEnding = new Set(document.querySelectorAll("[data-ending-style]"));
    saved.__ouroCheckSheets = stylesheetLook;
    const fast = fastAfter ?? quickState();
    if (fast) saved.__ouroCheckFast = fast;
    else delete saved.__ouroCheckFast;
  } else {
    delete saved.__ouroCheckLooks;
    delete saved.__ouroCheckAnimations;
    delete saved.__ouroCheckEnding;
    delete saved.__ouroCheckSheets;
    delete saved.__ouroCheckFast;
  }
  changed.focusOutlineOnly = changed.ring && focusOutlineOnly;
  changed.targetsUnchanged = targetsUnchanged;
  return changed;
}

function releaseStateFindings(refs: string[]): void {
  const released = new Set(refs);
  if (!released.size) return;
  for (const element of document.querySelectorAll("[data-ouro-check-ref]")) {
    const before = element.getAttribute("data-ouro-check-ref")!;
    const remaining = before.split(/\s+/).filter((ref) => ref && !released.has(ref));
    if (remaining.join(" ") === before) continue;
    if (remaining.length) element.setAttribute("data-ouro-check-ref", remaining.join(" "));
    else element.removeAttribute("data-ouro-check-ref");
  }
}

function markStateTargets(): StateTarget[] {
  const interactive = 'a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, audio[controls], video[controls], [contenteditable]:not([contenteditable=false]), [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=checkbox], [role=switch], [role=radio], [role=option], [role=slider], [role=spinbutton], [role=textbox], [role=searchbox], [role=combobox], [role=treeitem]';
  const controls = `${interactive}, [tabindex]`;
  const rows = 'article, li, tr, [role=row], [role=listitem], div, span, section, p, label, header, footer, main, nav, aside, figure';
  const overlays = '[role=dialog], [role=alertdialog], dialog[open], [role=menu], [role=listbox], [role=tooltip], [data-ouro=tooltip], [popover], [data-popover], [data-side][data-open], [data-ouro-panel]';
  const counter = window as unknown as { __ouroCheckRef?: number; __ouroCheckTargets?: WeakMap<Element, string>; __ouroCheckTargetKind?: TargetKind };
  counter.__ouroCheckTargetKind ??= (el, style, rect, candidate) => {
    if (!(el instanceof HTMLElement || el instanceof SVGElement) || (!candidate && !el.matches(`${controls}, ${rows}`)) ||
      el.closest('[hidden], [inert], [aria-hidden=true]') || !el.checkVisibility({ visibilityProperty: true })) return null;
    const control = el.matches(controls);
    const tooltip = el.matches('[role=tooltip], [data-ouro=tooltip]') && el.tabIndex < 0 && !el.matches(interactive);
    const focus = control && !tooltip && !(el as HTMLButtonElement).disabled && !el.closest("fieldset[disabled]");
    const semanticRow = el.matches('article, li, tr, [role=row], [role=listitem]');
    const rowCandidate = (control && !focus) || semanticRow || (el.matches("div, span, section, p, label, header, footer, main, nav, aside, figure") &&
      /^(block|inline-block|flex|inline-flex|grid|inline-grid|flow-root|table-row|list-item)$/.test((style ?? getComputedStyle(el)).display));
    const box = rowCandidate ? rect ?? el.getBoundingClientRect() : undefined;
    const row = Boolean(box && box.width > 1 && box.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    return focus || row ? { focus, row } : null;
  };
  counter.__ouroCheckTargets ??= new WeakMap();
  const targets: StateTarget[] = [];
  const markers: Array<{ el: Element; ref: string }> = [];
  const paths = new WeakMap<Element, { anchor: string; path: number[]; ownerPath: string[] }>();
  const positions = new WeakMap<Element, Map<Element, { index: number; tagIndex: number }>>();
  paths.set(document.body, { anchor: "", path: [], ownerPath: [] });
  const routeFor = (element: Element) => {
    const pending: Element[] = [];
    let node: Element | null = element;
    while (node && !paths.has(node)) {
      if (node.id && !/^(_r_[a-z0-9]+_|:r[a-z0-9]+:)$/i.test(node.id)) {
        paths.set(node, { anchor: node.id, path: [], ownerPath: [] });
        break;
      }
      pending.push(node);
      node = node.parentElement;
    }
    let route = node ? paths.get(node)! : { anchor: "", path: [], ownerPath: [] };
    for (const child of pending.reverse()) {
      const parent = child.parentElement;
      if (!parent) continue;
      let siblings = positions.get(parent);
      if (!siblings) {
        const counts = new Map<string, number>();
        siblings = new Map([...parent.children].map((sibling, index) => {
          const tag = JSON.stringify([
            sibling.tagName.toLowerCase(),
            sibling.getAttribute("role"),
            sibling.getAttribute("type"),
            sibling.matches(":disabled"),
          ]);
          const tagIndex = counts.get(tag) ?? 0;
          counts.set(tag, tagIndex + 1);
          return [sibling, { index, tagIndex }];
        }));
        positions.set(parent, siblings);
      }
      const { index, tagIndex } = siblings.get(child)!;
      route = {
        anchor: route.anchor,
        path: [...route.path, index],
        ownerPath: [...route.ownerPath, `${child.tagName.toLowerCase()}:${tagIndex}`],
      };
      paths.set(child, route);
    }
    return route;
  };
  // A row's reveal can come from an event listener rather than a CSS :hover selector, so its markup does not identify it.
  for (const el of document.body.querySelectorAll(`${controls}, ${rows}`)) {
    const kind = counter.__ouroCheckTargetKind(el, undefined, undefined, true);
    if (!kind || !(el instanceof HTMLElement || el instanceof SVGElement)) continue;
    const { focus, row } = kind;
    let ref = counter.__ouroCheckTargets.get(el);
    if (!ref) {
      counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
      ref = `v${counter.__ouroCheckRef}`;
      counter.__ouroCheckTargets.set(el, ref);
      markers.push({ el, ref });
    }
    const words = (el.getAttribute("aria-label") || (el instanceof HTMLElement ? el.innerText : el.textContent) || "").trim().replace(/\s+/g, " ");
    const element = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""}${words ? ` "${words.slice(0, 60)}${words.length > 60 ? "…" : ""}"` : ""}`;
    const id = el.id && !/^(_r_[a-z0-9]+_|:r[a-z0-9]+:)$/i.test(el.id) ? el.id : "";
    const identity = JSON.stringify([el.tagName.toLowerCase(), el.getAttribute("role"), el.getAttribute("type"), id || words]);
    const { anchor, path, ownerPath } = routeFor(el);
    const route = JSON.stringify([anchor, path, el.tagName.toLowerCase(), el.getAttribute("role"), el.getAttribute("type")]);
    // Text and labels can change between partitions; same-kind controls under one parent share an owner unless their declared parts differ.
    const control = el.getAttribute("data-ouro-control");
    const part = el.getAttribute("data-ouro-part");
    const ownerLeaf = control && part ? JSON.stringify([el.tagName.toLowerCase(), control, part]) : `${el.tagName.toLowerCase()}:*`;
    const ownerKey = JSON.stringify([
      anchor,
      focus && ownerPath.length ? [...ownerPath.slice(0, -1), ownerLeaf] : ownerPath,
    ]);
    const overlay = el.closest(overlays);
    const ancestors: string[] = [];
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const ancestor = counter.__ouroCheckTargets.get(parent);
      if (ancestor) ancestors.push(ancestor);
    }
    targets.push({ ref, element, identity, ownerKey, route, ...(overlay ? { overlay: JSON.stringify(routeFor(overlay)) } : {}), focus, row, ancestors });
  }
  for (const { el, ref } of markers) {
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
  }
  return targets;
}

function stateTargetAvailable(ref: string): boolean {
  const kind = (window as unknown as { __ouroCheckTargetKind?: TargetKind }).__ouroCheckTargetKind;
  if (!kind) throw new Error("Ouro check: discover state targets before checking one");
  const el = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
  return Boolean(el && kind(el));
}

function stateTargetHovered(ref: string): boolean {
  return document.querySelector(`[data-ouro-check-ref~="${ref}"]`)?.matches(":hover") ?? false;
}

function rememberState(): void {
  const scrollers = [document.scrollingElement!, ...document.body.querySelectorAll("*")].filter((el) => {
    if (el === document.scrollingElement) return true;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return false;
    const style = getComputedStyle(el);
    return (style.overflowX !== "visible" && el.scrollWidth > el.clientWidth) || (style.overflowY !== "visible" && el.scrollHeight > el.clientHeight);
  });
  const pressed = [...document.querySelectorAll("[data-ouro-pressed-focus], [data-ouro-pressed-within]")].map((el) => ({
    el,
    focus: el.getAttribute("data-ouro-pressed-focus"),
    within: el.getAttribute("data-ouro-pressed-within"),
  }));
  const saved = window as unknown as { __ouroCheckState?: SavedState[]; __ouroCheckFocusRings?: FocusRingBaseline; __ouroCheckLooks?: Map<Element, StateLook>; __ouroCheckAnimations?: Set<Animation>; __ouroCheckEnding?: Set<Element>; __ouroCheckSheets?: string; __ouroCheckFast?: FastState };
  (saved.__ouroCheckState ??= []).push({
    active: document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? document.activeElement : null,
    modality: document.documentElement.getAttribute("data-ouro-modality"),
    focusRings: saved.__ouroCheckFocusRings,
    looks: saved.__ouroCheckLooks,
    animations: saved.__ouroCheckAnimations,
    ending: saved.__ouroCheckEnding,
    sheets: saved.__ouroCheckSheets,
    fast: saved.__ouroCheckFast,
    scrolls: scrollers.map((el) => ({ el, left: el.scrollLeft, top: el.scrollTop })),
    pressed,
  });
}

function stateScrolled(request: boolean | { includeBaseline?: boolean } = false): boolean {
  const saved = window as unknown as { __ouroCheckState?: SavedState[]; __ouroCheckAnimations?: Set<Animation> };
  const state = saved.__ouroCheckState?.at(-1);
  if (!state) throw new Error("Ouro check: remember the state before checking its scroll position");
  if (request === true) saved.__ouroCheckAnimations = new Set(document.getAnimations());
  const baseline = typeof request === "object" && request.includeBaseline ? saved.__ouroCheckState?.at(-2) : undefined;
  return [state, ...(baseline ? [baseline] : [])].some(({ scrolls }) =>
    scrolls.some(({ el, left, top }) => el.scrollLeft !== left || el.scrollTop !== top));
}

function statePoint(request: string | { ref: string; visibleOnly: true }): { x: number; y: number } | null {
  const ref = typeof request === "string" ? request : request.ref;
  const el = document.querySelector<HTMLElement | SVGElement>(`[data-ouro-check-ref~="${ref}"]`);
  if (!el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  const receivesPointer = (element: Element) => {
    if (getComputedStyle(element).pointerEvents !== "none") return true;
    return ["::before", "::after"].some((pseudo) => {
      const style = getComputedStyle(element, pseudo);
      return style.content !== "none" && style.content !== "normal" && style.pointerEvents !== "none";
    });
  };
  if (!receivesPointer(el) && ![...el.querySelectorAll("*")].some(receivesPointer)) return null;
  const targets = (window as unknown as { __ouroCheckTargets?: WeakMap<Element, string> }).__ouroCheckTargets;
  const visiblePoint = () => {
    const box = el.getBoundingClientRect();
    const at = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      if (!el.contains(hit)) return { hit, reachable: false };
      for (let node = hit; node && node !== el; node = node.parentElement) {
        if (targets?.has(node)) return { hit, reachable: false };
      }
      return { hit, reachable: true };
    };
    for (const [x, y] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) {
      const px = box.left + box.width * x!;
      const py = box.top + box.height * y!;
      if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) continue;
      if (at(px, py).reachable) return { x: px, y: py };
    }
    // The usual points can all land on nested controls while another part of the row is reachable.
    const areas = [{ left: Math.max(0, box.left), top: Math.max(0, box.top), right: Math.min(innerWidth, box.right), bottom: Math.min(innerHeight, box.bottom) }];
    while (areas.length) {
      const area = areas.pop()!;
      if (area.right - area.left < 1 || area.bottom - area.top < 1) continue;
      const x = (area.left + area.right) / 2;
      const y = (area.top + area.bottom) / 2;
      const { hit, reachable } = at(x, y);
      if (reachable) return { x, y };
      if (!hit) continue;
      for (const [px, py] of [
        [area.left + 0.5, area.top + 0.5],
        [area.right - 0.5, area.top + 0.5],
        [area.left + 0.5, area.bottom - 0.5],
        [area.right - 0.5, area.bottom - 0.5],
      ]) {
        if (at(px!, py!).reachable) return { x: px!, y: py! };
      }
      const blocker = hit.getBoundingClientRect();
      const left = Math.max(area.left, blocker.left);
      const right = Math.min(area.right, blocker.right);
      const top = Math.max(area.top, blocker.top);
      const bottom = Math.min(area.bottom, blocker.bottom);
      if (right <= left || bottom <= top) continue;
      areas.push(
        { left: area.left, right: left, top: area.top, bottom: area.bottom },
        { left: right, right: area.right, top: area.top, bottom: area.bottom },
        { left, right, top: area.top, bottom: top },
        { left, right, top: bottom, bottom: area.bottom },
      );
    }
    return null;
  };
  const point = visiblePoint();
  if (point) return point;
  if (typeof request !== "string" && request.visibleOnly) return null;
  const box = el.getBoundingClientRect();
  const reachable = { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (node !== el) {
      const clip = node.getBoundingClientRect();
      if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
        const distance = /auto|scroll/.test(style.overflowX) ? Math.max(0, node.scrollWidth - node.clientWidth) : 0;
        reachable.left = Math.max(clip.left, reachable.left - distance);
        reachable.right = Math.min(clip.right, reachable.right + distance);
      }
      if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
        const distance = /auto|scroll/.test(style.overflowY) ? Math.max(0, node.scrollHeight - node.clientHeight) : 0;
        reachable.top = Math.max(clip.top, reachable.top - distance);
        reachable.bottom = Math.min(clip.bottom, reachable.bottom + distance);
      }
      if (reachable.left >= reachable.right || reachable.top >= reachable.bottom) return null;
    }
    if (style.position === "fixed") break;
  }
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  return visiblePoint();
}

function focusState(request: string | { ref: string; visibleOnly: true }): boolean {
  const ref = typeof request === "string" ? request : request.ref;
  const el = document.querySelector<HTMLElement | SVGElement>(`[data-ouro-check-ref~="${ref}"]`);
  if (!el || !el.checkVisibility({ visibilityProperty: true })) return false;
  if (typeof request !== "string" && request.visibleOnly) {
    const box = el.getBoundingClientRect();
    const part = { left: Math.max(0, box.left), right: Math.min(innerWidth, box.right), top: Math.max(0, box.top), bottom: Math.min(innerHeight, box.bottom) };
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const clip = parent.getBoundingClientRect();
      if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
        part.left = Math.max(part.left, clip.left);
        part.right = Math.min(part.right, clip.right);
      }
      if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
        part.top = Math.max(part.top, clip.top);
        part.bottom = Math.min(part.bottom, clip.bottom);
      }
      if (style.position === "fixed") break;
    }
    if (part.left >= part.right || part.top >= part.bottom) return false;
  } else {
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }
  document.documentElement.setAttribute("data-ouro-modality", "keyboard");
  el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  if (document.activeElement === el) {
    el.removeAttribute("data-ouro-pressed-focus");
    for (let node = el.parentElement; node; node = node.parentElement) node.removeAttribute("data-ouro-pressed-within");
  }
  return document.activeElement === el || (document.activeElement !== null && el.contains(document.activeElement));
}

function restoreState(keepScroll = false, checkOnly = false): boolean {
  const saved = window as unknown as { __ouroCheckState?: SavedState[]; __ouroCheckFocusRings?: FocusRingBaseline; __ouroCheckLooks?: Map<Element, StateLook>; __ouroCheckAnimations?: Set<Animation>; __ouroCheckEnding?: Set<Element>; __ouroCheckSheets?: string; __ouroCheckFast?: FastState };
  const state = checkOnly ? saved.__ouroCheckState?.at(-1) : saved.__ouroCheckState?.pop();
  if (!state) return false;
  let changed = false;
  if (state.active?.isConnected && state.active !== document.body) {
    if (document.activeElement !== state.active) {
      if (!checkOnly) state.active.focus({ preventScroll: true });
      changed = true;
    }
  } else if (document.activeElement && document.activeElement !== document.body) {
    if (!checkOnly) (document.activeElement as HTMLElement | SVGElement).blur();
    changed = true;
  }
  for (const { el, left, top } of keepScroll ? [] : state.scrolls) {
    if (el.isConnected && (el.scrollLeft !== left || el.scrollTop !== top)) {
      if (!checkOnly) el.scrollTo({ left, top, behavior: "instant" });
      changed = true;
    }
  }
  const set = (el: Element, name: string, value: string | null) => {
    if (el.getAttribute(name) === value) return;
    if (!checkOnly) {
      if (value === null) el.removeAttribute(name);
      else el.setAttribute(name, value);
    }
    changed = true;
  };
  set(document.documentElement, "data-ouro-modality", state.modality);
  const pressed = new Map(state.pressed.map(({ el, focus, within }) => [el, { focus, within }]));
  for (const el of new Set([...document.querySelectorAll("[data-ouro-pressed-focus], [data-ouro-pressed-within]"), ...pressed.keys()])) {
    if (!el.isConnected) continue;
    const previous = pressed.get(el);
    set(el, "data-ouro-pressed-focus", previous?.focus ?? null);
    set(el, "data-ouro-pressed-within", previous?.within ?? null);
  }
  if (checkOnly) return changed;
  if (state.focusRings) saved.__ouroCheckFocusRings = state.focusRings;
  else delete saved.__ouroCheckFocusRings;
  if (state.looks) saved.__ouroCheckLooks = state.looks;
  else delete saved.__ouroCheckLooks;
  if (state.animations) saved.__ouroCheckAnimations = state.animations;
  else delete saved.__ouroCheckAnimations;
  if (state.ending) saved.__ouroCheckEnding = state.ending;
  else delete saved.__ouroCheckEnding;
  if (state.sheets !== undefined) saved.__ouroCheckSheets = state.sheets;
  else delete saved.__ouroCheckSheets;
  if (state.fast) saved.__ouroCheckFast = state.fast;
  else delete saved.__ouroCheckFast;
  if (!saved.__ouroCheckState?.length) delete saved.__ouroCheckState;
  return changed;
}
