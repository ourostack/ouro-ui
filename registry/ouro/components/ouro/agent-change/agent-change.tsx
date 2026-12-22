"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type JSX, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import {
  actionsClass,
  changeClass,
  foldClass,
  foldInnerClass,
  defaultAgentChangeLabels,
  highlightClass,
  lineClass,
  reasonClass,
  receiptClass,
  targetClass,
  type AgentChangeLabels,
} from "@/registry/ouro/components/ouro/agent-change/agent-change-styles";
import { AFTER_ACTION_MS, announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { reachable, tabbable, useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** How long a changed setting shows its old value, once it is in view, before it moves to the new one. Corner pictures drop timers of a second or more, so a still picture is taken before the replay starts. */
const HOLD_MS = 1000;

/** How long a dismissed receipt takes to fold away: the theme's base duration, with a little slack for the animation to end first. */
const LEAVE_MS = 260;

/** What the agent changed, as the line above the settings says it: `summary · by`, then the `reason`. */
export interface AgentChangeInfo {
  /** What changed, naming the setting: "Text size set to Large". */
  summary: string;
  /** Who changed it: "Your agent". */
  by: string;
  /** Why, when the person would want to know: "so the page is easier to read". Shown and announced after `summary · by`. */
  reason?: string | undefined;
  /**
   * Tells this receipt from the last when a pair in a row could read alike. A receipt is announced once; the same `id`
   * with new text is the same receipt. Without it, the summary, who and why identify the receipt.
   */
  id?: string | undefined;
  /** The names of the `AgentChangeTarget`s this change touched. Without it, the targets whose `before` and `after` differ. */
  targets?: readonly string[] | undefined;

  /** Not a prop. What changed is `summary`: `change={{ summary: "Text size set to Large", by: "Your agent" }}`. */
  text?: { 'Use change={{ summary, by }}': never };
}

/** Props for {@link AgentChange}. */
export interface AgentChangeProps {
  /** The change to show, or `null` for nothing: the line, the highlight and the observers go away, and the settings show their current values. */
  change: AgentChangeInfo | null;
  /**
   * Called with `"dismiss"` when the person presses Dismiss, and with `"changed"` when a setting the receipt names
   * changes again. Clear `change` in both. The setting itself stays as it is.
   */
  onDismiss: (kind: "dismiss" | "changed") => void;
  /** Called when the person presses Undo: put the settings back, then clear `change`. Leave it out and Undo is not drawn. */
  onUndo?: (() => void) | undefined;
  /** A line to show in place of the summary while the settings replay, for apps that want one. Unset, the line keeps the summary throughout. */
  showingLabel?: string | undefined;
  /** Its words, for apps in other languages. */
  labels?: AgentChangeLabels | undefined;
  /** The settings: `AgentChangeTarget`s among whatever else the pane holds. */
  children?: ReactNode;
  /** Layout only: margins, width (`mb-2`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. Dismissing is `onDismiss`: `<AgentChange onDismiss={(kind) => setChange(null)}>`. */
  onClose?: { 'Use <AgentChange onDismiss={(kind) => setChange(null)}>': never };
}

/** Props for {@link AgentChangeTarget}. */
export interface AgentChangeTargetProps<T> {
  /** The setting's name, which `AgentChangeInfo.targets` lists. */
  name: string;
  /** The value before the agent changed it. */
  before: T;
  /** The value now. */
  after: T;
  /** Whether a before and an after value match, for values `Object.is` can't tell apart: an object, say. Arrays are compared entry by entry already. */
  isEqual?: ((a: T, b: T) => boolean) | undefined;
  /** Draws the control with the value to show: `before` first, then `after`. */
  children: (value: T) => ReactNode;
  /** Layout only: margins, width. */
  className?: string | undefined;
}

interface Entry {
  element: HTMLElement;
  changed: boolean;
}

interface Receipt {
  key: string | null;
  names: readonly string[] | undefined;
  register: (id: string, entry: Entry) => () => void;
  setPending: (id: string, pending: boolean) => void;
  dismissChanged: () => void;
}

const ReceiptContext = createContext<Receipt | null>(null);

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
  return Object.is(a, b);
}

/**
 * The line above a pane's settings that says what the agent changed and who changed it, with Dismiss, and Undo when
 * you pass `onUndo`. Wrap each setting the agent can change in an `AgentChangeTarget`: the pane scrolls it into view
 * without moving focus, it shows its old value, then the new one, and a soft highlight on its row fades. Dismiss
 * clears the line and the highlight and leaves the setting changed. A screen reader hears the change once, politely.
 * With `change` null it draws nothing of its own and reads nothing from the page. Its agent side, `agentChangeAx`, lets
 * an agent read the change and undo it when the person asks; Dismiss is the person's alone.
 *
 * Use `Alert` instead when the message is about something other than a setting your app just changed.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/agent-change
 *
 * @example
 * <AgentChange change={change} onDismiss={() => setChange(null)} onUndo={undo}>
 *   <AgentChangeTarget name="Text size" before={before} after={size}>
 *     {(value) => <Select label="Text size" value={value} onValueChange={setSize} options={sizes} />}
 *   </AgentChangeTarget>
 * </AgentChange>
 * @claim "scrolls it into view without moving focus" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > scrolls a changed setting into view without moving focus)
 * @claim "it shows its old value, then the new one" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > shows the before value until the setting is in view, then the after value)
 * @claim "Dismiss clears the line and the highlight and leaves the setting changed" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > Dismiss clears the line and the highlight and keeps the setting changed)
 * @claim "A screen reader hears the change once, politely" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > announces a receipt once, politely, with who and why, even when its text updates)
 * @claim "lets an agent read the change and undo it" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > declares undo an agent's and dismiss the person's, each on the button that does it)
 * @claim "With `change` null it draws nothing of its own and reads nothing from the page" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > with no change draws no line and makes no layout read or observer)
 */
export function AgentChange(props: AgentChangeProps): JSX.Element {
  const { change, onDismiss, onUndo, showingLabel, labels, children, className, ref, onClose } = props;
  useAppearanceClassNameCheck(
    "AgentChange",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; AgentChange sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "AgentChange",
    process.env.NODE_ENV !== "production"
      ? () => [
          onClose !== undefined && ["onClose is not a prop; dismissing is onDismiss", "<AgentChange onDismiss={(kind) => setChange(null)}>"],
          change?.text !== undefined && ["change.text is not a field; what changed is summary", "change={{ summary, by }}"],
          change !== null && change.text === undefined && change.summary.trim() === "" && ["change.summary is empty; name the setting, as in 'Text size set to Large'", "<AgentChange change={{ summary: 'Text size set to Large', by: 'Your agent' }}>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const key = change === null ? null : (change.id ?? `${change.summary}\u0000${change.by}\u0000${change.reason ?? ""}`);
  const spoken = change === null ? null : [change.summary, change.by, change.reason].filter((part) => part !== undefined && part !== "").join(". ");
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (key === null) {
      announced.current = null;
      return;
    }
    if (announced.current === key) return;
    return announce(spoken!, {
      delayMs: AFTER_ACTION_MS,
      onWrite: () => {
        announced.current = key;
      },
    });
  }, [key, spoken]);

  const entries = useRef(new Map<string, Entry>());
  const register = useCallback(
    (id: string, entry: Entry) => {
      entries.current.set(id, entry);
      // Stryker disable next-line ArrowFunction: cleanup only frees unmounted entries from the ref Map; detached elements fail reachable().
      return () => void entries.current.delete(id);
    },
    // Stryker disable next-line ArrayDeclaration: constant dep list is equivalent to [] in useCallback.
    [],
  );
  const [pending, setPendingSet] = useState<ReadonlySet<string>>(new Set());
  const setPending = useCallback(
    (id: string, on: boolean) =>
      setPendingSet((current) => {
        const next = new Set(current);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    // Stryker disable next-line ArrayDeclaration: constant dep list is equivalent to [] in useCallback.
    [],
  );
  const dismissChanged = useCallback(() => onDismiss("changed"), [onDismiss]);
  const receipt = useMemo<Receipt>(
    () => ({ key, names: change?.targets, register, setPending, dismissChanged }),
    [key, change?.targets, register, setPending, dismissChanged],
  );

  // The receipt leaves when a press removes it: focus goes to the first changed setting's control, not to whatever
  // the page holds before it, and the page stays where it is. The ring follows how the button was pressed.
  const handBack = (pressed: HTMLElement) => {
    const keyboard = pressed.matches(":focus-visible");
    const rows = [...entries.current.values()]
      .filter((entry) => entry.changed)
      .map((entry) => entry.element)
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    for (const row of rows) {
      const control = [...row.querySelectorAll<HTMLElement>(tabbable)].find(reachable);
      if (control !== undefined) {
        control.focus({ preventScroll: true, focusVisible: keyboard } as FocusOptions);
        return;
      }
    }
  };
  const handoff = useFocusHandoff<HTMLDivElement>();
  const dismiss = labels?.dismiss ?? defaultAgentChangeLabels.dismiss;
  const undo = labels?.undo ?? defaultAgentChangeLabels.undo;
  const reducedMotion = useReducedMotion();
  // A receipt that goes folds its height away instead of snapping out, so the settings below it ease up, not jump.
  const [leaving, setLeaving] = useState<AgentChangeInfo | null>(null);
  const [previous, setPrevious] = useState<AgentChangeInfo | null>(change);
  if (change !== previous) {
    setPrevious(change);
    if (change !== null) setLeaving(null);
    else if (!reducedMotion) setLeaving(previous);
  }
  useEffect(() => {
    if (leaving === null) return;
    const timer = setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  const shown = change ?? leaving;
  const replaying = pending.size > 0 && showingLabel !== undefined;
  return (
    <div ref={ref} data-ouro="agent-change" data-slot="agent-change" className={cn(changeClass, className)}>
      {shown === null ? null : (
        <div data-slot="agent-change-fold" data-leaving={change === null ? "" : undefined} inert={change === null} className={change === null ? foldClass.leaving : foldClass.open}>
        <div data-slot="agent-change-fold-inner" data-leaving={change === null ? "" : undefined} className={cn(foldInnerClass, change === null && "overflow-hidden")}>
        <div ref={handoff} data-slot="agent-change-receipt" className={receiptClass}>
          <p data-slot="agent-change-text" className={lineClass}>
            {replaying ? (
              showingLabel
            ) : (
              <>
                {shown.summary} <span aria-hidden="true">·</span> {shown.by}
              </>
            )}
            {shown.reason === undefined || shown.reason === "" ? null : (
              <>
                {" "}
                <span data-slot="agent-change-reason" className={reasonClass}>
                  {shown.reason}
                </span>
              </>
            )}
          </p>
          <div data-slot="agent-change-actions" className={actionsClass}>
            {onUndo === undefined ? null : (
              <Button
                data-ouro-control="agent-change"
                data-ouro-part="undo"
                data-ax-action="undo"
                variant="plain"
                size="sm"
                onClick={(event) => {
                  handBack(event.currentTarget);
                  onUndo();
                }}
              >
                {undo}
              </Button>
            )}
            <Button
              data-ouro-control="agent-change"
              data-ouro-part="dismiss"
              data-ax-action="dismiss"
              variant="plain"
              tone="secondary"
              size="sm"
              onClick={(event) => {
                handBack(event.currentTarget);
                onDismiss("dismiss");
              }}
            >
              {dismiss}
            </Button>
          </div>
        </div>
        </div>
        </div>
      )}
      <ReceiptContext.Provider value={receipt}>{children}</ReceiptContext.Provider>
    </div>
  );
}

/** Whether a target has scrolled far enough into view to show its change: mostly visible, or filling the scrollport it is taller than. */
function inView(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting) return false;
  if (entry.intersectionRatio >= 0.5) return true;
  return entry.rootBounds !== null && entry.intersectionRect.height >= entry.rootBounds.height - 1;
}

/**
 * One setting an agent can change, inside an `AgentChange`. Its children draw the control with the value it is given:
 * `before` until the row is in view and has been read, then `after`, with a soft highlight over the row that fades.
 * Reduced motion shows `after` at once. A person who focuses or presses the row first gets `after` for their action.
 * Outside a receipt, or with `change` null, it passes `after` through and observes nothing.
 *
 * Use a plain control instead when the setting is never changed by an agent.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/agent-change
 *
 * @example
 * <AgentChangeTarget name="Reduce motion" before={false} after={reduceMotion}>
 *   {(value) => <Switch label="Reduce motion" checked={value} onCheckedChange={setReduceMotion} />}
 * </AgentChangeTarget>
 * @claim "Reduced motion shows `after` at once" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > shows the after value at once under reduced motion, and still fades the highlight)
 * @claim "A person who focuses or presses the row first gets `after`" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > does not report a selected radio as changed when it is pressed during the replay)
 */
export function AgentChangeTarget<T>(props: AgentChangeTargetProps<T>): JSX.Element {
  const { name, before, after, isEqual = sameValue, children, className } = props;
  const receipt = useContext(ReceiptContext);
  const key = receipt?.key ?? null;
  const names = receipt?.names;
  const register = receipt?.register;
  const setPending = receipt?.setPending;
  const dismissChanged = receipt?.dismissChanged;
  const id = useId();
  const reduced = useReducedMotion();
  const element = useRef<HTMLDivElement>(null);
  const changed = key !== null && (names === undefined ? !isEqual(before, after) : names.includes(name));
  const [shown, setShown] = useState<string | null>(null);
  // Once reduced motion has shown the result, restoring motion must not replay the same receipt.
  if (shown !== key && (key === null || (changed && reduced))) setShown(key);
  const replayed = !changed || reduced || shown === key;
  const highlighted = changed && replayed;

  useEffect(() => register?.(id, { element: element.current!, changed }), [register, id, changed]);

  // Keep data-faded through a motion preference change, or the style read paints the wash a second time.
  useEffect(() => {
    const row = element.current!;
    if (!highlighted) {
      row.removeAttribute("data-faded");
      row.style.transition = "";
      return;
    }
    void getComputedStyle(row).backgroundColor;
    const duration = reduced ? "var(--ouro-duration-fast)" : "var(--ouro-duration-reading)";
    row.style.transition = `background-color ${duration} var(--ouro-ease-out)`;
    row.setAttribute("data-faded", "");
  }, [highlighted, reduced]);

  useEffect(() => {
    if (changed && !replayed) {
      setPending!(id, true);
      return () => setPending!(id, false);
    }
  }, [changed, replayed, id, setPending]);

  // After paint, so mounting reads no layout.
  useEffect(() => {
    if (!changed) return;
    const row = element.current!;
    const frame = requestAnimationFrame(() => {
      // An inert preview can mount just outside the viewport while the reader scrolls past it.
      if (!row.closest("[inert]")) row.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced ? "instant" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [changed, key, reduced]);

  useEffect(() => {
    if (replayed) return;
    const row = element.current!;
    let frame: number | undefined;
    let hold: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      // Wait one painted frame after entering view so the reader actually sees `before` for HOLD_MS even after a cold paint stall.
      frame = requestAnimationFrame(() => {
        hold = setTimeout(() => setShown(key), HOLD_MS);
      });
    };
    if (typeof IntersectionObserver === "undefined") {
      hold = setTimeout(() => setShown(key), HOLD_MS);
      return () => clearTimeout(hold);
    }
    const observer = new IntersectionObserver(
      (observed) => {
        if (!inView(observed.at(-1)!)) return;
        observer.disconnect();
        start();
      },
      { threshold: [0, 0.5, 1] },
    );
    observer.observe(row);
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(hold);
    };
  }, [key, replayed]);

  // The setting changing again after the receipt began makes the receipt stale.
  // Stryker disable next-line ObjectLiteral: overwritten in the mount effect before any later render reads previous.changed.
  const last = useRef<{ key: string | null; after: T; changed: boolean }>({ key, after, changed });
  useEffect(() => {
    const previous = last.current;
    last.current = { key, after, changed };
    if (previous.changed && previous.key === key && !isEqual(previous.after, after)) dismissChanged!();
  });

  const finish = () => {
    if (changed && !replayed) setShown(key);
  };
  return (
    <div
      ref={element}
      data-ouro="agent-change-target"
      data-slot="agent-change-target"
      data-name={name}
      data-ouro-allow="near-miss"
      data-ouro-allow-why="The row's fading wash is a highlight behind a setting, not a surface standing apart from its neighbours."
      data-ouro-replay-pending={replayed ? undefined : ""}
      data-highlighted={highlighted ? "" : undefined}
      className={cn(targetClass, highlighted && highlightClass, className)}
      onPointerDownCapture={finish}
      onKeyDownCapture={finish}
      onFocusCapture={finish}
      // Assistive tech can press with a click alone, so the control needs `after` before the click reaches it.
      onClickCapture={() => flushSync(finish)}
    >
      {children(replayed ? after : before)}
    </div>
  );
}
