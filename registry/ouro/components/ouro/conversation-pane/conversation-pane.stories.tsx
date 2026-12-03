import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ConversationPane } from "@/registry/ouro/components/ouro/conversation-pane/conversation-pane";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";

const history = [
  "The agenda is ready for our review.",
  "Thanks! I'll bring the notes from last week.",
  "Let's start with the launch checklist.",
  "I've added the remaining questions to the document.",
  "Great, we can walk through those together.",
  "The design is ready to share with the group.",
  "I'll make sure everyone has a link.",
  "See you at the meeting!",
];

function Meeting({ compact = false, localized = false, growing = false }: { compact?: boolean; localized?: boolean; growing?: boolean }) {
  const [sent, setSent] = useState<string[]>([]);
  const [context, setContext] = useState(false);
  const [joined, setJoined] = useState(false);
  return (
    <div style={{ width: "100%", maxWidth: 640, display: "grid", gap: 12 }}>
      {growing && (
        <Button onClick={() => setContext((value) => !value)}>
          {context ? "Remove context" : "Add context"}
        </Button>
      )}
      <ConversationPane
        label="Crew conversation"
        style={{ height: compact ? 340 : 560, maxHeight: "80vh" }}
        header={<PaneHeader title="Crew meeting" className="px-3" />}
        pinned={{
          title: localized ? "Besprechung zum gemeinsamen Projektfortschritt und den nächsten Schritten" : "Meeting in progress",
          children: (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ flex: 1, minWidth: 0 }}>Ana and Ouro are reviewing the launch checklist.</span>
              <Button size="sm" onClick={() => setJoined((value) => !value)}>{joined ? "Leave meeting" : "Join meeting"}</Button>
            </div>
          ),
        }}
        composer={
          <Composer
            label="Message crew"
            placeholder="Write a message"
            context={context ? <span>Replying with the launch checklist and the team's outstanding questions for review.</span> : undefined}
            onSend={(text) => setSent((items) => [...items, text])}
          />
        }
        messageList={{ conversation: "crew", initialAnchor: "crew-0" }}
      >
        {history.map((text, index) => (
          <Message key={index} id={`crew-${index}`} role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Ouro" : "Ana"} variant="chat" time="9:00 AM" dateTime="2024-05-01T09:00:00Z">
            {text}
          </Message>
        ))}
        {sent.map((text, index) => (
          <Message key={`sent-${index}`} id={`sent-${index}`} role="user" name="Ana" variant="chat">{text}</Message>
        ))}
      </ConversationPane>
    </div>
  );
}

const meta = {
  title: "Chat/ConversationPane",
  component: ConversationPane,
  parameters: { layout: "padded" },
  args: { label: "Crew conversation", header: null, composer: null, children: null },
} satisfies Meta<typeof ConversationPane>;
export default meta;

type Story = StoryObj<typeof meta>;

/** A meeting and its conversation, opened at an earlier message. */
export const MeetingPane: Story = {
  parameters: { screenshot: { name: "conversation-pane", forcedColors: true } },
  render: () => <Meeting />,
};

/** A short pane compacts its pinned details. */
export const Compact: Story = {
  parameters: { screenshot: { name: "conversation-pane-compact", forcedColors: true } },
  render: () => <Meeting compact />,
};

/** A longer localized pin title wraps inside the header's budget. */
export const LocalizedPin: Story = { render: () => <Meeting localized /> };

/** Add context to the composer without covering the conversation. */
export const GrowingContext: Story = { render: () => <Meeting growing /> };
