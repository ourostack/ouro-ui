"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { drawingPicture, paintLine, paintLines, useDrawingWords, type PenName } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad-parts";
import { actionsClass, discClass, paperAreaClass, paperClass, penClass, pensClass, rootClass } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad-styles";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { detectPlatform } from "@/registry/ouro/lib/ouro/platform";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { observeSize } from "@/registry/ouro/lib/ouro/size-observer";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** A place on the paper, as a share of its side: `{ x: 0, y: 0 }` is its top left corner and `{ x: 1, y: 1 }` its bottom right. */
export interface DrawingPoint {
  x: number;
  y: number;
}

/** One line, from where the pen went down to where it was lifted. One point on its own is a dot. */
export interface DrawingLine {
  /** The pen's color, as a CSS hex color. */
  color: string;
  /** Where the pen went, in order. */
  points: readonly DrawingPoint[];
}

/** What is on a `DrawingPad`: its lines, oldest first, and the pen in hand. */
export interface DrawingPadDrawing {
  /** The lines, oldest first. A place in them is a share of the paper's side. */
  lines: readonly DrawingLine[];
  /** The chosen pen's color, such as `#71421d`. */
  pen: string;
}

/** Props for {@link DrawingPad}. */
export interface DrawingPadProps {
  /**
   * What the drawing is for, such as "Draw a reaction". It names the pad for a screen reader and
   * isn't shown.
   */
  label: string;
  /**
   * The paper's color, as a hex color such as `#f4e6d0`. It is the same in light and dark, and it
   * isn't in the picture. Defaults to a light gray.
   * @default "#e5e5e5"
   * @claim "it isn't in the picture" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad picture > is 192 by 192 with a clear background and the pen's own color)
   */
  paper?: string | undefined;
  /** The words on the undo button. @default "Undo" */
  undoLabel?: string | undefined;
  /** The words on the button that finishes, such as "Send". @default "Done" */
  doneLabel?: string | undefined;
  /**
   * What was drawn is on its way. The lines stay on the paper, and can't be changed or sent again.
   * @claim "can't be changed or sent again" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad > can't be changed or sent again while it is busy)
   */
  busy?: boolean | undefined;
  /**
   * Called with the picture when the person finishes: a `data:image/png;base64,` address, 192 by
   * 192 pixels with a clear background. Return a promise and the pad is busy until it settles.
   * @claim "192 pixels with a clear background" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad picture > is 192 by 192 with a clear background and the pen's own color)
   * @claim "Return a promise and the pad is busy until it settles" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad > sends one picture however often Done is pressed, until it is answered)
   */
  onDone?: ((picture: string) => void | Promise<unknown>) | undefined;
  /** What is on the paper at first, such as what `onDrawingChange` last gave you. Blank paper and the brown pen otherwise. */
  defaultDrawing?: DrawingPadDrawing | undefined;
  /** Called with what is on the pad after a line, an undo or a change of pen. Keep it to put the drawing back later. */
  onDrawingChange?: ((drawing: DrawingPadDrawing) => void) | undefined;
  /**
   * Fills a place with a height of its own, such as a full-height sheet: the paper is the largest
   * square that leaves room for the pens and buttons, and never under 200 pixels.
   * @claim "never under 200 pixels" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad layout > fills a place with the largest paper that leaves room for the rest, never under 200)
   */
  fill?: boolean | undefined;
  /** Layout only: margins, width and grid placement. Appearance classes warn in development. */
  className?: string | undefined;
  /** The pad. */
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. The pad tells you what is on it: `onDrawingChange={setDrawing}`. */
  onChange?: { "Use onDrawingChange={(drawing) => save(drawing)}": never };
  /** Not a prop. The picture comes from Done: `onDone={send}`. */
  onSave?: { "Use onDone={(picture) => send(picture)}": never };
}

const pens: readonly { name: PenName; color: string }[] = [
  { name: "brown", color: "#71421d" },
  { name: "black", color: "#1e140e" },
  { name: "white", color: "#ffffff" },
  { name: "red", color: "#e0483b" },
  { name: "yellow", color: "#f5c33b" },
  { name: "green", color: "#4eac63" },
  { name: "blue", color: "#4a90d9" },
];

const blank: DrawingPadDrawing = { lines: [], pen: pens[0]!.color };

