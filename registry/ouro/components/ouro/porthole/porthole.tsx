"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type HTMLAttributes,
  type JSX,
  type KeyboardEvent,
  type Ref,
} from "react";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { portholeView, type PortholeItem, type PortholeLabels, type PortholeSnapshot, type PortholeSource, type PortholeView } from "@/registry/ouro/lib/ouro/porthole-view";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { visibleAnimation } from "@/registry/ouro/lib/ouro/visible-animation";
import { PORTHOLE_ANNOUNCE_GAP_MS, portholeFloatingClass, portholeLightClasses, type PortholeSide } from "@/registry/ouro/components/ouro/porthole/porthole-styles";

/**
 * A snapshot that does not change, with the time of its last beat: for a page rendered on the server, a story or a
 * test. It is plain data, so a Server Component can pass it. The server renders it as of its last beat, so a page read
 * later from a cache hydrates without a mismatch; once hydrated, the spot judges it against the clock, so it says
 * "Status unknown" once the beat is older than `heartbeatTimeoutMs`.
 *
 * @claim "The server renders it as of its last beat" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > renders on the server as of its last beat, hydrates later without a mismatch, then judges against the clock)
 */
export interface PortholeFixed {
  snapshot: PortholeSnapshot;
  lastBeatAt: number;
}

/** Porthole's words: those of `portholeView`, and the dismiss button's name. */
export interface PortholeWords extends PortholeLabels {
  /** The name of the button that dismisses an item. @default "Dismiss" */
  dismiss?: string | undefined;
}

/** The props Porthole adds to the `<div>` attributes it passes through. */
export interface PortholeOwnProps {
  /**
   * Where the status comes from: the app's mirror of its service (`getSnapshot`, `subscribe` and `lastBeatAt`), or a
   * fixed `{ snapshot, lastBeatAt }`.
   */
  source: PortholeSource | PortholeFixed;
  /** The status spot's name for screen readers, such as `"Status"`. */
  label: string;
  /** How recently, in ms, the areas must have been verified for "Up to date", unless an area sets its own `freshWithinMs`. @default 60_000 */
  freshWithinMs?: number | undefined;
  /** "Status unknown" once the last beat is older than this many ms. @default 5_000 */
  heartbeatTimeoutMs?: number | undefined;
  /** An area in trouble for this many ms stops counting as fresh. @default 5_000 */
  troubleAfterMs?: number | undefined;
  /** Starts open, showing the detail lines, as on a page about the app's status. @default false */
  defaultOpen?: boolean | undefined;
  /**
   * At rest and fresh, shows the light alone and the words on hover or focus, in the same room, so nothing moves.
   * Pass `false` to keep the words showing. The spot's name holds them while they are unseen. @default true
   */
  quiet?: boolean | undefined;
  /** Where the detail lines open: under the spot, or over it for a spot at the foot of a column. @default "bottom" */
  side?: PortholeSide | (string & { 'Use "top" or "bottom"': never }) | undefined;
  /**
   * Draws the pill as glass that floats over scrolling content, the way a calling app's composer floats over its
   * messages: translucent, blurred and softly shadowed, with the theme's rounded corners, so a row passing under the
   * pill is still visible through it. It turns solid, with a defined edge and no blur, under reduced transparency
   * and under forced colours.
   * @claim "is still visible through it" registry/ouro/components/ouro/porthole/porthole.floating.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.floating.test.tsx::Porthole floating > is translucent glass from the theme, with a blur and a soft shadow, over passing content)
   * @claim "It turns solid, with a defined edge and no blur, under reduced transparency" registry/ouro/components/ouro/porthole/porthole.floating.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.floating.test.tsx::Porthole floating > turns solid with no blur under reduced transparency)
   * @claim "and under forced colours" registry/ouro/components/ouro/porthole/porthole.floating.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.floating.test.tsx::Porthole floating > keeps a solid edge under forced colours, at the same size)
   */
  floating?: boolean | undefined;
  /** Words for other languages. */
  labels?: PortholeWords | undefined;
  /**
   * Called when the person presses the shown item's action, with the item and the action's id. Pass it to the service,
   * which changes or removes the item: Porthole never changes an item itself.
   */
  onAction?: ((item: PortholeItem, actionId: string) => void) | undefined;
  /** Called when the person dismisses a `dismissable` item. Pass it to the service, which removes the item. */
  onDismiss?: ((item: PortholeItem) => void) | undefined;
  /** Layout only: margins, placement (`ms-auto`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. Porthole reads items from `source`: `getSnapshot().items`. */
  items?: { 'Pass items in source.getSnapshot()': never };
  /** Not a prop. Porthole decides the status from `source`. */
  status?: { 'Porthole decides the status from source': never };
}

