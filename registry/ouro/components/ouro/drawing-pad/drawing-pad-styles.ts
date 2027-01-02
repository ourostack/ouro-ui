export { actionsClass, discClass, paperAreaClass, paperClass, penClass, pensClass, rootClass };

// Class strings for DrawingPad, apart from the component so its file exports only components (React
// Fast Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The pad. As wide as its place, up to 480px, or with `fill` as big as its place.
 * @claim "up to 480px" registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx verify:testExists(registry/ouro/components/ouro/drawing-pad/drawing-pad.test.tsx::DrawingPad layout > is square and as wide as its place, up to 480)
 */
const rootClass = {
  own: "@container box-border flex w-full min-w-0 max-w-[480px] flex-col gap-ouro-3",
  fill: "@container box-border flex h-full min-h-min w-full min-w-0 flex-col gap-ouro-3",
};

/**
 * Where the paper goes. With `fill` it takes the height the pens and buttons leave, and the paper is
 * the largest square in it, never under 200px. A finger beside the paper still scrolls what is round it.
 */
const paperAreaClass = {
  own: "flex w-full shrink-0",
  fill: "flex max-h-[100cqi] min-h-[200px] w-full flex-[1_1_0px] items-center justify-center [container-type:size]",
};

/** The paper, which a finger only draws on. */
const paperClass = {
  own: "block aspect-square w-full cursor-crosshair touch-none rounded-[16px] select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]",
  fill: "block size-[min(100cqi,100cqb)] shrink-0 cursor-crosshair touch-none rounded-[16px] select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]",
};

/** The pens, on a second row when they don't fit. Their gap is small, since a target reaches past its disc. */
const pensClass = "flex shrink-0 flex-wrap justify-center gap-[2px]";

/** A pen's target, as big as a fingertip needs. */
const penClass =
  "group/pen m-0 box-border flex size-[44px] shrink-0 cursor-pointer appearance-none items-center justify-center rounded-full border-0 bg-transparent p-0 [--corner-shape:round] [corner-shape:round] " +
  "press motion-safe:enabled:active:scale-(--ouro-press-scale) " +
  "outline-ring focus-visible:outline-2 focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-50";

/** A pen's color. The chosen one has a ring, which forced colors keep along with the ink. */
const discClass =
  "box-border size-[32px] rounded-full border border-solid border-border outline-offset-2 outline-foreground [--corner-shape:round] [corner-shape:round] " +
  "group-aria-pressed/pen:outline-2 group-aria-pressed/pen:outline-solid [forced-color-adjust:none] forced-colors:outline-[CanvasText]";

/** Undo and Done, which both keep their words whole: Done goes under Undo when they don't fit. */
const actionsClass = "flex shrink-0 flex-wrap gap-ouro-2";
