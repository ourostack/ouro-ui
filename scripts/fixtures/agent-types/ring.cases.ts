import { type AgentCase, hint } from "./shared.ts";

/** The ring snippets in ring.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  {
    id: "ring01",
    habit: "passing items as in list components",
    tsc: [hint("boolean", "Use options={[{ value: \"small\", label: \"Small\" }]}")],
    dev: '<Ring label="Size" options={[{ value: "small", label: "Small" }]} />',
    names: ["tsc", "dev"],
  },
];

/** Valid ring snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["ringOk01"];