/** Paper to draw on with a finger, a pen or a mouse, with colored pens, undo and done.
 *
 * A line follows the finger, a tap leaves a dot, and a touch that starts on the paper never scrolls
 * the page. Undo takes the last line away, and so does the platform's undo shortcut while focus is in
 * the pad. Done gives you what was drawn as a small square picture with a clear background, and the
 * lines stay on the paper, so they are still there if sending it fails.
 *
 * The pad keeps its own lines. To keep them after it goes, save what `onDrawingChange` gives you and
 * pass it back as `defaultDrawing`. In a sheet, open the sheet at its full height and set `fill`.
 *
 * It names its pens and says how many lines there are in the person's own language, and in English
 * when it doesn't have theirs. Drawing takes a finger, a pen or a mouse, so offer another way
 * to the same end, such as choosing an emoji. Use `ImageField` instead when the person already has
 * the picture.
 *
 * @group Forms
 * @example
 * <DrawingPad label="Draw a reaction" doneLabel="Send" onDone={(picture) => send(picture)} />
 * @claim "A line follows the finger, a tap leaves a dot" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad > draws a line as the pointer moves, and a dot for a tap)
 * @claim "a touch that starts on the paper never scrolls" registry/ouro/components/ouro/drawing-pad/drawing-pad.touch.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.touch.test.tsx::draws with a finger and holds the page still)
 * @claim "so does the platform's undo shortcut" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad > undoes with the platform's shortcut after drawing)
 * @claim "the lines stay on the paper" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad > sends one picture however often Done is pressed, until it is answered)
 * @claim "pass it back as `defaultDrawing`" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad > comes back with its lines and its pen from what it last gave)
 * @claim "in the person's own language" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad > names its pens and counts its lines in the person's language)
 */
