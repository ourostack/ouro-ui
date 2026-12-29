"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  type RefCallback,
} from "react";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useDrag } from "@/registry/ouro/lib/ouro/use-drag";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { angleOf, coast, follow, grab, onTop, place, release, stopFor, under, TURN, type Turning } from "@/registry/ouro/lib/ouro/turn";
import { anchorClass, centerClass, controlClass, dialClass, pointerClass, stopClass } from "@/registry/ouro/components/ouro/ring/ring-styles";

/** One choice around a `Ring`. */
export interface RingOption {
  /** The value the app keeps when this choice reaches the top. */
  value: string;
  /** The name shown on the ring and announced as the choice. */
  label: string;
}

/** Props for {@link Ring}. */
export interface RingProps {
  /**
   * What the ring chooses, read as its name. Required: every control needs a name.
   * @example
   * <Ring label="Size" options={sizes} />
   * @claim "every control needs a name" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring > is a named slider whose value text is the chosen option)
   */
  label: string;
  /** The choices in ring order. Give each a distinct value and a label. */
  options: readonly RingOption[];
  /** The chosen value, when the app keeps it. Pair with `onValueChange`. */
  value?: string | undefined;
  /** The value chosen at first, when the ring keeps its own choice. Defaults to the first option. */
  defaultValue?: string | undefined;
  /**
   * Called with the option's value as it reaches the top. A turn can bring other options to the
   * top on its way and call it for them too, so before you send a choice somewhere slow, wait
   * until the calls stop.
   * @claim "A turn can bring other options" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring motion > tells the app the choices a finger turns past, in order)
   */
  onValueChange?: ((value: string) => void) | undefined;
  /** Keeps the ring focusable but unavailable to pointer and keyboard input. */
  disabled?: boolean | undefined;
  /**
   * How to choose from the keyboard, read after the name.
   * @default "Use the up and down arrow keys to choose."
   */
  instructionsLabel?: string | undefined;
  /** Layout only: margins, width and grid placement. Appearance classes warn in development. */
  className?: string | undefined;
  /** The slider control. */
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. The choices are `options`: `<Ring label="Size" options={sizes} />`. */
  items?: { 'Use options={[{ value: "small", label: "Small" }]}': never };
  /** Not a prop. The ring calls `onValueChange` with its value: `onValueChange={setSize}`. */
  onChange?: { "Use onValueChange={(value) => setSize(value)}": never };
  /** Not a prop. The choice is `value`: `<Ring value={size} onValueChange={setSize} />`. */
  selected?: { "Use value={size} onValueChange={setSize}": never };
}

/** A ring for choosing one of a few ordered options. The chosen option rests at the top.
 *
 * It's a preview: how it turns and its props may still change in any release.
 *
 * Drag or tap the ring to turn it; ArrowUp and ArrowDown choose the next or previous option.
 * It is one slider to a screen reader, which reads the chosen option as its value. With reduced
 * motion it settles at once, without coasting. If you keep `value` and don't take a choice, the
 * ring turns back to the one you kept, so set `value` as soon as `onValueChange` is called and
 * save it afterwards. If a choice loads something, put what waits for it in a `Suspense` of its own:
 * a ring hidden while it turns comes back resting on the last choice it made. Give the ring 16rem
 * or more of width, and keep it to about six choices of a word or two each.
 *
 * Use `RadioGroup` instead when the choices should be read and operated as a list, and `Slider`
 * instead for a continuous numeric value.
 *
 * @group Forms
 * @see https://github.com/ourostack/ouro-ui-core/blob/d17f1032d8d26b136fb2dfcfd6e7620d621601bb/standard/hx/turn.md
 * @example
 * <Ring label="Size" options={[
 *   { value: "small", label: "Small" },
 *   { value: "medium", label: "Medium" },
 *   { value: "large", label: "Large" },
 * ]} defaultValue="medium" onValueChange={setSize} />
 * @claim "The chosen option rests at the top" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring > settles the selected option at the top after a drag or tap)
 * @claim "ArrowUp and ArrowDown choose the next or previous option" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring > moves to the next or previous option with ArrowUp and ArrowDown)
 * @claim "It is one slider to a screen reader" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring > is a named slider whose value text is the chosen option)
 * @claim "If you keep `value` and don't take" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring motion > turns back to the kept value when the app refuses a choice)
 * @claim "a ring hidden while it turns comes back" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring motion > rests on its choice when its page hides it for a while as it %s)
 * @claim "With reduced motion it settles at once, without coasting" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring motion > settles at once with reduced motion, without coasting)
 */
