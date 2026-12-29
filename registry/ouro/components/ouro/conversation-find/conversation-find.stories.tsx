import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type JSX } from "react";
import { ConversationFind } from "@/registry/ouro/components/ouro/conversation-find/conversation-find";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListFindReport } from "@/registry/ouro/components/ouro/message/message-list";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

const lines = ["Lunch at noon?", "Nothing to add.", "Café for lunch, or LUNCH out", "Straße ahead", "Back for lunch at one"];

/** A conversation under its find bar, wired the way an app does: the list reports, the bar steps. */
function FindableChat(): JSX.Element {
  const [query, setQuery] = useState("lunch");
  // Starts on the match nearest where the list opens (its newest message), the same as find landing on the
  // closest hit to the caret. The first match sits far enough above it that revealing it with the list this
  // short would leave the "Jump to latest" pill, which floats over the viewport's own edge rather than the
  // document's, with no message-sized gap left anywhere to land clear of it.
  const [current, setCurrent] = useState<number | null>(2);
  const [report, setReport] = useState<MessageListFindReport>({ count: 0, current: null, partial: false });
  return (
    <div style={{ display: "grid", gap: "var(--ouro-gap-min)", maxWidth: 480, background: "var(--background)", color: "var(--foreground)", border: "1px solid var(--border)", padding: "var(--ouro-gap-min)" }}>
      <ConversationFind
        label="Find in conversation"
        query={query}
        onQueryChange={(next) => {
          setQuery(next);
          setCurrent(0);
        }}
        count={report.count}
        current={report.current}
        partial={report.partial}
        onCurrentChange={setCurrent}
        onClose={() => setQuery("")}
      />
      <MessageList label="Chat" style={{ height: 240 }} find={{ query, current: current ?? 0 }} onFindMatches={setReport}>
        {lines.map((text, index) => (
          <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
            {text}
          </Message>
        ))}
      </MessageList>
    </div>
  );
}

/**
 * A 300-message conversation, windowed: stepping to the second match draws and shows a message that was not drawn. Opened from a
 * search result, the app knows the message the hit is in and passes it as `initialAnchor`, so the list opens there.
 */
function LongFindableChat({ initialAnchor }: { initialAnchor?: string }): JSX.Element {
  const [current, setCurrent] = useState(0);
  const [report, setReport] = useState<MessageListFindReport>({ count: 0, current: null, partial: false });
  return (
    <div style={{ display: "grid", gap: "var(--ouro-gap-min)", maxWidth: 480, background: "var(--background)", color: "var(--foreground)", border: "1px solid var(--border)", padding: "var(--ouro-gap-min)" }}>
      <ConversationFind label="Find in conversation" query="lunch" onQueryChange={() => {}} count={report.count} current={report.current} partial={report.partial} onCurrentChange={setCurrent} onClose={() => {}} />
      <MessageList label="Chat" style={{ height: 240 }} initialAnchor={initialAnchor} find={{ query: "lunch", current }} onFindMatches={setReport}>
        {Array.from({ length: 300 }, (_, index) => (
          <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
            {index === 12 || index === 250 ? `Lunch at ${index}?` : `Message ${index}`}
          </Message>
        ))}
      </MessageList>
    </div>
  );
}

const meta = {
  title: "Chat/ConversationFind",
  component: ConversationFind,
  parameters: { layout: "centered" },
} satisfies Meta<typeof ConversationFind>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The bar over a conversation: three of the five messages hold "lunch", current on the nearest one. */
export const WithMessageList: Story = {
  args: { label: "Find in conversation", query: "lunch", onQueryChange: () => {}, count: 3, current: 2, onCurrentChange: () => {}, onClose: () => {} },
  render: () => <FindableChat />,
};

/** A search with no match says so, and its step buttons stay in the tab order but do nothing. */
export const NoMatches: Story = {
  args: { label: "Find in conversation", query: "zebra", onQueryChange: () => {}, count: 0, current: null, onCurrentChange: () => {}, onClose: () => {} },
  render: (args) => (
    <div style={{ maxWidth: 480, background: "var(--background)", color: "var(--foreground)", border: "1px solid var(--border)", padding: "var(--ouro-gap-min)" }}>
      <ConversationFind {...args} />
    </div>
  ),
};

/**
 * A long conversation opened from a search result at its first hit, which the app passes as `initialAnchor`: the second match lies
 * far below the messages drawn, and stepping to it draws it and scrolls it into view.
 */
export const LongConversation: Story = {
  args: { label: "Find in conversation", query: "lunch", onQueryChange: () => {}, count: 2, current: 0, onCurrentChange: () => {}, onClose: () => {} },
  render: () => <LongFindableChat initialAnchor="m12" />,
};

/** The same conversation with its find and no `initialAnchor`: the list keeps its messages hidden until the find has brought the match into view. */
export const LongConversationFindOnly: Story = {
  args: { label: "Find in conversation", query: "lunch", onQueryChange: () => {}, count: 2, current: 0, onCurrentChange: () => {}, onClose: () => {} },
  render: () => <LongFindableChat />,
};
