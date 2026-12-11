import { type AgentCase, hint } from "./shared.ts";

/** The pane-header snippets in pane-header.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "paneHeader01", habit: "an action prop", tsc: [hint("null", "Use actions={<Button>New</Button>}")], dev: "<PaneHeader actions={<Button>New</Button>} />", names: ["tsc", "dev"] },
  { id: "paneHeader02", habit: "both header looks at once", tsc: [], dev: "<PaneHeader flush scrolled={scrolled} />", names: ["dev"] },
];

/** Valid pane-header snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["paneHeaderOk01", "paneHeaderOk02"];
