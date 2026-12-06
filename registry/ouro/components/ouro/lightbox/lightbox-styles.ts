export {
  fullScreenClass,
  mosaicCellClass,
  mosaicClass,
  mosaicFrameClass,
  mosaicFramelessClass,
  mosaicImageClass,
  mosaicLayout,
  mosaicMoreClass,
  mosaicThumbnailClass,
  captionClass,
  counterClass,
  figureClass,
  fitClass,
  fitFrom,
  fitCounterClass,
  fitHeaderClass,
  fitImageClass,
  fitQuietTitleClass,
  fitStageClass,
  gridClass,
  headerClass,
  imageClass,
  popupClass,
  stageClass,
  thumbnailClass,
  thumbnailFramelessClass,
  thumbnailImageClass,
  titleClass,
  zoomedImageClass,
  zoomFrameClass,
  zoomOrigin,
  zoomViewClass,
};

// Class strings and helpers for Lightbox, apart from the component so its file exports only
// components (React Fast Refresh). Class strings are literal so the app's Tailwind finds them.

/**
 * The thumbnails: as many columns of at least 8rem as fit. @internal
 *
 * @claim "as many columns of at least 8rem as fit" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox thumbnails > lays the thumbnails out in as many columns of at least 8rem as fit)
 */
const gridClass = "m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,8rem),1fr))] gap-3 p-0";

/**
 * A thumbnail: a 4:3 button whose picture zooms a little under a mouse, and which presses in
 * like the other controls. Its border keeps an edge in forced colours. @internal
 *
 * @claim "A thumbnail: a 4:3 button" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox thumbnails > lays the thumbnails out in as many columns of at least 8rem as fit)
 */
const thumbnailClass =
  "group press relative box-border block aspect-4/3 w-full m-0 p-0 overflow-hidden cursor-zoom-in " +
  "rounded-ouro-lg border border-solid border-border bg-muted [-webkit-tap-highlight-color:transparent] " +
  "motion-safe:active:scale-(--ouro-press-scale) " +
  "outline-ring outline-offset-2 focus-visible:outline-2";

/**
 * A thumbnail with `framed={false}`: edge to edge with whatever it sits in (a message bubble's
 * own corner radius, through `rounded-ouro-inner`'s `--ouro-fr`/`--ouro-fi`), with no hairline or
 * placeholder tint, only a forced-colours edge.
 *
 * @claim "with no hairline or placeholder tint" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox thumbnails > draws thumbnails edge to edge, with no hairline, when framed is false)
 * @internal
 */
const thumbnailFramelessClass =
  "group press relative box-border block aspect-4/3 w-full m-0 p-0 overflow-hidden cursor-zoom-in " +
  "rounded-ouro-inner forced-colors:border forced-colors:border-solid [-webkit-tap-highlight-color:transparent] " +
  "motion-safe:active:scale-(--ouro-press-scale) " +
  "outline-ring outline-offset-2 focus-visible:outline-2";

/** @internal */
const thumbnailImageClass =
  "block size-full object-cover " +
  "motion-safe:transition-transform motion-safe:duration-(--ouro-duration-slow) motion-safe:ease-(--ouro-ease-out) " +
  "motion-safe:pointer-fine:group-hover:scale-[1.04]";

/**
 * The viewer fills the screen, less the dialog's margin, up to 72rem wide; below 640px it runs
 * edge to edge, so a wide image gets the phone's whole width. It grows from
 * the thumbnail that opened it, from 0.9 rather than the dialog's 0.96; with reduced
 * motion it only fades, by the dialog's own rule. @internal
 *
 * @claim "up to 72rem wide" registry/ouro/components/ouro/lightbox/lightbox-styles.ts verify:fileLine(registry/ouro/components/ouro/lightbox/lightbox-styles.ts, /"h-full max-w-\[72rem\]/)
 * @claim "It grows from the thumbnail that" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox motion > grows from the thumbnail that opened it, and only fades with reduced motion)
 */
const popupClass =
  "h-full max-w-[72rem] data-starting-style:[transform:scale(0.9)] data-ending-style:[transform:scale(0.9)] " +
  "max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none";

