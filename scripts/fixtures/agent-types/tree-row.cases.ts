import { type AgentCase, hint } from "./shared.ts";

/** The tree-row snippets in tree-row.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "treeRow01", habit: "an active prop", tsc: [hint("true", "Use selected")], dev: '<TreeRow label="Inbox" selected />', names: ["tsc", "dev"] },
];

/** Valid tree-row snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["treeRowOk01"];