/** Props for {@link Porthole}: its own props and the `<div>` attributes it passes through. */
export type PortholeProps = Omit<HTMLAttributes<HTMLDivElement>, keyof PortholeOwnProps> & PortholeOwnProps;

// Stryker disable next-line ArrowFunction: React takes a missing unsubscribe as nothing to undo, which this is
const still = () => () => {};
const onClient = () => true;
// Stryker disable next-line ArrowFunction: undefined is as false as false to the one reader, a conditional
const onServer = () => false;
const live = (source: PortholeSource | PortholeFixed): source is PortholeSource => typeof (source as PortholeSource).subscribe === "function";
// What the person sees: a deadline renders only when this changes.
const seen = (view: PortholeView) => JSON.stringify([view.state, view.text, view.detail]);

function Light({ view }: { view: PortholeView }): JSX.Element {
  if (view.state === "working") {
    const progress = view.item!.progress;
    if (Number.isFinite(progress)) {
      const filled = Math.min(1, Math.max(0, progress!));
      return (
        <svg data-slot="porthole-progress" aria-hidden="true" viewBox="0 0 16 16" data-porthole-part="progress" className="size-ouro-4 shrink-0 -rotate-90 text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] forced-colors:text-[CanvasText]">
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" pathLength="100" strokeDasharray={`${filled * 100} 100`} />
        </svg>
      );
    }
    return (
      <svg data-slot="porthole-progress" ref={visibleAnimation} data-ouro-spinner="" aria-hidden="true" viewBox="0 0 16 16" data-porthole-part="progress" className="size-ouro-4 shrink-0 text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] motion-safe:animate-[ouro-spin_1s_linear_infinite] motion-reduce:animate-[ouro-pulse_1.6s_ease-in-out_infinite] forced-colors:text-[CanvasText]">
        <path d="M14 8a6 6 0 1 1-4.15-5.7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return <span data-slot="porthole-light" aria-hidden="true" data-porthole-part="light" className={cn("size-ouro-2 shrink-0 rounded-full", portholeLightClasses[view.state])} />;
}

/**
 * The status spot: a small round window with one line about how current the app's data is, which opens into the
 * facts behind it. It shows one item at a time, an action over an error over working over rest; at rest it
 * says "Up to date" only while every area was verified within its `freshWithinMs`, otherwise the real age, and
 * "Status unknown" when an area was never verified or the service's heartbeat stops. It owns its clock: it looks again
 * only at the one moment the view could change (`nextChangeAt`), so a stuck service can never hold "Up to date", a beat
 * never renders it, and it waits while the page is hidden. A press opens it into the detail lines, and a second
 * press, Escape or a press anywhere else closes them; a mouse resting on it opens nothing. It never takes focus on its
 * own, and speaks only when it changes into an action or an error, at most once every ten seconds.
 * Its state is on `data-porthole-state` for a fault-injection check.
 *
 * Use `SyncStatus` instead for where one document's own changes are, and `toast()` to confirm a single action.
 *
 * @group Feedback
 * @see https://ui.ouro.bot/docs/porthole
 *
 * @example
 * <Porthole source={statusSource} label="Status" onAction={(item, id) => service.act(item.id, id)} onDismiss={(item) => service.dismiss(item.id)} />
 * @claim "It shows one item at a" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > shows the most urgent item, and the rest line when there is none)
 * @claim "so a stuck service can never" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole timing > says Status unknown once at the heartbeat's timeout when the beats stop, and recovers on the next beat)
 * @claim "a beat never renders it" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole timing > renders nothing for 60 beats over 60 s at rest, then once when fresh runs out)
 * @claim "it waits while the page" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole timing > waits while the page is hidden, and looks again as it shows)
 * @claim "A press opens it into the" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > opens on a press into the detail lines, closes on a second press, and keeps focus on the spot) verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > closes on Escape without losing focus, lets every Escape reach the app, and opens again on Enter) verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > puts open lines away at a press anywhere else, and keeps them at a press inside) verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > opens nothing for a mouse resting on it, and opens and closes on each press after)
 * @claim "never takes focus on its own" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > never takes focus when it changes, and gives it back to the spot when a pressed button leaves)
 * @claim "speaks only when it changes into" registry/ouro/components/ouro/porthole/porthole.test.tsx verify:testExists(registry/ouro/components/ouro/porthole/porthole.test.tsx::Porthole > speaks when it changes into an action or an error, at most once every ten seconds)
 */
export function Porthole(props: PortholeProps): JSX.Element {
  const {
    source,
    label,
    freshWithinMs,
    heartbeatTimeoutMs,
    troubleAfterMs,
    labels,
    defaultOpen,
    side: sideProp,
    quiet,
    floating,
    onAction,
    onDismiss,
    className,
    onKeyDown,
    // Guard props (hint types), dropped here so they never reach the DOM.
    items,
    status,
    ...rest
  } = props;
  useAppearanceClassNameCheck(
    "Porthole",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; Porthole takes its colors from the theme`
      : // Stryker disable next-line StringLiteral: production only, which no test runs
        /* istanbul ignore next @preserve -- production only */ "",
  );

  const subscribe = useCallback((listener: () => void) => (live(source) ? source.subscribe(listener) : still()), [source]);
  const getSnapshot = useCallback(() => (live(source) ? source.getSnapshot() : source.snapshot), [source]);
  const lastBeatAt = useCallback(() => (live(source) ? source.lastBeatAt() : source.lastBeatAt), [source]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const options = { freshWithinMs, heartbeatTimeoutMs, troubleAfterMs, labels };
  const top = sideProp === "top";
  // The server, and the hydration that must match it, judge as of the last beat, the one time both know; the render
  // right after hydration judges against the clock.
  const hydrated = useSyncExternalStore(still, onClient, onServer);
  const beat = lastBeatAt();
  // eslint-disable-next-line react-hooks/purity -- each render judges against the real clock; the one timeout renders again when that judgement would change
  const view = portholeView(snapshot, beat, hydrated ? Date.now() : beat, options);
  const shown = seen(view);

  useDevWarnings(
    "Porthole",
    process.env.NODE_ENV !== "production"
      ? () => [
          items !== undefined && ["items is not a prop; Porthole reads them from source", "<Porthole source={{ snapshot: { version: 1, items, areas }, lastBeatAt }} />"],
          status !== undefined && ["status is not a prop; Porthole decides it from source", "<Porthole source={statusSource} />"],
          sideProp !== undefined && sideProp !== "top" && sideProp !== "bottom" && [`side="${String(sideProp)}" is not an option; use "top" or "bottom"`, '<Porthole side="top" />'],
          view.item?.action !== undefined &&
            onAction === undefined && [`the item "${view.item.id}" offers an action, but onAction is not set, so its button is hidden`, "<Porthole onAction={(item, actionId) => service.act(item.id, actionId)} />"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  // One timeout, for the one moment the view could change. When it comes, the view is judged again with the latest
  // beat: the same view only moves the timeout; a new one renders. A hidden page waits until it shows again.
  const [, look] = useState(0);
  const nextLook = view.nextChangeAt;
  // The latest options, so a new labels object from each render of the app does not reset the timeout: a change that
  // matters changes the view, and so what is shown or when it next changes.
  const judging = useRef(options);
  useLayoutEffect(() => {
    judging.current = options;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = (at: number | null) => {
      clearTimeout(timer);
      timer = at === null || document.hidden ? undefined : setTimeout(check, at - Date.now());
    };
    const check = () => {
      const next = portholeView(getSnapshot(), lastBeatAt(), Date.now(), judging.current);
      // Stryker disable next-line ArrowFunction,ArithmeticOperator: any state but the last renders, and React renders the component even for the last one here, judging the view again
      if (seen(next) !== shown) look((n) => n + 1);
      else wait(next.nextChangeAt);
    };
    const visibility = () => (document.hidden ? wait(null) : check());
    wait(nextLook);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [shown, nextLook, getSnapshot, lastBeatAt]);

  // The line fades from the old words to the new; the old stay only to fade out.
  const [line, setLine] = useState({ text: view.text, previous: null as string | null, turn: 0 });
  if (line.text !== view.text) setLine({ text: view.text, previous: line.text, turn: line.turn + 1 });

  // Spoken when it changes into an action or an error, never on the first render, and at most once per gap.
  const urgent = view.state === "action" || view.state === "error" ? `${view.state}\n${view.item!.id}\n${view.text}` : "";
  const spoken = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const last = spoken.current;
    if (last === null) {
      spoken.current = { key: urgent, at: -Infinity };
      return;
    }
    if (urgent === "" || urgent === last.key) return;
    const say = () => {
      spoken.current = { key: urgent, at: Date.now() };
      announce(urgent.split("\n")[2]!);
    };
    const gap = last.at + PORTHOLE_ANNOUNCE_GAP_MS - Date.now();
    if (gap <= 0) return say();
    const timer = setTimeout(say, gap);
    return () => clearTimeout(timer);
  }, [urgent]);

  // Only a press opens it: a pointer cursor promises a press does something, so each press opens or closes the lines.
  const [open, setOpen] = useState(defaultOpen === true);
  // Lines open at mount are drawn at once; the fade is for lines that open after, so it returns once they close.
  const [drawnAtMount, setDrawnAtMount] = useState(defaultOpen === true);
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression,LogicalOperator,BooleanLiteral: a starting style only applies to an element's first frame, so clearing the flag early changes nothing a person or a test can see.
    if (!open && drawnAtMount) setDrawnAtMount(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [open, drawnAtMount]);
  const panelId = useId();
  const close = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.key !== "Escape" || event.defaultPrevented || !open) return;
    event.preventDefault();
    setOpen(false);
  };

  const item = view.item;
  const action = item?.action !== undefined && onAction !== undefined ? item.action : null;
  const dismissable = item?.dismissable === true && onDismiss !== undefined;

  // The pill's width follows its content, so a change while it is drawn can be eased; the measure writes the style,
  // never state. Where the room is narrower than the content, the line is cut short with an ellipsis (the root carries
  // data-porthole-truncated, and the open lines lead with the whole line), and the room from the spot's start edge to
  // its container's end bounds the open lines (--ouro-porthole-room). While the pill isn't drawn (a hidden column) there
  // is nothing to measure, and the first width it gets once drawn again, as on mounting, is set at once: it never
  // eases from a width it had while nobody could see it.
  const pill = useRef<HTMLDivElement>(null);
  // Stryker disable next-line BooleanLiteral: a mounting pill's width goes from auto, which a transition can't ease, so its first width is at once either way
  const drawn = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const sizer = useRef<HTMLSpanElement>(null);
  const fit = useCallback(
    () => {
    const box = pill.current!;
    const root = box.parentElement!;
    if (box.getClientRects().length === 0) {
      drawn.current = false;
      return;
    }
    // The cut is how much wider the whole line (its unseen, unwrapped copy) is than the room the line has. Widths are
    // read unrounded and the pill's rounded up, so a line 196.4px wide gets its room, not 196px and an ellipsis.
    const width = (element: Element) => element.getBoundingClientRect().width;
    const cut = Math.max(0, width(sizer.current!) - width(words.current!.lastElementChild!));
    const next = `${Math.ceil(width(content.current!) + cut) + box.offsetWidth - box.clientWidth}px`;
    if (drawn.current) box.style.width = next;
    else {
      // Its first width as it is drawn: at once, with the style read back before the transition returns, so the
      // change is already the style's own and nothing eases it.
      box.style.transition = "none";
      box.style.width = next;
      void box.offsetWidth;
      box.style.transition = "";
      drawn.current = true;
    }
    root.toggleAttribute("data-porthole-truncated", cut > 0);
    const host = root.parentElement!.getBoundingClientRect();
    const at = root.getBoundingClientRect();
    const room = getComputedStyle(root).direction === "rtl" ? at.right - host.left : host.right - at.left;
    root.style.setProperty("--ouro-porthole-room", `${room}px`);
    },
    // Stryker disable next-line ArrayDeclaration: any list that never changes keeps the one measure
    [],
  );
  // The first commit measures nothing: a measure reads layout, which inside a commit lays the page out at once. The
  // resize observer below reports each element it starts to watch once the page is laid out, before the first paint,
  // and its measure writes styles only, so the first frame is drawn from that and nothing renders again.
  const measured = useRef(false);
  useLayoutEffect(() => {
    if (!measured.current) {
      measured.current = true;
      // A microtask runs before the first paint on every engine, where the resize observer's first report can come a frame later (WebKit), which would paint the content's own width first.
      queueMicrotask(() => {
        if (pill.current) fit();
      });
      return;
    }
    fit();
  }, [fit, line.text, action?.label, dismissable, open]);
  useLayoutEffect(
    () => {
      const observer = new ResizeObserver(fit);
      observer.observe(content.current!);
      observer.observe(sizer.current!);
      observer.observe(pill.current!.parentElement!.parentElement!);
      return () => observer.disconnect();
    },
    // Stryker disable next-line ArrayDeclaration: fit never changes, so any list that never changes observes once
    [fit],
  );
  // A press anywhere else puts open lines away, as a popover's would.
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: without it the listener only sets open to the false it is
    if (!open) return;
    const away = (event: Event) => {
      if (!pill.current!.parentElement!.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);

  // A pressed button that leaves with its item (the service acted on it) hands focus back to the spot rather than
  // the page. React detaches the ref before it removes the button, while focus is still on it.
  const spot = useRef<HTMLButtonElement>(null);
  const hadFocus = useRef(false);
  const leaving = useCallback(
    (node: HTMLButtonElement | null) => () => {
      hadFocus.current = node === document.activeElement;
    },
    // Stryker disable next-line ArrayDeclaration: any list that never changes keeps the ref callback the same
    [],
  );
  useLayoutEffect(() => {
    if (!hadFocus.current) return;
    hadFocus.current = false;
    spot.current!.focus();
  });

  const toneClass = view.state === "error" ? "text-[color-mix(in_oklab,var(--destructive)_80%,var(--foreground))]" : view.state.startsWith("rest") || view.state === "unknown" ? "text-[color-mix(in_oklab,var(--muted-foreground)_88%,var(--foreground))]" : "text-foreground";
  const hushed = quiet !== false && view.state === "rest-fresh" && !open;
  const fadeClass = "whitespace-nowrap transition-opacity duration-(--ouro-duration-base) ease-(--ouro-ease-out) motion-reduce:duration-(--ouro-duration-fast)";

  return (
    <div
      data-slot="porthole"
      {...rest}
      data-ouro="porthole"
      data-porthole-state={view.state}
      data-ouro-allow={view.state === "unknown" ? "unknown-value" : undefined}
      data-ouro-allow-why={view.state === "unknown" ? "Porthole says Status unknown on purpose, once an area was never verified or the service's heartbeat stopped." : undefined}
      data-open={open ? "" : undefined}
      data-porthole-quiet={hushed ? "" : undefined}
      role="group"
      aria-label={label}
      onKeyDown={close}
      className={cn("group/porthole relative inline-flex max-w-full min-w-0 align-middle", className)}
    >
      <div
        data-slot="porthole-pill"
        ref={pill}
        data-porthole-part="pill"
        className={cn(
          "group/pill inline-flex h-ouro-8 max-w-full min-w-0 items-center overflow-hidden rounded-full border text-sm leading-5 text-card-foreground transition-[width,background-color,border-color,box-shadow] duration-(--ouro-duration-fast) ease-(--ouro-ease-out) motion-reduce:transition-none pointer-coarse:h-ouro-12",
          floating ? portholeFloatingClass : "border-border bg-card",
          // Forced colours would paint the transparent edge, so quiet hushes it in Canvas there and draws it as the words show.
          hushed &&
            "border-transparent bg-transparent shadow-none backdrop-blur-none focus-within:border-border focus-within:bg-card pointer-fine:hover:border-border pointer-fine:hover:bg-card forced-colors:border-[Canvas] forced-colors:focus-within:border-[CanvasText] forced-colors:pointer-fine:hover:border-[CanvasText]",
        )}
      >
        <div data-slot="porthole-content" ref={content} className="inline-flex h-full w-max max-w-full min-w-0 items-center">
          <button
            data-slot="porthole-spot"
            ref={spot}
            type="button"
            data-ouro-control="porthole"
            data-ouro-part="spot"
            data-ax-action={open ? "collapse" : "expand"}
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            onClick={() => setOpen(!open)}
            className={cn(
              "inline-flex h-full min-w-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-transparent ps-3 pe-3 text-start font-[inherit] outline-ring -outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid",
              toneClass,
            )}
          >
            <Light view={view} />
            <span
              data-slot="porthole-words"
              ref={words}
              data-porthole-part="words"
              className={cn(
                "relative min-w-0 overflow-hidden transition-opacity duration-(--ouro-duration-fast) ease-(--ouro-ease-out)",
                hushed && "opacity-0 group-focus-within/pill:opacity-100 pointer-fine:group-hover/pill:opacity-100",
              )}
            >
              <span data-slot="porthole-sizer" ref={sizer} aria-hidden="true" data-porthole-part="sizer" className="invisible absolute start-0 top-0 whitespace-nowrap">
                {line.text}
              </span>
              {line.previous === null ? null : (
                <span data-slot="porthole-line-previous" key={`was-${line.turn}`} aria-hidden="true" className={cn("pointer-events-none absolute start-0 top-0 max-w-full truncate opacity-0 starting:opacity-100", fadeClass)}>
                  {line.previous}
                </span>
              )}
              <span
                data-slot="porthole-line"
                key={`is-${line.turn}`}
                className={cn("block truncate opacity-100", line.turn > 0 && "starting:opacity-0", fadeClass)}
              >
                {line.text}
              </span>
            </span>
          </button>
          {action === null ? null : (
            // Under forced colours the action keeps its weight in the system highlight. It opts out of forcing, or the
            // label's backplate would hide HighlightText; its focus ring stays a system colour.
            <button
              data-slot="porthole-action"
              ref={leaving}
              type="button"
              data-ouro-control="porthole"
              data-ouro-part="act"
              data-ax-action={action.id}
              onClick={() => onAction!(item!, action.id)}
              className="press me-1 inline-flex h-6 shrink-0 cursor-pointer items-center rounded-full border-0 bg-primary px-2.5 font-[inherit] text-xs font-medium text-primary-foreground outline-ring outline-offset-1 focus-visible:outline-2 focus-visible:outline-solid motion-safe:active:scale-(--ouro-press-scale) pointer-coarse:h-ouro-11 pointer-coarse:min-w-ouro-11 forced-colors:border forced-colors:border-solid forced-colors:border-[Highlight] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:outline-[CanvasText] forced-colors:forced-color-adjust-none"
            >
              {action.label}
            </button>
          )}
          {dismissable ? (
            <button
              data-slot="porthole-dismiss"
              ref={leaving}
              type="button"
              data-ouro-control="porthole"
              data-ouro-part="dismiss"
              data-ax-action="dismiss"
              aria-label={labels?.dismiss ?? "Dismiss"}
              onClick={() => onDismiss!(item!)}
              className="press me-1 inline-flex size-ouro-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-muted-foreground outline-ring outline-offset-1 focus-visible:outline-2 focus-visible:outline-solid motion-safe:active:scale-(--ouro-press-scale) pointer-fine:hover:bg-muted pointer-coarse:size-ouro-11 forced-colors:border forced-colors:border-solid"
            >
              <svg data-slot="porthole-dismiss-icon" aria-hidden="true" viewBox="0 0 16 16" className="size-ouro-3_5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>
      {open ? (
        <div
          data-slot="porthole-panel"
          id={panelId}
          data-ouro-part="panel"
          className={cn(
            "absolute start-0 z-10 w-max max-w-[min(24rem,calc(100vw-2rem),var(--ouro-porthole-room,24rem))] min-w-full rounded-ouro-2xl bg-popover [--ouro-scroller-surface:var(--popover)] [--ouro-message-list-bubble-default:var(--muted)] p-3 text-sm leading-5 text-popover-foreground shadow-(--shadow-lg) ring-1 ring-[color-mix(in_oklab,var(--foreground)_16%,transparent)] transition-opacity forced-colors:border forced-colors:border-solid duration-(--ouro-duration-base) ease-(--ouro-ease-out) motion-reduce:duration-(--ouro-duration-fast)",
            !drawnAtMount && "starting:opacity-0",
            top ? "bottom-full mb-1.5" : "top-full mt-1.5",
          )}
        >
          <ul data-slot="porthole-detail" className="m-0 grid list-none gap-1 p-0">
            <li data-slot="porthole-whole-line" data-porthole-part="whole-line" className="m-0 hidden font-medium text-pretty group-data-[porthole-truncated]/porthole:list-item">
              {line.text}
            </li>
            {view.detail.map((text, index) => (
              <li data-slot="porthole-detail-item" key={index} className="m-0 text-pretty">
                {text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
