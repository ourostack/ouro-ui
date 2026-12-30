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
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import {
  anchorFor,
  clearsKeepOut,
  corners,
  cornerToward,
  DECELERATION,
  defaultCornerLabels,
  FLICK_DAMPING,
  frameClass,
  HINT_DELAY,
  hintClass,
  hintTextClass,
  nearestCorner,
  pipClass,
  RESPONSE,
  sizes,
  widthFor,
  type ArrowKey,
  type SnapPiPCorner,
  type SnapPiPCornerLabels,
  type SnapPiPKeepOut,
  type SnapPiPRect,
  type SnapPiPSize,
} from "@/registry/ouro/components/ouro/snap-pip/snap-pip-styles";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { attachRef } from "@/registry/ouro/lib/ouro/refs";
import { project, rubberband, spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { FLICK_VELOCITY, useDrag } from "@/registry/ouro/lib/ouro/use-drag";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

export type { SnapPiPCorner, SnapPiPCornerLabels, SnapPiPKeepOut, SnapPiPRect, SnapPiPSize };

/** Props for {@link SnapPiP}. */
export interface SnapPiPProps {
  /** What the picture is: "Your camera". It names it for screen readers, before its corner and the hint. */
  label: string;
  /** The app's content, such as a `<video>` with `className="size-full object-cover"`, which the app renders itself. */
  children?: ReactNode;
  /**
   * The corner it rests in, controlled. Pass `onCornerChange` too, or a throw comes back to this corner.
   * @claim "Pass `onCornerChange` too, or a throw" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > follows a controlled corner with the spring, and goes back to it when the app keeps it)
   */
  corner?: SnapPiPCorner | (string & { 'Use "top-left", "top-right", "bottom-left" or "bottom-right"': never }) | undefined;
  /**
   * The corners it may rest in, for a layout that leaves room for the picture in only some of them:
   * `corners={["bottom-right"]}`. A throw lands on the nearest of these, an Option-arrow key moves
   * only between them, and one corner alone works too. Without it, it may rest in any corner.
   * Use `keepOut` instead to keep a corner clear of something while it stays available.
   * @default any corner
   */
  corners?: readonly SnapPiPCorner[] | undefined;
  /**
   * The corner it starts in, uncontrolled.
   * @default "bottom-right"
   */
  defaultCorner?: SnapPiPCorner | (string & { 'Use "top-left", "top-right", "bottom-left" or "bottom-right"': never }) | undefined;
  /**
   * Called with the new corner when the person throws or moves it there, so the app can remember it.
   * @claim "Called with the new corner when" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > moves to the next corner that way with Option and an arrow, and announces it once it settles)
   */
  onCornerChange?: ((corner: SnapPiPCorner) => void) | undefined;
  /**
   * Its size, controlled. Small and large widths follow the container's width: under 900px, 160
   * and 240; from 900px, a sixth of it (160 to 320) and twice that, up to a third; from 1800px, 288
   * and 480.
   * @claim "Small and large widths follow the" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > sizes itself from the container's width, small and large)
   */
  size?: SnapPiPSize | (string & { 'Use "small" or "large"': never }) | undefined;
  /**
   * The size it starts at, uncontrolled.
   * @default "small"
   */
  defaultSize?: SnapPiPSize | (string & { 'Use "small" or "large"': never }) | undefined;
  /**
   * Called with the new size when the person double-clicks it or presses Option-Return on it.
   * @claim "Called with the new size when" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > toggles small and large on a double-click or Option-Return, controlled or not)
   */
  onSizeChange?: ((size: SnapPiPSize) => void) | undefined;
  /**
   * How far the corners sit in from the container's edges, and from a keep-out, in px.
   * @default 16
   */
  inset?: number | undefined;
  /**
   * What the corners keep clear of: rectangles in the container (`{ x, y, width, height }`, px from
   * its top-left corner), or refs to elements, such as a toolbar's band, a captions band or another
   * SnapPiP, measured whenever they or the container resize. A ref is read again after each render
   * and whenever the container's content changes, so an element the app shows or takes away
   * behind the same ref, such as a captions band, counts as soon as it comes or goes. A corner
   * that would overlap one moves just clear of it, toward the middle. An app with a tile grid passes
   * the grid as a keep-out, or a move to a corner lands on a face: the picture does not look for faces. When they change, the
   * picture follows its corner with the spring. When its corner has nowhere left that clears them and
   * `onCollapsedChange` is given, it hides itself instead of sitting on them.
   * @claim "A corner that would overlap one" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > keeps its corners clear of keep-outs, rectangles or elements, and follows them with the spring when they change)
   * @claim "A ref is read again after" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > goes back to its corner when a keep-out element behind the same ref goes away, and clears it when it comes back)
   */
  keepOut?: readonly SnapPiPKeepOut[] | undefined;
  /**
   * Width over height, such as a camera's: 1.6 (16:10), or 0.5625 (9:16) for a phone held upright.
   * @default 1.6
   * @claim "Width over height, such as a" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > sizes itself from the container's width, small and large)
   */
  aspectRatio?: number | undefined;
  /**
   * How to move it from the keyboard, read after its name and corner, and shown beside it as a
   * tooltip. Translate it with the rest of your interface. With a single allowed corner the
   * default is an empty string, which hides the tooltip.
   * @default "Option-arrow keys to move it" when several corners are allowed
   */
  hint?: string | undefined;
  /**
   * The words for each corner, read after its name and announced when it settles in a new one.
   * @claim "The words for each corner, read" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > reads translated corners and hint)
   * @claim "The words for each corner, read" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > moves to the next corner that way with Option and an arrow, and announces it once it settles)
   * @default { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" }
   */
  cornerLabels?: SnapPiPCornerLabels | undefined;
  /**
   * Whether the picture is collapsed to a small chip that only shows a button to bring it back,
   * controlled, so a person can clear a face it covers. Pass `onCollapsedChange` too: it shows
   * the Hide button on the picture, and Escape collapses it. The app's content stays mounted.
   */
  collapsed?: boolean | undefined;
  /** Whether it starts collapsed, uncontrolled. */
  defaultCollapsed?: boolean | undefined;
  /** Called with the new state when the person presses the Hide or Show button, or Escape. */
  onCollapsedChange?: ((collapsed: boolean) => void) | undefined;
  /**
   * The names of the Hide and Show buttons, read as they are. Translate them with the rest of your interface.
   * @default { hide: "Hide", show: "Show" } followed by the label, such as "Hide Your camera"
   */
  collapseLabels?: { hide: string; show: string } | undefined;
  /** Layout only. Appearance classes warn in development; style what you put inside it instead. */
  className?: string | undefined;
  /** The picture's id. */
  id?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. It rests in a corner: `<SnapPiP corner="bottom-right">`. */
  position?: { 'It rests in a corner: <SnapPiP corner="bottom-right">': never };
  /** Not a prop. Ouro UI uses `inset`: `<SnapPiP inset={16}>`. */
  offset?: { "Use <SnapPiP inset={16}>": never };
  /** Not a prop. Ouro UI uses `keepOut`: `<SnapPiP keepOut={[toolbarRef]}>`. */
  avoid?: { "Use <SnapPiP keepOut={[toolbarRef]}>": never };
}

const zero = { x: 0, y: 0 };
// Stryker disable next-line StringLiteral: the icon's stroke styling is drawing only
const iconDrawing = { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const isCorner = (value: unknown): value is SnapPiPCorner => corners.includes(value as SnapPiPCorner);
const isSize = (value: unknown): value is SnapPiPSize => sizes.includes(value as SnapPiPSize);
const arrows: readonly string[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

/**
 * A floating picture inside a container, such as the person's own camera in a call, that they drag
 * and throw into a corner, where it comes to rest, as a phone's picture in picture does. Put it in a positioned container (`relative`); it moves within that
 * container's box.
 *
 * It follows the pointer from the first pixel and lifts while dragged. On release it works out where
 * the throw would coast to (`project`, at scrolling's deceleration of 0.998), picks the corner
 * whose place, clear of the keep-outs, is nearest that point, and springs there from the release speed (response 0.3s; damping 0.8 after
 * a flick, so it overshoots a little, and 1 after a slow drop). Pressing it in flight catches it.
 * While a pointer holds it, a keep-out or the container changing waits for the release, so it
 * never slides out from under the finger.
 * Dragged past the container's edge, it resists more and more (`rubberband`).
 *
 * The corners sit `inset` in from the edges and keep clear of `keepOut`. It keeps its corner, not
 * its position: when the keep-outs change it follows its corner with the spring, and while the
 * container resizes it stays in its corner without one, placed in the same frame as the resize.
 * While it springs it carries `data-ouro-settling`.
 *
 * It is focusable: Option and an arrow key move it to the next corner that way, with the same
 * spring, and the new corner is announced politely once it settles, never during the move; a key
 * toward the side it is already on says the corner again. Its name, corner and `hint` are what
 * screen readers read. The hint also shows beside it, toward the middle of the stage and never over
 * it, when it gets keyboard focus or the pointer rests on it, and stays while the pointer is on
 * either. Escape, a move or a press puts it away until focus and the pointer have both left.
 * Double-click it, or press Option-Return, to toggle small and large. Pass `onCollapsedChange` and it
 * carries a Hide button, and Escape hides it too, so a person can clear a face it covers; the
 * picture then shrinks to a small Show button, and its content stays mounted.
 *
 * With reduced motion it jumps straight to its corner: no spring, no lift and no rubberband.
 *
 * Its agent side, `snapPipAx` in `snap-pip-styles.ts`, declares no reads and one action, `move`,
 * which the person or an agent may take. Whether to offer hiding it to an agent is the app's, so the
 * app declares a `hide` action, not SnapPiP.
 *
 * Use `Popover` or `HoverCard` instead for an overlay anchored to a control, `Resizable` for a
 * split layout the person sizes, and `Sheet` for a side panel.
 *
 * @claim "It follows the pointer from the" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > follows the pointer from the first pixel and lifts while dragged)
 * @claim "picks the corner whose place, clear" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > drops slowly into the corner whose place is nearest beside a side panel, and flicks across it)
 * @claim "On release it works out where" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > goes to the corner a flick points at, across the stage, with a little overshoot)
 * @claim "On release it works out where" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > goes to the nearest corner after a slow drop, with no overshoot)
 * @claim "Pressing it in flight catches it." registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > catches it in flight, holds it under the pointer, and lets it go on when only pressed)
 * @claim "While a pointer holds it, a keep-out" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > stays under a pointer that holds it while a keep-out changes, and takes the new place on release)
 * @claim "Dragged past the container's edge, it" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > resists past the container's edges, more the further it goes)
 * @claim "The corners sit `inset` in from" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > keeps its corners clear of keep-outs, rectangles or elements, and follows them with the spring when they change)
 * @claim "while the container resizes it stays" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > stays in its corner without a spring while the container resizes, in the same frame)
 * @claim "Option and an arrow key move" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > moves to the next corner that way with Option and an arrow, and announces it once it settles)
 * @claim "a key toward the side it" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > moves to the next corner that way with Option and an arrow, and announces it once it settles)
 * @claim "Its name, corner and `hint` are" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > is a focusable group named by its label, described by its corner and hint, which shows beside it on keyboard focus)
 * @claim "The hint also shows beside it," registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > is a focusable group named by its label, described by its corner and hint, which shows beside it on keyboard focus)
 * @claim "The hint also shows beside it," registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > shows the hint when the pointer rests on it, keeps it while the pointer moves onto it, and never on touch)
 * @claim "Escape, a move or a press" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > puts the hint away on Escape, a move or a press, until focus and the pointer have left)
 * @claim "Double-click it, or press Option-Return," registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > toggles small and large on a double-click or Option-Return, controlled or not)
 * @claim "Pass `onCollapsedChange` and it" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > hides to a Show button with the Hide button or Escape, keeps its content and focus, and shows again)
 * @claim "With reduced motion it jumps straight" registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > jumps to its corner with reduced motion, with no lift and no rubberband)
 * @claim "Its agent side, `snapPipAx` in `snap-pip-styles.ts`," registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx verify:testExists(registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx::SnapPiP > declares no agent reads and one move an agent may make too, on the picture)
 * @group Layout
 * @see https://ui.ouroboros.bot/docs/snap-pip
 *
 * @example
 * <div className="relative min-h-dvh">
 *   <SpeakerStage />
 *   <SnapPiP label="Your camera" corner={corner} onCornerChange={setCorner} keepOut={[toolbarRef]}>
 *     <video ref={selfView} autoPlay muted playsInline className="size-full -scale-x-100 object-cover" />
 *   </SnapPiP>
 * </div>
 */
export function SnapPiP(props: SnapPiPProps): JSX.Element {
  const {
    label,
    children,
    corner: cornerProp,
    defaultCorner = "bottom-right",
    corners: cornersProp,
    onCornerChange,
    size: sizeProp,
    defaultSize = "small",
    onSizeChange,
    inset = 16,
    keepOut,
    aspectRatio = 16 / 10,
    hint: hintProp,
    cornerLabels = defaultCornerLabels,
    collapsed: collapsedProp,
    defaultCollapsed = false,
    onCollapsedChange,
    collapseLabels,
    className,
    id,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    position: positionProp,
    offset,
    avoid,
  } = props;
  const reduced = useReducedMotion();
  const allowed = (cornersProp ?? corners).filter(isCorner);
  const allowedCorners = allowed.length > 0 ? allowed : corners;
  const hint = hintProp ?? (allowedCorners.length > 1 ? "Option-arrow keys to move it" : "");
  const [ownCorner, setOwnCorner] = useState<SnapPiPCorner>(
    isCorner(defaultCorner) && allowedCorners.includes(defaultCorner) ? defaultCorner : allowedCorners.includes("bottom-right") ? "bottom-right" : allowedCorners[0]!,
  );
  const corner = cornerProp === undefined ? ownCorner : isCorner(cornerProp) ? cornerProp : "bottom-right";
  const [ownSize, setOwnSize] = useState<SnapPiPSize>(isSize(defaultSize) ? defaultSize : "small");
  const size = sizeProp === undefined ? ownSize : isSize(sizeProp) ? sizeProp : "small";
  const [ownCollapsed, setOwnCollapsed] = useState(defaultCollapsed);
  const collapsed = collapsedProp === undefined ? ownCollapsed : collapsedProp;
  const setCollapsed = (next: boolean) => {
    setOwnCollapsed(next);
    onCollapsedChange!(next);
  };
  // Said when the picture really goes or comes back, whoever changed it, and not on mount.
  const wasCollapsed = useRef(collapsed);
  useEffect(() => {
    if (wasCollapsed.current !== collapsed) announce(collapsed ? `${label} hidden` : `${label} shown`);
    wasCollapsed.current = collapsed;
  }, [collapsed, label]);
  // The container's size once measured; until then CSS places it, as on the server.
  const [stage, setStage] = useState<{ width: number; height: number } | undefined>(undefined);
  // A new object on each release, so a controlled corner the app kept is gone back to.
  const [release, setRelease] = useState({});
  const descriptionId = `${useId()}-description`;
  // What shows the hint: keyboard focus, the pointer resting on it; and whether the person put it
  // away, which lasts until both have left.
  // Stryker disable next-line ObjectLiteral,BooleanLiteral: nothing reads dismissed before the first show, which sets it from focus and pointer, and both start falsy.
  const [hintBy, setHintBy] = useState({ focus: false, pointer: false, dismissed: false });
  const hintOpen = (hintBy.focus || hintBy.pointer) && !hintBy.dismissed;
  const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showHint = (by: "focus" | "pointer") =>
    setHintBy((now) => ({ ...now, [by]: true, dismissed: now.focus || now.pointer ? now.dismissed : false }));
  const hideHint = (by: "focus" | "pointer") => setHintBy((now) => ({ ...now, [by]: false }));
  const dismissHint = () => {
    clearTimeout(hintTimer.current);
    setHintBy((now) => (now.dismissed ? now : { ...now, dismissed: true }));
  };

  useAppearanceClassNameCheck(
    "SnapPiP",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; style what you put inside it`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "SnapPiP",
    process.env.NODE_ENV !== "production"
      ? () => [
            !label && ["label is required; it names the picture for screen readers", '<SnapPiP label="Your camera">'],
            cornerProp !== undefined && !isCorner(cornerProp) && [`corner="${String(cornerProp)}" is not a corner; use "top-left", "top-right", "bottom-left", "bottom-right"`, '<SnapPiP corner="bottom-right">'],
            !isCorner(defaultCorner) && [`defaultCorner="${String(defaultCorner)}" is not a corner; use "top-left", "top-right", "bottom-left", "bottom-right"`, '<SnapPiP defaultCorner="bottom-right">'],
            sizeProp !== undefined && !isSize(sizeProp) && [`size="${String(sizeProp)}" is not a size; use "small", "large"`, '<SnapPiP size="small">'],
            !isSize(defaultSize) && [`defaultSize="${String(defaultSize)}" is not a size; use "small", "large"`, '<SnapPiP defaultSize="small">'],
            cornerProp !== undefined && !onCornerChange && allowedCorners.length > 1 && ["corner is controlled without onCornerChange, so a throw comes back to it", "<SnapPiP corner={corner} onCornerChange={setCorner}>"],
            positionProp !== undefined && ["position is not a prop; it rests in a corner", '<SnapPiP corner="bottom-right">'],
            offset !== undefined && ["offset is not a prop", `<SnapPiP inset={${typeof offset === "number" ? offset : 16}}>`],
            avoid !== undefined && ["avoid is not a prop", "<SnapPiP keepOut={[toolbarRef]}>"],
          ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const element = useRef<HTMLDivElement | null>(null);
  const collapseButton = useRef<HTMLButtonElement>(null);
  // Where it is, in px from the container's top-left corner, and the springs carrying it.
  const at = useRef(zero);
  const springs = useRef<{ x: SpringHandle; y: SpringHandle; to: { x: number; y: number } } | undefined>(undefined);
  // The corner it rests in or is on its way to, and the last one it settled in.
  const target = useRef<SnapPiPCorner>(corner);
  const settled = useRef<SnapPiPCorner>(corner);
  // Whether the person moved it, so the corner it settles in is announced.
  // Stryker disable next-line BooleanLiteral: the first placement rests at once, which sets it false before anything moves.
  const moved = useRef(false);
  // A drag under way: where it was when the pointer took it.
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);
  // Whether a pointer holds it, dragged or not: a change around it waits for the release.
  const pressed = useRef(false);
  const stageRef = useRef(stage);
  // The latest props and measurements, for the callbacks that outlive a render.
  // Stryker disable next-line ObjectLiteral: the layout effect below fills it before anything reads it.
  const latest = useRef({ allowed: allowedCorners, inset, keepOut, reduced, cornerLabels, collapse: undefined as (() => void) | undefined });
  useLayoutEffect(() => {
    stageRef.current = stage;
    latest.current = {
      allowed: allowedCorners,
      inset,
      keepOut,
      reduced,
      cornerLabels,
      collapse: onCollapsedChange !== undefined && !collapsed ? () => setCollapsed(true) : undefined,
    };
  });

  const place = useCallback(
    (x: number, y: number) => {
      at.current = { x, y };
      element.current!.style.translate = `${x}px ${y}px`;
    },
    // Stryker disable next-line ArrayDeclaration: place reads only refs, so any constant list keeps it as this one does.
    [],
  );

  /** The keep-outs as rectangles in the container, elements measured now. */
  const keepRects = useCallback((): SnapPiPRect[] => {
    const container = element.current!.parentElement!;
    const box = container.getBoundingClientRect();
    return (latest.current.keepOut ?? []).flatMap((item): SnapPiPRect[] => {
      if (!("current" in item)) return [item];
      const target = item.current;
      // Stryker disable next-line ArrayDeclaration: anything else in the list has no x or y, so every comparison with it is false and no place counts it.
      if (!target) return [];
      const rect = target.getBoundingClientRect();
      return [{ x: rect.left - box.left - container.clientLeft, y: rect.top - box.top - container.clientTop, width: rect.width, height: rect.height }];
    });
  },
  // Stryker disable next-line ArrayDeclaration: keepRects reads only refs, so any constant list keeps it as this one does.
  []);

  const anchor = useCallback(
    (to: SnapPiPCorner) => {
      const pip = element.current!;
      return anchorFor(to, stageRef.current!, { width: pip.offsetWidth, height: pip.offsetHeight }, latest.current.inset, keepRects());
    },
    [keepRects],
  );

  /** Stops the springs where they are, and says how fast it was moving. */
  const halt = useCallback(() => {
    const running = springs.current;
    if (!running) return zero;
    springs.current = undefined;
    element.current!.removeAttribute("data-ouro-settling");
    return { x: running.x.stop().velocity, y: running.y.stop().velocity };
  },
  // Stryker disable next-line ArrayDeclaration: halt reads only refs, so any constant list keeps it as this one does.
  []);

  const rested = useCallback(() => {
    const now = target.current;
    if (moved.current && now !== settled.current) announce(latest.current.cornerLabels[now]);
    moved.current = false;
    settled.current = now;
  },
  // Stryker disable next-line ArrayDeclaration: any constant dependency list keeps rested the same for the component's life, as this one does.
  []);

  /**
   * Takes it to `to`'s place: with the spring from where it is, at `velocity` (or the speed it was
   * moving at), or at once with `jump` and with reduced motion.
   */
  const go = useCallback(
    (to: SnapPiPCorner, { velocity, flick = false, jump = false }: { velocity?: { x: number; y: number }; flick?: boolean; jump?: boolean } = {}) => {
      const speed = halt();
      target.current = to;
      const { x, y } = anchor(to);
      const from = at.current;
      const { x: vx, y: vy } = velocity ?? speed;
      if (jump || latest.current.reduced || (x === from.x && y === from.y && vx === 0 && vy === 0)) {
        place(x, y);
        return rested();
      }
      let moving = 2;
      const done = () => {
        if (--moving > 0) return;
        springs.current = undefined;
        element.current!.removeAttribute("data-ouro-settling");
        rested();
      };
      const options = { response: RESPONSE, damping: flick ? FLICK_DAMPING : 1, reduced: false, onRest: done };
      springs.current = {
        x: spring({ ...options, from: from.x, to: x, velocity: vx, onUpdate: (value) => place(value, at.current.y) }),
        y: spring({ ...options, from: from.y, to: y, velocity: vy, onUpdate: (value) => place(at.current.x, value) }),
        to: { x, y },
      };
      element.current!.setAttribute("data-ouro-settling", "");
    },
    // Stryker disable next-line ArrayDeclaration: anchor, halt, place and rested keep their identity for the component's life, so any constant list keeps go the same.
    [anchor, halt, place, rested],
  );

  /** Puts it back in its corner's place after a change around it: with the spring, or at once (`jump`). */
  // Stryker disable next-line BooleanLiteral: the collapsed effect sets it before any reflow reads it, so its first value never shows.
  const held = useRef(false);
  const reflow = useCallback(
    (jump: boolean, changed = !jump) => {
      // Only a change around it ends the person's hold: a size report that brings no new size does not.
      if (changed) held.current = false;
      if (!stageRef.current || pressed.current) return;
      const pip = element.current!;
      const size = { width: pip.offsetWidth, height: pip.offsetHeight };
      // No place in its corner clears what is in the way: a picture the person can hide gets out of it.
      if (!clearsKeepOut(target.current, stageRef.current, size, latest.current.inset, keepRects())) {
        if (!held.current && latest.current.collapse) return latest.current.collapse();
      }
      const { x, y } = anchor(target.current);
      // Already there, or on its way there.
      const goal = springs.current ? springs.current.to : at.current;
      if (x === goal.x && y === goal.y) return;
      go(target.current, { jump });
    },
    // Stryker disable next-line ArrayDeclaration: anchor and go keep their identity for the component's life, so any constant list keeps reflow the same.
    [anchor, go, keepRects],
  );

  const observer = useRef<ResizeObserver | undefined>(undefined);
  const watched = useRef<Element[]>([]);
  /**
   * Watches the elements the keep-out refs hold now. When one came or went, even behind the same
   * ref, its corner's place changed: it follows with the spring.
   */
  const rewatch = useCallback(() => {
    const watching = observer.current!;
    const before = watched.current;
    const now = (latest.current.keepOut ?? []).flatMap((item) => ("current" in item && item.current ? [item.current] : []));
    watched.current = now;
    // Stryker disable next-line BooleanLiteral: a reflow when nothing came or went finds the picture already at its place, and does nothing.
    let changed = false;
    for (const gone of before) {
      if (!now.includes(gone)) {
        watching.unobserve(gone);
        changed = true;
      }
    }
    for (const added of now) {
      // Stryker disable next-line ConditionalExpression: observing an element again only brings a fresh size report, whose reflow finds nothing to do.
      if (!before.includes(added)) {
        watching.observe(added);
        changed = true;
      }
    }
    // Stryker disable next-line ConditionalExpression: a reflow when nothing came or went finds the picture already at its place, and does nothing.
    if (changed) reflow(false);
  },
  // Stryker disable next-line ArrayDeclaration: reflow keeps its identity for the component's life, so any constant list keeps rewatch the same.
  [reflow]);

  // Measures the container, then follows it and its keep-outs as they resize, and its content as
  // it changes, for a keep-out element another part of the app shows or takes away. A container
  // that changed size is a window being resized: the picture keeps to its corner, with no spring,
  // in the same frame.
  useLayoutEffect(() => {
    const container = element.current!.parentElement!;
    const measure = () => ({ width: container.clientWidth, height: container.clientHeight });
    setStage(measure());
    const sizes = new WeakMap<Element, string>();
    const watching = new ResizeObserver((entries) => {
      const next = measure();
      const last = stageRef.current!;
      // A first report for an element is its size at the start, not a change.
      let resized = false;
      for (const { target, contentRect } of entries) {
        const size = `${contentRect.width}x${contentRect.height}`;
        const before = sizes.get(target);
        sizes.set(target, size);
        if (before !== undefined && before !== size) resized = true;
      }
      if (next.width !== last.width || next.height !== last.height) flushSync(() => setStage(next));
      else reflow(false, resized);
    });
    watching.observe(container);
    observer.current = watching;
    const changes = new MutationObserver(rewatch);
    changes.observe(container, { childList: true, subtree: true });
    return () => {
      changes.disconnect();
      watching.disconnect();
      watched.current = [];
    };
  },
  // Stryker disable next-line ArrayDeclaration: reflow and rewatch keep their identity for the component's life, so any constant list runs it as this one does.
  [reflow, rewatch]);

  // A new size, shape or container size: it stays in its corner, at once.
  // Opening it again by hand is the person's call, so it stays until a keep-out changes.
  // Its box as the last commit left it, so a swap between the picture and its chip can grow or shrink from there.
  const lastBox = useRef<DOMRect | undefined>(undefined);
  useLayoutEffect(() => {
    held.current = !collapsed;
    const before = lastBox.current;
    reflow(true);
    const pip = element.current!;
    const style = getComputedStyle(pip);
    const duration = Number.parseFloat(style.getPropertyValue("--ouro-duration-fast"));
    if (!before || latest.current.reduced) return;
    const { x, y } = at.current;
    const now = pip.getBoundingClientRect();
    // Scaled about its centre from the old box, so nothing but a transform moves.
    pip.animate(
      [
        { translate: `${x + before.x + before.width / 2 - (now.x + now.width / 2)}px ${y + before.y + before.height / 2 - (now.y + now.height / 2)}px`, scale: `${before.width / now.width} ${before.height / now.height}` },
        { translate: `${x}px ${y}px`, scale: "1 1" },
      ],
      { duration, easing: style.getPropertyValue("--ouro-ease-out") },
    );
    return;
  }, [collapsed, reflow]);
  // After paint, so the corner it settled into is what the next swap starts from.
  useEffect(() => {
    lastBox.current = element.current!.getBoundingClientRect();
  });
  useLayoutEffect(() => reflow(true), [stage, size, aspectRatio, reflow]);
  // New keep-out rectangles or a new inset: it follows its corner's new place with the spring.
  const keepKey = JSON.stringify((keepOut ?? []).map((item) => ("current" in item ? null : item)));
  useLayoutEffect(() => reflow(false), [keepKey, inset, reflow]);
  // The keep-out elements, after each render.
  useLayoutEffect(rewatch);
  // A corner the app sets, or keeps after a throw: it goes there with the spring.
  useLayoutEffect(() => {
    if (!drag.current && corner !== target.current) go(corner);
  }, [corner, release, go]);
  // Unmounted while it springs, it stops.
  // Stryker disable next-line ArrayDeclaration: halt keeps its identity for the component's life, so any constant list stops it only on unmount, as this one does.
  useEffect(() => () => void halt(), [halt]);

  const choose = (next: SnapPiPCorner) => {
    if (next !== corner) {
      setOwnCorner(next);
      onCornerChange?.(next);
    }
    setRelease({});
  };

  const dragProps = useDrag({
    axis: "x",
    crossAxis: "follow",
    threshold: 1,
    onPress: () => {
      // Caught in flight, it holds still under the pointer.
      pressed.current = true;
      halt();
      dismissHint();
    },
    onPressEnd: () => {
      // Only pressed: it goes on to its corner's place now, if a press caught it on its way or that place moved.
      pressed.current = false;
      go(target.current);
    },
    onStart: () => {
      // A key pressed while the pointer held it set it moving: the pointer has it now.
      halt();
      drag.current = at.current;
      // It lifts once it moves, so a double-click doesn't pulse it.
      if (!latest.current.reduced) element.current!.setAttribute("data-dragging", "");
    },
    onMove: ({ delta, crossDelta }) => {
      const pip = element.current!;
      const { width, height } = stageRef.current!;
      // Inside the container 1:1; past an edge, held there with reduced motion, or resisting.
      const follow = (value: number, max: number, dimension: number) => {
        const inside = Math.min(Math.max(value, 0), max);
        return inside + (latest.current.reduced ? 0 : rubberband(value - inside, dimension));
      };
      place(follow(drag.current!.x + delta, width - pip.offsetWidth, pip.offsetWidth), follow(drag.current!.y + crossDelta, height - pip.offsetHeight, pip.offsetHeight));
    },
    onEnd: ({ velocity, crossVelocity, cancelled }) => {
      pressed.current = false;
      drag.current = undefined;
      element.current!.removeAttribute("data-dragging");
      if (cancelled) return go(target.current);
      // Where the throw would coast to, and the corner whose place, clear of the keep-outs, is nearest that.
      const pip = element.current!;
      const coast = { x: project(at.current.x, velocity, DECELERATION), y: project(at.current.y, crossVelocity, DECELERATION) };
      const next = nearestCorner(coast, stageRef.current!, { width: pip.offsetWidth, height: pip.offsetHeight }, latest.current.inset, keepRects(), latest.current.allowed);
      moved.current = true;
      go(next, { velocity: { x: velocity, y: crossVelocity }, flick: Math.hypot(velocity, crossVelocity) >= FLICK_VELOCITY });
      choose(next);
    },
  });

  const toggleSize = () => {
    const next = size === "small" ? "large" : "small";
    setOwnSize(next);
    onSizeChange?.(next);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Escape puts the hint away, and goes no further: it was for the hint.
    if (event.key === "Escape" && hintOpen) {
      event.stopPropagation();
      return dismissHint();
    }
    // Only from the picture or its Hide button: an Escape inside the app's own content is that content's.
    const own = event.target === event.currentTarget || collapseButton.current!.contains(event.target as Node);
    if (event.key === "Escape" && onCollapsedChange !== undefined && !collapsed && own && !event.defaultPrevented) {
      event.stopPropagation();
      return setCollapsed(true);
    }
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Enter") {
      event.preventDefault();
      dismissHint();
      return toggleSize();
    }
    if (!arrows.includes(event.key)) return;
    // Option-arrow is the browser's back and forward in some places: here it moves the picture.
    event.preventDefault();
    // The pointer has it.
    if (drag.current) return;
    dismissHint();
    const next = cornerToward(target.current, event.key as ArrowKey, allowedCorners);
    // Already on that side: at rest, it says where it is, so the key isn't met with silence.
    if (next === target.current) {
      if (!springs.current) announce(cornerLabels[next]);
      return;
    }
    moved.current = true;
    go(next);
    choose(next);
  };

  const onFocus = (event: ReactFocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.matches(":focus-visible")) showHint("focus");
  };
  const onPointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A finger can't hover it away again, so a touch never shows it.
    if (event.pointerType !== "touch") hintTimer.current = setTimeout(() => showHint("pointer"), HINT_DELAY);
  };
  const onPointerLeave = () => {
    clearTimeout(hintTimer.current);
    hideHint("pointer");
  };

  const dragRef = dragProps.ref;
  const setRef = useCallback(
    (node: HTMLDivElement) => {
      element.current = node;
      const undoDrag = dragRef(node);
      const undoApp = attachRef(ref, node);
      // The element stays known after it goes, so an effect cleaning up after it can still reach it.
      return () => {
        undoDrag!();
        undoApp();
      };
    },
    [dragRef, ref],
  );

  const right = corner.endsWith("right");
  const bottom = corner.startsWith("bottom");
  // Until it has measured its container, as on the server, CSS puts it in its corner.
  const shape = collapsed ? 1 : aspectRatio;
  const style: CSSProperties = stage
    ? { left: 0, top: 0, width: collapsed ? 44 : widthFor(stage.width, size, inset), aspectRatio: shape }
    : {
        [right ? "right" : "left"]: inset,
        [bottom ? "bottom" : "top"]: inset,
        width: collapsed ? 44 : size === "large" ? "clamp(160px, calc(100% / 3), 480px)" : "clamp(160px, calc(100% / 6), 320px)",
        aspectRatio: shape,
      };
  const collapseName = collapsed
    ? (collapseLabels?.show ?? `Show ${label}`)
    : (collapseLabels?.hide ?? `Hide ${label}`);

  return (
    <div
      data-slot="snap-pip"
      ref={setRef}
      id={id}
      role="group"
      tabIndex={0}
      aria-label={label}
      aria-describedby={descriptionId}
      data-ouro="snap-pip"
      data-ouro-control="snap-pip"
      data-ouro-part="pip"
      data-ax-action="move"
      data-corner={corner}
      data-size={size}
      data-collapsed={collapsed ? "" : undefined}
      className={cn(pipClass, className)}
      style={style}
      onPointerDown={dragProps.onPointerDown}
      onPointerMove={dragProps.onPointerMove}
      onPointerUp={dragProps.onPointerUp}
      onPointerCancel={dragProps.onPointerCancel}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onDoubleClick={toggleSize}
      onDragStart={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={() => hideHint("focus")}
    >
      <div data-slot="snap-pip-frame" data-ouro="snap-pip-frame" hidden={collapsed} className={frameClass}>
        {children}
      </div>
      {onCollapsedChange !== undefined && (
        <Button
          ref={collapseButton}
          data-ouro-control="snap-pip"
          data-ouro-part="collapse"
          variant={collapsed ? "soft" : "plain"}
          aria-label={collapseName}
          aria-expanded={!collapsed}
          className={collapsed ? "size-full [--ouro-control-corner-shape:var(--ouro-corner-shape)]" : "absolute end-1 top-1 z-10"}
          // It fills the picture, so it takes the picture's corner: a button's own is tighter and would show past it.
          style={collapsed ? { borderRadius: "inherit" } : undefined}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={() => setCollapsed(!collapsed)}
        >
          <svg aria-hidden="true" {...iconDrawing}>
            {collapsed ? <path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h6A1.5 1.5 0 0 1 11 5.5v5A1.5 1.5 0 0 1 9.5 12h-6A1.5 1.5 0 0 1 2 10.5zM11 7l3-1.5v5L11 9" /> : <path d="M4 4l8 8M12 4l-8 8" />}
          </svg>
        </Button>
      )}
      <span data-slot="snap-pip-description" id={descriptionId} className="sr-only">
        {hint ? `${cornerLabels[corner]}. ${hint}` : cornerLabels[corner]}
      </span>
      {/* The hint beside it, toward the middle of the stage. Pressing it leaves the picture be. */}
      {hint ? (
        <span
          data-slot="snap-pip-hint"
          aria-hidden="true"
          data-ouro="snap-pip-hint"
          data-side={bottom ? "top" : "bottom"}
          data-open={hintOpen ? "" : undefined}
          className={hintClass}
          style={{ [right ? "right" : "left"]: 0 }}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <span data-slot="snap-pip-hint-text" className={hintTextClass}>{hint}</span>
        </span>
      ) : null}
    </div>
  );
}