/**
 * With `fullScreen`, the viewer covers the whole screen at every width: it steps over the
 * dialog's margin and drops its corners, hairline and shadow, so only the image and its bar show.
 * The viewport keeps the safe-area insets past that margin. Behind the image it is one solid,
 * quiet field in both themes, as picture viewers draw it: the backdrop colour, fully opaque, so
 * nothing of the page shows through, with the theme's dark palette inside (the `dark` class, Ouro's
 * dark mode), so the title, the position and the buttons read on it. In forced colours it is the
 * system's opaque Canvas. @internal
 *
 * @claim "Behind the image it is one solid," registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox full screen > hides the page behind one solid field in the light theme too, with readable controls)
 * @claim "In forced colours it is the" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:fileLine(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx, /chromiumOnly\(\"leaves forced colours to the system\"/)
 *
 * @claim "With `fullScreen`, the viewer covers the" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox full screen > covers the whole screen with no frame, from the thumbnails or controlled)
 */
const fullScreenClass =
  "dark -m-4 h-[calc(100%+2rem)] max-h-none w-[calc(100%+2rem)] max-w-none rounded-none ring-0 shadow-none " +
  "bg-(--ouro-backdrop-color) text-foreground forced-colors:bg-[Canvas]";

/**
 * With `fit`, the viewer is the picture alone: the popup covers the whole screen, over the scrim, its
 * panel, hairline and shadow taken away, so a press anywhere that is not the
 * image, the caption or a button lands on it and dismisses the viewer. It grows from the thumbnail's
 * size (`--ouro-lightbox-from-scale`, from the thumbnail's place `--ouro-lightbox-from-x` and
 * `--ouro-lightbox-from-y`, set as it opens), not from 0.9. With reduced motion it only fades, by the dialog's own rule. @internal
 *
 * @claim "grows from the thumbnail's size" registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > grows from the thumbnail's size, not from 0.9, and only fades with reduced motion)
 */
const fitClass =
  "-m-4 h-[calc(100%+2rem)] max-h-none w-[calc(100%+2rem)] max-w-none rounded-none bg-transparent ring-0 shadow-none " +
  "[anchor-scope:--ouro-lightbox-viewport,--ouro-lightbox-picture] " +
  "[--ouro-bg:transparent] [--ouro-bd:transparent] [--ouro-sq-w:0px] " +
  "data-starting-style:[transform:translate(var(--ouro-lightbox-from-x,0px),var(--ouro-lightbox-from-y,0px))_scale(var(--ouro-lightbox-from-scale,0.9))] " +
  "data-ending-style:[transform:translate(var(--ouro-lightbox-from-x,0px),var(--ouro-lightbox-from-y,0px))_scale(var(--ouro-lightbox-from-scale,0.9))]";

/** With `fit`, the gallery's name in the bar is a quiet line, not a heading. @internal */
const fitQuietTitleClass =
  "[&_[data-ouro-dialog-title]]:text-sm [&_[data-ouro-dialog-title]]:font-normal [&_[data-ouro-dialog-title]]:text-muted-foreground";

/**
 * With `fit`, the buttons are the picture's own: a cluster of glass on its top-end corner, set in
 * from it (the viewer places it as the picture is drawn), as a picture viewer's close sits on the
 * picture rather than at the screen's edge. The gallery's name is kept for screen readers only. The glass is dark in
 * either theme, as a photo viewer's controls are, so its light text and icons read over a picture of any colour. @internal
 */
const fitHeaderClass =
  "dark absolute z-1 flex items-center gap-2 [position-anchor:--ouro-lightbox-viewport] " +
  "top-[calc(anchor(--ouro-lightbox-picture_top)+12px)] " +
  "end-[calc(anchor(end)+(anchor-size(width)-anchor-size(--ouro-lightbox-picture_width))/2+12px)] " +
  "[&>:first-child]:sr-only [&>*]:[--ouro-glass:black] [&>*]:[--ouro-glass-tint:55%]";

