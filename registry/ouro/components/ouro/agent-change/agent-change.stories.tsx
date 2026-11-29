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

const proposed: AgentChangeReceipt = {
  kind: "proposed",
  summary: "Send messages without asking",
  by: "Your agent",
  reason: "Only you can allow sending without asking each time.",
  targets: ["send-messages"],
};

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-start-1";

function Settings({ proposal = false }: { proposal?: boolean }) {
  const [enabled, setEnabled] = useState(!proposal);
  const [change, setChange] = useState<AgentChangeReceipt | null>(proposal ? proposed : changed);
  const [paneOpen, setPaneOpen] = useState(true);
  const [undone, setUndone] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const message = useRef<HTMLInputElement>(null);
  const setting = useRef<HTMLElement>(null);
  const dismiss = () => {
    const returnFocus = pane.current?.contains(document.activeElement);
    setChange(null);
    setPaneOpen(false);
    if (returnFocus) requestAnimationFrame(() => message.current?.focus());
  };
  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 560 }}>
      <Heading level={2}>Conversation</Heading>
      <Message role="user" name="You" avatar={false}>
        {proposal ? "Can you send messages without asking each time?" : "Turn task alerts back on."}
      </Message>
      {!paneOpen && (
        <Message role="assistant" name="Your agent" avatar={false}>
          {proposal
            ? enabled ? "I can send messages to people you choose without asking each time." : (
                <>
                  Sending without asking stays off. I can still send with your confirmation.{" "}
                  <Button variant="plain" size="inline" onClick={() => {
                    setChange(proposed);
                    setPaneOpen(true);
                    requestAnimationFrame(() => setting.current?.focus());
                  }}>Review sending without asking</Button>.
                </>
              )
            : undone ? "You undid the change. Task alerts are off." : enabled ? "Task alerts are on." : "Task alerts are off."}
        </Message>
      )}
      <TextField ref={message} label="Message" placeholder="Ask your agent" />
      {paneOpen && (
        <section aria-label="Agent settings" className="grid gap-4 rounded-ouro-xl border border-border bg-background p-4">
          <Heading level={2}>Agent settings</Heading>
          <AgentChange
            ref={pane}
            change={change}
            onDismiss={dismiss}
            onUndo={proposal ? undefined : () => { setEnabled(false); setUndone(true); dismiss(); }}
          >
            <div style={{ display: "grid", gap: 12 }}>
              <div className="border-b border-border/60 pb-3">
                <AgentChangeTarget name={proposal ? "send-messages" : "task-alerts"} before={false} after={enabled} className="p-3">
                  {(value, personChanged) => (
                    <Switch
                      ref={setting}
                      className={settingLayout}
                      label={proposal ? "Send messages without asking" : "Task alerts"}
                      description={proposal
                        ? "Your agent can send messages to people you choose without asking you each time."
                        : "Notify me when a task finishes."}
                      checked={value}
                      onCheckedChange={(next) => { setEnabled(next); personChanged(next); }}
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

/** A person-only setting stays off until the person turns it on. */
export const Proposed: Story = { render: () => <Settings proposal /> };
