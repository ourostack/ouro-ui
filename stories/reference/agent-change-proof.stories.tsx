import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import AgentChangeDemo from "@/site/src/docs/demos/agent-change.demo";

function FreshChange() {
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState<AgentChangeReceipt | null>(null);
  return (
    <div>
      <Button onClick={() => {
        setEnabled(true);
        setChange({ summary: "Fresh alerts: off to on", by: "Your agent", targets: ["fresh-alerts"] });
      }}>Make change</Button>
      <AgentChange change={change} onDismiss={() => setChange(null)}>
        <AgentChangeTarget name="fresh-alerts" before={false} after={enabled}>
          {(value) => <Switch label="Fresh alerts" checked={value} onCheckedChange={setEnabled} />}
        </AgentChangeTarget>
      </AgentChange>
    </div>
  );
}

const meta = { title: "Diagnostics/AgentChange", component: FreshChange } satisfies Meta<typeof FreshChange>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Fresh: Story = {};
export const DocsDemo: Story = { render: () => <AgentChangeDemo /> };
