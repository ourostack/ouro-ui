import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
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
  reason: "Your agent can send for you once you turn this on",
  targets: ["agent-chat"],
};

function Settings({ proposal = false }: { proposal?: boolean }) {
  const [enabled, setEnabled] = useState(!proposal);
  const [change, setChange] = useState<AgentChangeReceipt | null>(proposal ? proposed : changed);
  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 560 }}>
      <Heading level={2}>Agent settings</Heading>
      <AgentChange
        change={change}
        onDismiss={() => setChange(null)}
        onUndo={proposal ? undefined : () => { setEnabled(false); setChange(null); }}
      >
        <div style={{ display: "grid", gap: 12 }}>
          <AgentChangeTarget name="agent-chat" before={false} after={enabled} className="p-3">
            {(value) => (
              <Switch
                label={proposal ? "Send messages for me" : "Agent chat"}
                description={proposal ? "Let your agent send messages in your name." : "Let your agent help with chat."}
                checked={value}
                onCheckedChange={setEnabled}
              />
            )}
          </AgentChangeTarget>
          <div style={{ paddingInline: 12 }}>
            <Switch label="Updates" description="Hear when your agent finishes." defaultChecked />
          </div>
        </div>
      </AgentChange>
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
