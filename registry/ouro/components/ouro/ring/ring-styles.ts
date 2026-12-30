export { anchorClass, centerClass, controlClass, dialClass, pointerClass, stopClass };

// Class strings for Ring, apart from the component so its file exports only components (React
// Fast Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The whole ring. What is drawn on it is sized by its width, which keeps its labels apart when it is
 * narrow. While it turns, its stops move by hundredths of a pixel; at
 * rest they sit on whole pixels, so their words are sharp.
 *
 * A container has no width of its own to give a parent that fits its content, such as one that centers
 * it, so the ring gives one that its labels fit in. It still narrows to fit a grid column.
 *
 * @claim "which keeps its labels apart" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring layout > keeps its labels clear of each other, the middle and the edge at $width px with a $root root)
 * @claim "A container has no width of its own to give a parent that fits its content" registry/ouro/components/ouro/ring/ring.test.tsx verify:testExists(registry/ouro/components/ouro/ring/ring.test.tsx::Ring layout > keeps its words whole in a parent that fits its content, and narrows to a grid column)
 * @internal
 */
const controlClass =
  "group/ring @container relative box-border aspect-square w-full min-w-0 max-w-[18rem] [contain-intrinsic-inline-size:min(16rem,60vw)] select-none cursor-grab rounded-full [--corner-shape:round] [corner-shape:round] " +
  "[--ouro-ring-grid:1px] data-dragging:[--ouro-ring-grid:0.01px] data-ouro-settling:[--ouro-ring-grid:0.01px] data-dragging:cursor-grabbing " +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/**
 * The dial the stops travel round, which stays still while they move. It keeps a finger's moves
 * from scrolling the page. The middle is outside it, so a finger there scrolls.
 *
 * @internal
 */
const dialClass =
  "absolute inset-0 box-border touch-none rounded-full group-aria-disabled/ring:touch-auto [--corner-shape:round] [corner-shape:round] border border-solid border-border bg-muted";

/**
 * The mark at the top, over the stop that is chosen.
 *
 * @internal
 */
const pointerClass =
  "absolute inset-x-0 top-[min(var(--ouro-size-1),1.5cqi)] mx-auto size-[min(var(--ouro-size-2),3cqi)] rounded-full [--corner-shape:round] [corner-shape:round] bg-primary forced-colors:bg-[Highlight]";

/**
 * A point on the dial, at its option's angle plus how far the ring has turned. A point and not a
 * box, so the label centred on it lands on whole pixels however wide its words are.
 *
 * @internal
 */
const anchorClass =
  "absolute inset-0 m-auto flex h-0 w-0 items-center justify-center " +
  "[translate:round(calc(sin(var(--ouro-ring-angle)+var(--ouro-ring-turned))*35cqi),var(--ouro-ring-grid))_round(calc(cos(var(--ouro-ring-angle)+var(--ouro-ring-turned))*-35cqi),var(--ouro-ring-grid))]";

/**
 * A choice's label. The chosen one fills with the primary color, at once.
 *
 * @internal
 */
const stopClass =
  "box-border flex min-h-[min(var(--ouro-size-8),20cqi)] w-max max-w-[27cqi] shrink-0 items-center justify-center rounded-full px-[min(var(--ouro-size-1_5),2cqi)] py-ouro-0_5 text-center text-[length:min(0.75rem,max(12px,6cqi))] leading-tight font-medium text-foreground " +
  "[overflow-wrap:anywhere] " +
  "data-selected:bg-primary data-selected:text-primary-foreground " +
  "forced-colors:data-selected:bg-[Highlight] forced-colors:data-selected:text-[HighlightText] forced-colors:data-selected:[forced-color-adjust:none]";

/**
 * The chosen label, large, in the middle.
 *
 * @internal
 */
const centerClass =
  "absolute inset-[round(29%,1px)] box-border cursor-default flex items-center justify-center rounded-full [--corner-shape:round] [corner-shape:round] bg-background p-ouro-2 text-center text-[length:min(1.125rem,max(12px,6.25cqi))] leading-tight font-semibold text-foreground [overflow-wrap:anywhere]";
