import { type AgentCase } from "./shared.ts";

/** The suggested-edit snippets in suggested-edit.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [];

/** Valid suggested-edit snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["suggestedEditOk01"];
