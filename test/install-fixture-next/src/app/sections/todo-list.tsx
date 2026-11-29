import { TodoList } from "@/components/ouro/todo-list/todo-list";

// expect: data-ouro="todo-list"
// expect: Rendered on the server
export default function TodoListSection() {
  return <TodoList items={[{ id: "1", title: "Rendered on the server", status: "in_progress" }]} />;
}
