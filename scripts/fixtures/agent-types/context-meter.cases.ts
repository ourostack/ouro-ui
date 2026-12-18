import { type AgentCase, hint } from "./shared.ts";

/** The context-meter snippets in context-meter.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "contextMeter01", habit: "a meter's max", tsc: [hint("number", "Use limit={200000}")], dev: "<ContextMeter used={48000} limit={200000} />", names: ["tsc", "dev"] },
  { id: "contextMeter02", habit: "estimate for an estimate", tsc: [hint("boolean", "Use <ContextMeter estimated>")], dev: "<ContextMeter used={used} limit={limit} estimated />", names: ["tsc", "dev"] },
];

/** Valid context-meter snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["contextMeterOk01"];
