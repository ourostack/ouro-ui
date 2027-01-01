"use client";

import { useLayoutEffect, useRef, type JSX, type ReactNode, type Ref } from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { tabbable } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { barClass, barEdges, controlsClass, controlsStyle } from "@/registry/ouro/components/ouro/immersive-controls/immersive-controls-styles";

/** The props that do not depend on which bars there are. */
export interface ImmersiveControlsBaseProps {
  /**
   * Whether the bars show. Your app turns it on and off, usually on a tap in the middle of the content.
   * Keep it on while a menu or popover opened from a bar is open, so focus has its button to go back to.
   */
  presented: boolean;
  /** The content that fills the screen: a photo, a book's page, a video or a map. */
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

/** Props for {@link ImmersiveControls}. A bar comes with its label. */
export type ImmersiveControlsProps = ImmersiveControlsBaseProps & ImmersiveControlsTopProps & ImmersiveControlsBottomProps;

/** What a keyboard can reach in the content, a player's own controls and an embedded page included. */
const operable = `${tabbable}, summary, iframe, video[controls], audio[controls], [contenteditable]:not([contenteditable="false"])`;

/**
 * Moves focus to the content's first control that takes it (the one that brings the bars back, usually), else to
 * the content itself. A control can be hidden or disabled in a way the selector misses, and then focus stays where
 * it was, so this tries them in turn, without scrolling the content.
 */
function focusContent(content: HTMLElement) {
  for (const control of content.querySelectorAll<HTMLElement>(operable)) {
    control.focus({ preventScroll: true });
    if (document.activeElement === control) return;
  }
  content.focus({ preventScroll: true });
}

/** A bar's ref: when the bar is taken away while it holds focus, focus moves to the content instead of the page's start. */
const barRef = (bar: HTMLDivElement) => () => {
  if (!bar.contains(document.activeElement)) return;
  const content = bar.parentElement!.firstElementChild as HTMLElement;
  queueMicrotask(() => {
    if (document.activeElement === document.body) focusContent(content);
  });
};

/**
 * Controls over content that fills the screen, such as a photo, a book's page, a video or a map:
 * a bar at the top and a bar at the foot, which your app shows and hides.
 *
 * The bars lie over the content, which never moves, scales or dims for them. Your app shows and
 * hides them with `presented`, usually on a tap in the middle of the content.
 *
 * Give the bars controls that carry their own surface. `<Button variant="glass" tone="secondary">`
 * suits most: in a bar, glass is tinted with most of the card colour, so the text of that tone
 * reads over a light or a dark picture. For another tone, such as a destructive Delete, use the
 * solid variant, whose surface lets nothing through. The content between them still takes
 * presses. Each bar is a toolbar with the name you give it, and each control in it is its own Tab stop, after the
 * content. Hidden bars are out of the Tab order, hidden from screen readers and not drawn. When
 * the bar that holds focus hides or is taken away, focus moves to the first control in the content, or to the
 * content itself when it has none.
 *
 * Some people cannot tap: give the content a button or a key that shows the bars
 * again, as the example does, so a person with a keyboard or a screen reader can bring them back.
 *
 * The bars stand inside the phone's safe area and slide in from their own edges; with reduced
 * motion they fade.
 *
 * Use `Lightbox` instead for a photo opened over the page it came from, `Toolbar` for a bar that
 * is always there, and `TabBar` for an app's top-level pages.
 *
 * @group Layout
 * @claim "The bars lie over the content, which never moves, scales or dims for them" registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > never moves, scales or dims the content)
 * @claim "the text of that tone reads over a light or a dark picture" registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > keeps a glass button's text at 4.5:1 over a white and a black picture, light and dark, with more contrast too)
 * @claim "The content between them still takes presses" registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > lets a press between the controls reach the content)
 * @claim "Each bar is a toolbar with the name you give it" registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > is a group of the content, then a named toolbar at the top and one at the foot) verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > brings each control in on its own Tab stop, after the content)
 * @claim "Hidden bars are out of the Tab order" registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > takes hidden bars out of the tab order, the accessibility tree and the page's drawing)
 * @claim "focus moves to the first control in the content" registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > moves focus to the first control in the content that takes it when the bar that holds it %s) verify:testExists(registry/ouro/components/ouro/immersive-controls/immersive-controls.test.tsx::ImmersiveControls > moves focus to the content when the bar that holds it hides, and leaves focus elsewhere alone)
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
      : // Stryker disable next-line StringLiteral: the appearance check does not use its hint in production.
        /* istanbul ignore next @preserve -- production only */ "",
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
  // A bar that hides is inert, so the browser drops focus from it to the page's start. Move it to the content first.
  useLayoutEffect(() => {
    if (presented) return;
    const content = contentRef.current!;
    const active = document.activeElement;
    if (content.parentElement!.contains(active) && !content.contains(active)) focusContent(content);
  }, [presented]);

  const state = { "data-open": presented ? "" : undefined, "data-closed": presented ? undefined : "", inert: !presented };
  const controls = cn(controlsClass, !presented && "invisible");
  const style = {
    ...controlsStyle,
    transitionProperty: presented
      ? "none"
      :
        // Stryker disable next-line StringLiteral: empty falls back to all, and visibility is the only property this row changes.
        "visibility",
  };
  return (
    <div ref={ref} role="group" data-slot="immersive-controls" data-ouro="immersive-controls" className={cn("relative", className)}>
      <div ref={contentRef} tabIndex={-1} data-slot="immersive-controls-content" className="size-full outline-none">
        {children}
      </div>
      {Boolean(top) && (
        <div ref={barRef} role="toolbar" aria-label={topLabel} data-slot="immersive-controls-top" data-ouro-part="top" {...state} className={cn(barClass, barEdges.top)}>
          <div data-slot="immersive-controls-top-row" className={controls} style={style}>{top}</div>
        </div>
      )}
      {Boolean(bottom) && (
        <div ref={barRef} role="toolbar" aria-label={bottomLabel} data-slot="immersive-controls-bottom" data-ouro-part="bottom" {...state} className={cn(barClass, barEdges.bottom)}>
          <div data-slot="immersive-controls-bottom-row" className={controls} style={style}>{bottom}</div>
        </div>
      )}
    </div>
  );
}
