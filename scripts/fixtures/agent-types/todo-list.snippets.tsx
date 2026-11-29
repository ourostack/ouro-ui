// What agents write with todo-list: snippets whose cases are in todo-list.cases.ts.
import { TodoList } from "@/registry/ouro/components/ouro/todo-list/todo-list";

export const todoList01 = <TodoList items={[]} todos={[{ id: "1", title: "Read", status: "done" }]} />;
export const todoList02 = <TodoList items={[]} title="Plan" />;
export const todoListOk01 = <TodoList items={[{ id: "1", title: "Read the recipes", status: "in_progress" }]} label="Steps" defaultOpen onOpenChange={() => {}} className="mt-2" />;
