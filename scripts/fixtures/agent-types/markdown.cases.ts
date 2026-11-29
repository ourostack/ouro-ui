import { type AgentCase, hint } from "./shared.ts";

/** The markdown snippets in markdown.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "markdown01", habit: "a content prop, as some renderers take", tsc: [hint("string", "Pass the Markdown as children: <Markdown>{reply}</Markdown>")], dev: "<Markdown>{reply}</Markdown>", names: ["tsc", "dev"] },
  { id: "markdown02", habit: "allowHtml, to let raw HTML through", tsc: [hint("boolean", "Markdown never renders HTML; raw HTML shows as text")], dev: "<Markdown>{reply}</Markdown>", names: ["tsc", "dev"] },
];

/** Valid markdown snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["markdownOk01"];
