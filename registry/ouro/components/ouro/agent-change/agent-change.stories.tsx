import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

const changed: AgentChangeReceipt = {
  summary: "Task alerts: off to on",
  by: "Your agent",
  targets: ["task-alerts"],
};

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-span-full";

function Settings() {
  const [enabled, setEnabled] = useState(true);
  const [change, setChange] = useState<AgentChangeReceipt | null>(changed);
  const [paneOpen, setPaneOpen] = useState(true);
  const [undone, setUndone] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const message = useRef<HTMLInputElement>(null);
  const close = () => {
    const returnFocus = pane.current?.contains(document.activeElement);
    setPaneOpen(false);
    if (returnFocus) requestAnimationFrame(() => message.current?.focus());
  };
  const dismiss = () => {
    setChange(null);
    close();
  };
  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 560 }}>
      <Heading level={2}>Conversation</Heading>
      <Message role="user" name="You" avatar={false}>Turn task alerts back on.</Message>
      {!paneOpen && (
        <Message role="assistant" name="Your agent" avatar={false}>
          {undone ? "You undid the change. Task alerts are off." : enabled ? "Task alerts are on." : "Task alerts are off."}
        </Message>
      )}
      <TextField ref={message} label="Message" placeholder="Ask your agent" />
      {paneOpen && (
        <section ref={pane} aria-label="Agent settings" className="grid gap-4 rounded-ouro-xl border border-border bg-background p-4">
          <div className="flex items-center justify-between gap-3">
            <Heading level={2}>Agent settings</Heading>
            {change === null && <Button variant="plain" size="sm" onClick={close}>Close</Button>}
          </div>
          <AgentChange
            change={change}
            onDismiss={dismiss}
            onUndo={() => { setEnabled(false); setUndone(true); setChange(null); close(); }}
          >
            <div style={{ display: "grid", gap: 12 }}>
              <div className="border-b border-border/60 pb-3">
                <AgentChangeTarget name="task-alerts" before={false} after={enabled} className="p-3">
                  {(value) => (
                    <Switch
                      className={settingLayout}
                      label="Task alerts"
                      description="Notify me when a task finishes."
                      checked={value}
                      onCheckedChange={setEnabled}
                    />
                  )}
                </AgentChangeTarget>
              </div>
              <div style={{ paddingInline: 12 }}>
                <Switch className={settingLayout} label="Suggestions" description="Suggest next steps as you work." defaultChecked />
              </div>
            </div>
          </AgentChange>
        </section>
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
