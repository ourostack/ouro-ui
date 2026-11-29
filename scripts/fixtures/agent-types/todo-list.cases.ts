import { type AgentCase, hint } from "./shared.ts";

const missing = (value: string, fix: string) => `error TS2741: Property ''${fix}'' is missing in type '${value}' but required in type '{ '${fix}': never; }'.`;

/** The todo-list snippets in todo-list.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "todoList01", habit: "todos, as an agent runtime names them", tsc: [missing("{ id: string; title: string; status: string; }[]", "Use <TodoList items={[{ id, title, status }]}>")], dev: "<TodoList items={[{ id, title, status }]}>", names: ["tsc", "dev"] },
  { id: "todoList02", habit: "a title prop for the title's word", tsc: [hint("string", 'Use <TodoList label="Plan">')], dev: '<TodoList label="Plan">', names: ["tsc", "dev"] },
];

/** Valid todo-list snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["todoListOk01"];
