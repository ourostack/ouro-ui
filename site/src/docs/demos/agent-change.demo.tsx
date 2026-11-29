import { useEffect, useRef, useState, type JSX } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-span-full";

export default function AgentChangeDemo(): JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState<AgentChangeReceipt | null>(null);
  const [paneOpen, setPaneOpen] = useState(false);
  const [reported, setReported] = useState(false);
  const serial = useRef(0);
  const frame = useRef(0);
  const pane = useRef<HTMLElement>(null);
  const replay = useRef<HTMLButtonElement>(null);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const showChange = () => {
    cancelAnimationFrame(frame.current);
    setChange(null);
    setEnabled(false);
    setPaneOpen(false);
    setReported(false);
    frame.current = requestAnimationFrame(() => {
      setPaneOpen(true);
      setEnabled(true);
      setChange({ id: String(++serial.current), summary: "Task alerts: off to on", by: "Your agent", targets: ["task-alerts"] });
    });
  };

  const close = () => {
    const returnFocus = pane.current?.contains(document.activeElement);
    setChange(null);
    setPaneOpen(false);
    setReported(true);
    if (returnFocus) requestAnimationFrame(() => replay.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="grid w-full max-w-xl gap-4">
      <Heading level={2}>Conversation</Heading>
      <Message role="user" name="You" avatar={false}>Turn task alerts back on.</Message>
      {reported && <Message role="assistant" name="Your agent" avatar={false}>Task alerts are {enabled ? "on" : "off"}.</Message>}
      <div aria-label="Demo controls">
        <Button ref={replay} variant="outline" tone="secondary" size="sm" onClick={showChange}>Replay change</Button>
      </div>
      {paneOpen && (
        <section ref={pane} aria-label="Agent settings" className="grid gap-4 rounded-ouro-xl border border-border bg-background p-4">
          <div className="flex items-center justify-between gap-3">
            <Heading level={2}>Agent settings</Heading>
            <Button variant="plain" size="sm" onClick={close}>Close</Button>
          </div>
          <div role="region" aria-label="Settings options" className="max-h-[min(16rem,calc(100dvh-20rem))] min-h-32 overflow-y-auto">
            <div className="grid gap-3">
              <div className="px-3 py-2">
                <Switch className={settingLayout} label="Activity" description="Show recent activity." defaultChecked />
              </div>
              <div className="px-3 py-2">
                <Switch className={settingLayout} label="Quick replies" description="Offer suggested replies." defaultChecked />
              </div>
              <div className="px-3 py-2">
                <Switch className={settingLayout} label="Suggestions" description="Suggest next steps as you work." defaultChecked />
              </div>
              <AgentChange change={change} onDismiss={() => setChange(null)} onUndo={() => { setEnabled(false); setChange(null); }}>
                <AgentChangeTarget name="task-alerts" before={false} after={enabled} className="p-3">
                  {(value) => <Switch className={settingLayout} label="Task alerts" description="Notify me when a task finishes." checked={value} onCheckedChange={setEnabled} />}
                </AgentChangeTarget>
              </AgentChange>
              <div className="px-3 py-2">
                <Switch className={settingLayout} label="Sounds" description="Play sounds for updates." defaultChecked />
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
