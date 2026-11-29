"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type JSX, type ReactNode, type Ref, type RefObject } from "react";
import { AgentChangeScope, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { completeScrollTarget, releaseScroll, restoreScrollPadding, scrollNext, scrollTarget, type ScrollQueue } from "@/registry/ouro/components/ouro/agent-change/agent-change-styles";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { AFTER_ACTION_MS, announceIndependent } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { devThrow } from "@/registry/ouro/lib/ouro/dev";
import { handOffFocus, reachable, tabbable } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

export type { AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";

/** The props AgentChange adds to its `<div>`. */
export interface AgentChangeOwnProps {
  /**
   * The agent's change, or null when there is none.
   * @claim "The agent's change, or null when there is none." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > does no layout reads or observation while change is null, and renders the current value)
   */
  change: AgentChangeReceipt | null;
  /**
   * Clears the receipt without undoing the setting. The reason is `"dismiss"` when the person
   * presses Dismiss, or `"changed"` when the setting changes again. An app can close a pane
   * opened for review on Dismiss while leaving it open after a person's edit.
   */
  onDismiss: (reason: "dismiss" | "changed") => void;
  /** The pane holding the settings and their `AgentChangeTarget`s. */
  children: ReactNode;
  /** Calls the app's undo action; omitted when the change cannot be undone. */
  onUndo?: (() => void) | undefined;
  /** The Dismiss button's text, for its scope or other languages. @default "Dismiss" */
  dismissLabel?: string | undefined;
  /** The Undo button's text, for other languages. @default "Undo" */
  undoLabel?: string | undefined;
  /** An optional line while the change is being shown; keep the setting and change named. Defaults to the summary. */
  showingLabel?: string | undefined;
  /** Layout only: width, spacing or grid placement. */
  className?: string | undefined;
  /** The pane's wrapper. */
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. Use `change` for the summary and who changed it. */
  message?: { 'Use change={{ summary: "...", by: "..." }}': never };
  /** Not a prop. Use `onDismiss` to clear the receipt. */
  onClose?: { 'Use onDismiss={() => setChange(null)}': never };
}

/** Props for {@link AgentChange}; an active receipt needs `onDismiss`. */
export type AgentChangeProps = Omit<HTMLAttributes<HTMLDivElement>, keyof AgentChangeOwnProps> & AgentChangeOwnProps;

interface ReceiptLineProps {
  change: AgentChangeReceipt;
  token: symbol;
  onDismiss: AgentChangeOwnProps["onDismiss"];
  onUndo: (() => void) | undefined;
  dismissLabel: string;
  undoLabel: string;
  showingLabel: string;
  showing: boolean;
  message: AgentChangeOwnProps["message"];
  onClose: AgentChangeOwnProps["onClose"];
  receiptRef: RefObject<HTMLDivElement | null>;
  queue: RefObject<ScrollQueue | null>;
}

function isVisibleControl(control: HTMLElement): boolean {
  if (!reachable(control)) return false;
  // A visually hidden input can be operated through its visible parent, such as a slider thumb.
  const anchor = control.matches("input") && getComputedStyle(control).clipPath === "inset(50%)"
    ? control.parentElement ?? control
    : control;
  const bounds = anchor.getBoundingClientRect();
  const hit = control.ownerDocument.elementFromPoint((bounds.left + bounds.right) / 2, (bounds.top + bounds.bottom) / 2);
  return anchor.contains(hit);
}

function visibleControl(target: HTMLElement): HTMLElement | null {
  return [...target.querySelectorAll<HTMLElement>(tabbable)].find(isVisibleControl) ?? null;
}

function handOffReceipt(element: HTMLDivElement, queue: RefObject<ScrollQueue | null>, token: symbol): void {
  const state = queue.current;
  if (state?.token === token && element.contains(element.ownerDocument.activeElement)) {
    const targets = new Set([
      ...(state.current === null ? [] : [state.current]),
      ...[...state.completed].reverse(),
      ...state.pending.keys(),
    ]);
    for (const target of targets) {
      const control = visibleControl(target);
      if (control !== null) {
        queueMicrotask(() => {
          if (control.ownerDocument.activeElement === control.ownerDocument.body && isVisibleControl(control)) {
            control.focus({ preventScroll: true });
          }
        });
        break;
      }
    }
  }
  handOffFocus(element);
}

function keepReceiptTargetVisible(element: HTMLDivElement, focused: Element, queue: RefObject<ScrollQueue | null>, token: symbol, currentToken: RefObject<symbol>, focusVisit: RefObject<number>): void {
  const state = queue.current;
  if (state?.token !== token) return;
  const visit = focusVisit.current;
  let position: { target: HTMLElement; top: number; left: number; width: number; height: number } | null = null;
  let stableFrames = 0;
  const waitForFocusScroll = () => {
    if (currentToken.current !== token || focusVisit.current !== visit || element.ownerDocument.activeElement !== focused || !element.contains(focused)) return;
    const targets = [
      state.current,
      ...[...state.completed].reverse(),
      ...state.pending.keys(),
    ];
    const target = targets.find((candidate): candidate is HTMLElement =>
      candidate !== null && candidate.getClientRects().length > 0 && getComputedStyle(candidate).visibility !== "hidden",
    );
    if (target === undefined) return;
    const { top, left, width, height } = target.getBoundingClientRect();
    stableFrames = position !== null && position.target === target && position.top === top && position.left === left
      && position.width === width && position.height === height ? stableFrames + 1 : 0;
    position = { target, top, left, width, height };
    if (stableFrames < 2) requestAnimationFrame(waitForFocusScroll);
    else scrollTarget(state, target);
  };
  // Let native focus scrolling and scroll snapping finish before starting our smooth scroll.
  requestAnimationFrame(waitForFocusScroll);
}

function ReceiptLine({ change, token, showing, onDismiss, onUndo, dismissLabel, undoLabel, showingLabel, message, onClose, receiptRef, queue }: ReceiptLineProps): JSX.Element {
  const handoff = useCallback((element: HTMLDivElement) => () => handOffReceipt(element, queue, token), [queue, token]);
  const ref = useMergedRef(receiptRef, handoff);
  const announced = useRef<symbol | null>(null);
  const currentToken = useRef(token);
  const focusVisit = useRef(0);
  const text = showing ? showingLabel : change.summary;
  const announcement = `${change.summary} · ${change.by}`;
  useLayoutEffect(() => {
    currentToken.current = token;
  }, [token]);
  useEffect(() => {
    receiptRef.current!.style.removeProperty("position");
  }, [receiptRef, token]);
  useDevWarnings(
    "AgentChange",
    process.env.NODE_ENV !== "production"
      ? () => [
          message !== undefined && ["message is not a prop", 'change={{ summary: "...", by: "..." }}'],
          onClose !== undefined && ["onClose is not a prop", "onDismiss={() => setChange(null)}"],
        ]
      : undefined,
  );
  useEffect(() => {
    if (announced.current === token) return;
    return announceIndependent(announcement, { delayMs: AFTER_ACTION_MS, onWrite: () => { announced.current = token; } });
  }, [announcement, token]);
  return (
    <div
      ref={ref}
      onFocusCapture={(event) => {
        focusVisit.current += 1;
        if (event.target.matches(":focus-visible")) keepReceiptTargetVisible(event.currentTarget, event.target, queue, token, currentToken, focusVisit);
      }}
      onBlurCapture={() => { focusVisit.current += 1; }}
      className="sticky top-0 z-10 flex min-h-ouro-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 bg-[var(--ouro-scroller-surface,var(--background))] text-sm text-foreground"
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {text}{"\u00a0"}<span className="text-muted-foreground">·{"\u00a0"}{change.by}</span>
      </span>
      <span className="flex max-w-full flex-wrap items-center gap-x-3 [flex-basis:max-content]">
        {onUndo && <Button variant="plain" size="inline" className="pointer-coarse:my-0 pointer-coarse:min-h-ouro-11 pointer-coarse:min-w-ouro-11" data-ouro-control="agent-change" data-ouro-part="undo" onClick={onUndo}>{undoLabel}</Button>}
        <Button variant="plain" size="inline" className="pointer-coarse:my-0 pointer-coarse:min-h-ouro-11 pointer-coarse:min-w-ouro-11" data-ouro-control="agent-change" data-ouro-part="dismiss" onClick={() => onDismiss("dismiss")}>{dismissLabel}</Button>
      </span>
    </div>
  );
}

/**
 * Shows an agent's change in its pane, with Dismiss and an optional Undo.
 *
 * Wrap each changed setting in `AgentChangeTarget` so its own control shows the change in place.
 *
 * Declare an ordinary setting as an Ouro Action with `consent: "write"`; after it succeeds,
 * open the pane and supply the receipt.
 *
 * Pass `targets` to name the changed rows, and a distinct `id` for each otherwise identical
 * receipt. Without `targets`, unequal values identify the changed rows. Arrays compare their
 * entries; pass `isEqual` to a target when another structured value needs a custom comparison.
 *
 * Pass the receipt and its current `after` values together. If a target changes again,
 * `onDismiss` clears the stale receipt.
 * Without `showingLabel`, the same summary stays in place during and after the replay.
 *
 * The summary is announced once politely without moving focus. With `change={null}`, targets
 * render their current values without layout reads or observers.
 * When Dismiss or Undo removes the focused receipt, focus goes to a visible changed control
 * when there is one.
 *
 * When the line and setting cannot both fit in their scrollport, the line scrolls away to
 * leave the setting as much room as possible.
 *
 * Use `Alert` instead for a message that does not point to a setting.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/agent-change
 * @example
 * import { AgentChangeTarget } from "@/components/ouro/agent-change/agent-change-parts";
 *
 * <AgentChange change={change} onDismiss={() => setChange(null)}>
 *   <AgentChangeTarget name="agent-chat" before={false} after={agentChat}>
 *     {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={setAgentChat} />}
 *   </AgentChangeTarget>
 * </AgentChange>
 * @claim "Without `targets`, unequal values identify the changed rows." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > selects unequal values when a changed receipt omits target names)
 * @claim "Arrays compare their entries" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > keeps a receipt for equivalent array values and dismisses it for a real edit)
 * @claim "The summary is announced once politely without moving focus." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > scrolls to the changed setting, shows before until visible, and announces once without moving focus)
 * @claim "With `change={null}`, targets render their current values without layout reads or observers." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > does no layout reads or observation while change is null, and renders the current value)
 * @claim "When Dismiss or Undo removes the focused receipt, focus goes to a visible changed control when there is one." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > hands focus to the changed setting rather than an earlier unrelated setting after %s)
 * @claim "When the line and setting cannot both fit in their scrollport, the line scrolls away to leave the setting as much room as possible." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > waits for a scrolling setting to be fully visible before showing its new value)
 * @claim "Without `showingLabel`, the same summary stays in place during and after the replay." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > keeps the default receipt and Dismiss in place while the setting changes)
 */
export function AgentChange(props: AgentChangeProps): JSX.Element {
  const { change, onDismiss, onUndo, dismissLabel = "Dismiss", undoLabel = "Undo", showingLabel, children, className, ref, message, onClose, ...rest } = props;
  const reduced = useReducedMotion();
  useAppearanceClassNameCheck(
    "AgentChange",
    className,
    process.env.NODE_ENV !== "production"
      ? "style the pane around <AgentChange>; className is for layout"
      : // Stryker disable next-line StringLiteral: appearance checks ignore the hint in production.
        "",
  );
  const identity = change === null
    ? undefined
    : JSON.stringify(change.id ?? [change.summary, change.by, change.targets]);
  const token = useMemo(() => Symbol(identity), [identity]);
  const [finishedToken, setFinishedToken] = useState<symbol | null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const invalidated = useRef<symbol | null>(null);
  const invalidate = useCallback((current: symbol) => {
    if (invalidated.current === current) return;
    invalidated.current = current;
    onDismiss("changed");
  }, [onDismiss]);
  const queue = useRef<ScrollQueue | null>(null);
  const paddingLease = useRef<symbol | null>(null);
  const registerTarget = useCallback((target: HTMLElement, current: symbol, reduce: boolean, start: (hidden: boolean) => void) => {
    if (queue.current?.token !== current) {
      if (queue.current !== null) {
        releaseScroll(queue.current);
        restoreScrollPadding(queue.current);
      }
      queue.current = { token: current, receipt: receiptRef.current!, pending: new Map(), completed: new Set(), padding: new Map(), current: null, reduced: reduce, finish: () => setFinishedToken(current) };
    }
    const state = queue.current;
    state.reduced = reduce;
    if (state.completed.has(target)) return () => {};
    setFinishedToken(null);
    state.pending.set(target, start);
    if (state.current === null) scrollNext(state);
    return () => {
      state.pending.delete(target);
      if (state.current !== target) return;
      state.current = null;
      queueMicrotask(() => {
        if (state.current !== null) return;
        releaseScroll(state, target);
        if (queue.current === state) scrollNext(state);
      });
    };
  },
  // Stryker disable next-line ArrayDeclaration: a constant dependency never changes, like [].
  []);
  const completeTarget = useCallback((target: HTMLElement, current: symbol) => {
    completeScrollTarget(queue.current!, target, current);
  },
  // Stryker disable next-line ArrayDeclaration: a constant dependency never changes, like [].
  []);
  const hasReplay = change !== null;
  useEffect(() => {
    if (!hasReplay) return;
    if (queue.current !== null && queue.current.token !== token) restoreScrollPadding(queue.current);
    const lease = Symbol();
    paddingLease.current = lease;
    return () => {
      const state = queue.current;
      queueMicrotask(() => {
        if (paddingLease.current !== lease) return;
        if (state?.token === token) restoreScrollPadding(state);
        paddingLease.current = null;
      });
    };
  }, [hasReplay, token]);
  useEffect(() => {
    if (!hasReplay) return;
    const frame = requestAnimationFrame(() => {
      if (queue.current?.token !== token) setFinishedToken(token);
    });
    return () => cancelAnimationFrame(frame);
  }, [hasReplay, token]);

  if (change !== null && onDismiss === undefined) {
    devThrow(
      "AgentChange",
      "an active change needs onDismiss",
      process.env.NODE_ENV !== "production"
        ? "<AgentChange change={change} onDismiss={() => setChange(null)}>"
        : // Stryker disable next-line StringLiteral: devThrow ignores its fix in production.
          "",
    );
  }
  return (
    <AgentChangeScope change={change} token={token} reduced={reduced} receiptRef={receiptRef} registerTarget={registerTarget} completeTarget={completeTarget} invalidate={invalidate}>
      <div {...rest} ref={ref} data-ouro="agent-change" className={cn("grid min-w-0 gap-3", className)}>
        {change !== null && (
          <ReceiptLine change={change} token={token} showing={hasReplay && finishedToken !== token} onDismiss={onDismiss} onUndo={onUndo} dismissLabel={dismissLabel} undoLabel={undoLabel} showingLabel={showingLabel ?? change.summary} message={message} onClose={onClose} receiptRef={receiptRef} queue={queue} />
        )}
        {children}
      </div>
    </AgentChangeScope>
  );
}