/** With `fit`, "2 of 4" sits between Previous and Next in their glass group. @internal */
const fitCounterClass = "flex items-center px-1 text-foreground";

/** With `fit`, the picture's corners are a large squircle, as a picture viewer's photo is. @internal */
const fitImageClass = "rounded-ouro-2xl";

/**
 * With `fit`, the carousel's own Previous and Next give way to the ones on the picture's corner,
 * which press them. @internal
 */
const fitCarouselControlsClass = "[&_[data-ouro-carousel-buttons]]:hidden";

/** With `fit`, the picture keeps the same margin above it as below and beside it. @internal */
const fitStageClass = `pt-3 sm:pt-5 [&_[data-ouro-carousel-viewport]]:[anchor-name:--ouro-lightbox-viewport] ${fitCarouselControlsClass}`;

/**
 * Around a mosaic: as wide as its column, at most 25rem, and no wider than keeps it 17.5rem tall at
 * its shape (`--ouro-lightbox-ratio`, width over height), as big as a chat shows pictures. Where the
 * column takes its width from what is in it, as a chat bubble's does, an empty strut (`::before`)
 * asks for that size, so the mosaic has it from the first frame, before its pictures load and when
 * they fail, as wide as a loaded picture made it before its pictures were pinned to their cells, and
 * never wider than its column. @internal
 *
 * @claim "so the mosaic has it from the first frame" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic in a chat message > holds %s at its final box from the first frame, before its pictures load and when they fail)
 * @claim "as wide as a loaded picture made it before" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic in a chat message > is as big as before its pictures were pinned, in a column as wide as what is in it (%ipx, %s))
 *
 * @claim "as big as a chat shows pictures" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > is at most 25rem wide and 17.5rem tall at its shape, never wider than its column, unless the app gives it another width)
 */
const mosaicFrameClass =
  "w-full min-w-0 max-w-[min(100%,25rem,calc(17.5rem*var(--ouro-lightbox-ratio)))] " +
  "before:block before:h-0 before:w-[min(25rem,calc(17.5rem*var(--ouro-lightbox-ratio)))] before:max-w-full before:content-['']";

/** The mosaic's frame: rounded corners and a hairline, with the card colour in the gaps between its pictures. @internal */
const mosaicClass =
  "relative m-0 grid w-full list-none gap-0.5 overflow-hidden p-0 " +
  "rounded-ouro-lg border border-solid border-border bg-card";

/**
 * The mosaic's frame with `framed={false}`: edge to edge with whatever it sits in (a message
 * bubble's own corner radius, through `rounded-ouro-inner`), with no hairline, only a
 * forced-colours edge; the card colour still shows in the gaps between its pictures.
 *
 * @claim "with no hairline" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws edge to edge, with no hairline, when framed is false)
 * @internal
 */
const mosaicFramelessClass =
  "relative m-0 grid w-full list-none gap-0.5 overflow-hidden p-0 " +
  "rounded-ouro-inner forced-colors:border forced-colors:border-solid bg-card";

/**
 * A mosaic's cell; the first of three spans both rows. @internal
 *
 * @claim "the first of three spans both rows" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws two side by side, three as one large and two small, and four or more as a 2 by 2 grid)
 */
const mosaicCellClass = "relative m-0 min-h-0 min-w-0 p-0 [&:first-child:nth-last-child(3)]:row-span-2";

/**
 * A mosaic's picture fills its cell from its corners: the button is pinned to the cell, and the
 * picture stretches over the button's one grid cell, so no percentage height is resolved inside the
 * mosaic's grid, which WebKit does slowly within nested flex columns, as in a conversation. @internal
 *
 * @claim "fills its cell from its corners" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > pins each picture to its cell's corners, with no percentage height to resolve, and fills it exactly)
 * @claim "which WebKit does slowly within nested flex columns" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:fileLine(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx, /it\.skipIf\(server\.browser !== "webkit"\)\("lays out a conversation of many mosaics quickly in WebKit"/)
 */
