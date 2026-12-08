import { type AgentCase, hint } from "./shared.ts";

/** The agent-change snippets in agent-change.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "agentChange01", habit: "onClose, as in dialogs", tsc: [hint("() => void", "Use <AgentChange onDismiss={(kind) => setChange(null)}>")], dev: "<AgentChange onDismiss={(kind) => setChange(null)}>", names: ["tsc", "dev"] },
  { id: "agentChange02", habit: "text, for the summary", tsc: [hint("summary", "Use change={{ summary, by }}")], dev: "change={{ summary, by }}", names: ["tsc", "dev"] },
];

/** Valid agent-change snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["agentChangeOk01"];
