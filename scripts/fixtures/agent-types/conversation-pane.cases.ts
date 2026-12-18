import { type AgentCase, hint } from "./shared.ts";

/** The conversation-pane snippets in conversation-pane.snippets.tsx that make mistakes. */
export const agentCases: AgentCase[] = [
  {
    id: "conversationPane01",
    habit: "a heading instead of a header",
    tsc: [hint("string", 'Use header={<PaneHeader title="Conversation" />}')],
    dev: '<ConversationPane header={<PaneHeader title="Conversation" />} composer={composer} label="Conversation">',
    names: ["tsc", "dev"],
  },
];

/** Valid conversation-pane snippets. */
export const validSnippets: string[] = ["conversationPaneOk01"];
