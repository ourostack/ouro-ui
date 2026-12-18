export { actionsClass, changeClass, foldClass, foldInnerClass, defaultAgentChangeLabels, highlightClass, lineClass, reasonClass, receiptClass, targetClass };
export type { AgentChangeLabels };

// Words and class strings for AgentChange, apart from the component so its file exports only components (React Fast
// Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The words AgentChange says, for apps in other languages.
 *
 * @claim "The words AgentChange says, for apps" registry/ouro/components/ouro/agent-change/agent-change.test.tsx verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > takes its words in another language)
 */
interface AgentChangeLabels {
  /** @default "Dismiss" */
  dismiss?: string | undefined;
  /** @default "Undo" */
  undo?: string | undefined;
}

/** @internal */
const defaultAgentChangeLabels: Required<AgentChangeLabels> = { dismiss: "Dismiss", undo: "Undo" };

/** @internal */
const changeClass = "grid min-w-0";

/** The receipt's fold: a one-row grid whose row shrinks to nothing when the receipt is dismissed. @internal */
const foldClass = {
  open: "grid min-w-0 grid-rows-[1fr]",
  leaving: "grid min-w-0 grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-(--ouro-duration-base) ease-(--ouro-ease-out)",
};

/** The row inside the fold, which carries the space under the receipt so it folds away with it. @internal */
const foldInnerClass = "min-h-0 min-w-0 pb-2";

/** The receipt: its text, with its buttons beside it on a wide pane and under it in a narrower pane. @internal */
const receiptClass =
  "@container box-border grid min-w-0 grid-cols-1 items-center gap-x-2 gap-y-1 rounded-ouro-lg border border-solid border-border dark:border-0 bg-[color-mix(in_oklab,var(--muted)_40%,var(--background))] px-3 py-2 " +
  "text-base sm:pointer-fine:text-sm forced-colors:border-[CanvasText] @sm:grid-cols-[minmax(0,1fr)_auto] ouro-arrive [&_[data-ouro=button][data-tone=primary][data-variant=plain]]:text-[color-mix(in_oklab,var(--primary)_80%,var(--foreground))]";

/** @internal */
const lineClass = "m-0 min-w-0 text-foreground [overflow-wrap:anywhere]";

/** @internal */
const reasonClass = "block text-muted-foreground";

/** @internal */
const actionsClass = "flex flex-wrap items-center gap-1 @max-sm:-ms-3 @max-sm:sm:-ms-2.5";

/**
 * A changed setting's row. The highlight is the row's own background, which fades by itself, so the setting's text sits
 * on it and keeps its contrast, and it stays inside the row's box so it adds nothing to a scrolling pane's height. The
 * row sits outside the control it wraps, in the control's corner shape; its radius is the smaller, vertical inset, so its corner
 * stays clear of the control's own corner.
 *
 * @internal
 */
const targetClass =
  "relative -mx-2 -my-1 min-w-0 rounded-[0.25rem] " +
  "[corner-shape:var(--ouro-control-corner-shape,var(--ouro-corner-shape))] px-2 py-1 " +
  "data-[faded]:bg-transparent! data-[faded]:[transition:background-color_1800ms_var(--ouro-ease-out)]";

/** @internal */
const highlightClass =
  "bg-primary/10 dark:bg-primary/20 [--ouro-target-muted:color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))] [&>*]:[--muted-foreground:var(--ouro-target-muted)] " +
  "forced-colors:outline forced-colors:outline-1 forced-colors:outline-[Highlight]";
