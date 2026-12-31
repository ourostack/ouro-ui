"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type JSX, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, type SVGProps } from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { FocusBeforeCommit } from "@/registry/ouro/lib/ouro/focus-before-commit";
import { holdPageAtPress } from "@/registry/ouro/lib/ouro/page-scroll-hold";
import { useDevWarnings, type DevWarning } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useMountedOpen } from "@/registry/ouro/lib/ouro/use-mounted-open";
import { useOuro } from "@/registry/ouro/lib/ouro/use-ouro";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ButtonGroup } from "@/registry/ouro/components/ouro/button-group/button-group";
import { Carousel } from "@/registry/ouro/components/ouro/carousel/carousel";
import { fillTemplate } from "@/registry/ouro/components/ouro/carousel/carousel-styles";
import {
  DialogBackdrop,
  DialogClose,
  DialogPopupUnchecked,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogViewport,
} from "@/registry/ouro/components/ouro/dialog/dialog-parts";
import {
  captionClass,
  counterClass,
  figureClass,
  fitClass,
  fitCounterClass,
  fitFrom,
  fitHeaderClass,
  fitImageClass,
  fitQuietTitleClass,
  fitStageClass,
  gridClass,
  headerClass,
  imageClass,
  fullScreenClass,
  mosaicCellClass,
  mosaicClass,
  mosaicFrameClass,
  mosaicFramelessClass,
  mosaicImageClass,
  mosaicLayout,
  mosaicMoreClass,
  mosaicThumbnailClass,
  popupClass,
  stageClass,
  thumbnailClass,
  thumbnailFramelessClass,
  thumbnailImageClass,
  titleClass,
  zoomedImageClass,
  zoomOrigin,
  zoomFrameClass,
  zoomViewClass,
} from "@/registry/ouro/components/ouro/lightbox/lightbox-styles";

/** One image in a {@link Lightbox}. */
export interface LightboxImage {
  /** The full-size image's address, shown in the viewer. */
  src: string;
  /** Describes the image for screen readers, on its thumbnail and in the viewer. */
  alt: string;
  /** A smaller file for the thumbnail. @default src */
  thumbnail?: string | undefined;
  /** A short title under the image in the viewer, shown as given. */
  title?: ReactNode;
  /**
   * A line under the title in the viewer, shown as given: Lightbox adds nothing to it.
   *
   * @claim "Lightbox adds nothing to it" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox viewer > shows the title and caption with the image, exactly as given)
   */
  caption?: ReactNode;
  /** The original file, or a page about the image: the viewer links to it in a new tab. */
  href?: string | undefined;
  /**
   * The image's own width and height, in any unit. With `layout="mosaic"` and one image, its
   * thumbnail keeps this shape, so the page holds its place before it loads.
   *
   * @claim "its thumbnail keeps this shape" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws one picture at its own shape, whole, and 4:3 when its size is unknown)
   */
  width?: number | undefined;
  /** The image's own height; see `width`. */
  height?: number | undefined;
  /**
   * A still frame of an animated image (a GIF), which its thumbnail shows instead when the user
   * asks for reduced motion. The viewer still plays the image, since opening it asks to see it.
   */
  still?: string | undefined;
}

/** Props shared by both ways of using a {@link Lightbox}. */
export interface LightboxBaseProps {
  /**
   * Names the viewer for screen readers, with the position ("Kitchen photos, 2 of 4"), and shows
   * at its top, such as "Kitchen photos". With thumbnails it names their list too. It is always
   * required.
   *
   * @claim "It is always required" registry/ouro/components/ouro/lightbox/lightbox.test-d.ts verify:fileLine(registry/ouro/components/ouro/lightbox/lightbox.test-d.ts, /expectTypeOf<\{\simages:\stypeof\simages\s\}>\(\)\.not\.toExtend<LightboxProps>/)
   * @claim "Names the viewer for screen readers" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox opening and closing > opens on the image pressed, named by the label and the position)
   */
  label: string;
  /** The images, in order. The viewer steps through them, and the thumbnails show them in a grid. */
  images: readonly LightboxImage[];
  /** Next on the last image goes back to the first, and Previous on the first goes to the last. */
  loop?: boolean | undefined;
  /** Called with the image's index when the user moves to another image in the viewer, once per change. */
  onIndexChange?: ((index: number) => void) | undefined;
  /** The close button's accessible name. @default "Close" */
  closeLabel?: string | undefined;
  /** The Previous button's accessible name. @default "Previous image" */
  previousLabel?: string | undefined;
  /** The Next button's accessible name. @default "Next image" */
  nextLabel?: string | undefined;
  /**
   * The position the viewer shows and announces when it changes: `{n}` is the image's number
   * and `{total}` the number of images. @default "{n} of {total}"
   *
   * @claim "The position the viewer shows and" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox viewer > shows the position and announces it once when it changes)
   */
  positionLabel?: string | undefined;
  /** The text of the link to an image's `href`. @default "Open original" */
  originalLabel?: string | undefined;
  /**
   * The zoom button's accessible name. It shows while the image is drawn smaller than its own
   * size, and zooms it to that size, as a double-tap or a pinch does. @default "Zoom"
   *
   * @claim "It shows while the image is" registry/ouro/components/ouro/lightbox/lightbox.zoom.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.zoom.test.tsx::Lightbox zoom > offers the zoom button only while the image is drawn smaller than its own size)
   */
  zoomLabel?: string | undefined;

  /**
   * The viewer covers the whole screen at every width, with no frame around it, rather than
   * sitting in a dialog with the page around it. Use it where pictures are the point, as in a
   * chat's photos. Below an app's `--ouro-inset-top` bar it starts under the bar, as a dialog does.
   *
   * @claim "The viewer covers the whole screen at" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox full screen > covers the whole screen with no frame, from the thumbnails or controlled)
   * @claim "Below an app's `--ouro-inset-top` bar it starts" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox full screen > starts below --ouro-inset-top and fills the rest of the window)
   */
  fullScreen?: boolean | undefined;

  /**
   * The viewer shows the picture alone, as a picture viewer does: as large as fits with a margin,
   * larger than its own size too, with large squircle corners, over the scrim, without a panel
   * behind it. Its controls are one glass group on the picture's top-end corner: Previous, the
   * position and Next, then Close. Its name is kept for screen readers. A press anywhere but on
   * the image, its caption or its controls dismisses it. It zooms from the thumbnail by scaling from
   * the thumbnail's size rather than from 0.9. Use it where the picture is all that should show, as
   * in a chat's photos. With `fullScreen` too, `fit` wins.
   *
   * @claim "as large as fits with a margin," registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > draws a picture smaller than the screen as large as fits, at its own shape, with its caption under it)
   * @claim "Its controls are one glass group" registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > keeps the controls on the shown picture's top-end corner, set in from it, after the picture changes)
   * @claim "Previous, the position and Next" registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > groups Previous, the position, Next and Close as one glass control, and hides the carousel's own)
   * @claim "with large squircle corners" registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > rounds the picture with the large squircle, not the thumbnail's small one)
   * @claim "A press anywhere but on the image," registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > draws no panel, and a press beside the image dismisses it, but not one on the image, the caption or a button)
   * @claim "It zooms from the thumbnail by scaling" registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > grows from the thumbnail's size, not from 0.9, and only fades with reduced motion)
   */
  fit?: boolean | undefined;

  /** Not a prop. Pass the images as `images`: `<Lightbox images={[{ src, alt }]}>`. */
  slides?: { 'Use images={[{ src, alt }]}': never };
  /** Not a prop. Lightbox uses `fullScreen`: `<Lightbox fullScreen>`. */
  fullscreen?: { "Use <Lightbox fullScreen>": never };
}

