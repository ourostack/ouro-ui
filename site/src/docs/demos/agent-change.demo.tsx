import { useRef, useState, type FormEvent, type JSX } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-span-full";

export default function AgentChangeDemo(): JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState<{ before: boolean; receipt: AgentChangeReceipt } | null>(null);
  const [paneOpen, setPaneOpen] = useState(false);
  const [message, setMessage] = useState("Turn task alerts on");
  const [sent, setSent] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const serial = useRef(0);
  const pane = useRef<HTMLElement>(null);
  const composer = useRef<HTMLInputElement>(null);

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const request = message.trim();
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
    setReply(`Task alerts are ${enabled ? "on" : "off"}.`);
    if (returnFocus) requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="grid w-full max-w-xl gap-2">
      <Heading level={2}>Conversation</Heading>
      {sent && <Message role="user" name="You" avatar={false}>{sent}</Message>}
      {reply && <Message role="assistant" name="Your agent" avatar={false}>{reply}</Message>}
      <form className="grid gap-1" onSubmit={send}>
        <p className="m-0 text-sm text-muted-foreground">Example: ask to turn task alerts on or off.</p>
        <div className="flex items-end gap-2">
          <TextField
            ref={composer}
            label="Message"
            name="message"
            className="min-w-0 flex-1"
            value={message}
            error={error ?? undefined}
            onChange={(event) => { setMessage(event.target.value); setError(null); }}
          />
          <Button type="submit">Send</Button>
        </div>
      </form>
      {paneOpen && (
        <section ref={pane} aria-label="Agent settings" className="grid w-full max-w-md gap-4 rounded-ouro-xl border border-border bg-background p-4">
          <div className="flex items-center justify-between gap-3">
            <Heading level={2}>Agent settings</Heading>
            <Button variant="plain" size="sm" onClick={close}>Close</Button>
          </div>
          <div role="region" aria-label="Settings options" className={`max-h-[min(16rem,calc(100dvh-20rem))] min-h-32 snap-y snap-mandatory scroll-pt-6 overflow-y-auto border-y border-border pt-2 ${change ? "pb-13" : "pb-9"}`}>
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
                className="snap-start"
                change={change?.receipt ?? null}
                showingLabel={`Turning task alerts ${enabled ? "on" : "off"}`}
                dismissLabel="Dismiss message"
                onDismiss={() => setChange(null)}
                onUndo={() => { if (change !== null) setEnabled(change.before); setChange(null); }}
              >
                <AgentChangeTarget name="task-alerts" before={change?.before ?? enabled} after={enabled} className="scroll-mb-12 p-3">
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