const mosaicThumbnailClass =
  "group press absolute inset-0 box-border grid grid-cols-1 grid-rows-1 m-0 p-0 overflow-hidden cursor-zoom-in border-0 bg-muted " +
  "[-webkit-tap-highlight-color:transparent] motion-safe:active:scale-(--ouro-press-scale) " +
  "outline-none after:pointer-events-none after:absolute after:inset-0 after:z-1 after:content-[''] " +
  "after:outline-ring after:-outline-offset-2 focus-visible:after:outline-2";

/**
 * A mosaic's picture: stretched over its button's one grid cell, cropped to it, with no size of its own. @internal
 *
 * @claim "with no size of its own" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > pins each picture to its cell's corners, with no percentage height to resolve, and fills it exactly)
 */
const mosaicImageClass =
  "block min-h-0 min-w-0 self-stretch justify-self-stretch object-cover " +
  "motion-safe:transition-transform motion-safe:duration-(--ouro-duration-slow) motion-safe:ease-(--ouro-ease-out) " +
  "motion-safe:pointer-fine:group-hover:scale-[1.04]";

/** "+3" over the last picture shown, when more follow it in the viewer. @internal */
const mosaicMoreClass =
  "pointer-events-none absolute inset-0 flex items-center justify-center " +
  "bg-[color-mix(in_oklab,var(--foreground)_45%,transparent)] text-2xl font-semibold text-background";

/**
 * How a mosaic lays out `count` pictures, as Teams and other chat apps do: one at its own shape
 * (whole, never cropped, 4:3 when its size is unknown); two side by side in a 2:1 frame; three as
 * one large and two small in a 3:2 frame; four or more as a 2 by 2 grid in a 4:3 frame. @internal
 *
 * @claim "How a mosaic lays out `count` pictures" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws one picture at its own shape, whole, and 4:3 when its size is unknown)
 * @claim "How a mosaic lays out `count` pictures" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws two side by side, three as one large and two small, and four or more as a 2 by 2 grid)
 */
function mosaicLayout(count: number, width?: number, height?: number): { ratio: number; grid?: string } {
  if (count === 1) {
    const [w, h] = [width ?? 0, height ?? 0];
    const own = w > 0 && h > 0 ? w / h : 4 / 3;
    // One cell needs no tracks of its own: the grid's single implicit one fills the frame.
    return { ratio: own };
  }
  if (count === 2) return { ratio: 2, grid: "grid-cols-2 grid-rows-1" };
  if (count === 3) return { ratio: 3 / 2, grid: "grid-cols-[3fr_2fr] grid-rows-2" };
  return { ratio: 4 / 3, grid: "grid-cols-2 grid-rows-2" };
}

/** The bar above the image: the gallery's name, the position, the original's link and Close. @internal */
const headerClass = "box-border flex min-h-14 shrink-0 items-center gap-2 py-2 pe-2 ps-5";

/** @internal */
const titleClass = "min-w-0 flex-1";

/** @internal */
const counterClass = "shrink-0 text-sm tabular-nums text-muted-foreground";

/**
 * The carousel fills the rest: the image row takes what the buttons leave. Keyboard focus on the
 * images draws its ring around the image shown, not around the whole stage (imageClass); in forced colours the
 * stage keeps the system's ring as well. @internal
 *
 * @claim "Keyboard focus on the images draws" registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox full screen > rings the image shown, not the stage, when the images have keyboard focus)
 */
const stageClass =
  "min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] px-3 pb-5 sm:px-5 " +
  "[&_[data-ouro-carousel-viewport]]:not-forced-colors:focus-visible:outline-none";

/**
 * The image and its caption, centred together: the image's row takes what the caption leaves,
 * so the caption sits right under the image at any shape of screen. @internal
 *
 * @claim "so the caption sits right under" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox viewer > fits the image to the screen, uncropped, with the caption right under it, on a phone and on a desktop)
 */
const figureClass =
  "relative m-0 grid h-full min-h-0 grid-rows-[minmax(0,auto)] content-center justify-items-center gap-3 " +
  "touch-pan-x touch-pan-y";

/**
 * With `fit`, the figure's content starts a whole number of pixels down (`--ouro-lightbox-lead`, measured with the
 * fitted size) rather than centring on a leftover that may be half a pixel. @internal
 */
