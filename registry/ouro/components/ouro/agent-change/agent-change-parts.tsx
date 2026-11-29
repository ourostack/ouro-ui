"use client";

import { createContext, useContext, useEffect, useRef, useState, type JSX, type MouseEvent, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { fillsVisibleArea, sameSettingValue } from "@/registry/ouro/components/ouro/agent-change/agent-change-styles";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { devThrow } from "@/registry/ouro/lib/ouro/dev";

/** What the agent changed. */
export interface AgentChangeReceipt {
  /** What changed, such as "Turned on agent chat". */
  summary: string;
  /** Who made the change, such as "Your agent". */
  by: string;
  /**
   * A distinct id for each change, including consecutive changes with the same summary.
   * @claim "A distinct id for each change" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > replays consecutive identical summaries when their ids differ)
   */
  id?: string | undefined;
  /**
   * Names of the targets to show. Without this, unequal values identify the changed targets.
   * @claim "Without this, unequal values identify the changed targets." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > selects unequal values when a changed receipt omits target names)
   */
  targets?: readonly string[] | undefined;
}

interface ChangeContext {
  change: AgentChangeReceipt | null;
  token: symbol;
  reduced: boolean;
  receiptRef: RefObject<HTMLDivElement | null>;
  registerTarget: (target: HTMLElement, token: symbol, reduced: boolean, start: (hidden: boolean) => void) => () => void;
  completeTarget: (target: HTMLElement, token: symbol) => void;
  invalidate: (token: symbol) => void;
}

const Context = createContext<ChangeContext | null>(null);
const visibilityThresholds = Array.from({ length: 101 }, (_, index) => index / 100);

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
   * Compare structured values when identity is not enough. Arrays compare their entries by default.
   * @claim "Arrays compare their entries by default." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > keeps a receipt for equivalent array values and dismisses it for a real edit)
   */
  isEqual?: ((left: Value, right: Value) => boolean) | undefined;
  /**
   * Renders the real control with the value the target is showing.
   * Bind the control to `after` instead if a form must always expose the current value:
   * the row still highlights, but the control does not replay.
   * @claim "Bind the control to `after` instead if a form must always expose the current value" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > lets a form bind to the current value instead of replaying it)
   */
  children: (value: Value) => ReactNode;
  /** Layout only: width, spacing or grid placement. */
  className?: string | undefined;
}

/**
 * Part: marks a setting inside `AgentChange` and renders its old value followed by its current
 * value when it comes into view. Use `AgentChange` around the pane; use the control on its own
 * when there is no agent change to show.
 *
 * With reduced motion, the current value is shown immediately and the row highlight only fades.
 * If the person focuses or presses a target before its replay, it uses the current value for
 * their action. During replay the rendered value is real, including in form data.
 *
 * @example
 * <AgentChange change={change} onDismiss={() => setChange(null)}>
 *   <AgentChangeTarget name="agent-chat" before={false} after={agentChat}>
 *     {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={setAgentChat} />}
 *   </AgentChangeTarget>
 * </AgentChange>
 * @claim "With reduced motion, the current value is shown immediately and the row highlight only fades." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > shows after at once with reduced motion and fades the highlight without moving)
 * @claim "If the person focuses or presses a target before its replay, it uses the current value for their action." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > uses the current setting when a person presses it before the replay)
 * @claim "During replay the rendered value is real, including in form data." registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > lets a form bind to the current value instead of replaying it)
 */
