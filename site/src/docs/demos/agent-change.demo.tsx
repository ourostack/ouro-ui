import { useEffect, useRef, useState, type JSX } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-span-full";

export default function AgentChangeDemo(): JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState<AgentChangeReceipt | null>(null);
  const [replay, setReplay] = useState(0);
  const [paneOpen, setPaneOpen] = useState(true);
  const [undone, setUndone] = useState(false);
  const setting = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLElement>(null);
  const message = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let frame = 0;
    const show = () => {
      frame = requestAnimationFrame(() => {
        setEnabled(true);
        setChange({ id: String(replay), summary: "Task alerts: off to on", by: "Your agent", targets: ["task-alerts"] });
      });
    };
    if (replay > 0) {
      show();
      return () => cancelAnimationFrame(frame);
    }

    const target = setting.current;
    if (target === null) return;
    // An off-screen demo must not scroll the docs page away from its opening.
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 1)) return;
      observer.disconnect();
      show();
    }, { threshold: 1 });
    observer.observe(target);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [replay]);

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
    <div className="grid w-full max-w-xl gap-4">
      <Heading level={2}>Conversation</Heading>
      <Message role="user" name="You" avatar={false}>Turn task alerts back on.</Message>
      {!paneOpen && <Message role="assistant" name="Your agent" avatar={false}>{undone ? "You undid the change. Task alerts are off." : `Task alerts are ${enabled ? "on" : "off"}.`}</Message>}
      <TextField ref={message} label="Message" placeholder="Ask your agent" />
      {paneOpen && (
        <section ref={pane} aria-label="Agent settings" className="grid gap-4 rounded-ouro-xl border border-border bg-background p-4">
          <div className="flex items-center justify-between gap-3">
            <Heading level={2}>Agent settings</Heading>
            {change === null && <Button variant="plain" size="sm" onClick={close}>Close</Button>}
          </div>
          <AgentChange change={change} onDismiss={dismiss} onUndo={() => { setEnabled(false); setUndone(true); setChange(null); close(); }}>
            <div className="grid gap-3">
              <div ref={setting} className="border-b border-border/60 pb-3">
                <AgentChangeTarget name="task-alerts" before={false} after={enabled} className="p-3">
                  {(value) => <Switch className={settingLayout} label="Task alerts" description="Notify me when a task finishes." checked={value} onCheckedChange={setEnabled} />}
                </AgentChangeTarget>
              </div>
              <div className="px-3">
                <Switch className={settingLayout} label="Suggestions" description="Suggest next steps as you work." defaultChecked />
              </div>
            </div>
          </AgentChange>
        </section>
      )}
      <div aria-label="Demo controls" className="flex items-center gap-2">
        <Button variant="plain" size="sm" onClick={() => { setChange(null); setEnabled(false); setUndone(false); setPaneOpen(true); setReplay((value) => value + 1); }}>
          Replay change
        </Button>
      </div>
    </div>
  );
}
