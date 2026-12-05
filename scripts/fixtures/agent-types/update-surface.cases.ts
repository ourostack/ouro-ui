import { type AgentCase, hint } from "./shared.ts";

/** The update-surface snippets in update-surface.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "updateSurface01", habit: "onRetry for the retry button", tsc: [hint("() => void", "Use onCheck={check}")], dev: '<UpdateSurface state="failed" onCheck={check} appName="Tandem">', names: ["tsc", "dev"] },
  { id: "updateSurface02", habit: "a status prop for the state", tsc: [hint("string", 'Use <UpdateSurface state="current">')], dev: '<UpdateSurface state="current" appName="Tandem">', names: ["tsc", "dev"] },
];

/** Valid update-surface snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["updateSurfaceOk01"];
