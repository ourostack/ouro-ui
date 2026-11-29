"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type JSX, type ReactNode, type Ref, type RefObject } from "react";
import { AgentChangeScope, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { devThrow } from "@/registry/ouro/lib/ouro/dev";
import { useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

export type { AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";

/** The props AgentChange adds to its `<div>`. */
export interface AgentChangeOwnProps {
  /**
   * The agent's change or proposal, or null when there is none.
   * @claim "The agent's change or proposal, or null when there is none." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > does no layout reads or observation while change is null, and renders the current value)
   */
  change: AgentChangeReceipt | null;
  /** Clears the receipt without undoing the setting, on Dismiss or if that setting changes again. */
  onDismiss: () => void;
  /** The pane holding the settings and their `AgentChangeTarget`s. */
  children: ReactNode;
  /** Calls the app's undo action; omitted when the change cannot be undone. */
  onUndo?: (() => void) | undefined;
  /** The Dismiss button's text, for other languages. @default "Dismiss" */
  dismissLabel?: string | undefined;
  /** The Undo button's text, for other languages. @default "Undo" */
  undoLabel?: string | undefined;
  /** The whole line while the change is being shown, for other languages. Defaults to "Showing: " and the summary. */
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
  accepted: boolean;
  onDismiss: () => void;
  onUndo: (() => void) | undefined;
  dismissLabel: string;
  undoLabel: string;
  showingLabel: string;
  showing: boolean;
  message: AgentChangeOwnProps["message"];
  onClose: AgentChangeOwnProps["onClose"];
  receiptRef: RefObject<HTMLDivElement | null>;
}

interface ScrollQueue {
  token: symbol;
  receipt: HTMLDivElement;
  pending: Map<HTMLElement, () => void>;
  scrolled: Set<HTMLElement>;
  completed: Set<HTMLElement>;
  current: HTMLElement | null;
  reduced: boolean;
  finish: () => void;
}

function scrollParent(target: HTMLElement): HTMLElement {
  for (let node = target.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll" || overflowY === "hidden") && node.scrollHeight > node.clientHeight) return node;
  }
  return document.documentElement;
}

function scrollTarget(queue: ScrollQueue, target: HTMLElement): void {
  const scroller = scrollParent(target);
  const sharesScroller = scroller.contains(queue.receipt);
  const receiptHeight = sharesScroller ? queue.receipt.offsetHeight : 0;
  const fits = target.getBoundingClientRect().height + receiptHeight <= scroller.clientHeight;
  // When both cannot fit, let the line scroll away rather than cover the setting's change.
  if (sharesScroller && !fits) queue.receipt.style.position = "static";
  else queue.receipt.style.removeProperty("position");
  const previous = target.style.scrollMarginBlockStart;
  const margin = getComputedStyle(target).scrollMarginBlockStart;
  target.style.scrollMarginBlockStart = `max(${margin}, ${fits ? receiptHeight : 0}px)`;
  try {
    target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: queue.reduced ? "instant" : "smooth" });
  } finally {
    target.style.scrollMarginBlockStart = previous;
  }
}

function scrollNext(queue: ScrollQueue): void {
  const next = queue.pending.entries().next().value;
  queue.current = next?.[0] ?? null;
  if (next === undefined) {
    queue.finish();
    return;
  }
  const [target, start] = next;
  if (!queue.scrolled.has(target)) {
    queue.scrolled.add(target);
    scrollTarget(queue, target);
  }
  start();
}

function ReceiptLine({ change, token, accepted, showing, onDismiss, onUndo, dismissLabel, undoLabel, showingLabel, message, onClose, receiptRef }: ReceiptLineProps): JSX.Element {
  const handoff = useFocusHandoff<HTMLDivElement>();
  const ref = useMergedRef(receiptRef, handoff);
  const announced = useRef<{ token: symbol; accepted: boolean } | null>(null);
  const proposed = change.kind === "proposed";
  const text = proposed ? (accepted ? change.acceptedSummary ?? "Turned on by you" : change.reason!) : showing ? showingLabel : change.summary;
  const detail = proposed ? (change.acceptedSummary === undefined ? change.summary : null) : change.by;
  const announcedText = proposed ? text : change.summary;
  const announcement = proposed && !accepted ? `${change.by}: ${announcedText}` : detail === null ? announcedText : `${announcedText} · ${detail}`;
  useEffect(() => {
    receiptRef.current!.style.removeProperty("position");
  }, [receiptRef, token]);
  useDevWarnings(
    "AgentChange",
    process.env.NODE_ENV !== "production"
      ? () => [
          message !== undefined && ["message is not a prop", 'change={{ summary: "...", by: "..." }}'],
          onClose !== undefined && ["onClose is not a prop", "onDismiss={() => setChange(null)}"],
          change.kind !== undefined && change.kind !== "changed" && change.kind !== "proposed" && ["change.kind is not a supported value", 'change={{ kind: "changed", summary: "...", by: "..." }} or kind: "proposed" with a reason'],
        ]
      : undefined,
  );
  useEffect(() => {
    if (announced.current?.token === token && announced.current.accepted === accepted) return;
    return announce(announcement, { onWrite: () => { announced.current = { token, accepted }; } });
  }, [accepted, announcement, token]);
  return (
    <div ref={ref} className="sticky top-0 z-10 flex min-h-ouro-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 bg-background text-sm text-foreground">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {proposed && !accepted
          ? <><span className="text-muted-foreground">{change.by}: </span>{text}</>
          : <>{text}{detail !== null && <> <span className="text-muted-foreground">·{"\u00a0"}{detail}</span></>}</>}
      </span>
      <span className="flex flex-wrap items-center gap-x-3">
        {onUndo && (!proposed || accepted) && <Button variant="plain" size="inline" data-ouro-control="agent-change" data-ouro-part="undo" onClick={onUndo}>{undoLabel}</Button>}
        <Button variant="plain" size="inline" data-ouro-control="agent-change" data-ouro-part="dismiss" onClick={onDismiss}>{dismissLabel}</Button>
      </span>
    </div>
  );
}

/**
 * Shows an agent's change or proposal in its pane, with Dismiss and an optional Undo.
 *
 * Wrap each changed setting in `AgentChangeTarget` so its own control shows the change in place.
 *
 * Declare an ordinary setting as an Ouro Action with `consent: "write"`; after it succeeds,
 * open the pane and supply the receipt. For a setting only the person may turn on, declare
 * turning it on as `person-only` and turning it off as `write`. Pass `kind: "proposed"` and
 * a `reason` for the person's action; `by` names who proposed it. When the person turns it on,
 * update `after` and call the target's `personChanged` callback with that value from the control's own change handler.
 *
 * Pass `targets` to name the changed rows, and a distinct `id` for each otherwise identical
 * receipt. Without `targets`, changed mode picks unequal values using `Object.is`, and
 * proposed mode highlights every wrapped target.
 *
 * Pass the receipt and its current `after` values together. If a target changes again, or a
 * proposal changes without `personChanged`, `onDismiss` clears the stale receipt.
 * Without `showingLabel`, the replay line names the change; afterward it says `change.summary`.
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
 * @claim "Without `targets`, changed mode picks unequal values using `Object.is`, and proposed mode highlights every wrapped target." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > selects unequal values when a changed receipt omits target names) verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > identifies unlisted proposals even when their before and current values are equal)
 * @claim "When the line and setting cannot both fit in their scrollport, the line scrolls away to leave the setting as much room as possible." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > waits for a scrolling setting to be fully visible before showing its new value)
 * @claim "Without `showingLabel`, the replay line names the change; afterward it says `change.summary`." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > shows a replay line until the setting has changed and its highlight has finished)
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
    : JSON.stringify(change.id ?? [change.kind, change.summary, change.by, change.reason, change.targets]);
  const token = useMemo(() => Symbol(identity), [identity]);
  const [acceptedToken, setAcceptedToken] = useState<symbol | null>(null);
  const [finishedToken, setFinishedToken] = useState<symbol | null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const invalidated = useRef<symbol | null>(null);
  const invalidate = useCallback((current: symbol) => {
    if (invalidated.current === current) return;
    invalidated.current = current;
    onDismiss();
  }, [onDismiss]);
  const queue = useRef<ScrollQueue | null>(null);
  const registerTarget = useCallback((target: HTMLElement, current: symbol, reduce: boolean, start: () => void) => {
    if (queue.current?.token !== current) {
      queue.current = { token: current, receipt: receiptRef.current!, pending: new Map(), scrolled: new Set(), completed: new Set(), current: null, reduced: reduce, finish: () => setFinishedToken(current) };
    }
    const state = queue.current;
    state.reduced = reduce;
    if (state.completed.has(target)) return () => {};
    setFinishedToken(null);
    if (reduce && state.scrolled.has(target) && state.current === null) {
      scrollTarget(state, target);
    }
    state.pending.set(target, start);
    if (state.current === null) scrollNext(state);
    return () => {
      state.pending.delete(target);
      if (state.current !== target) return;
      state.current = null;
      queueMicrotask(() => {
        if (queue.current === state && state.current === null) scrollNext(state);
      });
    };
  },
  // Stryker disable next-line ArrayDeclaration: a constant dependency never changes, like [].
  []);
  const completeTarget = useCallback((target: HTMLElement, current: symbol) => {
    const state = queue.current!;
    if (state.token !== current || state.current !== target) return;
    state.pending.delete(target);
    state.completed.add(target);
    state.current = null;
    scrollNext(state);
  },
  // Stryker disable next-line ArrayDeclaration: a constant dependency never changes, like [].
  []);
  const hasReplay = change !== null && change.kind !== "proposed";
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
  if (change?.kind === "proposed" && typeof change.reason !== "string") {
    devThrow(
      "AgentChange",
      "a proposed change needs a reason",
      process.env.NODE_ENV !== "production"
        ? 'change={{ kind: "proposed", summary: "...", by: "...", reason: "..." }}'
        : // Stryker disable next-line StringLiteral: devThrow ignores its fix in production.
          "",
    );
  }
  return (
    <AgentChangeScope change={change} token={token} reduced={reduced} registerTarget={registerTarget} completeTarget={completeTarget} accept={setAcceptedToken} invalidate={invalidate}>
      <div {...rest} ref={ref} data-ouro="agent-change" className={cn("grid min-w-0 gap-3", className)}>
        {change !== null && (
          <ReceiptLine change={change} token={token} accepted={acceptedToken === token} showing={hasReplay && finishedToken !== token} onDismiss={onDismiss} onUndo={onUndo} dismissLabel={dismissLabel} undoLabel={undoLabel} showingLabel={showingLabel ?? `Showing: ${change.summary}`} message={message} onClose={onClose} receiptRef={receiptRef} />
        )}
        {children}
      </div>
    </AgentChangeScope>
  );
}
