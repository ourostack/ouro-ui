"use client";

import { createContext, useContext, useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { devThrow } from "@/registry/ouro/lib/ouro/dev";

/** What the agent changed, or what it proposes the person change. */
export type AgentChangeReceipt = {
  /** What changed, such as "Turned on agent chat"; for a proposal, the setting's name. */
  summary: string;
  /** Who made or proposed the change, such as "Your agent". */
  by: string;
  /**
   * A distinct id for each change, including consecutive changes with the same summary.
   * @claim "A distinct id for each change" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > replays consecutive identical summaries when their ids differ)
   */
  id?: string | undefined;
  /**
   * Names of the targets to show. Without this, changed mode uses unequal values and proposed mode uses every wrapped target.
   * @claim "Without this, changed mode uses unequal values" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > selects unequal values when a changed receipt omits target names) verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > identifies unlisted proposals even when their before and current values are equal)
   */
  targets?: readonly string[] | undefined;
} & (
  | {
      /** An agent may propose a person-only setting, but must not turn it on itself. */
      kind: "proposed";
      /** Why the person must act; `by` names who proposed it. */
      reason: string;
      /** The line and announcement after the person acts, for another language or setting. @default "Turned on by you · <summary>" */
      acceptedSummary?: string | undefined;
    }
  | {
      /** A completed agent write. @default "changed" */
      kind?: "changed" | (string & { 'Use "changed" or "proposed"': never }) | undefined;
      reason?: never;
      acceptedSummary?: never;
    }
);

interface ChangeContext {
  change: AgentChangeReceipt | null;
  token: symbol;
  reduced: boolean;
  registerTarget: (target: HTMLElement, token: symbol, reduced: boolean, start: () => void) => () => void;
  completeTarget: (target: HTMLElement, token: symbol) => void;
  accept: (token: symbol) => void;
  invalidate: (token: symbol) => void;
}

const Context = createContext<ChangeContext | null>(null);

/** Shares the receipt with its targets. @internal */
export function AgentChangeScope({ children, ...value }: ChangeContext & { children: ReactNode }): JSX.Element {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Props for {@link AgentChangeTarget}. */
export interface AgentChangeTargetProps<Value> {
  /** The target's stable name, matched against `change.targets` when supplied. */
  name: string;
  /** The value the setting had before the agent changed it. */
  before: Value;
  /** The app's current value, including any later change made by the person. */
  after: Value;
  /**
   * Renders the real control with the value the target is showing. For a proposal, call
   * `personChanged(next)` from the control's change handler as the app updates `after`.
   */
  children: (value: Value, personChanged: (next: Value) => void) => ReactNode;
  /** Layout only: width, spacing or grid placement. */
  className?: string | undefined;
}

/**
 * Part: marks a setting inside `AgentChange` and renders its old value followed by its current
 * value when it comes into view. A proposal keeps the old value and highlight until the person
 * changes `after` and its handler calls `personChanged` with the new value. Use `AgentChange`
 * around the pane; use the control on its own when there is no agent change to show.
 *
 * @example
 * <AgentChange change={change} onDismiss={() => setChange(null)}>
 *   <AgentChangeTarget name="agent-chat" before={false} after={agentChat}>
 *     {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={setAgentChat} />}
 *   </AgentChangeTarget>
 * </AgentChange>
 *
 * @example
 * <AgentChange
 *   change={{
 *     kind: "proposed",
 *     summary: "Send messages without asking",
 *     by: "Your agent",
 *     reason: "Only you can allow sending messages without asking each time.",
 *   }}
 *   onDismiss={dismiss}
 * >
 *   <AgentChangeTarget name="send" before={false} after={sending}>
 *     {(value, personChanged) => (
 *       <Switch
 *         label="Send messages without asking"
 *         checked={value}
 *         onCheckedChange={(next) => {
 *           setSending(next);
 *           personChanged(next);
 *         }}
 *       />
 *     )}
 *   </AgentChangeTarget>
 * </AgentChange>
 */
export function AgentChangeTarget<Value>({ name, before, after, children, className }: AgentChangeTargetProps<Value>): JSX.Element {
  const context = useContext(Context);
  if (context === null) {
    devThrow(
      "AgentChangeTarget",
      "must be inside <AgentChange>",
      process.env.NODE_ENV !== "production"
        ? "<AgentChange change={change} onDismiss={dismiss}><AgentChangeTarget name=\"setting\" before={before} after={after}>{render}</AgentChangeTarget></AgentChange>"
        : // Stryker disable next-line StringLiteral: devThrow ignores its fix in production.
          "",
    );
  }
  useAppearanceClassNameCheck(
    "AgentChangeTarget",
    className,
    process.env.NODE_ENV !== "production"
      ? "style the setting through its own props; className is for layout"
      : // Stryker disable next-line StringLiteral: appearance checks ignore the hint in production.
        "",
  );
  const { change, token, reduced, registerTarget, completeTarget, accept, invalidate } = context;
  const proposed = change?.kind === "proposed";
  const [snapshot, setSnapshot] = useState<{ token: symbol; value: Value; edited: boolean } | null>(null);
  const active = change !== null && (
    change.targets === undefined ? proposed || !Object.is(before, after) || snapshot?.token === token : change.targets.includes(name)
  );
  const activeToken = active ? token : null;
  const target = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState<symbol | null>(null);
  const [revealed, setRevealed] = useState<symbol | null>(null);
  const [fading, setFading] = useState<symbol | null>(null);
  const [personChange, setPersonChange] = useState<{ token: symbol; value: Value } | null>(null);
  const [accepted, setAccepted] = useState<{ token: symbol; value: Value } | null>(null);
  if (activeToken !== null) {
    if (snapshot?.token !== activeToken) {
      setSnapshot({ token: activeToken, value: after, edited: false });
    } else if (!snapshot.edited && !Object.is(snapshot.value, after)) {
      setSnapshot({ ...snapshot, edited: true });
    }
  }
  const edited = snapshot?.token === activeToken && snapshot.edited;

  useEffect(() => {
    if (activeToken === null) return;
    const element = target.current!;
    let firstFrame = 0;
    let secondFrame = 0;
    let thirdFrame = 0;
    let seen = false;
    let disposed = false;
    let position: { top: number; left: number; width: number; height: number } | null = null;
    let stableFrames = 0;
    // An intersection can start at the edge while smooth scrolling still hides the control.
    const waitForScroll = () => {
      firstFrame = 0;
      const { top, left, width, height } = element.getBoundingClientRect();
      stableFrames = position !== null && position.top === top && position.left === left && position.width === width && position.height === height
        ? stableFrames + 1
        : 0;
      position = { top, left, width, height };
      if (stableFrames < 2) {
        firstFrame = requestAnimationFrame(waitForScroll);
        return;
      }
      seen = true;
      observer.disconnect();
      setArrived(activeToken);
      secondFrame = requestAnimationFrame(() => {
        thirdFrame = requestAnimationFrame(() => {
          const arrival = highlight.current!.getAnimations().filter((animation) =>
            animation instanceof CSSTransition && animation.transitionProperty === "background-color",
          );
          void Promise.allSettled(arrival.map((animation) => animation.finished)).then(() => {
            if (disposed) return;
            if (proposed) {
              completeTarget(element, activeToken);
              return;
            }
            setRevealed(activeToken);
            setFading(activeToken);
            secondFrame = requestAnimationFrame(() => {
              thirdFrame = requestAnimationFrame(() => {
                const animations = highlight.current!.getAnimations();
                void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
                  if (!disposed) completeTarget(element, activeToken);
                });
              });
            });
          });
        });
      });
    };
    const observer = new IntersectionObserver((entries) => {
      if (disposed || seen) return;
      const entry = entries.findLast((candidate) => candidate.target === element);
      if (entry === undefined) return;
      if (!entry.isIntersecting) {
        cancelAnimationFrame(firstFrame);
        firstFrame = 0;
        position = null;
        stableFrames = 0;
        return;
      }
      if (firstFrame === 0) firstFrame = requestAnimationFrame(waitForScroll);
    });
    const unregister = registerTarget(element, activeToken, reduced, () => observer.observe(element));
    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      cancelAnimationFrame(thirdFrame);
      unregister();
    };
  }, [activeToken, completeTarget, proposed, reduced, registerTarget]);

  useEffect(() => {
    if (activeToken === null) return;
    if (!proposed) {
      if (edited) invalidate(activeToken);
      return;
    }
    if (accepted?.token === activeToken) {
      if (!Object.is(accepted.value, after)) invalidate(activeToken);
      return;
    }
    if (!edited) {
      if (!Object.is(before, after)) invalidate(activeToken);
      return;
    }
    if (Object.is(before, after) || personChange?.token !== activeToken || !Object.is(personChange.value, after)) {
      invalidate(activeToken);
      return;
    }
    const frame = requestAnimationFrame(() => {
      setAccepted({ token: activeToken, value: after });
      accept(activeToken);
    });
    return () => cancelAnimationFrame(frame);
  }, [accept, accepted, activeToken, after, before, edited, invalidate, personChange, proposed]);

  const value = activeToken !== null && !edited && (proposed || (!reduced && revealed !== activeToken)) ? before : after;
  const personChanged = (next: Value) => {
    if (proposed && activeToken !== null) setPersonChange({ token: activeToken, value: next });
  };
  return (
    <div ref={target} className={cn("relative min-w-0", className)}>
      {activeToken !== null && (
        <div
          key={activeToken.description}
          ref={highlight}
          aria-hidden="true"
          data-ouro-part="highlight"
          data-highlighted={arrived === activeToken || undefined}
          data-ending-style={fading === activeToken || (proposed && accepted?.token === activeToken) || undefined}
          className="pointer-events-none absolute inset-0 rounded-ouro-sm bg-transparent opacity-100 transition-[background-color,opacity] duration-(--ouro-duration-slow) delay-(--ouro-duration-slow) ease-(--ouro-ease-out) data-highlighted:bg-primary/10 data-ending-style:opacity-0 data-ending-style:delay-(--ouro-duration-press) motion-reduce:duration-(--ouro-duration-fast) motion-reduce:delay-0 motion-reduce:data-ending-style:delay-0 forced-colors:outline-2 forced-colors:outline-dashed forced-colors:outline-[CanvasText] forced-colors:-outline-offset-2"
        />
      )}
      <div className="relative">{children(value, personChanged)}</div>
    </div>
  );
}
