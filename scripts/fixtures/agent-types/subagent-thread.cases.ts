import { type AgentCase, hint } from "./shared.ts";

/** The subagent-thread snippets in subagent-thread.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "subagentThread01", habit: "a title prop for what the helper was asked", tsc: [hint("string", 'Use <SubagentThread task="Find three dinners">')], dev: '<SubagentThread task="Find three dinners">', names: ["tsc", "dev"] },
  { id: "subagentThread02", habit: "a result prop for what came of it", tsc: [hint("string", 'Use <SubagentThread summary="Found three">')], dev: '<SubagentThread summary="Found three">', names: ["tsc", "dev"] },
  { id: "subagentThread03", habit: "onClick, as on a button", tsc: [hint("() => void", "Use <SubagentThread onOpen={openThread}>")], dev: "<SubagentThread onOpen={openThread}>", names: ["tsc", "dev"] },
];

/** Valid subagent-thread snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["subagentThreadOk01"];
