export { itemClass, listClass, rootClass, statusWords, titleClass, todoListAx, todoStatusFix };
export type { TodoStatus };

import { defineComponentAx } from "@/registry/ouro/ax/component";

// The agent side, words and class strings for TodoList, apart from the component so its file exports only components
// (React Fast Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/** Where one of the agent's steps stands: not started, under way, or done. */
type TodoStatus = "pending" | "in_progress" | "done";

/**
 * What a screen reader hears after each step, for its status.
 *
 * @internal
 * @claim "What a screen reader hears after each step" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > says each step's status in words and shows it by an icon)
 */
const statusWords: Readonly<Record<TodoStatus, string>> = {
  pending: "to do",
  in_progress: "doing now",
  done: "done",
};

/**
 * The `Fix:` for a status that is not one of TodoList's, with the names other agent runtimes use mapped to Ouro's.
 *
 * @internal
 */
function todoStatusFix(status: string): string {
  const mapped: Record<string, TodoStatus> = {
    completed: "done",
    complete: "done",
    "in-progress": "in_progress",
    inProgress: "in_progress",
    running: "in_progress",
    active: "in_progress",
    todo: "pending",
    "not-started": "pending",
  };
  return `{ status: "${Object.hasOwn(mapped, status) ? mapped[status] : "pending"}" }`;
}

/** @internal */
const rootClass = "box-border grid min-w-0";

/**
 * The title, "Plan · 2 of 5", quieter than the reply around it.
 *
 * @internal
 */
const titleClass = "inline-flex min-w-0 items-center gap-2 font-normal text-muted-foreground tabular-nums";

/**
 * The steps, behind a line at their start edge, as ThinkingBlock's reasoning is.
 *
 * @internal
 */
const listClass =
  "m-0 box-border grid min-w-0 list-none gap-1 border-0 border-s-2 border-solid border-border p-0 ps-3 " +
  "text-(length:--text-sm)";

/**
 * A step: its status icon, then its words. The step under way is in the foreground; the others are muted.
 *
 * @internal
 */
const itemClass = "grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 leading-relaxed";

/**
 * TodoList's agent side, declared with Ouro AX's `defineComponentAx`. An agent may read the plan, each step and where it
 * stands. It offers no action: an agent writes its plan through its own runtime, and the person only reads it.
 *
 * @example
 * todoListAx.reads.map((read) => read.id); // ["plan"]
 * @claim "An agent may read the plan" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > declares the plan as a read and offers no action)
 * @claim "It offers no action" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > declares the plan as a read and offers no action)
 */
const todoListAx = defineComponentAx({
  component: "TodoList",
  reads: [
    {
      id: "plan",
      summary: "The agent's plan: each step, in order, and whether it is to do, under way or done.",
      fields: ["id", "title", "status"],
      consent: "none",
    },
  ],
  actions: [],
});