/** A Lightbox that draws its own thumbnails, which open the viewer. */
export type LightboxWithThumbnailsProps = LightboxBaseProps & {
  /** Layout only, for the thumbnails: width and margins (`max-w-2xl`, `mt-6`). Appearance classes warn in development. */
  className?: string | undefined;
  /**
   * How the thumbnails sit. `grid`: as many 4:3 thumbnails in a row as fit. `mosaic`: one frame,
   * as a chat shows the pictures in a message: one picture at its own shape (`width` and
   * `height`), two side by side, three as one large and two small, four or more as a 2 by 2 grid
   * with "+N" on the last; the viewer still steps through them all. The frame is as big as a chat
   * shows pictures: at most 25rem wide and 17.5rem tall, and never wider than its column, so a
   * picture never crowds the words around it; `className` gives it another width
   * (`max-w-none`). @default "grid"
   *
   * @claim "at most 25rem wide and 17.5rem" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > is at most 25rem wide and 17.5rem tall at its shape, never wider than its column, unless the app gives it another width)
   * @claim "as many 4:3 thumbnails in a row" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox thumbnails > lays the thumbnails out in as many columns of at least 8rem as fit)
   * @claim "as a chat shows the pictures in" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws one picture at its own shape, whole, and 4:3 when its size is unknown)
   * @claim "as a chat shows the pictures in" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws two side by side, three as one large and two small, and four or more as a 2 by 2 grid)
   * @claim "as a chat shows the pictures in" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > shows four of more pictures, the last saying how many more follow, to sight and to screen readers)
   * @claim "as a chat shows the pictures in" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > opens the viewer on the picture pressed, steps on past the four shown, and gives focus back to the last one shown)
   */
  layout?: "grid" | "mosaic" | (string & { 'Use "grid" or "mosaic"': never }) | undefined;
  /**
   * Draw the thumbnails with a hairline frame and rounded corners of their own, as a card around
   * a picture. Pass `false` to draw them edge to edge instead, with no hairline, rounded to match
   * whatever they sit in (through `rounded-ouro-inner`'s `--ouro-fr`/`--ouro-fi`, which a message
   * bubble already sets): use that where the picture is the point, as in a chat message. A forced-
   * colours edge stays either way. @default true
   *
   * @claim "Pass `false` to draw them edge to edge" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox thumbnails > draws thumbnails edge to edge, with no hairline, when framed is false)
   */
  framed?: boolean | undefined;
  /** Not with thumbnails. Pass `open` and `onOpenChange` too to open the viewer from your own layout. */
  open?: never;
  /** Not with thumbnails. Pass `open` and `onOpenChange` too to open the viewer from your own layout. */
  index?: never;
  /** Not with thumbnails. Pass `open` and `onOpenChange` too to open the viewer from your own layout. */
  onOpenChange?: never;
  /** Not with thumbnails: focus goes to the thumbnail of the image last shown. */
  returnFocus?: never;
};

/** A controlled Lightbox: the viewer alone, which you open from thumbnails you lay out yourself. */
export type LightboxControlledProps = LightboxBaseProps & {
  /**
   * Whether the viewer is open. Focus goes back to whatever had it when the viewer opened, unless
   * `returnFocus` gives another element, and the viewer grows from that element. Keep the Lightbox
   * mounted and change `open`: one that mounts already open after a press or a key appears and leaves
   * without its transitions, and says so in development.
   *
   * @claim "Keep the Lightbox mounted and change" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > says once in development that a viewer mounted already open runs no transitions)
   * @claim "Focus goes back to whatever had" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > gives focus back to what had it when the viewer opened, and grows from it)
   */
  open: boolean;
  /**
   * The image the viewer shows, by its place in `images`. It opens on it, and moves to it when you change it
   * while open; update it in `onIndexChange` to follow the user. @default 0
   *
   * @claim "moves to it when you change" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > moves to an index the app sets while the viewer is open)
   */
  index?: number | undefined;
  /** Called with `false` when the user closes the viewer (Close, Escape, a press outside). */
  onOpenChange: (open: boolean) => void;
  /**
   * Where focus goes as the viewer closes, given the index of the image last shown: return that
   * image's thumbnail in your layout, so the user is back where they were looking. Return nothing
   * to give focus back to what had it when the viewer opened.
   *
   * @claim "Where focus goes as the viewer" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > gives focus to what returnFocus gives for the image last shown, or else back to what had it)
   */
  returnFocus?: ((index: number) => HTMLElement | null | undefined) | undefined;
  /** Not with `open`: lay out your own thumbnails instead, since a controlled Lightbox draws the viewer alone. */
  className?: never;
  /**
   * Not with `open`: a controlled Lightbox draws no thumbnails to lay out.
   *
   * @claim "a controlled Lightbox draws no thumbnails" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > draws no thumbnails, and opens on index when open)
   */
  layout?: never;
  /**
   * Not with `open`: a controlled Lightbox draws no thumbnails to frame.
   *
   * @claim "a controlled Lightbox draws no thumbnails" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > draws no thumbnails, and opens on index when open)
   */
  framed?: never;
};

/** Props for {@link Lightbox}: thumbnails of its own, or `open` with `onOpenChange` for the viewer alone. */
export type LightboxProps = LightboxWithThumbnailsProps | LightboxControlledProps;

