import { useRef, useState, type JSX } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-span-full";

export default function AgentChangeDemo(): JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState<{ before: boolean; receipt: AgentChangeReceipt } | null>(null);
  const [paneOpen, setPaneOpen] = useState(false);
  const [agentOpened, setAgentOpened] = useState(false);
  const [message, setMessage] = useState("Turn task alerts on");
  const [sent, setSent] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const serial = useRef(0);
  const pane = useRef<HTMLElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  const send = (text: string) => {
    const request = text.trim();
    const normalized = request.replace(/[.!?]+$/, "").toLowerCase();
    if (!/^turn task alerts (?:back )?(on|off)$/.test(normalized)) {
      setError("This example can turn task alerts on or off.");
      return;
    }
    const next = normalized.endsWith("on");
    setError(null);
    setMessage("");
    setSent(request);
    if (next === enabled) {
      setReply(`Task alerts are already ${next ? "on" : "off"}.`);
      return;
    }
    setReply(null);
    if (!paneOpen) setAgentOpened(true);
    setPaneOpen(true);
    setEnabled(next);
    setChange({
      before: enabled,
      receipt: {
        id: String(++serial.current),
        summary: `Task alerts: ${enabled ? "on" : "off"} to ${next ? "on" : "off"}`,
        by: "Your agent",
        targets: ["task-alerts"],
      },
    });
  };

  const close = () => {
    const returnFocus = pane.current?.contains(document.activeElement);
    setChange(null);
    setPaneOpen(false);
    setAgentOpened(false);
    setReply(`Task alerts are ${enabled ? "on" : "off"}.`);
    if (returnFocus) requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="grid w-full max-w-xl gap-2">
      <Heading level={2}>Conversation</Heading>
      {sent && <Message role="user" name="You" avatar={false}>{sent}</Message>}
      {reply && <Message role="assistant" name="Your agent" avatar={false}>{reply}</Message>}
      <Composer
        ref={composer}
        label="Message"
        name="message"
        placeholder="Write a request"
        value={message}
        aria-invalid={error !== null || undefined}
        description={error ? <span role="status">{error}</span> : sent === null ? "Example: ask to turn task alerts on or off." : undefined}
        onValueChange={(text) => { setMessage(text); setError(null); }}
        onSend={send}
      />
      {paneOpen && (
        <section ref={pane} aria-label="Agent settings" className="grid w-full max-w-md gap-4 overflow-hidden rounded-ouro-xl border border-border bg-background px-4 pt-4">
          <div className="flex items-center justify-between gap-3">
            <Heading level={2} size="lg">Agent settings</Heading>
            {(!agentOpened || change === null) && <Button variant="plain" size="sm" onClick={close}>Close</Button>}
          </div>
          <div role="region" aria-label="Settings options" className="max-h-[min(12rem,calc(100dvh-20rem))] min-h-32 snap-y snap-mandatory scroll-pt-0 overflow-y-auto border-t border-border pt-2 pb-5 [scrollbar-width:thin] pointer-coarse:[scrollbar-width:none]">
            <div className="grid gap-2">
              <div className="snap-start px-3 py-2">
                <Switch className={settingLayout} label="Activity" description="Show recent activity." defaultChecked />
              </div>
              <div className="snap-start px-3 py-2">
                <Switch className={settingLayout} label="Quick replies" description="Offer suggested replies." defaultChecked />
              </div>
              <div className="snap-start px-3 py-2">
                <Switch className={settingLayout} label="Suggestions" description="Suggest next steps as you work." defaultChecked />
              </div>
              <AgentChange
                className="snap-start gap-0 [&>.sticky]:px-3"
                change={change?.receipt ?? null}
                showingLabel={`Turning task alerts ${enabled ? "on" : "off"}`}
                onDismiss={(reason) => {
                  if (reason === "dismiss" && agentOpened) close();
                  else {
                    setChange(null);
                    if (reason === "changed") setAgentOpened(false);
                  }
                }}
                onUndo={() => {
                  if (change !== null) {
                    setEnabled(change.before);
                    setReply(`Undid: task alerts are ${change.before ? "on" : "off"}.`);
                  }
                  setChange(null);
                  setAgentOpened(false);
                }}
              >
                <AgentChangeTarget name="task-alerts" before={change?.before ?? enabled} after={enabled} className="scroll-mb-3 px-3 pt-1 pb-3">
                  {(value) => <Switch className={settingLayout} label="Task alerts" description="Notify me when a task finishes." checked={value} onCheckedChange={setEnabled} />}
                </AgentChangeTarget>
              </AgentChange>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
