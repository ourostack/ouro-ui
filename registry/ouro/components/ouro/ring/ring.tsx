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
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useDrag } from "@/registry/ouro/lib/ouro/use-drag";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { angleOf, coast, follow, grab, onTop, place, release, stopFor, under, TURN, type Turning } from "@/registry/ouro/lib/ouro/turn";
import { centerClass, controlClass, rotorClass, stopClass, trackClass } from "@/registry/ouro/components/ouro/ring/ring-styles";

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
  /** Called with the option's value as it reaches the top. */
  onValueChange?: ((value: string) => void) | undefined;
  /** Keeps the ring focusable but unavailable to pointer and keyboard input. */
  disabled?: boolean | undefined;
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

/** A preview ring for choosing one of a few ordered options. The chosen option rests at the top.
 *
 * Drag or tap the ring to turn it; ArrowUp and ArrowDown choose the next or previous option.
 * It is one slider to a screen reader, which reads the chosen option as its value. With reduced
 * motion it settles at once, without coasting.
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
 * @claim "With reduced motion it settles at once, without coasting" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring motion > follows the finger and settles to a stop using Turn, and with reduced motion snaps without coasting)
 */
export function Ring(props: RingProps): JSX.Element {
  const {
    label,
    options = [],
    value,
    defaultValue,
    onValueChange,
    disabled = false,
    className,
    ref,
    items: itemsHint,
    onChange: onChangeHint,
    selected: selectedHint,
  } = props;
  const reduced = useReducedMotion();
  const instructionsId = useId();
  const initialValue = defaultValue ?? options[0]?.value ?? "";
  const [ownValue, setOwnValue] = useState(initialValue);
  const selectedValue = value ?? ownValue;
  const foundIndex = options.findIndex((option) => option.value === selectedValue);
  const selectedIndex = foundIndex < 0 ? 0 : foundIndex;
  const count = options.length;
  const signature = JSON.stringify(options.map((option) => option.value));
  const [initialRotation] = useState(() => stopFor(selectedIndex, 0, count));
  const rotation = useRef(initialRotation);
  const lastTop = useRef(selectedIndex);
  const selectedIndexRef = useRef(selectedIndex);
  const previous = useRef({ value, signature });
  const turning = useRef<Turning | undefined>(undefined);
  const rotor = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const springHandle = useRef<SpringHandle | undefined>(undefined);
  const coastFrame = useRef<number | undefined>(undefined);
  const dragging = useRef(false);
  const latest = useRef({ options, value, onValueChange, disabled, reduced });
  useLayoutEffect(() => {
    selectedIndexRef.current = selectedIndex;
    latest.current = { options, value, onValueChange, disabled, reduced };
  });

  const setRotation = useCallback((next: number, notify = true) => {
    rotation.current = next;
    rotor.current?.style.setProperty("--ouro-ring-rotation", `${next}deg`);
    const current = latest.current;
    if (current.options.length === 0) return;
    const index = onTop(next, current.options.length);
    if (index === lastTop.current) return;
    lastTop.current = index;
    const option = current.options[index];
    if (!option) return;
    if (current.value === undefined) setOwnValue(option.value);
    if (notify) {
      current.onValueChange?.(option.value);
      tick();
    }
  }, []);

  const stopMotion = useCallback(() => {
    if (coastFrame.current !== undefined) {
      cancelAnimationFrame(coastFrame.current);
      coastFrame.current = undefined;
    }
    springHandle.current?.stop();
    springHandle.current = undefined;
    rotor.current?.removeAttribute("data-dragging");
  }, []);

  const settle = useCallback(
    (target: number, velocity = 0, shouldReduce = latest.current.reduced) => {
      stopMotion();
      const element = rotor.current;
      if (!element) {
        setRotation(target);
        return;
      }
      element.setAttribute("data-dragging", "");
      const handle = spring({
        from: rotation.current,
        to: target,
        velocity,
        ...TURN.spring,
        reduced: shouldReduce,
        element,
        onUpdate: (next) => setRotation(next),
        onRest: () => {
          springHandle.current = undefined;
          element.removeAttribute("data-dragging");
        },
      });
      springHandle.current = handle.running ? handle : undefined;
    },
    [setRotation, stopMotion],
  );

  const rotateAfterTurn = useCallback(
    (state: Turning, at: number, cancelled = false) => {
      const current = latest.current;
      const result = release(state, at, current.options.length, current.reduced || cancelled);
      if (result.coastFor <= 0) {
        settle(result.rest, (current.reduced ? 0 : state.speed) / 1000, current.reduced);
        return;
      }
      const started = performance.now();
      const cappedSpeed = Math.max(-TURN.fastest, Math.min(TURN.fastest, state.speed));
      const coastState = { rotation: state.rotation, speed: cappedSpeed };
      const animate = (now: number) => {
        const elapsed = Math.min((now - started) / 1000, result.coastFor);
        setRotation(coast(coastState, elapsed));
        if (elapsed < result.coastFor) {
          coastFrame.current = requestAnimationFrame(animate);
          return;
        }
        coastFrame.current = undefined;
        settle(result.rest, (cappedSpeed * TURN.friction ** result.coastFor) / 1000, current.reduced);
      };
      rotor.current?.setAttribute("data-dragging", "");
      coastFrame.current = requestAnimationFrame(animate);
    },
    [setRotation, settle],
  );

  const drag = useDrag({
    axis: "angle",
    threshold: TURN.tapWithin,
    crossAxis: "follow",
    onPress: () => {
      stopMotion();
      root.current?.focus({ preventScroll: true });
    },
    onPressEnd: (event) => {
      const current = latest.current;
      if (event?.type !== "pointerup" || current.disabled || current.options.length === 0) return;
      const box = root.current?.getBoundingClientRect();
      if (!box) return;
      const angle = angleOf(event.clientX - (box.left + box.width / 2), event.clientY - (box.top + box.height / 2));
      const index = under(angle, rotation.current, current.options.length);
      settle(stopFor(index, rotation.current, current.options.length));
    },
    onStart: (state) => {
      const current = latest.current;
      if (current.disabled || current.options.length < 2) return false;
      dragging.current = true;
      rotor.current?.setAttribute("data-dragging", "");
      turning.current = grab(rotation.current, 0, state.event.timeStamp / 1000);
    },
    onMove: (state) => {
      const active = turning.current;
      if (!active) return;
      const next = follow(active, state.delta, state.event.timeStamp / 1000);
      turning.current = next;
      setRotation(next.rotation);
    },
    onEnd: (state) => {
      const active = turning.current;
      turning.current = undefined;
      dragging.current = false;
      if (!active) return;
      const at = state.event.timeStamp / 1000;
      const final = state.delta === active.angle ? active : follow(active, state.delta, at);
      setRotation(final.rotation);
      rotateAfterTurn(final, at, state.cancelled);
    },
  });

  const { ref: dragRef, ...dragHandlers } = drag;
  const merged = useMergedRef(ref, root);
  const combinedRef = useMergedRef(dragRef as RefCallback<HTMLDivElement>, merged);

  useLayoutEffect(() => {
    if (previous.current.value === value && previous.current.signature === signature) return;
    previous.current = { value, signature };
    if (dragging.current) return;
    stopMotion();
    lastTop.current = selectedIndexRef.current;
    setRotation(stopFor(selectedIndexRef.current, rotation.current, count), false);
  }, [count, setRotation, signature, stopMotion, value]);

  useEffect(
    () => () => {
      if (coastFrame.current !== undefined) cancelAnimationFrame(coastFrame.current);
      springHandle.current?.stop();
    },
    [],
  );

  useAppearanceClassNameCheck(
    "Ring",
    className,
    process.env.NODE_ENV !== "production" ? "remove the appearance class; Ring owns its appearance" : /* istanbul ignore next @preserve -- production only */ String,
  );
  useDevWarnings(
    "Ring",
    process.env.NODE_ENV !== "production"
      ? () => {
          const valid = options.some((option) => option.value === selectedValue);
          return [
            !valid && options.length > 0 && [`value "${selectedValue}" is not one of its options`, `<Ring value="${options[0]!.value}">`],
            itemsHint !== undefined && ["items is not a prop; pass options", '<Ring label="Size" options={[{ value: "small", label: "Small" }]} />'],
            onChangeHint !== undefined && ["onChange is not a prop; use onValueChange", "<Ring onValueChange={(value) => setSize(value)} />"],
            selectedHint !== undefined && ["selected is not a prop; use value", '<Ring value={size} onValueChange={setSize} />'],
          ];
        }
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const current = latest.current;
    if (current.disabled || current.options.length < 2) return;
    let next: number;
    if (event.key === "ArrowUp" || event.key === "ArrowRight") next = (selectedIndex + 1) % count;
    else if (event.key === "ArrowDown" || event.key === "ArrowLeft") next = (selectedIndex - 1 + count) % count;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else return;
    event.preventDefault();
    stopMotion();
    setRotation(stopFor(next, rotation.current, count));
  };

  const style = { "--ouro-ring-rotation": `${initialRotation}deg` } as CSSProperties;
  const option = options[selectedIndex];
  return (
    <div
      ref={combinedRef}
      role="slider"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={count === 0 ? 0 : 1}
      aria-valuemax={Math.max(count, 1)}
      aria-valuenow={count === 0 ? 0 : selectedIndex + 1}
      aria-valuetext={option?.label}
      aria-describedby={instructionsId}
      aria-disabled={disabled || count === 0 || undefined}
      tabIndex={0}
      data-ouro="ring"
      data-slot="ring"
      data-ouro-control="ring"
      data-ouro-part="control"
      className={cn(controlClass, className)}
      onKeyDown={onKeyDown}
      {...dragHandlers}
    >
      <TouchTarget />
      <span data-slot="ring-instructions" id={instructionsId} className="sr-only">Use the up and down arrow keys to choose.</span>
      <div
        ref={rotor}
        data-slot="ring-rotor"
        data-ouro-part="ring"
        className={rotorClass}
        style={style}
        aria-hidden="true"
      >
        <span data-slot="ring-track" className={trackClass} />
        {options.map((item, index) => {
          const point = place(index, count);
          return (
            <span
              key={item.value}
              data-slot="ring-stop"
              className={stopClass}
              data-selected={index === selectedIndex ? "true" : undefined}
              style={{
                left: `calc(50% + ${point.x * 34}%)`,
                top: `calc(50% + ${point.y * 34}%)`,
                translate: "-50% -50%",
              }}
            >
              {item.label}
            </span>
          );
        })}
      </div>
      <span data-slot="ring-center" className={centerClass} aria-hidden="true">{option?.label}</span>
    </div>
  );
}

function tick(): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(10);
  } catch {
    return;
  }
}