function ExternalIcon(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" {...props}>
      <path d="M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ZoomIcon({ out }: { out: boolean }): JSX.Element {
  return (
    <svg aria-hidden="true" data-slot="lightbox-zoom-icon" viewBox="0 0 16 16" fill="none" className="size-ouro-4">
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <path d={out ? "M5 7h4M10.5 10.5L14 14" : "M5 7h4M7 5v4M10.5 10.5L14 14"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function ChevronIcon({ back }: { back?: boolean }): JSX.Element {
  return (
    <svg aria-hidden="true" data-slot="lightbox-chevron" viewBox="0 0 16 16" fill="none" className={cn("size-ouro-4 rtl:-scale-x-100", back && "-scale-x-100 rtl:scale-x-100")}>
      <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CloseIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" data-slot="lightbox-close-icon" viewBox="0 0 16 16" fill="none" className="size-ouro-4">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

interface ViewerProps {
  label: string;
  images: readonly LightboxImage[];
  loop: boolean;
  index: number;
  onIndexChange: ((index: number) => void) | undefined;
  nameId: string;
  closeLabel: string;
  previousLabel: string;
  nextLabel: string;
  positionLabel: string;
  originalLabel: string;
  zoomLabel: string;
  /** Whether the viewer shows the picture alone, with quiet buttons. */
  fit: boolean;
  /** Where the viewer writes the index of the image it shows, for focus to go to as it closes. */
  shownRef: { current: number };
}

/**
 * Steps the viewer with the arrow keys, in reading order, from anywhere in it, and goes to the
 * first or the last image with Home or End. A key
 * with a modifier, or one typed into a field in a caption, is left alone.
 */
function stepWithKeys(event: KeyboardEvent<HTMLElement>, reduced: boolean): void {
  const { key } = event;
  if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  // A field in a caption moves its caret, and a zoomed image scrolls.
  if ((event.target as Element).closest("input, textarea, select, [contenteditable], [data-ouro-lightbox-zoom-view]")) return;
  event.preventDefault();
  if (key === "Home" || key === "End") {
    // Scrolled to the start or the end, as the carousel's buttons scroll: the carousel reports and
    // announces where it settles, and shows that position at once (its own onTargetChange). Right
    // to left, the end is the most negative scrollLeft. The jump goes through the carousel itself
    // (the "ouro-carousel-goto" event its viewport listens for), the same heading-tracked path a
    // button press takes, so a press just before or after this one is never read against a stale
    // or missing heading.
    const viewport = event.currentTarget.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
    const end = getComputedStyle(viewport).direction === "rtl" ? -viewport.scrollWidth : viewport.scrollWidth;
    const behavior = reduced ? "instant" : "smooth";
    // Stryker disable next-line ArithmeticOperator: the position stops at the last image, so one past it shows the same.
    const index = key === "Home" ? 0 : viewport.children.length - 1;
    viewport.dispatchEvent(
      new CustomEvent<{ index: number; left: number; behavior: ScrollBehavior }>("ouro-carousel-goto", {
        detail: { index, left: key === "Home" ? 0 : end, behavior },
      }),
    );
    return;
  }
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
  const part = (key === "ArrowRight") !== rtl ? "next" : "previous";
  stepCarousel(event.currentTarget, part);
}

/** Below this, zooming in would show almost nothing more. */
const minZoom = 1.05;
/**
 * How long a double-tap's second tap may follow the first, in milliseconds: the longest of the
 * platforms' defaults, so an unhurried tapper and a busy device still double-tap.
 */
const doubleTapTime = 500;
/** How far a tap may drift, and how far apart a double-tap's taps may be, in pixels. */
const tapSlop = 24;

interface FigureProps {
  image: LightboxImage;
  shown: boolean;
  /** How many times larger than fitted the image is drawn, up to its own size. */
  scale: number;
  onScale: (scale: number) => void;
  /** Reports how far the image can zoom: its own width over its fitted width. */
  onMaxScale: (max: number) => void;
  zoomLabel: string;
  /** How soon its image is fetched: `high` for the image shown, `low` for those more than one step away. */
  priority: "high" | "low" | undefined;
  /** Whether the image is drawn as large as the figure holds, even past its own size. */
  fit: boolean;
}

/** A picture's drawn size. */
interface Size {
  width: number;
  height: number;
}

/**
 * With `fit`, the size that draws the picture as large as its figure holds under its caption,
 * larger than its own size too, as a picture viewer fills the screen with a small photo. Measured
 * as the figure changes size and as the picture loads; until its shape is known, nothing is set.
 */
function useFillSize(fit: boolean, figure: RefObject<HTMLElement | null>, picture: RefObject<HTMLImageElement | null>, image: LightboxImage): Size | undefined {
  const [size, setSize] = useState<Size | undefined>(undefined);
  useLayoutEffect(() => {
    if (!fit) return;
    const box = figure.current!;
    const img = picture.current!;
    const measure = () => {
      const w = img.naturalWidth || image.width || 0;
      const h = img.naturalHeight || image.height || 0;
      const caption = box.querySelector("figcaption");
      const room = {
        width: box.clientWidth,
        height: box.clientHeight - (caption ? caption.offsetHeight + Number.parseFloat(getComputedStyle(box).rowGap) : 0),
      };
      const scale = Math.min(room.width / w, room.height / h);
      const next = { width: Math.floor(w * scale), height: Math.floor(h * scale) };
      // An unknown shape (0 / 0) or no room draws nothing to fit.
      if (next.width > 0 && next.height > 0) setSize(next);
    };
    // Now, before the browser draws the picture at its own size: the observer's first call would size it a frame later.
    // Stryker disable next-line CallExpression: the observer's first call sizes it too, and a test cannot catch the frame between.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    img.addEventListener("load", measure);
    // Stryker disable next-line BlockStatement: the effect runs again only for `fit` or the given shape changing while open, and the picture's own shape, once loaded, wins over the given one.
    return () => {
      // Stryker disable next-line CallExpression: observers are called in the order they were made, so the current one measures last.
      observer.disconnect();
      // Stryker disable next-line CallExpression,StringLiteral: once the picture has loaded, every measure reads its own shape.
      img.removeEventListener("load", measure);
    };
  }, [fit, figure, picture, image.width, image.height]);
  return size;
}

/** The image's fitted size, and its own width. */
interface Fitted {
  width: number;
  height: number;
  natural: number;
}

/**
 * The fitted size, measured while the image is drawn in the slide (it stays there, hidden, while
 * zoomed), and its own width once it has loaded: another image of the same shape takes the same
 * space, so only its load tells its own size has changed.
 */
function useFittedSize(picture: RefObject<HTMLImageElement | null>): Fitted {
  // Stryker disable next-line ObjectLiteral: measured as the image mounts, before anything reads it; unmeasured, max is 1 either way.
  const [fitted, setFitted] = useState<Fitted>({ width: 0, height: 0, natural: 0 });
  useEffect(
    () => {
      const img = picture.current!;
      const measure = () => setFitted({ width: img.offsetWidth, height: img.offsetHeight, natural: img.naturalWidth });
      const observer = new ResizeObserver(measure);
      observer.observe(img);
      img.addEventListener("load", measure);
      return () => {
        observer.disconnect();
        img.removeEventListener("load", measure);
      };
    },
    // Stryker disable next-line ArrayDeclaration: a ref does not change, so the effect runs once whatever its dependencies.
    [picture],
  );
  return fitted;
}

/** What the pinch reads as it happens: the scale drawn, how far it can go, and how to set it. */
interface Zoom {
  scale: number;
  max: number;
  onScale: (scale: number) => void;
}

/**
 * A pinch on the figure: the fingers set the scale and hold the point between them still. Its
 * moves are the pinch's alone, so the carousel does not also turn the page (a non-passive
 * listener). `zoomTo` sets the scale, keeping the point at (x, y) still.
 */
function usePinch(figure: RefObject<HTMLElement | null>, latest: RefObject<Zoom>, zoomTo: RefObject<(scale: number, x: number, y: number) => void>): void {
  useEffect(
    () => {
      const node = figure.current!;
      // The scale the pinch last set, kept here: a lift can come before React has drawn it.
      let pinch: { distance: number; scale: number; last: number } | undefined;
      const spread = (touches: TouchList) => Math.hypot(touches[0]!.clientX - touches[1]!.clientX, touches[0]!.clientY - touches[1]!.clientY);
      const onStart = (event: TouchEvent) => {
        // Stryker disable next-line EqualityOperator: no layout draws an image at exactly minZoom of its fitted size, so > and >= agree.
        if (event.touches.length === 2 && latest.current.max > minZoom) pinch = { distance: spread(event.touches), scale: latest.current.scale, last: latest.current.scale };
      };
      const onMove = (event: TouchEvent) => {
        if (!pinch || event.touches.length !== 2) return;
        event.preventDefault();
        const next = Math.min(latest.current.max, Math.max(1, (pinch.scale * spread(event.touches)) / pinch.distance));
        pinch.last = next;
        const [a, b] = [event.touches[0]!, event.touches[1]!];
        zoomTo.current(next, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      };
      const onEnd = (event: TouchEvent) => {
        if (!pinch || event.touches.length > 1) return;
        // A pinch that ends nearly fitted settles fitted.
        // Stryker disable next-line EqualityOperator: no pinch ends at exactly minZoom, so < and <= agree.
        if (pinch.last < minZoom) latest.current.onScale(1);
        pinch = undefined;
      };
      // Stryker disable next-line ObjectLiteral,BooleanLiteral: onStart never takes the default, so passive only spares the browser a wait.
      node.addEventListener("touchstart", onStart, { passive: true });
      // Stryker disable next-line ObjectLiteral: an element's touchmove listener is not passive unless asked; this says so.
      node.addEventListener("touchmove", onMove, { passive: false });
      node.addEventListener("touchend", onEnd);
      node.addEventListener("touchcancel", onEnd);
      return () => {
        node.removeEventListener("touchstart", onStart);
        node.removeEventListener("touchmove", onMove);
        node.removeEventListener("touchend", onEnd);
        node.removeEventListener("touchcancel", onEnd);
      };
    },
    // Stryker disable next-line ArrayDeclaration: refs do not change, so the effect runs once whatever its dependencies.
    [figure, latest, zoomTo],
  );
}

/**
 * A double-tap, or a double-click: a short press soon after another, close to where it was. Returns
 * the pointer handlers for the element, which call `onDoubleTap` with the second press's point.
 */
function useDoubleTap(onDoubleTap: (x: number, y: number) => void): Pick<HTMLAttributes<HTMLElement>, "onPointerDown" | "onPointerUp"> {
  const pressed = useRef<{ x: number; y: number } | undefined>(undefined);
  const lastTap = useRef<{ time: number; x: number; y: number } | undefined>(undefined);
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    pressed.current = { x: event.clientX, y: event.clientY };
    // A second finger is a pinch, not a tap.
    if (!event.isPrimary) lastTap.current = undefined;
  };
  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = pressed.current;
    pressed.current = undefined;
    const previous = lastTap.current;
    lastTap.current = undefined;
    if (!start || !event.isPrimary || Math.hypot(event.clientX - start.x, event.clientY - start.y) > tapSlop) return;
    if (
      !previous ||
      // Stryker disable next-line EqualityOperator: a test cannot time a press to the millisecond, and no person can tell one apart.
      event.timeStamp - previous.time > doubleTapTime ||
      Math.hypot(event.clientX - previous.x, event.clientY - previous.y) > tapSlop
    ) {
      lastTap.current = { time: event.timeStamp, x: event.clientX, y: event.clientY };
      return;
    }
    onDoubleTap(event.clientX, event.clientY);
  };
  return { onPointerDown, onPointerUp };
}

const hiddenAddresses = new WeakMap<HTMLImageElement, { src: string; sources: Array<[Element, string]> }>();

/**
 * A thumbnail's ref: while its page is hidden (or it is removed) the picture's address, and its `<picture>` sources', are
 * taken off, so the browser frees the decoded bitmap at once instead of holding it; shown again, they are put back.
 */
function releaseWhenHidden(thumbnail: HTMLImageElement | null): () => void {
  const image = thumbnail!;
  const kept = hiddenAddresses.get(image);
  if (kept !== undefined) {
    // Stryker disable next-line CallExpression: the next hide sets this picture's entry again before any later show reads it, so a kept entry is never seen; the delete only frees it.
    hiddenAddresses.delete(image);
    image.setAttribute("src", kept.src);
    for (const [source, srcset] of kept.sources) source.setAttribute("srcset", srcset);
  }
  return () => {
    const sources = [...image.parentElement!.querySelectorAll("source[srcset]")].map((source): [Element, string] => [source, source.getAttribute("srcset")!]);
    hiddenAddresses.set(image, { src: image.getAttribute("src")!, sources });
    image.removeAttribute("src");
    for (const [source] of sources) source.removeAttribute("srcset");
  };
}

/**
 * One image and its caption. Zoomed, the image is drawn larger in a scroller over the slide, so a
 * finger, a trackpad or the arrow keys move around it, and a swipe there pans instead of turning
 * the page. A double-tap zooms to the image's own size at the tap and back; a pinch zooms it too.
 */
function LightboxFigure({ image, shown, scale, onScale, onMaxScale, zoomLabel, priority, fit }: FigureProps): JSX.Element {
  const figure = useRef<HTMLElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const fill = useFillSize(fit, figure, picture, image);
  const fitted = useFittedSize(picture);
  // Never larger than the image's own size: a small image does not zoom at all.
  // Stryker disable next-line ConditionalExpression,EqualityOperator: unmeasured, 0 / 0 makes max NaN, which zooms nothing, as 1 does.
  const max = fitted.width > 0 ? Math.max(1, fitted.natural / fitted.width) : 1;
  const zoomed = scale > 1;
  // The point of the image to keep under the finger as the scale changes: a fraction of the
  // image (fx, fy) and where it sits in the figure (px, py).
  const focal = useRef<{ fx: number; fy: number; px: number; py: number } | null>(null);
  // Stryker disable next-line ObjectLiteral: the layout effect below fills it before anything reads it.
  const latest = useRef({ scale, max, onScale, onMaxScale });
  useLayoutEffect(() => {
    latest.current = { scale, max, onScale, onMaxScale };
  });

  const zoomTo = (next: number, x: number, y: number) => {
    const box = figure.current!.getBoundingClientRect();
    const drawn = (latest.current.scale > 1 ? view.current!.firstElementChild! : picture.current!).getBoundingClientRect();
    // A point off the picture ends up off it too; the scroller's own bounds hold the edge.
    focal.current = { fx: (x - drawn.left) / drawn.width, fy: (y - drawn.top) / drawn.height, px: x - box.left, py: y - box.top };
    latest.current.onScale(next);
  };
  // For the pinch's listeners: zoomTo reads only refs, so the first is as good as any.
  const zoomAt = useRef(zoomTo);
  usePinch(figure, latest, zoomAt);
  const taps = useDoubleTap((x, y) => {
    if (zoomed) {
      onScale(1);
      return;
    }
    // Stryker disable next-line EqualityOperator: no layout draws an image at exactly minZoom of its fitted size, so > and >= agree.
    if (max > minZoom) zoomTo(max, x, y);
  });

  useEffect(() => {
    latest.current.onMaxScale(max);
  }, [max]);

  // After a zoom, scroll so the focal point is where it was, or to the middle.
  useLayoutEffect(() => {
    const point = focal.current;
    focal.current = null;
    if (!zoomed) return;
    const scroller = view.current!;
    const drawn = scroller.firstElementChild as HTMLElement;
    const { fx, fy, px, py } = point ?? { fx: 0.5, fy: 0.5, px: scroller.clientWidth / 2, py: scroller.clientHeight / 2 };
    scroller.scrollLeft = drawn.offsetLeft + fx * drawn.offsetWidth - px;
    scroller.scrollTop = drawn.offsetTop + fy * drawn.offsetHeight - py;
  }, [scale, zoomed]);

  return (
    <figure
      data-slot="lightbox-figure"
      ref={figure}
      data-ouro-lightbox-figure=""
      data-zoomed={zoomed ? "" : undefined}
      className={figureClass}
      {...taps}
    >
      <img data-slot="lightbox-image" ref={picture} src={image.src} alt={image.alt} decoding="async" fetchPriority={priority} data-ouro-lightbox-image="" className={cn(imageClass, fit && fitImageClass, fit && shown && "[anchor-name:--ouro-lightbox-picture]", zoomed && "invisible")} style={fill} />
      {/* Zoomed, the image covers the caption, so the caption steps aside until it is fitted again. */}
      {(image.title !== undefined || image.caption !== undefined) && (
        <figcaption data-slot="lightbox-caption" className={cn(captionClass, fit && "text-foreground", zoomed && "invisible")}>
          {image.title !== undefined && <span data-slot="lightbox-caption-title" className="font-medium text-foreground">{image.title}</span>}
          {image.caption !== undefined && <span>{image.caption}</span>}
        </figcaption>
      )}
      {zoomed && (
        <div data-slot="lightbox-zoom-frame" className={zoomFrameClass}>
          <div
            data-slot="lightbox-zoom-view"
            ref={view}
            role="group"
            aria-label={zoomLabel}
            tabIndex={0}
            data-ouro-lightbox-zoom-view=""
            data-ouro-control="lightbox"
            data-ouro-part="zoom-view"
            className={zoomViewClass}
          >
            <img
              data-slot="lightbox-zoomed-image"
              src={image.src}
              alt={image.alt}
              className={zoomedImageClass}
              style={{ width: fitted.width * scale, height: fitted.height * scale }}
            />
          </div>
        </div>
      )}
    </figure>
  );
}

/**
 * How soon the viewer fetches an image: the one shown first, then the ones a step either side
 * (around the ends with `loop`), at the browser's own priority, then the rest.
 */
function priorityOf(position: number, shown: number, total: number, loop: boolean): "high" | "low" | undefined {
  const away = Math.abs(position - shown);
  const steps = loop ? Math.min(away, total - away) : away;
  return steps === 0 ? "high" : steps > 1 ? "low" : undefined;
}

/** Starts fetching an image before it is drawn, as a thumbnail is pressed, so the viewer opens on it sooner. */
function warm(src: string): void {
  new Image().src = src;
}

/** How far a finger may move between press and release and still be a tap, not a scroll, in CSS pixels. */
const TAP_SLOP = 10;

/** Whether a press landed beside the picture, its caption and the buttons: on the empty viewer, which a fitted viewer dismisses. */
function beside(target: EventTarget): boolean {
  return !(target as Element).closest("img, figcaption, button, a, input, [data-ouro-lightbox-zoom-view], [data-ouro-lightbox-header], [data-ouro-dialog-title]");
}

/** Steps the carousel even when its settled-position button is still disabled during a scroll. */
function stepCarousel(viewer: HTMLElement, part: "previous" | "next"): void {
  viewer.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!.dispatchEvent(
    new CustomEvent<1 | -1>("ouro-carousel-step", { detail: part === "next" ? 1 : -1 }),
  );
}

/** How far the fitted viewer's buttons sit in from the picture's corner, in pixels. */
const cornerInset = 12;

/**
 * With `fit`, keeps the buttons on the top-end corner of the picture shown: placed in the popup's
 * own (unscaled) pixels, so the viewer growing from its thumbnail moves them with it, and again as
 * the picture is drawn at its size, the popup changes size or another picture is shown. Returns
 * what stops it following.
 */
function followPictureCorner(head: HTMLElement, shown: number): () => void {
  const popup = head.parentElement!;
  const img = popup.querySelectorAll<HTMLImageElement>("[data-ouro-lightbox-figure] > img")[shown];
  if (!img) return () => {};
  const place = () => {
    const box = popup.getBoundingClientRect();
    const pic = img.getBoundingClientRect();
    // The popup's scale as it grows from the thumbnail.
    const unit = box.width / popup.offsetWidth;
    head.style.top = `${Math.round((pic.top - box.top) / unit + cornerInset)}px`;
    // Keep the centred position relative to the popup as it changes, even if the slide moves without resizing.
    head.style.insetInlineEnd = `calc(50% - ${pic.width / unit / 2}px + ${cornerInset}px)`;
  };
  // Stryker disable next-line CallExpression: the observer's first call places them too, and a test cannot catch the frame between.
  place();
  const observer = new ResizeObserver(place);
  observer.observe(popup);
  observer.observe(img);
  // Stryker disable next-line ArrowFunction: observers are called in the order they were made, so one left from the picture shown before places first and the current one after it.
  return () => observer.disconnect();
}

/**
 * The viewer's contents. It mounts when the viewer opens, so it starts on the image chosen; an
 * index the app changes while it is open starts the carousel again on that image.
 */
function LightboxViewer({
  label,
  images,
  loop,
  index,
  onIndexChange,
  nameId,
  closeLabel,
  previousLabel,
  nextLabel,
  positionLabel,
  originalLabel,
  zoomLabel,
  fit,
  shownRef,
}: ViewerProps): JSX.Element {
  const [start, setStart] = useState(index);
  const [current, setCurrent] = useState(index);
  // The image a key or button chose, shown in the position at once while the scroll gets there.
  const [target, setTarget] = useState<number | null>(null);
  const [requested, setRequested] = useState(index);
  const [run, setRun] = useState(0);
  // Only a change to `index` moves the viewer, so an app that does not follow onIndexChange
  // leaves the user where they went.
  if (index !== requested) {
    setRequested(index);
    if (index !== current) {
      setStart(index);
      setCurrent(index);
      setTarget(null);
      setRun(run + 1);
    }
  }
  const header = useRef<HTMLDivElement>(null);
  // What in this viewer had focus just before this render reached the page, as in Carousel.
  const focused = useRef<Element | null>(null);
  // What had focus as the viewer opened, until the frame after the dialog gives the viewer focus.
  const opener = useRef<Element | null>(null);
  const total = images.length;
  // The app may remove images while the viewer is open.
  const shown = Math.min(current, total - 1);
  useLayoutEffect(() => {
    shownRef.current = shown;
  });
  // The position names the image chosen; the carousel announces it once the image has arrived.
  const chosen = target === null ? shown : Math.min(target, total - 1);
  const href = images[shown]?.href;
  // Only the image in view is zoomed, and moving to another image draws it fitted again.
  const [zoom, setZoom] = useState<{ index: number; scale: number } | null>(null);
  const [maxima, setMaxima] = useState<Readonly<Record<number, number>>>({});
  const scale = zoom?.index === shown ? zoom.scale : 1;
  // Stryker disable next-line EqualityOperator: no layout draws an image at exactly minZoom of its fitted size, so > and >= agree.
  const zoomable = (maxima[shown] ?? 1) > minZoom;
  useLayoutEffect(() => {
    if (fit && !CSS.supports?.("(anchor-scope: --ouro-lightbox-viewport) and (position-anchor: --ouro-lightbox-viewport) and (top: anchor(--ouro-lightbox-picture top)) and (inset-inline-end: calc(anchor(end) + (anchor-size(width) - anchor-size(--ouro-lightbox-picture width)) / 2 + 12px))")) {
      return followPictureCorner(header.current!, shown);
    }
  }, [fit, shown]);
  // Focus never falls to the page. What this viewer had focused may be disabled or removed by a change (a header
  // button, the zoomed picture, a caption's own link, the scroller of a carousel that starts again): a header
  // control hands focus along the header, and anything else to the carousel's scroller. WebKit sends no focus event
  // for a removed element, so the dialog cannot tell.
  useLayoutEffect(() => {
    const had = focused.current;
    focused.current = null;
    if (had === null || (document.activeElement !== had && document.activeElement !== document.body)) return;
    if (had.isConnected && !had.matches(":disabled")) return;
    const inHeader = had.matches('[data-ouro-control="lightbox"]:not([data-ouro-part="zoom-view"])');
    header.current!.parentElement!.querySelector<HTMLElement>(inHeader ? "[data-ouro-lightbox-header] button:enabled" : "[data-ouro-carousel-viewport]")!.focus();
  });
  useLayoutEffect(() => {
    const viewer = header.current!.parentElement!;
    let last: Element | null = viewer.contains(document.activeElement) ? document.activeElement : null;
    const onFocus = (event: FocusEvent) => {
      if (event.target === viewer && event.relatedTarget === null && last && (!last.isConnected || last.matches(":disabled"))) {
        const inHeader = last.matches('[data-ouro-control="lightbox"]:not([data-ouro-part="zoom-view"])');
        last = null;
        viewer.querySelector<HTMLElement>(inHeader ? "[data-ouro-lightbox-header] button:enabled" : "[data-ouro-carousel-viewport]")?.focus();
        return;
      }
      last = viewer.contains(event.target as Node) ? event.target as Element : null;
    };
    const onBlur = (event: FocusEvent) => {
      const target = event.target as Element;
      queueMicrotask(() => {
        if (last === target && target.isConnected && !target.matches(":disabled") && document.activeElement !== target) last = null;
      });
    };
    const observer = new MutationObserver(() => {
      const had = last;
      if (!had || (document.activeElement !== had && document.activeElement !== document.body)) return;
      if (had.isConnected && !had.matches(":disabled")) return;
      last = null;
      const inHeader = had.matches('[data-ouro-control="lightbox"]:not([data-ouro-part="zoom-view"])');
      viewer.querySelector<HTMLElement>(inHeader ? "[data-ouro-lightbox-header] button:enabled" : "[data-ouro-carousel-viewport]")?.focus();
    });
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("focusout", onBlur, true);
    observer.observe(viewer, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("focusout", onBlur, true);
    };
  }, []);
  // The dialog chooses the scroller as it opens and focuses it a frame later. When the app's index starts the carousel
  // again in between, that scroller is gone, so the new one takes focus from what opened the viewer. After that frame,
  // focus outside the viewer is left alone, even on what opened it.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (run === 0) {
      opener.current = active;
      // This frame runs before the dialog's, and the app may move the index between the two, so the turn ends a frame later.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          opener.current = null;
        }),
      );
    } else if (opener.current !== null && (active === opener.current || active === document.body)) {
      header.current!.parentElement!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!.focus();
    }
  }, [run]);
  const variant = fit ? "plain" : "outline";
  const position = (
    <span data-slot="lightbox-position" data-ouro-lightbox-position="" data-pending={chosen !== shown ? "" : undefined} className={cn(counterClass, fit && fitCounterClass)}>
      {fillTemplate(positionLabel, chosen + 1, total)}
    </span>
  );
  const buttons = (
    <>
      {href !== undefined && (
        <Button
          href={href}
          target="_blank"
          reloadDocument
          variant={variant}
          tone="secondary"
          size="sm"
          data-ouro-control="lightbox"
          data-ouro-part="original"
          startIcon={ExternalIcon}
        >
          {/* Below 640px only the icon shows; the text still names the link. */}
          <span data-slot="lightbox-original-label" className="max-sm:sr-only">{originalLabel}</span>
        </Button>
      )}
      {zoomable && (
        <Button
          variant={variant}
          tone="secondary"
          size="sm"
          aria-label={zoomLabel}
          aria-pressed={scale > 1}
          data-ouro-control="lightbox"
          data-ouro-part="zoom"
          onClick={() => setZoom({ index: shown, scale: scale > 1 ? 1 : maxima[shown]! })}
        >
          <ZoomIcon out={scale > 1} />
        </Button>
      )}
      <DialogClose
        render={
          <Button variant={variant} tone="secondary" size="sm" aria-label={closeLabel} data-ouro-control="lightbox" data-ouro-part="close">
            <CloseIcon />
          </Button>
        }
      />
    </>
  );
  // Stryker disable next-line ArrayDeclaration: only React Compiler compares it, to reuse the element or not, and no test build runs the compiler.
  const focusChanges = [chosen, run, images, total, loop, zoomable, scale, fit];
  return (
    <>
      <FocusBeforeCommit into={focused} within={() => header.current!.parentElement!} changes={focusChanges} />
      <div ref={header} data-slot="lightbox-header" data-ouro-lightbox-header="" className={fit ? fitHeaderClass : headerClass}>
        <div data-slot="lightbox-title" className={cn(titleClass, fit && fitQuietTitleClass)}>
          <DialogTitle>{label}</DialogTitle>
          {/* The viewer's name: the label and the position, which the header shows apart. One image
              has no position worth naming. */}
          <span id={nameId} hidden>
            {total > 1 ? `${label}, ${fillTemplate(positionLabel, chosen + 1, total)}` : label}
          </span>
        </div>
        {total > 1 && !fit && position}
        {fit ? (
          // Every control in one glass group on the picture's corner.
          <ButtonGroup label={label} glass="sm">
            {total > 1 && (
              <>
                <Button
                  variant="plain"
                  tone="secondary"
                  size="sm"
                  aria-label={previousLabel}
                  data-ouro-control="lightbox"
                  data-ouro-part="previous"
                  data-ouro-scroll-affordance-in-dialog=""
                  disabled={!loop && chosen === 0}
                  onClick={() => stepCarousel(header.current!.parentElement!, "previous")}
                >
                  <ChevronIcon back />
                </Button>
                {position}
                <Button
                  variant="plain"
                  tone="secondary"
                  size="sm"
                  aria-label={nextLabel}
                  data-ouro-control="lightbox"
                  data-ouro-part="next"
                  data-ouro-scroll-affordance-in-dialog=""
                  disabled={!loop && chosen === total - 1}
                  onClick={() => stepCarousel(header.current!.parentElement!, "next")}
                >
                  <ChevronIcon />
                </Button>
              </>
            )}
            {buttons}
          </ButtonGroup>
        ) : (
          buttons
        )}
      </div>
      <Carousel
        key={run}
        label={label}
        loop={loop}
        defaultIndex={start}
        onIndexChange={(next) => {
          setCurrent(next);
          setZoom(null);
          onIndexChange?.(next);
        }}
        onTargetChange={setTarget}
        previousLabel={previousLabel}
        nextLabel={nextLabel}
        slideLabel={positionLabel}
        className={cn(stageClass, fit && fitStageClass)}
      >
        {images.map((image, position) => (
          <LightboxFigure
            key={position}
            image={image}
            shown={position === shown}
            scale={position === shown ? scale : 1}
            onScale={(next) => setZoom({ index: position, scale: next })}
            onMaxScale={(max) => setMaxima((list) => ({ ...list, [position]: max }))}
            zoomLabel={zoomLabel}
            priority={priorityOf(position, shown, total, loop)}
            fit={fit}
          />
        ))}
      </Carousel>
    </>
  );
}

