# TodoList

Generated from the source beside it and installed with it, so the two match.

An agent's plan, step by step: each step with whether it is to do, under way or done, under one line that counts them, "Plan · 2 of 5". It is open while any step is left, and folds to that line once every step is done; once the person opens or closes it, their choice holds. Each step's status is said in words to a screen reader, not only by its icon. It is built on Collapsible.

```tsx
import { TodoList } from "@/components/ouro/todo-list/todo-list";

<TodoList items={[
  { id: "1", title: "Read the recipes", status: "done" },
  { id: "2", title: "Build the grocery list", status: "in_progress" },
  { id: "3", title: "Book the delivery", status: "pending" },
]} />
```

- Use `Checklist` instead for a list the person ticks off themselves, and `ToolCallGroup` for the calls an agent made.

Its agent side, `todoListAx` in `todo-list-styles.ts`, lets an agent read the plan. It offers no action: the agent writes its plan through its own runtime.

Props (* is required):
- className: string. Layout only: margins, width (`mt-2`). Appearance classes warn in development.
- defaultOpen: boolean. Opens it first and keeps it open after every step is done, until the person closes it.
- items*: readonly TodoItem[]. The agent's steps, in its order. With none, TodoList renders nothing.
- label: string = "Plan". The title's first word, before the count: "Plan · 2 of 5".
- onOpenChange: ((open: boolean) => void). Called with the new state when the person opens or closes it.
- open: boolean. Whether it is open, when you control it. Pair it with `onOpenChange`.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.

```ts
interface TodoItem {
  /** Your app's id for the step. */
  id: string;
  /** What the step is, as the agent wrote it: "Read the recipes". */
  title: string;
  /** Where it stands: `pending` (to do), `in_progress` (doing now) or `done`. */
  status: TodoStatus;
}
type TodoStatus = "pending" | "in_progress" | "done";
```