export function Ring(props: RingProps): JSX.Element {
  const {
    label,
    options = [],
    value,
    defaultValue,
    onValueChange,
    disabled = false,
    instructionsLabel = "Use the up and down arrow keys to choose.",
    className,
    ref,
    items: itemsHint,
    onChange: onChangeHint,
    selected: selectedHint,
  } = props;
  const reduced = useReducedMotion();
  const instructionsId = useId();
  const first = options[0]?.value;
  const [ownValue, setOwnValue] = useState(defaultValue ?? first);
  // Raised each time the ring comes to rest, so a choice the app refused is looked at once its render is in.
  const [rests, setRests] = useState({});
  // Options that load later: the ring then starts on the first, as it would have.
  if (ownValue === undefined && first !== undefined) setOwnValue(first);
  const chosen = value ?? ownValue;
  const count = options.length;
  /** Where the chosen option is, as `findIndex` gives it. The ring shows the first when the value is not an option, and a tap can still choose it. */
  const found = options.findIndex((option) => option.value === chosen);
  const selected = Math.max(found, 0);
  const signature = JSON.stringify(options.map((option) => option.value));
  const [initialRotation] = useState(() => stopFor(selected, 0, count));

  const root = useRef<HTMLDivElement>(null);
  /** How far the ring has turned, in degrees: what is on screen. */
  const rotation = useRef(initialRotation);
  /** The choice the ring last made or was given, as `findIndex` gives it. */
  const top = useRef(found);
  /** Choices told to the app that have not come back as `value` yet. */
  // Stryker disable next-line ArrayDeclaration: equivalent; only a value the app is given is looked for, and choosing one adds it first.
  const pending = useRef<string[]>([]);
  // Stryker disable next-line ObjectLiteral: equivalent; with nothing kept, the first effect draws the ring where it already is.
  const previous = useRef({ value, signature });
  /** When the finger went down, and whether it was in the middle. A press writes it before a drag or a lift reads it. */
  const press = useRef<{ at: number; middle: boolean }>(null!);
  const turning = useRef<Turning | undefined>(undefined);
  /** The frame a coast has asked for; falsy when there is no coast. */
  const coasting = useRef(0);
  const settling = useRef<{ handle: SpringHandle; to: number } | undefined>(undefined);
  /** The choice at the stop the ring is going to rest on, when resting there makes it. */
  const goal = useRef<number | undefined>(undefined);
  // Stryker disable next-line ObjectLiteral: equivalent; the effect below writes it before anything reads it.
  const latest = useRef({ options, value, onValueChange, disabled, reduced });
  useLayoutEffect(() => {
    latest.current = { options, value, onValueChange, disabled, reduced };
  });

  const draw = useCallback(
    (next: number) => {
      rotation.current = next;
      root.current!.style.setProperty("--ouro-ring-turned", `${next}deg`);
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
    [],
  );

  const choose = useCallback(
    (index: number) => {
      const { options: now, value: kept, onValueChange: tell } = latest.current;
      const next = now[index]!.value;
      top.current = index;
      if (kept === undefined) setOwnValue(next);
      else pending.current.push(next);
      tell?.(next);
      navigator.vibrate?.(TICK);
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
    [],
  );

  /**
   * Draws the ring, and chooses what this turn brings to the top, or the choice it was making
   * (`goal`). A choice that was at the top before is not made again: a finger can catch the ring
   * on its way to another one.
   */
  const pass = useCallback(
    (next: number) => {
      const amount = latest.current.options.length;
      const before = onTop(rotation.current, amount);
      const index = onTop(next, amount);
      draw(next);
      if (index !== top.current && (index !== before || index === goal.current)) choose(index);
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
    [choose, draw],
  );

  /** Holds the ring where it is on screen. */
  const hold = useCallback(
    () => {
      turning.current = undefined;
      goal.current = undefined;
      root.current!.removeAttribute("data-dragging");
      cancelAnimationFrame(coasting.current);
      coasting.current = 0;
      root.current!.removeAttribute("data-ouro-settling");
      settling.current?.handle.stop();
      settling.current = undefined;
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
    [],
  );

  /**
   * Turns the ring to a stop and rests there. When that `makes` a choice, it chooses what it passes
   * until the stop's own choice is made; otherwise it only turns.
   */
  const settle = useCallback(
    (to: number, makes: boolean) => {
      if (settling.current && !makes) {
        // Another key press goes on at the speed the ring has. A tap starts afresh, so it chooses what it passes from here.
        goal.current = undefined;
        settling.current.to = to;
        settling.current.handle.retarget(to);
        return;
      }
      hold();
      goal.current = makes ? onTop(to, latest.current.options.length) : undefined;
      const from = rotation.current;
      const handle = spring({
        from,
        to,
        ...TURN.spring,
        reduced: latest.current.reduced,
        element: root.current,
        onUpdate: (next) => {
          // Once the stop's choice is made, the spring swings past it and back, which chooses nothing.
          if (top.current === goal.current) goal.current = undefined;
          if (goal.current === undefined) return draw(next);
          // A long frame can jump past the stop, but the stop's own choice comes first.
          // Stryker disable next-line EqualityOperator: equivalent; the sides differ only at the stop itself, and it draws the stop either way.
          pass(next < to === from < to ? next : to);
        },
        onRest: () => {
          // The app can answer the last choice with another, which sets the spring going again.
          if (settling.current?.handle.running) return;
          settling.current = undefined;
          setRests({});
        },
      });
      if (handle.running) settling.current = { handle, to };
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
    [draw, hold, pass],
  );

  /** Turns the short way to a choice, from where the ring is or was already going. */
  const turnTo = useCallback(
    (index: number, makes = false) => settle(stopFor(index, settling.current?.to ?? rotation.current, latest.current.options.length), makes),
    // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
    [settle],
  );
  /** Turns to the choice already made. */
  // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
  const turnBack = useCallback(() => turnTo(Math.max(top.current, 0)), [turnTo]);

  /** Lets go of the ring: a flick coasts, slowing, before it settles. */
  const letGo = (state: Turning, at: number) => {
    const { rest, coastFor } = release(state, at, count, reduced);
    if (coastFor === 0) return settle(rest, true);
    hold();
    goal.current = onTop(rest, count);
    const started = performance.now();
    const frame = (now: number) => {
      const elapsed = Math.max(now - started, 0) / 1000;
      // Stryker disable next-line EqualityOperator: equivalent; a frame at the very end of the coast draws where it ends, and the next one settles from there.
      if (elapsed >= coastFor) return settle(rest, true);
      coasting.current = requestAnimationFrame(frame);
      pass(coast(state, elapsed));
    };
    coasting.current = requestAnimationFrame(frame);
    root.current!.setAttribute("data-ouro-settling", "");
  };

  const { ref: dragRef, ...dragHandlers } = useDrag({
    axis: "angle",
    threshold: TURN.tapWithin,
    crossAxis: "follow",
    onPress: (event) => {
      const box = root.current!.getBoundingClientRect();
      const middle = Math.hypot(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2) < box.width * MIDDLE;
      press.current = { at: event.timeStamp / 1000, middle };
      if (middle || disabled || count === 0) return;
      hold();
      root.current!.focus({ preventScroll: true });
    },
    onPressEnd: (event) => {
      // The app can have hidden the ring under the finger.
      if (!root.current || press.current.middle || count === 0) return;
      // The press held the ring part of the way round.
      if (disabled || event?.type !== "pointerup") return turnBack();
      const box = root.current.getBoundingClientRect();
      const angle = angleOf(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2);
      turnTo(under(angle, rotation.current, count), true);
    },
    onStart: () => {
      if (!root.current || press.current.middle || disabled || count < 2) return false;
      hold();
      turning.current = grab(rotation.current, 0, press.current.at);
      root.current.setAttribute("data-dragging", "");
    },
    onMove: ({ delta, event }) => {
      if (!turning.current) return;
      turning.current = follow(turning.current, delta, event.timeStamp / 1000);
      pass(turning.current.rotation);
    },
    onEnd: ({ delta, event, cancelled }) => {
      const last = turning.current;
      // The app chose something else, or turned the ring off, while the finger was down.
      if (!last) return;
      if (cancelled) return turnBack();
      const at = event.timeStamp / 1000;
      const state = delta === last.angle ? last : follow(last, delta, at);
      turning.current = state;
      pass(state.rotation);
      // For that choice the app can have chosen another, turned the ring off or taken it away, and then it holds the turn.
      if (turning.current === state) letGo(state, at);
    },
  });
  const merged = useMergedRef(ref, root);
  const combinedRef = useMergedRef(dragRef as RefCallback<HTMLDivElement>, merged);

  // Each time the ring comes onto the page. React hides one whose page waits for something, and a turn it was making is over.
  useLayoutEffect(
    () => {
      draw(stopFor(Math.max(top.current, 0), rotation.current, latest.current.options.length));
      return hold;
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; what it lists never changes, so any constant list keeps the first one.
    [draw, hold],
  );

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { value, signature };
    if (before.signature !== signature) {
      // Other choices sit at other stops, so there is no turn to draw between them.
      hold();
      pending.current.length = 0;
      top.current = found;
      draw(stopFor(selected, rotation.current, count));
      return;
    }
    const echo = pending.current.indexOf(value!);
    const outside = before.value !== value && echo < 0;
    pending.current.splice(0, echo + 1);
    if ((turning.current || coasting.current || settling.current) && !outside) return;
    pending.current.length = 0;
    if (top.current === found) return;
    // The app chose this, or kept the choice it had.
    top.current = found;
    turnTo(selected);
  }, [count, draw, found, hold, rests, selected, signature, turnTo, value]);

  // In the commit that turns it off, so no frame or move after that makes a choice.
  useLayoutEffect(() => {
    if (disabled && (turning.current || coasting.current || settling.current)) turnBack();
  }, [disabled, turnBack]);

  useEffect(() => {
    if (!reduced || !(coasting.current || settling.current)) return;
    // The person asked for less motion while the ring was moving: it goes where it was going, at once.
    const going = goal.current;
    hold();
    if (going === undefined) turnBack();
    else turnTo(going, true);
  }, [hold, reduced, turnBack, turnTo]);

  useAppearanceClassNameCheck(
    "Ring",
    className,
    process.env.NODE_ENV !== "production" ? "remove the appearance class; Ring owns its appearance" : /* istanbul ignore next @preserve -- production only */ String,
  );
  useDevWarnings(
    "Ring",
    process.env.NODE_ENV !== "production"
      ? () => {
          return [
            found < 0 && options.length > 0 && [`value "${chosen}" is not one of its options`, `<Ring value="${options[0]!.value}">`],
            itemsHint !== undefined && ["items is not a prop; pass options", '<Ring label="Size" options={[{ value: "small", label: "Small" }]} />'],
            onChangeHint !== undefined && ["onChange is not a prop; use onValueChange", "<Ring onValueChange={(value) => setSize(value)} />"],
            selectedHint !== undefined && ["selected is not a prop; use value", '<Ring value={size} onValueChange={setSize} />'],
          ];
        }
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // With a modifier, a key is the browser's or the app's: Alt and Left goes back a page.
    // A ring its page has just hidden can still have the focus.
    if (!root.current || disabled || count === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    // From where a tap or a flick is taking the ring, or else from the choice it shows.
    const from = Math.max(goal.current ?? top.current, 0);
    let next: number;
    if (event.key === "ArrowUp" || event.key === "ArrowRight") next = (from + 1) % count;
    else if (event.key === "ArrowDown" || event.key === "ArrowLeft") next = (from - 1 + count) % count;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else return;
    event.preventDefault();
    // A finger on the ring has it.
    if (turning.current) return;
    // The turn comes first, so what the app does about the choice, such as choosing another, has the last word.
    turnTo(next);
    if (next !== top.current) choose(next);
  };

  const option = options[selected];
  return (
    <div
      ref={combinedRef}
      role="slider"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={count === 0 ? 0 : 1}
      aria-valuemax={Math.max(count, 1)}
      aria-valuenow={count === 0 ? 0 : selected + 1}
      aria-valuetext={option?.label}
      aria-describedby={instructionsId}
      aria-disabled={disabled || count === 0 || undefined}
      tabIndex={0}
      data-ouro="ring"
      data-slot="ring"
      data-ouro-control="ring"
      data-ouro-part="control"
      data-disabled={disabled ? "" : undefined}
      className={cn(controlClass, className)}
      style={{ "--ouro-ring-turned": `${initialRotation}deg` } as CSSProperties}
      onKeyDown={onKeyDown}
      {...dragHandlers}
    >
      <span id={instructionsId} data-slot="ring-instructions" className="sr-only">
        {instructionsLabel}
      </span>
      <div data-slot="ring-dial" className={dialClass} aria-hidden="true">
        <span data-slot="ring-pointer" className={pointerClass} />
        {options.map((item, index) => (
          <span key={item.value} data-slot="ring-anchor" className={anchorClass} style={{ "--ouro-ring-angle": `${place(index, count).angle}deg` } as CSSProperties}>
            <span data-slot="ring-stop" data-selected={index === selected ? "" : undefined} className={stopClass}>
              {item.label}
            </span>
          </span>
        ))}
      </div>
      <div data-slot="ring-center" className={centerClass} aria-hidden="true">
        {option?.label}
      </div>
    </div>
  );
}

// The middle shows the choice and is no part of the turn: how far it reaches, as a share of the ring's width.
const MIDDLE = 0.21;

// The light tick as each choice reaches the top, in milliseconds, where the device can.
const TICK = 10;
