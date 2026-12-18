import type { Meta, StoryObj } from "@storybook/react-vite";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { MessageListRow } from "@/registry/ouro/components/ouro/message/message-list-row";

const meta = {
  title: "Chat/MessageListRow",
  component: MessageListRow,
  parameters: { layout: "padded" },
} satisfies Meta<typeof MessageListRow>;
export default meta;

type Story = StoryObj<typeof meta>;

/** A transcript built from `MessageListRow`: a question, a thinking step and a tool call the list tracks but never reads aloud, and an announced reply. */
export const Transcript: Story = {
  args: { role: "user", children: null },
  render: () => (
    <MessageList label="Conversation with Ouro" style={{ height: 280 }}>
      <MessageListRow key="q" role="user" author="Ana Lind">
        How long should the dough rest?
      </MessageListRow>
      <MessageListRow key="thinking" role="assistant">
        Thinking: checking the recipe's proofing time…
      </MessageListRow>
      <MessageListRow key="tool" role="assistant">
        Tool call: lookup_recipe("sourdough proofing time")
      </MessageListRow>
      <MessageListRow key="reply" role="assistant" author="Ouro">
        About an hour, covered, somewhere warm.
      </MessageListRow>
    </MessageList>
  ),
};
