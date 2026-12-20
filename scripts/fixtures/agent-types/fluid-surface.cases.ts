import type { AgentCase } from "./shared.ts";

/** The fluid-surface snippets in fluid-surface.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  {
    id: "fluidSurface01",
    habit: "a state prop for where the person is",
    // tsc double-quotes this hint's key, because it has braces in it, so shared.ts's `hint` (single quotes) can't build it.
    tsc: [`error TS2322: Type '() => void' is not assignable to type '{ "Use run={kept} onRunChange={keep}": never; }'.`],
    dev: "<FluidSurface run={kept} onRunChange={keep} />",
    names: ["tsc", "dev"],
  },
];

/** Valid fluid-surface snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["fluidSurfaceOk01"];
