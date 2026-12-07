export { chevronClass, mainClass, ownLook, rowClass, rootClass };

// Class strings for TreeRow, apart from the component so its file exports only a component (React Fast Refresh).
// Literal, so the app's Tailwind finds them when it compiles.

/** @internal */
function ownLook(component: string): (token: string) => string {
  return (token) => `remove "${token}"; ${component} sets its own look`;
}

/** @internal */
const rootClass = "box-border grid min-w-0 text-foreground";

/** @internal */
const rowClass = "box-border flex min-w-0 items-center";

/**
 * The chevron's button, or the empty gutter of a leaf: the same width either way, so a leaf's label lines up with a branch's.
 *
 * @internal
 */
const chevronClass =
  "press m-0 box-border inline-flex size-8 min-h-ouro-5 shrink-0 cursor-pointer items-center justify-center rounded-ouro-md border-0 bg-transparent p-0 " +
  "text-muted-foreground touch-manipulation [-webkit-tap-highlight-color:transparent] pointer-coarse:size-ouro-11 " +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid forced-colors:border forced-colors:border-solid";

/**
 * The row's main button: the theme's selected-row fill while selected (`aria-current`, not `data-selected`, which shadcn's stylesheet reads as `data-selected="true"`), the text staying the normal colour.
 *
 * @internal
 */
const mainClass =
  "press m-0 box-border flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-ouro-md border-0 bg-transparent px-2 py-0.5 " +
  "text-start font-[inherit] text-sm font-normal text-foreground touch-manipulation [-webkit-tap-highlight-color:transparent] " +
  "pointer-coarse:min-h-ouro-11 pointer-fine:hover:bg-accent aria-[current=true]:bg-[color:var(--ouro-row-selected,color-mix(in_oklab,var(--accent)_94%,var(--foreground)))] " +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid forced-colors:border forced-colors:border-solid";