export function AgentChangeTarget<Value>({ name, before, after, isEqual = sameSettingValue, children, className }: AgentChangeTargetProps<Value>): JSX.Element {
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
  const { change, token, reduced, receiptRef, registerTarget, completeTarget, invalidate } = context;
  const [snapshot, setSnapshot] = useState<{ token: symbol; value: Value; edited: boolean } | null>(null);
  const [selection, setSelection] = useState<{ token: symbol; selected: boolean } | null>(null);
  const differs = !isEqual(before, after);
  if (change !== null && change.targets === undefined && selection?.token !== token) {
    setSelection({ token, selected: differs });
  }
  const active = change !== null && (
    change.targets === undefined ? selection?.token === token ? selection.selected : differs : change.targets.includes(name)
  );
  const activeToken = active ? token : null;
  const target = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState<symbol | null>(null);
  const [revealed, setRevealed] = useState<symbol | null>(null);
  const [fading, setFading] = useState<symbol | null>(null);
  const [engaged, setEngaged] = useState<symbol | null>(null);
  if (activeToken !== null) {
    if (snapshot?.token !== activeToken) {
      setSnapshot({ token: activeToken, value: after, edited: false });
    } else if (!snapshot.edited && !isEqual(snapshot.value, after)) {
      setSnapshot({ ...snapshot, edited: true });
    }
  }
  const editedToken = snapshot?.edited ? activeToken : null;
  const edited = editedToken !== null;

  useEffect(() => {
    if (activeToken === null) return;
    const element = target.current!;
    let firstFrame = 0;
    let secondFrame = 0;
    let thirdFrame = 0;
    let seen = false;
    let disposed = false;
    // A visibility frame starts only after an intersection assigns this entry.
    let latest: IntersectionObserverEntry;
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
      if (!fillsVisibleArea(element, latest, receiptRef.current)) {
        position = null;
        stableFrames = 0;
        return;
      }
      seen = true;
      observer.disconnect();
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      setArrived(activeToken);
      secondFrame = requestAnimationFrame(() => {
        thirdFrame = requestAnimationFrame(() => {
          const arrival = highlight.current!.getAnimations().filter((animation) =>
            animation instanceof CSSTransition && animation.transitionProperty === "background-color",
          );
          void Promise.allSettled(arrival.map((animation) => animation.finished)).then(() => {
            if (disposed) return;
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
      latest = entry;
      if (!entry.isIntersecting) {
        cancelAnimationFrame(firstFrame);
        firstFrame = 0;
        position = null;
        stableFrames = 0;
        return;
      }
      if (firstFrame === 0) firstFrame = requestAnimationFrame(waitForScroll);
    }, { threshold: visibilityThresholds });
    const onScroll = () => {
      if (latest?.isIntersecting && firstFrame === 0) {
        firstFrame = requestAnimationFrame(waitForScroll);
      }
    };
    const unregister = registerTarget(element, activeToken, reduced, (hidden) => {
      if (hidden) setRevealed(activeToken);
      else {
        document.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onScroll);
        observer.observe(element);
      }
    });
    return () => {
      disposed = true;
      observer.disconnect();
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      cancelAnimationFrame(thirdFrame);
      unregister();
    };
  }, [activeToken, completeTarget, receiptRef, reduced, registerTarget]);

  useEffect(() => {
    if (editedToken !== null) invalidate(editedToken);
  }, [editedToken, invalidate]);

  useEffect(() => {
    if (activeToken !== null && target.current!.contains(document.activeElement)) setEngaged(activeToken);
  }, [activeToken]);

  const engage = () => {
    setEngaged(activeToken);
  };
  const engageBeforeAction = () => {
    if (activeToken !== null && engaged !== activeToken) flushSync(() => setEngaged(activeToken));
  };
  const engageOnClick = (event: MouseEvent<HTMLDivElement>) => {
    const control = event.target;
    if (activeToken !== null && engaged !== activeToken && control instanceof HTMLInputElement
      && (control.type === "checkbox" || control.type === "radio")) {
      // Apply the native click to the current value so React observes its real change event.
      const checkbox = control.type === "checkbox";
      if (checkbox) control.checked = !control.checked;
      flushSync(() => setEngaged(activeToken));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")!.set!.call(control, checkbox ? !control.checked : true);
      return;
    }
    engageBeforeAction();
  };
  const value = activeToken !== null && !edited && !reduced && revealed !== activeToken && engaged !== activeToken ? before : after;
  return (
    <div ref={target} className={cn("relative min-w-0", className)} onFocusCapture={engage} onPointerDownCapture={engageBeforeAction} onClickCapture={engageOnClick} onKeyDownCapture={engageBeforeAction}>
      {activeToken !== null && (
        <div
          key={activeToken.description}
          ref={highlight}
          aria-hidden="true"
          data-ouro-part="highlight"
          data-highlighted={arrived === activeToken || undefined}
          data-ending-style={fading === activeToken || undefined}
          className="pointer-events-none absolute inset-0 rounded-ouro-sm bg-transparent opacity-100 outline-2 outline-solid -outline-offset-2 outline-transparent transition-[background-color,opacity] duration-(--ouro-duration-fast) delay-(--ouro-duration-fast) ease-(--ouro-ease-out) data-highlighted:bg-primary/10 dark:data-highlighted:bg-primary/15 data-ending-style:opacity-0 data-ending-style:duration-(--ouro-duration-slow) data-ending-style:delay-(--ouro-duration-press) motion-reduce:duration-(--ouro-duration-fast) motion-reduce:delay-0 motion-reduce:data-ending-style:duration-(--ouro-duration-fast) motion-reduce:data-ending-style:delay-0 forced-colors:outline-dashed forced-colors:outline-[CanvasText]"
        />
      )}
      <div className="relative">{children(value)}</div>
    </div>
  );
}
