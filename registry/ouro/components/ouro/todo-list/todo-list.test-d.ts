import { type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { TodoList, type TodoItem, type TodoListProps } from "@/registry/ouro/components/ouro/todo-list/todo-list";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ items: TodoItem[] }>().toExtend<TodoListProps>();
expectTypeOf<{
  items: readonly TodoItem[];
  label: "Steps";
  open: true;
  defaultOpen: true;
  onOpenChange: (open: boolean) => void;
  className: "mt-2";
}>().toExtend<TodoListProps>();
expectTypeOf<{ id: "1"; title: "Read the recipes"; status: "in_progress" }>().toExtend<TodoItem>();
expectTypeOf<ComponentProps<typeof TodoList>>().toEqualTypeOf<TodoListProps>();

// items is required, and a step needs its id, title and a status of TodoList's.
expectTypeOf<{ label: "Plan" }>().not.toExtend<TodoListProps>();
expectTypeOf<{ id: "1"; title: "Read" }>().not.toExtend<TodoItem>();
expectTypeOf<{ id: "1"; title: "Read"; status: "completed" }>().not.toExtend<TodoItem>();

// Guessed props name the fix.
expectTypeOf<{ items: TodoItem[]; todos: TodoItem[] }>().not.toExtend<TodoListProps>();
expectTypeOf<{ items: TodoItem[]; tasks: TodoItem[] }>().not.toExtend<TodoListProps>();
expectTypeOf<{ items: TodoItem[]; title: "Plan" }>().not.toExtend<TodoListProps>();
