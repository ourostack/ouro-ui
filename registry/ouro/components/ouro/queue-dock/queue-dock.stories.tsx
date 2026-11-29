import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState, type ReactNode } from "react";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { QueueDock, type QueuedMessage } from "@/registry/ouro/components/ouro/queue-dock/queue-dock";
import { ThinkingBlock } from "@/registry/ouro/components/ouro/thinking-block/thinking-block";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A themed panel. It follows the page's scheme (the `.dark` class on the root). */
function Surface({ children }: { children: ReactNode }) {
  return (
    <div style={{ background: "var(--background)", color: "var(--foreground)", padding: 16, display: "grid", gap: 12, maxWidth: 560 }}>
      {children}
    </div>
  );
}

const queued: QueuedMessage[] = [
  { id: "q1", text: "Make one of them vegetarian, please." },
  { id: "q2", text: "And keep everything under 40 minutes." },
];

const meta = {
  title: "Chat/QueueDock",
  component: QueueDock,
  parameters: { layout: "padded" },
  args: { items: queued, onRemove: () => {}, onEdit: () => {}, onSendNow: () => {} },
  render: (args) => (
    <Surface>
      <QueueDock {...args} />
    </Surface>
  ),
} satisfies Meta<typeof QueueDock>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. Each button calls its handler with the message's id; your app updates `items`. */
export const Playground: Story = {};

/** A long message shows in full, line breaks kept; with only `onRemove`, Remove is the one button. */
export const LongMessage: Story = {
  args: {
    items: [
      {
        id: "q1",
        text: "Before you start on the shopping list:\nwe already have rice, lentils and a big bag of onions, so leave those off, and check the spice drawer for cumin before adding it.",
      },
      { id: "q2", text: "Thanks!" },
    ],
  },
  render: (args) => (
    <Surface>
      <QueueDock items={args.items} onRemove={args.onRemove} />
    </Surface>
  ),
};

/**
 * Your agent is busy, so what the person sends waits in the dock. Edit takes a message back into the Composer after
 * any draft, Send now sends it at once, and Remove takes it out; Stop ends the turn and sends what waits.
 */
export const InAConversation: Story = {
  render: function Render() {
    const [items, setItems] = useState<QueuedMessage[]>(queued);
    const [sent, setSent] = useState<string[]>([]);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(true);
    const composer = useRef<HTMLTextAreaElement>(null);
    const next = useRef(3);
    const take = (id: string) => {
      const item = items.find((candidate) => candidate.id === id);
      setItems((current) => current.filter((candidate) => candidate.id !== id));
      return item;
    };
    return (
      <Surface>
        <ThinkingBlock streaming>
          Looking for dinners that suit a busy Thursday.
        </ThinkingBlock>
        {sent.map((text, index) => (
          <p key={index} style={{ margin: 0 }}>
            Sent: {text}
          </p>
        ))}
        <QueueDock
          items={items}
          onRemove={(id) => take(id)}
          onSendNow={(id) => {
            const item = take(id);
            if (item !== undefined) setSent((current) => [...current, item.text]);
          }}
          onEdit={(id) => {
            const item = take(id);
            if (item === undefined) return;
            setDraft((current) => (current === "" ? item.text : `${current}\n${item.text}`));
            composer.current?.focus();
          }}
        />
        <Composer
          ref={composer}
          label="Message your agent"
          value={draft}
          onValueChange={setDraft}
          onSend={(text) => {
            setDraft("");
            if (busy) setItems((current) => [...current, { id: `q${next.current++}`, text }]);
            else setSent((current) => [...current, text]);
          }}
        />
        <button
          type="button"
          data-test-harness=""
          style={{ justifySelf: "start" }}
          onClick={() => {
            setBusy(false);
            setSent((current) => [...current, ...items.map((item) => item.text)]);
            setItems([]);
          }}
        >
          Stop and send the queue
        </button>
      </Surface>
    );
  },
};
