import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type JSX, type ReactNode } from "react";
import { AgentPane } from "@/registry/ouro/components/ouro/agent-pane/agent-pane";
import { Message } from "@/registry/ouro/components/ouro/message/message";

const threads = [
  { id: "release", title: "Plan the release", preview: "I will start with the change list." },
  { id: "tests", title: "Review the tests", preview: "The browser coverage is ready." },
  { id: "accessibility", title: "Check accessibility", preview: "I found two keyboard details to verify." },
];

function Page({ children, width = "100%" }: { children: ReactNode; width?: number | string | undefined }) {
  return (
    <div
      style={{
        width,
        maxWidth: 720,
        marginInlineStart: "auto",
        height: 480,
        overflow: "hidden",
        background: "var(--background)",
        color: "var(--foreground)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-ouro-lg)",
      }}
    >
      {children}
    </div>
  );
}

function Pane({ width }: { width?: number | string }): JSX.Element {
  const [selectedThreadId, setSelectedThreadId] = useState("release");
  return (
    <Page width={width}>
      <AgentPane
        label="Ouro assistant"
        threadsLabel="Agent threads"
        threads={threads}
        selectedThreadId={selectedThreadId}
        onThreadSelect={setSelectedThreadId}
        messagesLabel="Conversation with Ouro"
        composerLabel="Message Ouro"
        onSend={() => {}}
      >
        {selectedThreadId === "release" ? (
          <>
            <Message role="user" name="You">Can you plan the next release?</Message>
            <Message role="assistant" name="Ouro">I will start with the change list, then check every release gate.</Message>
          </>
        ) : selectedThreadId === "tests" ? (
          <>
            <Message role="user" name="You">Review the browser coverage.</Message>
            <Message role="assistant" name="Ouro">The component tests cover thread switching and the visible resize handle.</Message>
          </>
        ) : (
          <>
            <Message role="user" name="You">Check the keyboard experience.</Message>
            <Message role="assistant" name="Ouro">The thread picker and pane handle both work without a pointer.</Message>
          </>
        )}
      </AgentPane>
    </Page>
  );
}

const meta = {
  title: "Chat/AgentPane",
  component: AgentPane,
  parameters: { layout: "padded" },
  args: {
    label: "Ouro assistant",
    threadsLabel: "Agent threads",
    threads,
    selectedThreadId: "release",
    onThreadSelect: () => {},
    messagesLabel: "Conversation with Ouro",
    children: <Message role="assistant" name="Ouro">I will start with the change list, then check every release gate.</Message>,
    composerLabel: "Message Ouro",
    onSend: () => {},
  },
} satisfies Meta<typeof AgentPane>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => <Pane />,
  parameters: { screenshot: { name: "agent-pane" } },
};

export const Narrow: Story = {
  render: () => <Pane width={360} />,
  parameters: { screenshot: { name: "agent-pane-narrow" } },
};
