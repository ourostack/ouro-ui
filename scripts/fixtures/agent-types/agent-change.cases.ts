import { type AgentCase, hint } from "./shared.ts";

/** The AgentChange snippets in agent-change.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "agentChange01", habit: "onClose for dismissing a receipt", tsc: [hint("() => void", "Use onDismiss={() => setChange(null)}")], dev: "onDismiss={() => setChange(null)}", names: ["tsc", "dev"] },
  { id: "agentChange02", habit: "a message prop for the receipt", tsc: [hint("string", 'Use change={{ summary: "...", by: "..." }}')], dev: 'change={{ summary: "...", by: "..." }}', names: ["tsc", "dev"] },
];

/** Valid AgentChange snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["agentChangeOk01", "agentChangeOk02"];
