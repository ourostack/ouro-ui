import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

const changed: AgentChangeReceipt = {
  summary: "Turned on agent chat",
  by: "Your agent",
  targets: ["agent-chat"],
};

const proposed: AgentChangeReceipt = {
  kind: "proposed",
  summary: "Send messages for me",
  by: "Your agent",
  reason: "Only you can let your agent send messages for you.",
  targets: ["agent-chat"],
};

function Settings({ proposal = false }: { proposal?: boolean }) {
  const [enabled, setEnabled] = useState(!proposal);
  const [change, setChange] = useState<AgentChangeReceipt | null>(proposal ? proposed : changed);
  const [paneOpen, setPaneOpen] = useState(true);
  const pane = useRef<HTMLDivElement>(null);
  const message = useRef<HTMLInputElement>(null);
  const dismiss = () => {
    const returnFocus = pane.current?.contains(document.activeElement) && document.activeElement?.getAttribute("data-ouro-part") === "dismiss";
    setChange(null);
    setPaneOpen(false);
    if (returnFocus) requestAnimationFrame(() => message.current?.focus());
  };
  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 560 }}>
      {paneOpen ? (
        <div className="grid gap-4 rounded-ouro-xl bg-background p-4">
          <Heading level={2}>Agent settings</Heading>
          <AgentChange
            ref={pane}
            change={change}
            onDismiss={dismiss}
            onUndo={proposal ? undefined : () => { setEnabled(false); setChange(null); }}
          >
            <div style={{ display: "grid", gap: 12 }}>
              <AgentChangeTarget name="agent-chat" before={false} after={enabled} className="p-3">
                {(value, personChanged) => (
                  <Switch
                    label={proposal ? "Send messages for me" : "Agent chat"}
                    description={proposal ? undefined : "Ask your agent questions in chat."}
                    checked={value}
                    onCheckedChange={(next) => { setEnabled(next); personChanged(next); }}
                  />
                )}
              </AgentChangeTarget>
              <div style={{ paddingInline: 12 }}>
                <Switch label="Updates" description="Hear when your agent finishes." defaultChecked />
              </div>
            </div>
          </AgentChange>
        </div>
      ) : (
        <>
          <Heading level={2}>Conversation</Heading>
          <div>
            {proposal ? "Sending messages for you" : "Agent chat"} is {enabled ? "on" : "off"}.
          </div>
          <TextField ref={message} label="Message" placeholder="Ask your agent" />
        </>
      )}
    </div>
  );
}

const meta = {
  title: "Feedback/AgentChange",
  component: AgentChange,
  parameters: { layout: "padded" },
  args: { change: null, onDismiss: () => {}, children: <span>Settings</span> },
} satisfies Meta<typeof AgentChange>;
export default meta;

type Story = StoryObj<typeof meta>;

/** An agent has changed a setting; Dismiss keeps it, and Undo runs the app's action. */
export const Changed: Story = { render: () => <Settings /> };

/** A person-only setting stays off until the person turns it on. */
export const Proposed: Story = { render: () => <Settings proposal /> };
