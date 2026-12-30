"use client";

import { useLayoutEffect, useRef, type JSX, type ReactNode, type Ref } from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { reachable, tabbable, useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { barClass, barEdges, controlsClass } from "@/registry/ouro/components/ouro/immersive-controls/immersive-controls-styles";

/** What every ImmersiveControls takes, whichever bars it has. */
export interface ImmersiveControlsBaseProps {
  /** Whether the bars show. Your app turns it on and off, usually on a tap in the middle of the content. */
  presented: boolean;
  /** The content that fills the screen: a photo, a book's page, a video or a map. It never moves for the bars. */
  children: ReactNode;
  /** Layout only: the size of the area the content fills (`h-dvh`). Appearance classes warn in development. */
  className?: string | undefined;
  /** Reaches the root element. */
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. Ouro UI uses `presented`: `<ImmersiveControls presented={shown}>`. */
  open?: { 'Use <ImmersiveControls presented={shown}>': never };
  /** Not a prop. Ouro UI uses `presented`: `<ImmersiveControls presented={shown}>`. */
  visible?: { 'Use <ImmersiveControls presented={shown}>': never };
  /** Not a prop. Ouro UI uses `top`: `<ImmersiveControls top={…} topLabel="Photo">`. */
  header?: { 'Use <ImmersiveControls top={...} topLabel="Photo">': never };
  /** Not a prop. Ouro UI uses `bottom`: `<ImmersiveControls bottom={…} bottomLabel="Edit photo">`. */
  footer?: { 'Use <ImmersiveControls bottom={...} bottomLabel="Edit photo">': never };
}

/** The top bar and its name, which go together. */
export type ImmersiveControlsTopProps =
  | {
      /** The top bar's controls, such as Close and Share, spread from its leading end to its trailing end. */
      top: ReactNode;
      /** Names the top bar for screen readers ("Photo"). It is not shown. */
      topLabel: string;
    }
  | { top?: undefined; topLabel?: undefined };

/** The bottom bar and its name, which go together. */
export type ImmersiveControlsBottomProps =
  | {
      /** The bottom bar's controls, such as a scrubber or a group of actions, spread from its leading end to its trailing end. */
      bottom: ReactNode;
      /** Names the bottom bar for screen readers ("Edit photo"). It is not shown. */
      bottomLabel: string;
    }
  | { bottom?: undefined; bottomLabel?: undefined };

/** Props for {@link ImmersiveControls}. Each bar comes with its label. */
export type ImmersiveControlsProps = ImmersiveControlsBaseProps & ImmersiveControlsTopProps & ImmersiveControlsBottomProps;

/** Where focus goes when the bar that holds it leaves the page: to the other bar or a control in the content, else to the content itself. */
function besideBar(bar: HTMLDivElement) {
  const root = bar.parentElement!;
  return { within: root, fallback: root.firstElementChild as HTMLElement };
}

/**
 * Controls over content that fills the screen, such as a photo, a book's page, a video or a map:
 * a bar at the top and a bar at the foot, laid over the content, which never moves, scales or
 * dims for them. Your app shows and hides them with `presented`, usually on a tap in the middle
 * of the content.
 *
 * Give the bars controls that carry their own surface, such as
 * `<Button variant="glass" tone="secondary">`: in a bar, glass is tinted with most of the card
 * colour, so its text reads over a light or a dark picture. The content between them still takes
 * presses. Each bar is a toolbar with the name you give it, and each control in it is its own Tab stop, after the
 * content. Hidden bars are out of the Tab order, hidden from screen readers and not drawn. When
 * the bar that holds focus hides, focus moves to the first control in the content, or to the
 * content itself when it has none.
 *
 * A tap is not enough for everyone: give the content a button or a key that shows the bars
 * again, as the example does, so a person with a keyboard or a screen reader can bring them back.
 *
 * The bars stand inside the phone's safe area and slide in from their own edges; with reduced
 * motion they fade.
 *
 * Use `Lightbox` instead for a photo opened over the page it came from, `Toolbar` for a bar that
 * is always there, and `TabBar` for an app's top-level pages.
 *
 * @group Layout
 * @see https://ui.ouroboros.bot/docs/immersive-controls
 *
 * @example
 * <ImmersiveControls
 *   presented={shown}
 *   topLabel="Photo"
 *   top={<><Button variant="glass" tone="secondary" onClick={close}>Close</Button><Button variant="glass" tone="secondary" onClick={share}>Share</Button></>}
 *   bottomLabel="Edit photo"
 *   bottom={<Button variant="glass" tone="secondary" onClick={edit}>Edit</Button>}
 * >
 *   <button type="button" aria-label={shown ? "Hide controls" : "Show controls"} onClick={() => setShown(!shown)}>
 *     <img src={photo} alt="" />
 *   </button>
 * </ImmersiveControls>
 */
export function ImmersiveControls(props: ImmersiveControlsProps): JSX.Element {
  const {
    presented,
    top,
    topLabel,
    bottom,
    bottomLabel,
    children,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    open,
    visible,
    header,
    footer,
  } = props;
  useAppearanceClassNameCheck(
    "ImmersiveControls",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; style the content you pass as children`
      : /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ImmersiveControls",
    process.env.NODE_ENV !== "production"
      ? () => [
          Boolean(top) && !topLabel && ["topLabel is required with top; it names the bar for screen readers", '<ImmersiveControls top={...} topLabel="Photo">'],
          Boolean(bottom) && !bottomLabel && ["bottomLabel is required with bottom; it names the bar for screen readers", '<ImmersiveControls bottom={...} bottomLabel="Edit photo">'],
          open !== undefined && ["open is not a prop", "<ImmersiveControls presented={shown}>"],
          visible !== undefined && ["visible is not a prop", "<ImmersiveControls presented={shown}>"],
          header !== undefined && ["header is not a prop", '<ImmersiveControls top={...} topLabel="Photo">'],
          footer !== undefined && ["footer is not a prop", '<ImmersiveControls bottom={...} bottomLabel="Edit photo">'],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const contentRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const handoff = useFocusHandoff<HTMLDivElement>(besideBar);
  const topBarRef = useMergedRef(topRef, handoff);
  const bottomBarRef = useMergedRef(bottomRef, handoff);
  // A bar that hides is inert, so the browser drops focus from it to the page's start. Move it first, to the
  // content's own control (the one that brings the bars back, usually) or else to the content.
  useLayoutEffect(() => {
    if (presented) return;
    const active = document.activeElement;
    if (!topRef.current?.contains(active) && !bottomRef.current?.contains(active)) return;
    const content = contentRef.current!;
    const control = [...content.querySelectorAll<HTMLElement>(tabbable)].find(reachable);
    (control ?? content).focus({ preventScroll: true });
  }, [presented]);

  const state = { "data-open": presented ? "" : undefined, "data-closed": presented ? undefined : "", inert: !presented };
  return (
    <div ref={ref} role="group" data-slot="immersive-controls" data-ouro="immersive-controls" className={cn("relative", className)}>
      <div ref={contentRef} tabIndex={-1} data-slot="immersive-controls-content" className="size-full outline-none">
        {children}
      </div>
      {Boolean(top) && (
        <div ref={topBarRef} role="toolbar" aria-label={topLabel} data-slot="immersive-controls-top" data-ouro-part="top" {...state} className={cn(barClass, barEdges.top)}>
          <div data-slot="immersive-controls-top-row" className={controlsClass}>{top}</div>
        </div>
      )}
      {Boolean(bottom) && (
        <div ref={bottomBarRef} role="toolbar" aria-label={bottomLabel} data-slot="immersive-controls-bottom" data-ouro-part="bottom" {...state} className={cn(barClass, barEdges.bottom)}>
          <div data-slot="immersive-controls-bottom-row" className={controlsClass}>{bottom}</div>
        </div>
      )}
    </div>
  );
}