export function DrawingPad(props: DrawingPadProps): JSX.Element {
  const {
    label,
    paper = "#e5e5e5",
    undoLabel = "Undo",
    doneLabel = "Done",
    busy = false,
    onDone,
    defaultDrawing,
    onDrawingChange,
    fill = false,
    className,
    ref,
    onChange: onChangeHint,
    onSave: onSaveHint,
  } = props;
  const words = useDrawingWords();
  const [drawing, setDrawing] = useState(defaultDrawing ?? blank);
  const [sending, setSending] = useState(false);
  const off = busy || sending;
  const empty = drawing.lines.length === 0;
  const whyOff = empty ? words.lines(0) : undefined;

  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** What is on the pad, ahead of the render that shows it. */
  const current = useRef(drawing);
  /** The line being drawn, and the pointer drawing it. */
  const live = useRef<{ pointer: number; color: string; points: DrawingPoint[] } | undefined>(undefined);
  /** A picture is on its way, from the press and not only from the render after it. */
  const sent = useRef(false);
  const tell = useRef(onDrawingChange);
  useLayoutEffect(() => {
    tell.current = onDrawingChange;
  });

  const change = useCallback((next: DrawingPadDrawing) => {
    current.current = next;
    setDrawing(next);
    tell.current?.(next);
  },
  // Stryker disable next-line ArrayDeclaration: the callback reads only refs, so any constant list keeps it stable.
  []);

  /** Keeps the line being drawn, however it ended. */
  const finish = useCallback(() => {
    const line = live.current;
    if (!line) return;
    live.current = undefined;
    change({ ...current.current, lines: [...current.current.lines, { color: line.color, points: line.points }] });
  },
  // Stryker disable next-line ArrayDeclaration: it never changes, so any constant list keeps the first one.
  [change]);

  const paint = useCallback(() => {
    paintLines(canvas.current!, live.current ? [...current.current.lines, live.current] : current.current.lines);
  },
  // Stryker disable next-line ArrayDeclaration: the callback reads only refs, so any constant list keeps it stable.
  []);

  useLayoutEffect(paint, [paint, drawing]);

  useLayoutEffect(() => {
    const node = canvas.current!;
    const fit = () => {
      const side = Math.max(1, Math.round(node.clientWidth * window.devicePixelRatio));
      node.width = side;
      node.height = side;
      paint();
    };
    // It reports the first size before the first paint, when reading it costs no layout.
    return observeSize(node, fit);
  },
  // Stryker disable next-line ArrayDeclaration: it never changes, so any constant list runs this once.
  [paint]);

  // A line being drawn is kept when the pad goes or stops taking any.
  useEffect(finish, [off, finish]);
  // Stryker disable next-line ArrayDeclaration: it never changes, so any constant list runs this once.
  useLayoutEffect(() => finish, [finish]);

  // A control that turns off under the person's focus hands it on: to Done while it waits, and to the chosen pen once
  // there is nothing to undo.
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (!root.current!.contains(focused) || !focused!.matches(":disabled")) return;
    focusIn(root.current!, off ? doneButton : chosenPen);
  });

  const point = ({ clientX, clientY }: { clientX: number; clientY: number }): DrawingPoint => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (off || live.current || event.button !== 0) return;
    // Pressing the paper puts focus in the pad, where the undo shortcut is heard.
    if (!root.current!.contains(document.activeElement)) focusIn(root.current!, chosenPen);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer has already gone: what it drew is a dot.
    }
    live.current = { pointer: event.pointerId, color: current.current.pen, points: [point(event)] };
    paintLine(canvas.current!.getContext("2d")!, live.current);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const line = live.current;
    if (line?.pointer !== event.pointerId) return;
    const moves = event.nativeEvent.getCoalescedEvents();
    for (const move of moves.length > 0 ? moves : [event]) {
      const next = point(move);
      const last = line.points.at(-1)!;
      if (next.x === last.x && next.y === last.y) continue;
      line.points.push(next);
      paintLine(canvas.current!.getContext("2d")!, line, line.points.length - 2);
    }
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (live.current?.pointer === event.pointerId) finish();
  };

  const undo = () => {
    finish();
    change({ ...current.current, lines: current.current.lines.slice(0, -1) });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const held = detectPlatform() === "apple" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!held || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
    event.preventDefault();
    if (!off && (live.current || current.current.lines.length > 0)) undo();
  };

  const done = () => {
    finish();
    if (sent.current) return;
    const answer = onDone?.(drawingPicture(current.current.lines));
    // An app that answers at once never makes the pad wait.
    if (typeof answer?.then !== "function") return;
    sent.current = true;
    setSending(true);
    void Promise.resolve(answer).finally(() => {
      sent.current = false;
      setSending(false);
    });
  };

  const merged = useMergedRef(ref, root);
  const size = fill ? "fill" : "own";
  useAppearanceClassNameCheck(
    "DrawingPad",
    className,
    process.env.NODE_ENV !== "production" ? "remove the appearance class; DrawingPad owns its appearance" : /* istanbul ignore next @preserve -- production only */ String,
  );
  useDevWarnings(
    "DrawingPad",
    process.env.NODE_ENV !== "production"
      ? () => [
          !label && ["it has no name", '<DrawingPad label="Draw a reaction" />'],
          onChangeHint !== undefined && ["onChange is not a prop; use onDrawingChange", "<DrawingPad onDrawingChange={(drawing) => save(drawing)} />"],
          onSaveHint !== undefined && ["onSave is not a prop; use onDone", "<DrawingPad onDone={(picture) => send(picture)} />"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  return (
    <div ref={merged} role="group" aria-label={label} data-ouro="drawing-pad" data-slot="drawing-pad" className={cn(rootClass[size], className)} onKeyDown={onKeyDown}>
      <div data-slot="drawing-pad-paper-area" className={paperAreaClass[size]}>
        <canvas
          ref={canvas}
          role="img"
          lang={words.lang}
          aria-label={words.lines(drawing.lines.length)}
          data-slot="drawing-pad-paper"
          // A sheet round the pad leaves a drag on the paper to it.
          data-base-ui-swipe-ignore=""
          className={paperClass[size]}
          style={{ backgroundColor: paper }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onLostPointerCapture={onPointerEnd}
          // The press has already put focus where it belongs.
          onMouseDown={(event) => event.preventDefault()}
        />
      </div>
      <div data-slot="drawing-pad-pens" className={pensClass}>
        {pens.map(({ name, color }) => (
          <button
            key={name}
            type="button"
            lang={words.lang}
            aria-label={words[name]}
            aria-pressed={drawing.pen === color}
            disabled={off}
            aria-busy={off || undefined}
            data-slot="drawing-pad-pen"
            data-ouro-control="drawing-pad"
            data-ouro-part="pen"
            className={penClass}
            onClick={() => change({ ...current.current, pen: color })}
          >
            <span data-slot="drawing-pad-disc" className={discClass} style={{ backgroundColor: color }} />
          </button>
        ))}
      </div>
      <div data-slot="drawing-pad-actions" className={actionsClass}>
        <Button variant="plain" tone="secondary" disabled={off || empty} aria-description={whyOff} onClick={undo}>
          <span data-slot="drawing-pad-undo-label" className="text-muted-foreground">{undoLabel}</span>
        </Button>
        <Button className="grow" data-ouro-drawing-pad-done="" disabled={empty} aria-description={whyOff} loading={off} loadingLabel={words.loading} onClick={done}>
          {doneLabel}
        </Button>
      </div>
    </div>
  );
}

const doneButton = "[data-ouro-drawing-pad-done]";
/** The pen the next line is drawn with, when it is one of the pad's own. */
const chosenPen = "[data-ouro-part=pen][aria-pressed=true]";

/** Puts focus on a control of the pad, and leaves the page where it is. */
function focusIn(pad: HTMLElement, control: string) {
  pad.querySelector<HTMLElement>(control)?.focus({ preventScroll: true });
}
