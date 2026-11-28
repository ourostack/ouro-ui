import { useEffect, useRef, useState } from "react";
import { AgentChange, type AgentChangeReceipt } from "../../registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "../../registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Switch } from "../../registry/ouro/components/ouro/switch/switch";
import { TextField } from "../../registry/ouro/components/ouro/text-field/text-field";
import { Heading } from "../../registry/ouro/components/ouro/text/heading";

declare global {
  interface Window {
    agentChangeProof?: { turnOnChat: () => void };
  }
}

export function Journey() {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState<AgentChangeReceipt | null>(null);
  const message = useRef<HTMLInputElement>(null);

  useEffect(() => {
    window.agentChangeProof = {
      turnOnChat: () => {
        setOpen(true);
        setEnabled(true);
        setChange({ id: "agent-chat-on", summary: "Turned on agent chat", by: "Your agent", targets: ["agent-chat"] });
      },
    };
    if (new URLSearchParams(location.search).has("auto")) window.agentChangeProof.turnOnChat();
    return () => { delete window.agentChangeProof; };
  }, []);

  return (
    <div className="grid max-w-xl gap-4">
      <Heading level={1}>Conversation</Heading>
      <p className="m-0 text-sm">Can we turn on agent chat?</p>
      {enabled && !open && <p className="m-0 text-sm">Agent chat is on.</p>}
      <TextField ref={message} label="Message" placeholder="Ask your agent" />
      {open && (
        <section aria-label="Agent settings" className="overflow-y-auto rounded-ouro-xl border border-border bg-background" style={{ maxHeight: "21rem", marginBlockStart: "0.5rem", scrollPaddingBlock: "1rem" }}>
          <div className="grid gap-4 p-4">
            <Heading level={2}>Agent settings</Heading>
            <AgentChange change={change} onDismiss={() => {
              setChange(null);
              setOpen(false);
              requestAnimationFrame(() => message.current?.focus());
            }}>
              <div className="grid gap-4">
                <Switch label="Updates" description="Hear when your agent finishes." defaultChecked />
                <Switch label="Suggestions" description="See suggestions while you work." defaultChecked />
                <Switch label="Sounds" description="Play a sound when work finishes." defaultChecked />
                <Switch label="Search" description="Include your conversations in search." defaultChecked />
                <AgentChangeTarget name="agent-chat" before={false} after={enabled} className="p-3">
                  {(value) => <Switch label="Agent chat" description="Ask your agent questions in chat." checked={value} onCheckedChange={setEnabled} />}
                </AgentChangeTarget>
              </div>
            </AgentChange>
          </div>
        </section>
      )}
    </div>
  );
}
