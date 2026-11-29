export { bodyClass, metaClass, nameClass, noteClass, rowClass, statusCellClass, stepsWords, subagentStatusFix, taskClass };

// Class strings, words and dev-message helpers for SubagentThread, apart from the component so its file exports only
// components (React Fast Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The `Fix:` for a status that is not one of SubagentThread's, with common guesses mapped to Ouro's.
 *
 * @internal
 */
function subagentStatusFix(status: string): string {
  const mapped: Record<string, string> = {
    pending: "running",
    working: "running",
    completed: "done",
    complete: "done",
    success: "done",
    error: "failed",
    blocked: "waiting",
  };
  return `<SubagentThread status="${Object.hasOwn(mapped, status) ? mapped[status] : "done"}">`;
}

/**
 * How many steps a helper took, in words: "1 step", "12 steps".
 *
 * @internal
 */
function stepsWords(steps: number | undefined): string | undefined {
  // Stryker disable next-line ConditionalExpression: Number.isInteger also turns undefined away, so the first test only narrows the type.
  if (steps === undefined || !Number.isInteger(steps) || steps < 0) return undefined;
  return `${steps} ${steps === 1 ? "step" : "steps"}`;
}

/**
 * A run: its status in a column of its own, what it is about, and the button that opens its thread at the end.
 *
 * @internal
 */
const rowClass =
  "box-border grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 py-2 text-base sm:pointer-fine:text-sm";

/**
 * The status column: one line tall, so the icon sits in the middle of the first line however many lines follow.
 *
 * @internal
 */
const statusCellClass = "flex h-[1lh] items-center";

/** @internal */
const bodyClass = "grid min-w-0 gap-0.5";

/** @internal */
const nameClass = "font-medium text-foreground";

/** @internal */
const taskClass = "text-foreground [overflow-wrap:anywhere]";

/**
 * What the helper is doing now, or what came of it, muted.
 *
 * @internal
 */
const noteClass = "m-0 text-muted-foreground [overflow-wrap:anywhere]";

/** @internal */
const metaClass = "m-0 tabular-nums text-muted-foreground";
