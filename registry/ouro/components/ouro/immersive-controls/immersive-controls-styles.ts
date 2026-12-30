export { barClass, barEdges, controlsClass };

// Class strings are literal so the app's Tailwind finds them when it compiles.

/**
 * A bar over the content. Only its controls take presses, so the content between them still does.
 * Hidden (`data-closed`), it slides past its own edge and fades; with reduced motion it fades in place.
 */
const barClass =
  "group/immersive-bar pointer-events-none fixed inset-x-0 z-(--ouro-layer) box-border print:hidden " +
  "ps-[max(1rem,env(safe-area-inset-left,0px))] pe-[max(1rem,env(safe-area-inset-right,0px))] " +
  "transition-[translate,opacity] duration-(--ouro-duration-base) ease-(--ouro-ease-out) data-closed:opacity-0 " +
  "motion-reduce:transition-opacity motion-reduce:duration-(--ouro-duration-fast) motion-reduce:data-closed:translate-y-0";

/** Each bar's edge of the screen, inside the safe area there and at least 8px in. */
const barEdges = {
  top: "top-0 pt-[max(0.5rem,env(safe-area-inset-top,0px))] data-closed:-translate-y-full",
  bottom: "bottom-0 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] data-closed:translate-y-full",
} as const;

/**
 * The bar's controls, spread from its leading end to its trailing end. Once the bar has gone they are not
 * drawn at all: `visibility` changes when the fade ends, and at once when the bar comes back.
 * Glass here is four fifths card colour, since a picture can be as light or as dark as the text on it, and all
 * card colour where a person asks for more contrast or less transparency.
 */
const controlsClass =
  "flex flex-wrap items-center justify-between gap-2 *:pointer-events-auto " +
  "[--ouro-glass:var(--card)] [--ouro-glass-tint:80%] [--ouro-glass-solid:var(--card)] " +
  "group-data-closed/immersive-bar:invisible group-data-closed/immersive-bar:*:pointer-events-none " +
  "group-data-closed/immersive-bar:[transition:visibility_0s_linear_var(--ouro-duration-base)] " +
  "motion-reduce:group-data-closed/immersive-bar:[transition:visibility_0s_linear_var(--ouro-duration-fast)]";