export const fitFigureClass = "content-start pt-(--ouro-lightbox-lead,0px)";

/**
 * The image, as large as fits and never cropped, with rounded corners and a hairline. @internal
 *
 * @claim "as large as fits and never cropped" registry/ouro/components/ouro/lightbox/lightbox.test.tsx verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.test.tsx::Lightbox viewer > fits the image to the screen, uncropped, with the caption right under it, on a phone and on a desktop)
 */
const imageClass =
  "block min-h-0 max-h-full max-w-full object-contain rounded-ouro-lg ring-1 ring-border/60 outline-ring outline-offset-2 " +
  "in-[[data-ouro-carousel-viewport]:focus-visible:not([data-ouro-pressed-focus])]:outline-2";

/**
 * A zoomed image's scroller, over the whole slide: one finger, a trackpad or the arrow keys move
 * around the image, and a swipe that reaches its edge stops there rather than turning the page.
 * The browser's own pinch-zoom is off on the figure (it pans only), so a pinch zooms the image.
 * The image sits in the middle while it is smaller than the scroller. @internal
 *
 * @claim "a swipe that reaches its edge" registry/ouro/components/ouro/lightbox/lightbox-styles.ts verify:fileLine(registry/ouro/components/ouro/lightbox/lightbox-styles.ts, /overflow-auto overscroll-contain/)
 */
const zoomViewClass =
  "absolute inset-0 flex overflow-auto overscroll-contain rounded-ouro-lg " +
  "outline-ring -outline-offset-2 focus-visible:outline-2 " +
  "forced-colors:border forced-colors:border-solid";

/** The panel the zoomed image scrolls in: it holds the fill and clips the picture to the panel's corners in either theme, which the scroller's own scrolling cannot show. @internal */
const zoomFrameClass = "absolute inset-0 overflow-hidden rounded-ouro-lg bg-popover";

/** @internal */
const zoomedImageClass = "m-auto block max-w-none max-h-none shrink-0";

/** @internal */
const captionClass = "m-0 grid max-w-prose shrink-0 gap-1 text-center text-sm leading-5 text-muted-foreground";

/**
 * Where the viewer grows from: the centre of the thumbnail that opened it, in the viewer's
 * own coordinates. Offsets leave out the viewer's starting scale. @internal
 */
function zoomOrigin(thumbnail: Element, popup: HTMLElement): string {
  const rect = thumbnail.getBoundingClientRect();
  const x = rect.left + rect.width / 2 - popup.offsetLeft;
  const y = rect.top + rect.height / 2 - popup.offsetTop;
  return `${Math.round(x)}px ${Math.round(y)}px`;
}

/** The margin around the fitted image, above, below and beside it. */
const margin = 20;

/**
 * Where a fitted viewer starts: scaled to the size the thumbnail shows the picture at, and moved so
 * the picture's centre is on the thumbnail's, the viewer's own centre being where it scales from.
 * The picture's shape is the image's own, else the thumbnail's picture's, else the thumbnail's. @internal
 */
function fitFrom(thumbnail: Element, popup: HTMLElement, shape?: { width?: number | undefined; height?: number | undefined }): { scale: number; x: number; y: number } {
  const rect = thumbnail.getBoundingClientRect();
  const picture = thumbnail.querySelector("img");
  const [w, h] = shape?.width && shape.height ? [shape.width, shape.height] : picture?.naturalWidth && picture.naturalHeight ? [picture.naturalWidth, picture.naturalHeight] : [rect.width, rect.height];
  const room = { width: popup.offsetWidth - 2 * margin, height: popup.offsetHeight - 2 * margin };
  const drawn = Math.min(room.width, (room.height * w) / h);
  const scale = Math.min(1, Math.max(0.05, rect.width / drawn));
  const box = popup.getBoundingClientRect();
  // The image sits on the popup's own centre, which the popup scales from.
  return {
    scale,
    x: rect.left + rect.width / 2 - (box.left + box.width / 2),
    y: rect.top + rect.height / 2 - (box.top + box.height / 2),
  };
}
