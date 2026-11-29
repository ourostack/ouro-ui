"use client";

import { useState, type JSX, type Ref } from "react";
import { Collapsible } from "@/registry/ouro/components/ouro/collapsible/collapsible";
import { Spinner } from "@/registry/ouro/components/ouro/spinner/spinner";
import {
  itemClass,
  listClass,
  rootClass,
  statusWords,
  titleClass,
  todoStatusFix,
  type TodoStatus,
} from "@/registry/ouro/components/ouro/todo-list/todo-list-styles";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** One step of an agent's plan. */
export interface TodoItem {
  /** Your app's id for the step. */
  id: string;
  /** What the step is, as the agent wrote it: "Read the recipes". */
  title: string;
  /** Where it stands: `pending` (to do), `in_progress` (doing now) or `done`. */
  status: TodoStatus | (string & { 'Use "pending", "in_progress" or "done"': never });
}

/** Props for {@link TodoList}. */
export interface TodoListProps {
  /**
   * The agent's steps, in its order. With none, TodoList renders nothing.
   *
   * @claim "With none, TodoList renders nothing" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > lists each step with its status under a line that counts the done ones)
   */
  items: readonly TodoItem[];
  /** The title's first word, before the count: "Plan · 2 of 5". @default "Plan" */
  label?: string | undefined;
  /** Whether it is open, when you control it. Pair it with `onOpenChange`. */
  open?: boolean | undefined;
  /**
   * Opens it first and keeps it open after every step is done, until the person closes it.
   *
   * @claim "Opens it first and keeps it open" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > opens first with defaultOpen, and follows open when it is controlled)
   */
  defaultOpen?: boolean | undefined;
  /** Called with the new state when the person opens or closes it. */
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** Layout only: margins, width (`mt-2`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. The steps are `items`: `<TodoList items={[{ id, title, status }]}>`. */
  todos?: { 'Use <TodoList items={[{ id, title, status }]}>': never };
  /** Not a prop. The steps are `items`: `<TodoList items={[{ id, title, status }]}>`. */
  tasks?: { 'Use <TodoList items={[{ id, title, status }]}>': never };
  /** Not a prop. The title's word is `label`: `<TodoList label="Plan">`. */
  title?: { 'Use <TodoList label="Plan">': never };
}

/**
 * An agent's plan, step by step: each step with whether it is to do, under way or done, under one line that counts
 * them, "Plan · 2 of 5". It is open while any step is left, and folds to that line once every step is done; once the
 * person opens or closes it, their choice holds. Each step's status is said in words to a screen reader, not only
 * by its icon. It is built on Collapsible.
 *
 * Its agent side, `todoListAx` in `todo-list-styles.ts`, lets an agent read the plan. It offers no action: the
 * agent writes its plan through its own runtime.
 *
 * Use `Checklist` instead for a list the person ticks off themselves, and `ToolCallGroup` for the calls an agent made.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/todo-list
 *
 * @example
 * <TodoList items={[
 *   { id: "1", title: "Read the recipes", status: "done" },
 *   { id: "2", title: "Build the grocery list", status: "in_progress" },
 *   { id: "3", title: "Book the delivery", status: "pending" },
 * ]} />
 * @claim "under one line that counts them" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > lists each step with its status under a line that counts the done ones)
 * @claim "It is open while any step is left" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > is open while a step is left, folds once every step is done, and keeps the person's choice)
 * @claim "It offers no action" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > declares the plan as a read and offers no action)
 * @claim "Each step's status is said in words" registry/ouro/components/ouro/todo-list/todo-list.test.tsx verify:testExists(registry/ouro/components/ouro/todo-list/todo-list.test.tsx::TodoList > says each step's status in words and shows it by an icon)
 */
export function TodoList(props: TodoListProps): JSX.Element | null {
  const {
    items,
    label = "Plan",
    open,
    defaultOpen,
    onOpenChange,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    todos,
    tasks,
    title,
  } = props;
  useAppearanceClassNameCheck(
    "TodoList",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; TodoList sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  const unknown = items.find((item) => !Object.hasOwn(statusWords, item.status));
  useDevWarnings(
    "TodoList",
    process.env.NODE_ENV !== "production"
      ? () => [
          unknown !== undefined && [`status "${String(unknown.status)}" is not a status; use "pending", "in_progress" or "done"`, todoStatusFix(String(unknown.status))],
          todos !== undefined && ["todos is not a prop; the steps are items", "<TodoList items={[{ id, title, status }]}>"],
          tasks !== undefined && ["tasks is not a prop; the steps are items", "<TodoList items={[{ id, title, status }]}>"],
          title !== undefined && ["title is not a prop; the title's word is label", '<TodoList label="Plan">'],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  // The person's own choice, once they make one; until then it stays open while a step is left.
  const [chosen, setChosen] = useState<boolean | undefined>(defaultOpen === true ? true : undefined);
  if (items.length === 0) return null;
  const done = items.filter((item) => item.status === "done").length;
  const left = done < items.length;
  const expanded = open ?? chosen ?? left;
  return (
    <div ref={ref} data-ouro="todo-list" data-slot="todo-list" className={cn(rootClass, className)}>
      <Collapsible
        open={expanded}
        onOpenChange={(next) => {
          setChosen(next);
          onOpenChange?.(next);
        }}
        title={
          <span data-slot="todo-list-title" className={titleClass}>
            {`${label} · ${done} of ${items.length}`}
          </span>
        }
      >
        <ol data-slot="todo-list-items" className={listClass}>
          {items.map((item) => {
            // A status that is not one of TodoList's (a type error) shows as to do and names the fix in development.
            const status: TodoStatus = Object.hasOwn(statusWords, item.status) ? (item.status as TodoStatus) : "pending";
            return (
              <li key={item.id} data-slot="todo-list-item" data-status={status} className={itemClass}>
                <span data-slot="todo-list-status-cell" className="flex h-[1lh] items-center">
                  <StatusIcon status={status} />
                </span>
                <span data-slot="todo-list-item-title" className={cn("min-w-0 [overflow-wrap:anywhere]", status === "in_progress" ? "font-medium text-foreground" : "text-muted-foreground", status === "done" && "line-through decoration-from-font")}>
                  {item.title}
                  <span data-slot="todo-list-status-label" className="sr-only">{`, ${statusWords[status]}`}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </Collapsible>
    </div>
  );
}

/** A step's icon: an empty circle to do, a spinner under way, a tick done. */
function StatusIcon({ status }: { status: TodoStatus }): JSX.Element {
  if (status === "in_progress") return <Spinner size="sm" label="" aria-hidden="true" />;
  return (
    <svg
      aria-hidden="true"
      data-slot="todo-list-icon"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-ouro-4 shrink-0", status === "done" ? "text-success" : "text-muted-foreground")}
    >
      {status === "done" ? <path d="m3.5 8.5 3 3 6-7" /> : <circle cx="8" cy="8" r="5.5" />}
    </svg>
  );
}
