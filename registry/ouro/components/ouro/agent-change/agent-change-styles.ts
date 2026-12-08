export { actionsClass, changeClass, defaultAgentChangeLabels, lineClass, reasonClass, receiptClass, targetClass };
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
const changeClass = "grid min-w-0 gap-2";

/** The receipt: its text, with its buttons beside it from 24rem and under it in a narrower pane. @internal */
const receiptClass =
  "@container box-border grid min-w-0 grid-cols-1 items-center gap-x-2 gap-y-1 rounded-ouro-lg border border-solid border-border bg-muted/40 px-3 py-2 " +
  "text-base sm:pointer-fine:text-sm forced-colors:border-[CanvasText] @sm:grid-cols-[minmax(0,1fr)_auto] ouro-arrive";

/** @internal */
const lineClass = "m-0 min-w-0 text-foreground [overflow-wrap:anywhere]";

/** @internal */
const reasonClass = "block text-muted-foreground";

/** @internal */
const actionsClass = "flex flex-wrap items-center gap-1 @max-sm:-ms-3 @max-sm:sm:-ms-2.5";

/**
 * A changed setting's row. The highlight is a wash behind it that fades by itself: a pseudo-element, so the setting's
 * own text keeps its contrast, and inside the row's box, so it adds nothing to a scrolling pane's height.
 *
 * @internal
 */
const targetClass =
  "relative isolate min-w-0 rounded-ouro-md " +
  "data-[highlighted]:before:pointer-events-none data-[highlighted]:before:absolute data-[highlighted]:before:inset-0 data-[highlighted]:before:-z-10 " +
  "data-[highlighted]:before:rounded-[inherit] data-[highlighted]:before:bg-primary/10 data-[highlighted]:before:content-[''] " +
  "data-[highlighted]:before:[animation:ouro-change-fade_1800ms_var(--ouro-ease-out)_forwards] " +
  "forced-colors:data-[highlighted]:outline forced-colors:data-[highlighted]:outline-1 forced-colors:data-[highlighted]:outline-[Highlight]";
