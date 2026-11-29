import { type JSX } from "react";
import { TodoList } from "@/registry/ouro/components/ouro/todo-list/todo-list";

// The live demo at the top of docs/todo-list/: the component as an app would use it, with its props, nothing else.

export default function TodoListDemo(): JSX.Element {
  return (
    <div className="grid w-full max-w-xl gap-3">
      <TodoList
        items={[
          { id: "1", title: "Read the recipes in the shared folder", status: "done" },
          { id: "2", title: "Pick three weeknight dinners", status: "done" },
          { id: "3", title: "Build the grocery list", status: "in_progress" },
          { id: "4", title: "Book Thursday's delivery", status: "pending" },
        ]}
      />
    </div>
  );
}
