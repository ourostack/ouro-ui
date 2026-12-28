"use client";

import { flushSync } from "react-dom";
import {
  Children,
  createContext,
  isValidElement,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { devThrow } from "@/registry/ouro/lib/ouro/dev";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { rubberband, spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { finishSlides, useSlide } from "@/registry/ouro/components/ouro/resizable/resizable-parts";
import { useKeyboardScrollable } from "@/registry/ouro/lib/ouro/use-keyboard-scrollable";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import {
  clampSize,
  fitSizes,
  gripClass,
  groupClass,
  handleClass,
  cachedSavedText,
  initialSizes,
  KEY_STEP,
  limits,
  panelClass,
  notifySavedText,
  parseSaved,
  sameContent,
  storageKey,
  subscribeSavedText,
  type PanelLimits,
} from "@/registry/ouro/components/ouro/resizable/resizable-styles";

/** Which way the panels sit: `horizontal` side by side, `vertical` stacked. */
export type ResizableOrientation = "horizontal" | "vertical";

const orientations: readonly ResizableOrientation[] = ["horizontal", "vertical"];

const panelFix = '<ResizablePanelGroup><ResizablePanel label="Files">…</ResizablePanel><ResizableHandle /><ResizablePanel label="Editor">…</ResizablePanel></ResizablePanelGroup>';

/** What a panel reads of its group: it leaves out the limits and labels, so a length that only the handles need does not render the panels. */
interface PanelGroupState {
  orientation: ResizableOrientation;
  sizes: number[];
  ids: string[];
  /** Which panels are giving way because the group is narrower than their `yieldBelow`. */
  yielded: boolean[];
  /** Which panels are hidden but still laid out, sliding out. */
  kept: boolean[];
  /** A kept panel's slide out has ended: the group lays it out of the row. */
  release: (index: number) => void;
}

interface GroupState extends PanelGroupState {
  handleLabel: string;
  panels: PanelLimits[];
  labels: string[];
  /** Shows sizes during a drag, without reporting or saving them. */
  preview: (sizes: number[]) => void;
  /** Sets sizes the user settled on: reports them with `onLayout` and saves them with `autoSaveId`. */
  commit: (sizes: number[]) => void;
  setResizing: (resizing: boolean) => void;
}

const PanelContext = createContext<PanelGroupState | null>(null);
const GroupContext = createContext<GroupState | null>(null);

/**
 * Where a direct child of the group sits: a panel's index, or the index of the panel before a handle (-1 when misplaced).
 *
 * @claim "Where a direct child of the" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > is a focusable separator for the panel before it)
 * @claim "Where a direct child of the" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable development messages > renders horizontal for an unknown orientation and skips a misplaced handle)
 */
const ItemContext = createContext<number | undefined>(undefined);

/** Props shared by `Resizable` and `ResizablePanelGroup`. */
export interface ResizableGroupProps {
  /** `horizontal` puts the panels side by side; `vertical` stacks them (give the group a height). @default "horizontal" */
  orientation?: ResizableOrientation | (string & { 'Use "horizontal" or "vertical"': never }) | undefined;
  /**
   * Saves the layout in localStorage under this id and restores it on the next visit,
   * after hydration (the server renders the default sizes). Storage that is unavailable
   * or full is ignored.
   */
  autoSaveId?: string | undefined;
  /**
   * Called with every panel's size, in percent, when the user finishes a drag or presses a key on a handle.
   *
   * @claim "Called with every panel's size, in" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > resizes with the arrow keys, Home, End and Enter)
   * @claim "Called with every panel's size, in" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > resizes when dragged with a pointer, within the panels' limits)
   */
  onLayout?: ((sizes: number[]) => void) | undefined;
  /**
   * Each handle's accessible name; `{panel}` is the label of the panel before it. @default "Resize {panel}"
   *
   * @claim "Each handle's accessible name; `{panel}` is" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > is a focusable separator for the panel before it)
   * @claim "Each handle's accessible name; `{panel}` is" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > shares the space left over between panels without a defaultSize)
   */
  handleLabel?: string | undefined;
  /** With a pair of panels: when the group itself grows or shrinks (a window or neighbouring pane opening or closing), the first panel keeps its width in px and the second takes the change, up to the first's maxSize; a wider group does not raise it to minSize. A drag still sets the percent. @default false */
  holdFirst?: boolean | undefined;
  /** Layout only: the group fills its container; give it a size (`h-96`) or margins. Appearance classes warn in development. */
  className?: string | undefined;

  /** Not a prop. Ouro UI names it `orientation`: `<Resizable orientation="vertical">`. */
  direction?: { 'Use orientation="horizontal" or orientation="vertical"': never };
}

/** Props for {@link ResizablePanelGroup}. */
export interface ResizablePanelGroupProps extends ResizableGroupProps {
  /**
   * `ResizablePanel` elements with a `ResizableHandle` between each pair, as direct children.
   *
   * @claim "`ResizablePanel` elements with a `ResizableHandle` between" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > lays panels side by side at their default sizes with a handle between)
   */
  children: ReactNode;
}

// Children are told apart by their props, not only by their type: across a Server Component
// boundary a client component's element can arrive with a lazy type that is not the
// component itself. A panel always has its string `label`; a handle never has one.
const isPanel = (child: unknown): child is ReactElement<ResizablePanelProps> =>
  isValidElement(child) &&
  (child.type === ResizablePanel || (child.type !== ResizableHandle && typeof (child.props as { label?: unknown }).label === "string"));
/** A child that is surely neither a panel nor a handle: text or an HTML element. Any other element counts as a handle. */
const isStray = (child: unknown) => !isValidElement(child) || typeof child.type === "string";

function useByContent<T>(value: T): T {
  const [held, setHeld] = useState(value);
  if (sameContent(held, value)) return held;
  // Stryker disable next-line CallExpression: holding the new value only keeps its identity steady across renders; the sizes it yields are the same.
  setHeld(value);
  return value;
}

/**
 * The group behind `Resizable` and `ResizablePanelGroup`; `owner` names it in dev messages.
 *
 * @internal
 */
export function ResizableGroupFrame({
  owner,
  orientation: orientationProp = "horizontal",
  autoSaveId,
  onLayout,
  handleLabel = "Resize {panel}",
  className,
  children,
  direction,
  holdFirst = false,
}: ResizablePanelGroupProps & { owner: string }): JSX.Element {
  const orientation = orientations.includes(orientationProp as ResizableOrientation) ? (orientationProp as ResizableOrientation) : "horizontal";
  const items = Children.toArray(children);
  const panelElements = items.filter(isPanel);
  // The group's own length along its axis, so a panel can give way by the room it has, not the window's.
  const [length, setLength] = useState<number | null>(null);
  // A panel with `keepsRoom` that hides keeps its room until its slide out ends, so the others reflow once, after it has left.
  const [kept, setKept] = useState<boolean[]>([]);
  const [asked, setAsked] = useState<boolean[]>([]);
  const askedNow = panelElements.map(({ props }) => props.hidden === true);
  if (askedNow.length !== asked.length || askedNow.some((h, i) => h !== asked[i])) {
    setAsked(askedNow);
    // Stryker disable next-line ConditionalExpression,LogicalOperator: a panel kept without a slide running is released by the effect in ResizablePanel before it is drawn again.
    setKept(askedNow.map((h, i) => h && asked[i] === false && panelElements[i]!.props.keepsRoom === true && panelElements[i]!.props.instant !== true));
  }
  // Stryker disable next-line ArrowFunction,ArrayDeclaration: releasing the other kept panels with this one shows the same layout in a browser, as a test with two panels showed; `setKept` is stable, so the dependencies only decide when the callback is made again.
  const release = useCallback((index: number) => setKept((now) => now.map((k, i) => k && i !== index)), []);
  const panels: PanelLimits[] = panelElements.map(({ props }, index) => {
    const minSize = Math.max(props.minSize ?? 10, props.minPx && length ? Math.min(100, (props.minPx * 100) / length) : 0);
    return {
      defaultSize: props.defaultSize,
      minSize,
      maxSize: Math.max(props.maxSize ?? 100, minSize),
      collapsible: props.collapsible === true,
      yieldBelow: props.yieldBelow,
      hidden: props.hidden === true && kept[index] !== true,
    };
  });
  const stablePanels = useByContent(panels);
  const defaults = useMemo(() => initialSizes(stablePanels), [stablePanels]);
  const defined = panels.filter((panel) => panel.defaultSize !== undefined);
  const definedSum = defined.reduce((sum, panel) => sum + panel.defaultSize!, 0);

  useAppearanceClassNameCheck(
    owner,
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; style the content you put in the panels`
      : /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    owner,
    process.env.NODE_ENV !== "production"
      ? () => [
          direction !== undefined && ["direction is not a prop", `<${owner} orientation="${String(direction)}">`],
          orientation !== orientationProp && [
            `orientation="${String(orientationProp)}" is not an orientation; use "horizontal", "vertical"`,
            /col|vert|^y$/i.test(String(orientationProp)) ? `<${owner} orientation="vertical">` : `<${owner} orientation="horizontal">`,
          ],
          panels.length < 2 && [
            "it needs at least two panels",
            `<${owner}><ResizablePanel label="Files">…</ResizablePanel><ResizablePanel label="Editor">…</ResizablePanel></${owner}>`,
          ],
          (defined.length === panels.length ? Math.abs(definedSum - 100) > 0.01 : definedSum > 100) && [
            `the defaultSize values add up to ${definedSum}, not 100`,
            '<ResizablePanel label="…" defaultSize={30}> and leave one panel without defaultSize to take the rest',
          ],
          items.some(isStray) && [
            "its children must be ResizablePanel and ResizableHandle elements",
            "move other content inside a <ResizablePanel>",
          ],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const groupId = useId();
  const ids = panelElements.map(({ props }, index) => props.id ?? `${groupId}panel-${index}`);
  const labels = panelElements.map(({ props }) => props.label);

  // The saved layout is read as its raw text (a stable snapshot) after hydration, so the
  // server's default sizes match the first client render.
  const subscribeSaved = useCallback((onChange: () => void) => subscribeSavedText(autoSaveId, onChange), [autoSaveId]);
  const savedText = useSyncExternalStore(
    subscribeSaved,
    () => cachedSavedText(autoSaveId),
    () => null,
  );
  // `null` is the saved or default sizes; a layout for another number of panels is ignored.
  const [own, setOwn] = useState<number[] | null>(null);
  // Fitted every render: a group that narrows raises a minPx panel's minSize past the size it had.
  const sizes = fitSizes(own?.length === panels.length ? own : (parseSaved(savedText, panels) ?? defaults), panels);
  const [resizing, setResizing] = useState(false);
  // A drag selects no text: the selection starts are refused for as long as it lasts, and one already made is cleared. `user-select`
  // inherits, so setting it on the group restyled every element inside for each press and release.
  useEffect(() => {
    if (!resizing) return;
    const frameElement = frame.current;
    /* istanbul ignore next @preserve -- the frame is mounted whenever a drag has started; the guard only satisfies the type */
    // Stryker disable next-line ConditionalExpression: the frame is mounted whenever a drag has started, so the guard only satisfies the type.
    if (!frameElement) return;
    /* istanbul ignore next @preserve -- a window with a document always has a selection; the optional call only satisfies the type */
    // Stryker disable next-line OptionalChaining: a window with a document always has a selection; the optional call only satisfies the type.
    window.getSelection()?.removeAllRanges();
    const refuse = (event: Event) => event.preventDefault();
    const doc = frameElement.ownerDocument;
    doc.addEventListener("selectstart", refuse);
    return () => doc.removeEventListener("selectstart", refuse);
  }, [resizing]);
  const frame = useRef<HTMLDivElement>(null);
  // Only a panel with a minPx or a yieldBelow reads the length.
  const usesLength = panelElements.some(({ props }) => Boolean(props.minPx) || props.yieldBelow !== undefined);
  // Stryker disable next-line BooleanLiteral,ObjectLiteral: the effect below sets sizes, panels and on after every render, before the observer first reports; the other fields read as unset either way.
  const held = useRef({ length: null as number | null, sizes, panels, on: false, usesLength, anchor: null as { size: number; px: number } | null });
  useLayoutEffect(() => {
    held.current.usesLength = usesLength;
    held.current.sizes = sizes;
    held.current.panels = panels;
    held.current.on = holdFirst && panels.length === 2;
  });
  // A panel that gives way below a length has given way in the first frame drawn: the observer's first report comes after
  // that frame is laid out, so the group's content length is read once before it, when a panel yields by length.
  // The observer's reports stay the only length holdFirst rescales from, so this read is one nothing else follows.
  useLayoutEffect(() => {
    // Stryker disable next-line ConditionalExpression,EqualityOperator: with no panel that yields, nothing is drawn by the length, so the guard only skips a layout read.
    if (!held.current.panels.some((panel) => panel.yieldBelow !== undefined)) return;
    const element = frame.current!;
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const [first, last] = orientation === "horizontal" ? (["Left", "Right"] as const) : (["Top", "Bottom"] as const);
    const edges = [`padding${first}`, `padding${last}`, `border${first}Width`, `border${last}Width`] as const;
    const content = (orientation === "horizontal" ? box.width : box.height) - edges.reduce((sum, edge) => sum + parseFloat(style[edge]), 0);
    setLength(content);
  }, [orientation]);
  useEffect(() => {
    const element = frame.current!;
    // The observer reports once on observe, so it follows the length from there.
    const observer = new ResizeObserver((entries) => {
      for (const { contentRect } of entries) {
        const next = orientation === "horizontal" ? contentRect.width : contentRect.height;
        const hold = held.current;
        const was = hold.length;
        hold.length = next;
        // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: a zero length leaves the same sizes and anchor either way, and a change under half a pixel rescales to the same width from the anchor's px, so neither guard shows.
        if (!(hold.on && was && next > 0 && Math.abs(was - next) >= 0.5)) {
          if (hold.usesLength) setLength(next);
        } else {
          const first = hold.panels[0]!;
          // The first panel's px is kept apart from its clamped size: scaling the size itself loses the width once a narrow
          // window clamps it, and the panel came back smaller than it left. A size set by anyone else re-anchors it.
          const px = hold.anchor && Math.min(hold.anchor.size, first.maxSize) === hold.sizes[0] ? hold.anchor.px : (hold.sizes[0]! * was) / 100;
          const size = Math.min(first.maxSize, (px * 100) / next);
          hold.anchor = { size, px };
          // Read again before the next render, so two reports in one frame do not scale from a stale size.
          hold.sizes = [size, 100 - size];
          // Flushed in the observer's frame: a render queued from it is painted a frame late, with the old share.
          const sizes = hold.sizes;
          flushSync(() => {
            // Stryker disable next-line ConditionalExpression: setOwn renders the group in this same flush, so a length no panel reads changes nothing observable
            if (hold.usesLength) setLength(next);
            setOwn(sizes);
          });
        }
      }
    });
    observer.observe(element);
    // Stryker disable next-line ArrowFunction: disconnecting only releases the observer on unmount, which no test can observe
    return () => observer.disconnect();
  }, [orientation]);
  // Stryker disable next-line ConditionalExpression,LogicalOperator: an unset yieldBelow compares false and an unmeasured length is null, which compares false too, so each guard only short-circuits
  const yielded = useByContent(panels.map((panel) => panel.hidden || (panel.yieldBelow !== undefined && length !== null && length < panel.yieldBelow)));

  // Compared by content, so a re-render with the same panels hands the context the same objects
  // and a memoized child reading it is not walked again.
  const stableSizes = useByContent(sizes);
  const stableLabels = useByContent(labels);
  const stableIds = useByContent(ids);
  const onLayoutRef = useRef(onLayout);
  useEffect(() => {
    onLayoutRef.current = onLayout;
  });
  // A drag writes each size to a custom property on the group (`--ouro-split-<panel>`), which the panels read for their
  // flexGrow, so a move of the drag sets no React state and renders nothing. A size that crosses zero (a panel
  // collapsing) or a cancel goes through state, and a release or any new size clears the properties.
  // Stryker disable next-line BooleanLiteral: preview reads this only after a setResizing call sets it (a move follows the press's setResizing(true), a cancel follows the release's setResizing(false)), so its first value is never read.
  const dragging = useRef(false);
  const clearSplit = useCallback(
    (shown: number[]) => {
      // Called from a layout effect of the group and from a handle's release, both while the frame is mounted.
      const element = frame.current!;
      const handles = element.querySelectorAll(":scope > [role=separator]");
      shown.forEach((size, i) => {
        element.style.removeProperty(`--ouro-split-${i}`);
        handles[i]?.setAttribute("aria-valuenow", String(Math.round(size)));
      });
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; clearSplit reads only refs, so any constant dependency list keeps the same callback for the group's life.
    [],
  );
  const setDragging = useCallback(
    (on: boolean) => {
      dragging.current = on;
      // A press finds no property left from the last drag, which its release cleared, so clearing on both is the same.
      clearSplit(held.current.sizes);
      setResizing(on);
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; clearSplit and setResizing keep one identity for the group's life, so [] and [clearSplit, setResizing] keep the same callback.
    [clearSplit, setResizing],
  );
  const preview = useCallback(
    (latest: number[]) => {
      // Called from a handle's pointer events, which fire only while the frame is mounted.
      const element = frame.current!;
      const shown = held.current.sizes;
      if (!dragging.current || latest.length !== shown.length || latest.some((size, i) => (size === 0) !== (shown[i] === 0))) {
        setOwn(latest);
        return;
      }
      const handles = element.querySelectorAll(":scope > [role=separator]");
      latest.forEach((size, i) => {
        element.style.setProperty(`--ouro-split-${i}`, String(size));
        handles[i]?.setAttribute("aria-valuenow", String(Math.round(size)));
      });
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; preview reads only refs and a state setter, so any constant dependency list keeps the same callback for the group's life.
    [setOwn],
  );
  useLayoutEffect(() => clearSplit(stableSizes), [stableSizes, clearSplit]);
  const commit = useCallback(
    (next: number[]) => {
      // A size the user settled on is theirs even when it equals the clamped one the anchor would explain.
      held.current.anchor = null;
      setOwn(next);
      onLayoutRef.current?.(next);
      if (!autoSaveId) return;
      try {
        const serialized = JSON.stringify(next);
        localStorage.setItem(storageKey(autoSaveId), serialized);
        notifySavedText(autoSaveId, serialized);
      } catch {
        // Storage is unavailable or full: the layout still applies for this visit.
      }
    },
    [autoSaveId, setOwn],
  );
  const panelState = useMemo<PanelGroupState>(
    () => ({ orientation, sizes: stableSizes, ids: stableIds, yielded, kept, release }),
    [orientation, stableSizes, stableIds, yielded, kept, release],
  );
  const state = useMemo<GroupState>(
    () => ({
      ...panelState,
      handleLabel,
      panels: stablePanels,
      labels: stableLabels,
      preview,
      commit,
      setResizing: setDragging,
    }),
    [panelState, handleLabel, stablePanels, stableLabels, preview, commit, setDragging],
  );

  let panelIndex = -1;
  const placed = items.map((child, position) => {
    if (isPanel(child)) panelIndex++;
    const index = isPanel(child)
      ? panelIndex
      : // A handle needs a panel before and after it.
        !isStray(child) && panelIndex >= 0 && items.slice(position + 1).some(isPanel)
        ? panelIndex
        : -1;
    return (
      <ItemContext.Provider key={(child as ReactElement).key ?? position} value={index}>
        {child}
      </ItemContext.Provider>
    );
  });

  return (
    <PanelContext.Provider value={panelState}>
      <GroupContext.Provider value={state}>
        <div
          data-slot="resizable-panel-group"
          ref={frame}
          data-ouro="resizable"
          data-orientation={orientation}
          // Stryker disable next-line StringLiteral: the attribute is a presence flag; its value is never read
          data-ouro-resizing={resizing ? "" : undefined}
          className={cn(groupClass[orientation], className)}
        >
          {placed}
        </div>
      </GroupContext.Provider>
    </PanelContext.Provider>
  );
}

/**
 * A group of panels with handles you place yourself, shadcn's shape: `ResizablePanel` and
 * `ResizableHandle` elements as direct children.
 *
 * Use `Resizable` instead, which puts a handle between each pair of panels for you; reach
 * for this only when a handle needs its own label.
 *
 * @group Layout
 * @see https://ui.ouroboros.bot/docs/resizable
 *
 * @example
 * <ResizablePanelGroup orientation="vertical" autoSaveId="preview">
 *   <ResizablePanel label="Preview" defaultSize={60}>…</ResizablePanel>
 *   <ResizableHandle aria-label="Resize the preview" />
 *   <ResizablePanel label="Console">…</ResizablePanel>
 * </ResizablePanelGroup>
 */
export function ResizablePanelGroup(props: ResizablePanelGroupProps): JSX.Element {
  return <ResizableGroupFrame {...props} owner="ResizablePanelGroup" />;
}

/** Props for {@link ResizablePanel}. */
export interface ResizablePanelProps {
  /**
   * Names the panel; the handle after it is called "Resize {label}" for screen readers. It is always required.
   *
   * @claim "It is always required" registry/ouro/components/ouro/resizable/resizable.test-d.ts verify:fileLine(registry/ouro/components/ouro/resizable/resizable.test-d.ts, /@ts-expect-error\slabel\sis\srequired\./)
   */
  label: string;
  /** The starting size, in percent of the group. Panels without one share what is left. */
  defaultSize?: number | undefined;
  /**
   * The smallest size a drag or key can give the panel, in percent. @default 10
   *
   * @claim "The smallest size a drag or" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > resizes when dragged with a pointer, within the panels' limits)
   * @claim "The smallest size a drag or" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:fileLine(registry/ouro/components/ouro/resizable/resizable.test.tsx, /\/\/\sIt\sstops\sat\sminSize\./)
   */
  minSize?: number | undefined;
  /** The room in px the panel keeps along the group's axis: a saved layout or a narrow group leaves it this wide or more, and a drag or key stops at it. Needs the group measured, so a drag's limit applies from the first layout. */
  minPx?: number | undefined;
  /**
   * The largest size a drag or key can give the panel, in percent. @default 100
   *
   * @claim "The largest size a drag or" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > resizes when dragged with a pointer, within the panels' limits)
   * @claim "The largest size a drag or" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:fileLine(registry/ouro/components/ouro/resizable/resizable.test.tsx, /maxSize=\{60\}/)
   */
  maxSize?: number | undefined;
  /**
   * Lets a drag or key take the panel all the way to 0, closing it. Below `minSize` it snaps: to 0 at or under half of `minSize`, else to `minSize`. @default false
   *
   * @claim "Lets a drag or key take the panel all the way to 0" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > lets the keys take a collapsible panel to 0 and back, and Home to 0)
   * @claim "Below `minSize` it snaps" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > snaps a drag that lands under a collapsible panel's minSize to 0 or to minSize, by half)
   * @claim "Below `minSize` it snaps" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > keeps a panel that is not collapsible at its minSize, on either side of a handle)
   */
  collapsible?: boolean | undefined;
  /**
   * The group's length in px (its width, or its height when stacked) under which this panel gives way: it is hidden, its handle goes with it, and the other panels share its room.
   * This panel gives way before another drops under its `minSize`. The panel returns when the group is wide enough again. Leave it out and the panel always shows.
   */
  yieldBelow?: number | undefined;
  /**
   * Hides the panel, with its handle, and gives its room to the others: a sidebar's toggle. The panel slides out and back
   * on transforms only (the group lays out once, then the frames are the compositor's), and it stays still under reduced motion.
   */
  hidden?: boolean | undefined;
  /** With `hidden`: the panel keeps its room while it slides out, and the others reflow once, after it has left, not in the first frame. */
  keepsRoom?: boolean | undefined;
  /** Pass it in the render where `hidden` changes because the layout changed (a fold when the room narrows) rather than because the person asked. */
  instant?: boolean | undefined;
  /**
   * How long the panel's slide takes when `hidden` changes, as a CSS time or a token (`var(--ouro-duration-slow)`). Leave it out,
   * or give a value that does not read as a time, and the slide takes `--ouro-duration-column`, as a pane sliding in from an edge does.
   */
  slideDuration?: string | undefined;
  /** The easing of that slide, as a CSS easing or a token (`var(--ouro-ease-in-out)`). Leave it out and it is `--ouro-ease-column`. */
  slideEase?: string | undefined;
  /**
   * With `hidden`: the panel settles in from this far, in px or a token (`var(--ouro-…)`), fading in as it comes, and fades out where
   * it is, over the others that have already taken its room, so it stays inside the row's edge and the others take its room at once. A hide
   * or show that interrupts it goes back from where the panel is drawn. Under reduced motion it only fades. Leave it out and the
   * panel slides the whole way past the row's edge.
   */
  slideTravel?: string | undefined;
  /**
   * With `hidden`: called once the panel is out of view, when its motion out has ended, or at once when it hides without a motion.
   * @claim "called once the panel is out of view" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable slide > with a slideTravel > tells the app once the panel is out of view, and not before its motion out has ended)
   * @claim "or at once when it hides without a motion" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable slide > with a slideTravel > tells the app at once when the panel starts hidden, and under reduced motion once it has faded)
   */
  onHidden?: (() => void) | undefined;
  /** The panel's id, which the handle's `aria-controls` points at. One is made up when you leave it out. */
  id?: string | undefined;
  /** Layout only: padding (`p-4`). Appearance classes warn in development. */
  className?: string | undefined;
  /** The panel's content. It scrolls when it is larger than the panel. */
  children?: ReactNode;
}

/**
 * One resizable area of a `Resizable` (or `ResizablePanelGroup`), sized in percent of the
 * group. Its content scrolls when it does not fit. Its focus ring is drawn over the content,
 * so a header that sticks to the top of the panel never hides an edge of it.
 *
 * Use it only as a direct child of `Resizable` or `ResizablePanelGroup`; a fixed layout
 * needs a plain grid instead.
 *
 * @group Layout
 * @see https://ui.ouroboros.bot/docs/resizable
 * @claim "Its focus ring is drawn over the content" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::ResizablePanel > draws its focus ring whole over content that sticks to an edge, and leaves the pointer to the content)
 * @example
 * <ResizablePanel label="Files" defaultSize={25} minSize={15}>
 *   <FileTree />
 * </ResizablePanel>
 */
export function ResizablePanel(props: ResizablePanelProps): JSX.Element {
  // The group reads defaultSize, minSize, maxSize and id from the element's props.
  const { label, className, children } = props;
  const group = useContext(PanelContext);
  const index = useContext(ItemContext);
  if (!group || index === undefined) {
    devThrow(
      "ResizablePanel",
      "must be a direct child of <ResizablePanelGroup> or <Resizable>",
      process.env.NODE_ENV !== "production" ? panelFix : /* istanbul ignore next @preserve -- production only */ "",
    );
  }
  useAppearanceClassNameCheck(
    "ResizablePanel",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; style the content you put in the panels`
      : /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ResizablePanel",
    process.env.NODE_ENV !== "production"
      ? () => [!label && ["label is required; it names the handle that resizes the panel", '<ResizablePanel label="Files">']]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const scrollRef = useKeyboardScrollable<HTMLDivElement>(true);
  // A collapsed panel (size 0) takes no room and is inert, so its content cannot take focus; its scroll box is hidden (panelClass).
  const collapsed = group.sizes[index] === 0;
  const yielded = group.yielded[index] === true;
  const hidden = props.hidden === true;
  const panel = useRef<HTMLDivElement>(null);
  const { release } = group;
  // Stryker disable next-line ArrowFunction,ArrayDeclaration: when the slide ends, the effect below releases the room too, one frame later at most.
  const left = useCallback(() => release(index), [release, index]);
  const slide = useSlide(panel, hidden, { duration: props.slideDuration, ease: props.slideEase, travel: props.slideTravel }, props.instant === true, props.keepsRoom === true ? left : undefined, props.onHidden);
  const kept = group.kept[index] === true;
  useEffect(() => {
    if (kept && !slide.leaving) release(index);
  }, [kept, slide.leaving, release, index]);
  const away = yielded && !slide.leaving;
  // The panel is the flex item the group sizes; its scroll box fills it and takes the app's className (padding) and ref.
  // The focus ring is a sibling drawn over the scroll box, so content that sticks to an edge inside it never covers it.
  return (
    <div
      data-slot="resizable-panel"
      ref={panel}
      id={group.ids[index]}
      data-ouro="resizable-panel"
      data-collapsed={collapsed ? "" : undefined}
      data-yielded={yielded ? "" : undefined}
      inert={collapsed || yielded}
      style={{ flexGrow: `var(--ouro-split-${index}, ${group.sizes[index]})`, flexShrink: 1, flexBasis: 0, ...(group.orientation === "horizontal" ? { minWidth: props.minPx } : { minHeight: props.minPx }), display: away ? "none" : undefined, ...slide.style }}
      className="relative box-border flex min-h-0 min-w-0 flex-col"
    >
      <div
        data-slot="resizable-panel-content"
        ref={scrollRef}
        // A panel whose content overflows is a tab stop (useKeyboardScrollable), so it is a control.
        data-ouro-control="resizable"
        data-ouro-part="panel"
        className={cn(panelClass, className)}
      >
        {children}
      </div>
      <span
        data-slot="resizable-panel-focus-ring"
        aria-hidden="true"
        data-resizable-focus-ring=""
        className="pointer-events-none absolute inset-0 z-2 hidden rounded-[inherit] outline-ring -outline-offset-2 peer-focus-visible:block peer-focus-visible:outline-2 peer-focus-visible:outline-solid"
      />
    </div>
  );
}

/** Props for {@link ResizableHandle}. */
export interface ResizableHandleProps {
  /** This handle's accessible name, in place of the group's `handleLabel` ("Resize Files"). */
  "aria-label"?: string | undefined;

  /**
   * Not a prop. The handle always shows its grip: `<ResizableHandle />`.
   *
   * @claim "The handle always shows its grip" registry/ouro/components/ouro/resizable/resizable.test-d.ts verify:fileLine(registry/ouro/components/ouro/resizable/resizable.test-d.ts, /\{\swithHandle:\strue\s\}>\(\)\.not\.toExtend<ResizableHandleProps>/)
   */
  withHandle?: { 'The handle always shows its grip; remove withHandle': never };
}

/**
 * The draggable line between two panels in a `ResizablePanelGroup`, a focusable window
 * splitter (`role="separator"`) for the panel before it. Drag it, or focus it and use the
 * arrow keys (10% a press), Home and End (that panel's smallest and largest size) and
 * Enter (collapse the panel to its smallest size and back; a `collapsible` panel's smallest
 * is 0). It has a 44px hit area on touch screens.
 *
 * Dragged past the end of its range, the handle follows with resistance and springs back on release.
 *
 * Use `Resizable` instead, which places these for you.
 *
 * @group Layout
 * @see https://ui.ouroboros.bot/docs/resizable
 *
 * @example
 * <ResizableHandle />
 * <ResizableHandle aria-label="Resize the preview" />
 * @claim "Dragged past the end of its range" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > stretches the handle with resistance past the end of its range, and springs it back on release)
 * @claim "The draggable line between two panels" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > gives the handle a hit area wider than its line)
 * @claim "It has a 44px hit area on touch screens" registry/ouro/components/ouro/resizable/resizable.tsx verify:fileLine(registry/ouro/components/ouro/resizable/resizable.tsx, /<TouchTarget/)
 * @claim "a `collapsible` panel's smallest is 0" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > lets the keys take a collapsible panel to 0 and back, and Home to 0)
 */
export function ResizableHandle(props: ResizableHandleProps): JSX.Element | null {
  return <ResizableHandleBody {...props} />;
}

const ResizableHandleBody = memo(function ResizableHandleBody({ "aria-label": ariaLabel, withHandle }: ResizableHandleProps): JSX.Element | null {
  const group = useContext(GroupContext);
  const index = useContext(ItemContext);
  if (!group || index === undefined) {
    devThrow(
      "ResizableHandle",
      "must be a direct child of <ResizablePanelGroup>",
      process.env.NODE_ENV !== "production" ? panelFix : /* istanbul ignore next @preserve -- production only */ "",
    );
  }
  useDevWarnings(
    "ResizableHandle",
    process.env.NODE_ENV !== "production"
      ? () => [
          withHandle !== undefined && ["withHandle is not a prop; the handle always shows its grip", "<ResizableHandle />"],
          index < 0 && [
            "it must sit between two panels",
            '<ResizablePanel label="A">…</ResizablePanel><ResizableHandle /><ResizablePanel label="B">…</ResizablePanel>',
          ],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  // The size before Enter collapsed the panel, to restore on the next Enter.
  const restore = useRef<number | undefined>(undefined);
  // Stryker disable next-line StringLiteral: an empty initial state selects the same resting class as "rest".
  const [interaction, setInteraction] = useState<"rest" | "drag" | "released">("rest");
  const drag = useRef<{ pointerId: number; start: number; across: number; taken: boolean; sizes: number[]; pixels: number; latest: number[]; flip: boolean; overshoot: number; resistance: number } | undefined>(undefined);
  // Chromium starts a fling when a fast touch drag ends, whatever `touch-action` says, and
  // the tap that stops a fling gets no click. A drag whose touch moves were taken starts
  // none. The moves are taken only once the finger has gone further across the handle than
  // along it: before that the browser may still take the touch for a scroll. The listener
  // must not be passive, which React's are.
  const target = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();
  // The handle's stretch past an end, in px, and the spring bringing it back.
  // Stryker disable next-line ObjectLiteral: `write` sets the offset before `springBack` reads it, so its first value is never read
  const stretch = useRef<{ offset: number; settle?: SpringHandle | undefined }>({ offset: 0 });
  const write = (offset: number) => {
    stretch.current.offset = offset;
    // The handle is set before any pointer event can reach `write`.
    const handle = target.current!;
    handle.style.translate = offset === 0 ? "" : handle.getAttribute("aria-orientation") === "vertical" ? `${offset}px 0px` : `0px ${offset}px`;
  };
  const springBack = () => {
    const now = stretch.current;
    now.settle?.stop();
    // Stryker disable next-line ConditionalExpression: springing from 0 to 0 draws nothing, so the early return only saves the call
    if (now.offset === 0) return;
    now.settle = spring({ from: now.offset, to: 0, element: target.current, reduced, onUpdate: write });
  };
  const hold = useCallback((element: HTMLDivElement) => {
    target.current = element;
    const take = (event: TouchEvent) => {
      if (drag.current?.taken && event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", take, { passive: false });
    return () => element.removeEventListener("touchmove", take);
  }, []);
  if (index < 0 || group.yielded[index] || group.yielded[index + 1]) return null;

  const { orientation, sizes, panels, labels, ids, handleLabel, preview, commit, setResizing } = group;
  const horizontal = orientation === "horizontal";
  const size = sizes[index]!;
  const range = limits(sizes, index, panels);
  const rtl = (element: Element) => horizontal && getComputedStyle(element).direction === "rtl";

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const flip = rtl(event.currentTarget);
    const grow = horizontal ? (flip ? "ArrowLeft" : "ArrowRight") : "ArrowDown";
    const shrink = horizontal ? (flip ? "ArrowRight" : "ArrowLeft") : "ArrowUp";
    let target: number;
    if (event.key === grow) target = size + KEY_STEP;
    else if (event.key === shrink) target = size - KEY_STEP;
    else if (event.key === "Home") target = range.min;
    else if (event.key === "End") target = range.max;
    else if (event.key === "Enter") {
      const collapsed = size <= range.min;
      target = collapsed ? (restore.current ?? size) : range.min;
      restore.current = collapsed ? undefined : size;
    } else return;
    event.preventDefault();
    finishSlides(event.currentTarget.parentElement!);
    stretch.current.settle?.stop();
    write(0);
    const next = clampSize(sizes, index, target, panels);
    // A press at a limit changes nothing, so it reports and saves nothing.
    if (next[index] !== size) commit(next);
  };

  const coordinate = (event: PointerEvent) => (horizontal ? event.clientX : event.clientY);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // One pointer drags the handle: a second finger on it changes nothing.
    if (event.button !== 0 || drag.current) return;
    const handle = event.currentTarget;
    stretch.current.settle?.stop();
    const caught = handle.getBoundingClientRect();
    finishSlides(handle.parentElement!);
    const seat = handle.getBoundingClientRect();
    write(stretch.current.offset + (horizontal ? caught.left - seat.left : caught.top - seat.top));
    const before = handle.previousElementSibling as HTMLElement;
    const after = handle.nextElementSibling as HTMLElement;
    const beforeRect = before.getBoundingClientRect();
    const afterRect = after.getBoundingClientRect();
    const pixels = horizontal ? beforeRect.width + afterRect.width : beforeRect.height + afterRect.height;
    const total = sizes[index]! + sizes[index + 1]!;
    if (pixels <= 0 || total <= 0) {
      springBack();
      return;
    }
    const flip = rtl(handle);
    const direction = flip ? -1 : 1;
    // Stryker disable next-line ArithmeticOperator: dividing by 1 or -1 gives what multiplying does.
    const offset = stretch.current.offset * direction;
    const caughtSize = clampSize(sizes, index, sizes[index]! + offset * total / pixels, panels)[index]!;
    const applied = (caughtSize - sizes[index]!) * pixels / total;
    const remaining = offset - applied;
    const resistance = Math.max(pixels, Math.abs(remaining) * 2);
    // Invert rubberband's 0.55 resistance so the first move continues from the caught position.
    const overshoot = (remaining * resistance) / (0.55 * (resistance - Math.abs(remaining)));
    const caughtOffset = applied + overshoot;
    handle.setPointerCapture(event.pointerId);
    // Keep the press from selecting text or starting a native drag.
    event.preventDefault();
    drag.current = {
      pointerId: event.pointerId,
      start: coordinate(event),
      across: horizontal ? event.clientY : event.clientX,
      taken: false,
      sizes,
      pixels,
      latest: sizes,
      flip,
      // Stryker disable next-line ArithmeticOperator: dividing by 1 or -1 gives what multiplying does.
      overshoot: caughtOffset * direction,
      resistance,
    };
    setInteraction("drag");
    setResizing(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    current.taken ||= Math.abs(coordinate(event) - current.start) > Math.abs((horizontal ? event.clientY : event.clientX) - current.across);
    const displacement = coordinate(event) - current.start + current.overshoot;
    // Stryker disable next-line ArithmeticOperator: dividing by 1 or -1 gives what multiplying does.
    const moved = displacement * (current.flip ? -1 : 1);
    const percent = (moved * (current.sizes[index]! + current.sizes[index + 1]!)) / current.pixels;
    current.latest = clampSize(current.sizes, index, current.sizes[index]! + percent, panels);
    preview(current.latest);
    // Past an end (or with nothing to resize into), the handle follows with resistance, and springs back on release.
    const over = ((current.sizes[index]! + percent - current.latest[index]!) * current.pixels) / (current.sizes[index]! + current.sizes[index + 1]!);
    // Stryker disable next-line ArithmeticOperator: dividing by 1 or -1 gives what multiplying does
    write(rubberband(over * (current.flip ? -1 : 1), current.resistance));
  };

  /** Ends the drag for the pointer that began it, and returns it. */
  const release = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return undefined;
    drag.current = undefined;
    setInteraction("released");
    setResizing(false);
    springBack();
    return current;
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const current = release(event);
    const handle = event.currentTarget;
    // A pointer press leaves no focus ring behind: the purple line clears on release (the keyboard keeps its own).
    if (document.activeElement === handle) handle.blur();
    // The press itself takes no focus (its pointerdown is cancelled), so when nothing in the page has focus the handle
    // takes it, with no ring, rather than leave it on <body>.
    else if (document.activeElement === document.body) handle.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    // A press that ends where it started is not a new layout.
    if (current && current.latest[index] !== current.sizes[index]) commit(current.latest);
  };

  // The browser took the touch for a scroll along the handle, or the handle lost the pointer
  // with no release (it was hidden mid-drag): the panels go back to where they were. After
  // an ordinary release the capture is lost too, and there is no drag left to end.
  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    const current = release(event);
    if (current) preview(current.sizes);
  };

  return (
    <div
      data-slot="resizable-handle"
      role="separator"
      tabIndex={0}
      data-ouro-control="resizable"
      data-ouro-part="handle"
      aria-orientation={horizontal ? "vertical" : "horizontal"}
      aria-label={ariaLabel ?? handleLabel.replaceAll("{panel}", labels[index] ?? "")}
      aria-valuenow={Math.round(size)}
      aria-valuemin={Math.round(range.min)}
      aria-valuemax={Math.round(range.max)}
      aria-controls={ids[index]}
      data-ouro="resizable-handle"
      data-orientation={orientation}
      className={cn(handleClass[orientation], interaction === "drag" ? "bg-ring" : interaction === "released" ? "transition-none" : "pointer-fine:hover:bg-ring")}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onPointerLeave={() => {
        // Stryker disable next-line StringLiteral: the empty string and "rest" both select the same resting class.
        if (!drag.current) setInteraction("rest");
      }}
      ref={hold}
    >
      <TouchTarget />
      <span
        data-slot="resizable-handle-grip"
        aria-hidden="true"
        data-ouro-resizable-grip=""
        className={cn(
          gripClass[orientation],
          interaction === "drag" ? "bg-ring forced-colors:bg-[CanvasText]" : interaction === "rest" && "pointer-fine:group-hover:bg-ring forced-colors:pointer-fine:group-hover:bg-[CanvasText]",
        )}
      />
    </div>
  );
});

/** Props for {@link Resizable}. */
export interface ResizableProps extends ResizableGroupProps {
  /**
   * Two or more `ResizablePanel` elements, as direct children. A handle goes between each pair.
   *
   * @claim "Two or more `ResizablePanel` elements, as" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > lays panels side by side at their default sizes with a handle between)
   * @claim "A handle goes between each pair" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > lays panels side by side at their default sizes with a handle between)
   */
  children: ReactNode;
}

/**
 * Panels side by side (or stacked) with a draggable handle between each pair: a file list
 * beside an editor, a preview above a console. Each handle is a window splitter for
 * screen readers, named after the panel before it ("Resize Files"), and works with a
 * mouse, touch (a 44px hit area) and the keyboard: the arrow keys, Home, End and Enter.
 * Sizes are percentages; `autoSaveId` keeps the layout across visits.
 *
 * Use a plain grid instead when the user never needs to change the sizes, and `Sheet`
 * for a side panel that opens and closes.
 *
 * @group Layout
 * @see https://ui.ouroboros.bot/docs/resizable
 *
 * @example
 * <Resizable autoSaveId="editor" className="h-96">
 *   <ResizablePanel label="Files" defaultSize={25} minSize={15}>
 *     <FileTree />
 *   </ResizablePanel>
 *   <ResizablePanel label="Editor">
 *     <Editor />
 *   </ResizablePanel>
 * </Resizable>
 * @claim "Each handle is a window splitter" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > resizes with the arrow keys, Home, End and Enter)
 * @claim "Each handle is a window splitter" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > is a focusable separator for the panel before it)
 * @claim "Each handle is a window splitter" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > gives the handle a hit area wider than its line)
 * @claim "Panels side by side (or stacked)" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > lays panels side by side at their default sizes with a handle between)
 * @claim "Panels side by side (or stacked)" registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > stacks panels with orientation vertical)
 */
export function Resizable({ children, ...props }: ResizableProps): JSX.Element {
  const items = Children.toArray(children);
  // Every child is a panel; a handle the app added by mistake is dropped, but only when it
  // is surely a handle. Any other component stays: it may render a panel. A handle a Server
  // Component passed has a lazy type and no props, so nothing tells it from such a
  // component, and it is left in place rather than risk dropping a panel.
  const isHandleElement = (child: unknown) => isValidElement(child) && child.type === ResizableHandle;
  useDevWarnings(
    "Resizable",
    process.env.NODE_ENV !== "production"
      ? () => [
          items.some(isHandleElement) && [
            "Resizable adds the handles itself",
            "remove <ResizableHandle />, or use <ResizablePanelGroup> to place handles yourself",
          ],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const panels = items.filter((child) => !isHandleElement(child));
  return (
    <ResizableGroupFrame {...props} owner="Resizable">
      {panels.flatMap((panel, index) =>
        index === 0 ? [panel] : [<ResizableHandle key={`ouro-handle-${index}`} />, panel],
      )}
    </ResizableGroupFrame>
  );
}