/**
 * Thumbnails that open a full-screen image viewer. Use it for proof screenshots, a listing's
 * photos or before-and-after pairs: pressing a thumbnail opens the viewer on that image. It shows
 * the image as large as the screen allows, uncropped, with its title and caption under it and
 * Close beside the position ("2 of 4") at its top. Step through the images with the arrow keys,
 * the Previous and Next buttons, a trackpad or a swipe, and go to the first or the last with Home
 * or End. The position changes as soon as a key or button chooses an image, and is announced
 * politely, once, when the image arrives. With one image the viewer shows neither
 * the position nor Previous and Next. Escape, Close or a press outside closes it, and focus goes
 * to the thumbnail of the image last shown. The viewer grows from the thumbnail pressed and
 * slides between images; with reduced motion it fades and jumps instead. The thumbnails are
 * fetched as they are drawn, not as they near the screen, so pictures below the fold are there
 * when the reader scrolls to them. Pressing a thumbnail starts fetching its full image before the
 * viewer opens (a finger's or pen's tap, as it lifts without having moved, so a scroll that starts
 * on a thumbnail fetches nothing), and the viewer fetches the image shown first, then the ones a
 * step either side, then the rest.
 * On a phone it runs edge to edge, and an image drawn smaller than its own size zooms to that
 * size with a double-tap or the zoom button, or as far as two fingers pinch it; zoomed, a swipe
 * moves around the image rather than to the next one.
 *
 * For a chat message's pictures, pass `layout="mosaic"`: one frame that shows one picture at its
 * own shape, two side by side, three as one large and two small, and four or more as a 2 by 2
 * grid with "+N" on the last, at most 25rem wide and 17.5rem tall. Pass `fullScreen` for a viewer
 * that covers the whole screen with no frame. An animated image's `still` frame shows in its thumbnail when the user asks for reduced
 * motion.
 *
 * To open the viewer from thumbnails you lay out yourself (a before-and-after pair, a mark on a
 * map), pass `open` with `onOpenChange`, the image as `index`, and follow the user with
 * `onIndexChange`: it then draws no thumbnails, and focus goes back to whatever had it, or to
 * the element `returnFocus` gives for the image last shown, such as its thumbnail.
 *
 * Use `Carousel` instead to show the images in the page one at a time, and `Dialog`
 * when the viewer holds more than images.
 *
 * @group Display
 * @see https://ui.ouroboros.bot/docs/lightbox
 *
 * @example
 * <Lightbox
 *   label="Kitchen photos"
 *   images={[
 *     { src: "/photos/before.jpg", alt: "The old kitchen, with dark cabinets", title: "Before" },
 *     { src: "/photos/after.jpg", alt: "The new kitchen, with white cabinets", title: "After", caption: "Six weeks later" },
 *   ]}
 * />
 * <Lightbox
 *   label="Kitchen photos"
 *   images={photos}
 *   open={open}
 *   index={index}
 *   onOpenChange={setOpen}
 *   onIndexChange={setIndex}
 * />
 * @claim "so a scroll that starts on a" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox fetching > waits for a finger or pen to lift without moving, so a scroll that starts on a thumbnail fetches nothing)
 * @claim "Pressing a thumbnail starts fetching its" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox fetching > starts fetching the full image as its thumbnail is pressed, before the viewer opens)
 * @claim "the viewer fetches the image shown first" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox fetching > fetches the image shown first, then the ones a step either side, then the rest)
 * @claim "The thumbnails are fetched as they" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox thumbnails > is a named list of thumbnail buttons, each named by its image and opening a dialog, fetched as they are drawn)
 * @claim "Step through the images with the" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox navigation > steps with the arrow keys from anywhere in the viewer, in reading order)
 * @claim "Step through the images with the" registry/ouro/components/ouro/lightbox/lightbox.touch.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.touch.test.tsx::Lightbox on a touch screen > moves to the next image with a swipe)
 * @claim "politely, once, when the image arrives" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox viewer > shows the position and announces it once when it changes)
 * @claim "The position changes as soon as" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox viewer > shows the position a key or button chose before the scroll gets there, and announces it once it does)
 * @claim "Step through the images with the" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox navigation > goes to the first and the last image with Home and End)
 * @claim "focus goes to the thumbnail of" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox opening and closing > closes with Escape and gives focus to the thumbnail of the image last shown)
 * @claim "it then draws no thumbnails, and" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > gives focus to what returnFocus gives for the image last shown, or else back to what had it)
 * @claim "With one image the viewer shows" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox viewer > shows no position, Previous or Next for one image)
 * @claim "it then draws no thumbnails, and" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > draws no thumbnails, and opens on index when open)
 * @claim "it then draws no thumbnails, and" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox controlled > gives focus back to what had it when the viewer opened, and grows from it)
 * @claim "an image drawn smaller than its" registry/ouro/components/ouro/lightbox/lightbox.zoom.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.zoom.test.tsx::Lightbox zoom > zooms at a double-tap's point and back with another)
 * @claim "an image drawn smaller than its" registry/ouro/components/ouro/lightbox/lightbox.zoom.test.tsx verify:fileLine(registry/ouro/components/ouro/lightbox/lightbox.zoom.test.tsx, /chromiumOnly\(\"pinches\sbetween\sthe\sfitted\ssize\sand\sthe\simage's\sown\ssize,\sholding\sthe\spoint\sbetween\sthe\sfingers\"/)
 * @claim "zoomed, a swipe moves around the" registry/ouro/components/ouro/lightbox/lightbox.touch.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.touch.test.tsx::Lightbox zoom on a touch screen > zooms with a real double-tap, and then pans with a swipe instead of turning the page)
 * @claim "one frame that shows one picture" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws one picture at its own shape, whole, and 4:3 when its size is unknown)
 * @claim "two side by side, three as" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws two side by side, three as one large and two small, and four or more as a 2 by 2 grid)
 * @claim "four or more as a 2 by" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > shows four of more pictures, the last saying how many more follow, to sight and to screen readers)
 * @claim "at most 25rem wide and 17.5rem" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > is at most 25rem wide and 17.5rem tall at its shape, never wider than its column, unless the app gives it another width)
 * @claim "Pass `fullScreen` for a viewer" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox full screen > covers the whole screen with no frame, from the thumbnails or controlled)
 * @claim "An animated image's `still` frame shows" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox still frames > shows an animated image's still frame in its thumbnail when the user asks for reduced motion)
 * @claim "The viewer grows from the thumbnail" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox motion > grows from the thumbnail that opened it, and only fades with reduced motion)
 */
