export { anchorClass, centerClass, controlClass, dialClass, pointerClass, stopClass };

// Class strings for Ring, apart from the component so its file exports only components (React
// Fast Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The whole ring, which takes the finger. While it turns, its stops move by hundredths of a pixel; at
 * rest they sit on whole pixels, so their words are sharp.
 *
 * @internal
 */
const controlClass =
  "relative box-border aspect-square w-full max-w-64 select-none touch-none cursor-grab rounded-full [--corner-shape:round] [corner-shape:round] " +
  "[--ouro-ring-grid:1px] data-dragging:[--ouro-ring-grid:0.01px] data-ouro-settling:[--ouro-ring-grid:0.01px] data-dragging:cursor-grabbing " +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/**
 * The dial the stops travel round. It never turns itself.
 *
 * @internal
 */
const dialClass =
  "@container pointer-events-none absolute inset-0 box-border rounded-full [--corner-shape:round] [corner-shape:round] border border-solid border-border bg-muted";

/**
 * The mark at the top, over the stop that is chosen.
 *
 * @internal
 */
const pointerClass =
  "absolute inset-x-0 top-ouro-1 mx-auto size-ouro-2 rounded-full [--corner-shape:round] [corner-shape:round] bg-primary forced-colors:bg-[Highlight]";

/**
 * A point on the dial, at its option's angle plus how far the ring has turned. A point and not a
 * box, so the label centred on it lands on whole pixels however wide its words are.
 *
 * @internal
 */
const anchorClass =
  "absolute inset-0 m-auto flex size-0 items-center justify-center " +
  "[translate:round(calc(sin(var(--ouro-ring-angle)+var(--ouro-ring-turned))*35cqi),var(--ouro-ring-grid))_round(calc(cos(var(--ouro-ring-angle)+var(--ouro-ring-turned))*-35cqi),var(--ouro-ring-grid))]";

/**
 * A choice's label. The chosen one fills with the primary color, at once.
 *
 * @internal
 */
const stopClass =
  "box-border flex min-h-ouro-8 w-max max-w-ouro-18 shrink-0 items-center justify-center rounded-full px-ouro-2 py-ouro-1 text-center text-xs leading-tight font-medium text-foreground " +
  "[overflow-wrap:anywhere] " +
  "data-selected:bg-primary data-selected:text-primary-foreground " +
  "forced-colors:data-selected:bg-[Highlight] forced-colors:data-selected:text-[HighlightText] forced-colors:data-selected:[forced-color-adjust:none]";

/**
 * The chosen label, large, in the middle.
 *
 * @internal
 */
const centerClass =
  "absolute inset-[29%] box-border flex items-center justify-center rounded-full [--corner-shape:round] [corner-shape:round] bg-background p-ouro-2 text-center text-lg leading-tight font-semibold text-foreground [overflow-wrap:anywhere]";