export function Lightbox(props: LightboxProps): JSX.Element {
  const { motion } = useOuro();
  const reduced = useReducedMotion();
  const {
    label,
    images,
    loop = false,
    closeLabel = "Close",
    previousLabel = "Previous image",
    nextLabel = "Next image",
    positionLabel = "{n} of {total}",
    originalLabel = "Open original",
    zoomLabel = "Zoom",
    onIndexChange,
    className,
    open: openProp,
    index: indexProp,
    onOpenChange,
    returnFocus,
    fullScreen = false,
    fit = false,
    layout: layoutProp = "grid",
    framed = true,
    // Guard props (hint types), dropped here so they never reach the DOM.
    slides,
    fullscreen,
  } = props as LightboxBaseProps & {
    layout?: string;
    framed?: boolean;
    className?: string;
    open?: boolean;
    index?: number;
    onOpenChange?: (open: boolean) => void;
    returnFocus?: (index: number) => HTMLElement | null | undefined;
  };
  const controlled = openProp !== undefined;
  const mountedOpen = useMountedOpen(openProp);
  // A layout that is not one of Ouro UI's (a type error) warns and renders the grid.
  const mosaic = layoutProp === "mosaic";

  useAppearanceClassNameCheck(
    "Lightbox",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; Lightbox draws its own thumbnails`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "Lightbox",
    process.env.NODE_ENV !== "production"
      ? (): DevWarning[] => [
          !label && [
            "label is required; it names the thumbnails and the viewer for screen readers",
            '<Lightbox label="Kitchen photos" images={images}>',
          ],
          images.length === 0 && ["there are no images", '<Lightbox label="Kitchen photos" images={[{ src: "/photos/a.jpg", alt: "…" }]}>'],
          ...images.map(
            (image, position): DevWarning =>
              !image.alt && [
                `images[${position}] has no alt; describe the image for screen readers`,
                `{ src: "${image.src}", alt: "The new kitchen, with white cabinets" }`,
              ],
          ),
          slides !== undefined && ["slides is not a prop", '<Lightbox label="Kitchen photos" images={[{ src, alt }]}>'],
          fullscreen !== undefined && ["fullscreen is not a prop", '<Lightbox label="Kitchen photos" images={images} fullScreen>'],
          layoutProp !== "grid" && layoutProp !== "mosaic" && [`layout="${String(layoutProp)}" is not a layout; use "grid", "mosaic"`, '<Lightbox layout="mosaic">'],
          controlled &&
            typeof onOpenChange !== "function" && [
              "open needs onOpenChange, which closes the viewer",
              '<Lightbox label="Kitchen photos" images={images} open={open} index={index} onOpenChange={setOpen}>',
            ],
          !controlled &&
            (indexProp !== undefined || onOpenChange !== undefined || returnFocus !== undefined) && [
              "index, onOpenChange and returnFocus need open; without it Lightbox draws its own thumbnails",
              '<Lightbox label="Kitchen photos" images={images} open={open} index={index} onOpenChange={setOpen}>',
            ],
          mountedOpen && [
            "mounted already open, so the viewer's open and close transitions don't run; mount it closed and change open",
            '<Lightbox label="Kitchen photos" images={images} open={open} index={index} onOpenChange={setOpen}>',
          ],
          controlled &&
            className !== undefined && [
              "className lays out the thumbnails, and a Lightbox with open draws none",
              '<div className="…"><Lightbox open={open} … /></div>',
            ],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const [ownOpen, setOwnOpen] = useState(false);
  // The viewer's dialog mounts once someone may open it, on a thumbnail's first hover or focus, or as one is pressed,
  // so a page of pictures mounts none until then. It opens only once it has mounted closed, so a thumbnail pressed with
  // neither first (a click from a script) still runs the viewer's opening.
  const [armed, setArmed] = useState(false);
  const [ready, setReady] = useState(false);
  const arm = () => setArmed(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (armed) setReady(true);
  }, [armed]);
  const [start, setStart] = useState(0);
  const open = controlled ? openProp : ownOpen;
  const setOpen = controlled ? (onOpenChange ?? (() => {})) : setOwnOpen;
  // What had focus as the app opened the viewer, read before Base UI makes the page inert.
  const [wasOpen, setWasOpen] = useState(open);
  const [opener, setOpener] = useState<Element | null>(null);
  // Stryker disable next-line ConditionalExpression: read again while open, the opener changes nothing, since the origin is set once per opening.
  if (open !== wasOpen) {
    setWasOpen(open);
    // Stryker disable next-line ConditionalExpression: an opener read as it closes is read again before the next opening uses it.
    if (open) setOpener(document.activeElement);
  }
  const nameId = useId();
  // Stryker disable next-line ArrayDeclaration: each thumbnail's ref writes its own place before the viewer can read it.
  const thumbnails = useRef<(HTMLButtonElement | null)[]>([]);
  // Where a finger or pen came down on a thumbnail, until it lifts or a scroll takes it.
  const tapFrom = useRef<{ x: number; y: number } | null>(null);
  const popup = useRef<HTMLDivElement | null>(null);
  // Whether the press now under way began beside the picture, in a fitted viewer.
  const pressedBeside = useRef(false);
  const shown = useRef(0);
  const viewer = (
    <DialogRoot open={open && (controlled || ready)} onOpenChange={(next) => setOpen(next)}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopupUnchecked
            ref={(node: HTMLDivElement | null) => {
              popup.current = node;
              // Once per opening: the viewer grows from its opener, the thumbnail pressed or, when
              // controlled, what had focus (nothing when the page had none).
              if (!node || node.style.transformOrigin) return;
              const from = controlled ? opener : thumbnails.current[start]!;
              if (!from || from === document.body) return;
              if (!fit) {
                node.style.transformOrigin = zoomOrigin(from, node);
                return;
              }
              const { scale, x, y } = fitFrom(from, node, images[controlled ? (indexProp ?? 0) : start]);
              // fitFrom reads the popup's box, which settles its style at 0.9 in the middle before these are set: with its
              // transition on, setting them would set off a move from the middle toward the thumbnail before the entrance.
              // Set with no transition, they are where the entrance starts (MC-13).
              node.style.transition = "none";
              node.style.transformOrigin = "50% 50%";
              node.style.setProperty("--ouro-lightbox-from-scale", String(scale));
              node.style.setProperty("--ouro-lightbox-from-x", `${Math.round(x)}px`);
              node.style.setProperty("--ouro-lightbox-from-y", `${Math.round(y)}px`);
              void getComputedStyle(node).transform;
              node.style.removeProperty("transition");
            }}
            size="lg"
            className={fit ? fitClass : fullScreen ? cn(popupClass, fullScreenClass) : popupClass}
            data-full-screen={fullScreen && !fit ? "" : undefined}
            data-fit={fit ? "" : undefined}
            onPointerDown={fit ? (event) => (pressedBeside.current = beside(event.target)) : undefined}
            onClick={fit ? (event) => {
              const was = pressedBeside.current;
              pressedBeside.current = false;
              if (was && beside(event.target)) setOpen(false);
            } : undefined}
            aria-labelledby={nameId}
            initialFocus={() => popup.current!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")}
            // Focus goes to the thumbnail of the image last shown. Controlled, that is what
            // returnFocus gives, or else (true) Base UI gives focus back to what had it when the
            // viewer opened. A pressed thumbnail need not have had focus (Safari does not focus a
            // pressed button). A mosaic shows four: an image past them returns to the last, "+N".
            finalFocus={controlled ? () => returnFocus?.(shown.current) ?? true : () => thumbnails.current[mosaic ? Math.min(shown.current, 3) : shown.current]}
            onKeyDown={(event) => stepWithKeys(event, reduced)}
          >
            <LightboxViewer
              label={label}
              images={images}
              loop={loop}
              index={controlled ? (indexProp ?? 0) : start}
              onIndexChange={onIndexChange}
              nameId={nameId}
              closeLabel={closeLabel}
              previousLabel={previousLabel}
              nextLabel={nextLabel}
              positionLabel={positionLabel}
              originalLabel={originalLabel}
              zoomLabel={zoomLabel}
              fit={fit}
              shownRef={shown}
            />
          </DialogPopupUnchecked>
        </DialogViewport>
      </DialogPortal>
    </DialogRoot>
  );
  if (controlled) return viewer;

  const thumbnail = (image: LightboxImage, position: number, more = 0) => (
    <button
      data-slot="lightbox-thumbnail"
      ref={(node) => {
        thumbnails.current[position] = node;
      }}
      type="button"
      aria-haspopup="dialog"
      data-ouro-control="lightbox"
      data-ouro-part="thumbnail"
      {...holdPageAtPress.dialog}
      onPointerEnter={arm}
      onFocus={arm}
      onPointerDown={(event) => {
        // A mouse's press starts the image's fetch, ahead of the click that opens the viewer. A
        // finger or a pen may be starting a scroll, so it waits for a release that has not moved.
        if (event.pointerType === "touch" || event.pointerType === "pen") tapFrom.current = { x: event.clientX, y: event.clientY };
        else warm(image.src);
        holdPageAtPress.dialog.onPointerDown(event);
      }}
      onPointerUp={(event) => {
        const from = tapFrom.current;
        tapFrom.current = null;
        if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) <= TAP_SLOP) warm(image.src);
      }}
      onPointerCancel={() => {
        // A scroll took the finger.
        tapFrom.current = null;
      }}
      data-ouro-allow={mosaic ? "near-miss" : undefined}
      data-ouro-allow-why={mosaic ? "A chat mosaic is one picture cut into tiles with a hairline between them, so the tiles sit close by design." : undefined}
      className={mosaic ? mosaicThumbnailClass : framed ? thumbnailClass : thumbnailFramelessClass}
      onClick={() => {
        setStart(position);
        arm();
        setOwnOpen(true);
      }}
    >
      {/* With reduced motion an animated image's thumbnail shows its still frame: chosen by the browser under the device's setting, always under OuroProvider's motion="reduced", never under "full". */}
      <picture data-slot="lightbox-picture" className="contents">
        {image.still !== undefined && motion !== "full" && <source media={motion === "reduced" ? "all" : "(prefers-reduced-motion: reduce)"} srcSet={image.still} />}
        <img data-slot="lightbox-thumbnail-image" ref={releaseWhenHidden} src={image.thumbnail ?? image.src} alt={image.alt} decoding="async" data-ouro-allow={mosaic ? "near-miss" : undefined} data-ouro-allow-why={mosaic ? "A chat mosaic is one picture cut into tiles with a hairline between them, so the tiles sit close by design." : undefined} className={mosaic ? mosaicImageClass : thumbnailImageClass} />
      </picture>
      {more > 0 && (
        <>
          <span aria-hidden="true" data-slot="lightbox-more" data-ouro-lightbox-more="" className={mosaicMoreClass}>{`+${more}`}</span>
          <span data-slot="lightbox-more-label" className="sr-only">{`, and ${more} more`}</span>
        </>
      )}
    </button>
  );

  if (mosaic) {
    // Four at most show; the viewer steps through the rest from the last, which says how many follow.
    const tiles = images.slice(0, 4);
    const more = images.length - tiles.length;
    const shape = mosaicLayout(tiles.length, images[0]?.width, images[0]?.height);
    return (
      <div data-slot="lightbox" data-ouro="lightbox" data-layout="mosaic" className={cn(mosaicFrameClass, className)} style={{ "--ouro-lightbox-ratio": shape.ratio } as CSSProperties}>
        <ul data-slot="lightbox-mosaic" role="list" aria-label={label} className={cn(framed ? mosaicClass : mosaicFramelessClass, shape.grid)} style={{ aspectRatio: shape.ratio }}>
          {tiles.map((image, position) => (
            <li key={position} data-slot="lightbox-mosaic-cell" className={mosaicCellClass}>
              {thumbnail(image, position, position === tiles.length - 1 ? more : 0)}
            </li>
          ))}
        </ul>
        {armed && viewer}
      </div>
    );
  }

  return (
    <div data-slot="lightbox" data-ouro="lightbox" className={cn("min-w-0", className)}>
      <ul data-slot="lightbox-grid" role="list" aria-label={label} className={gridClass}>
        {images.map((image, position) => (
          <li key={position} data-slot="lightbox-grid-item" className="m-0 p-0">
            {thumbnail(image, position)}
          </li>
        ))}
      </ul>
      {armed && viewer}
    </div>
  );
}
