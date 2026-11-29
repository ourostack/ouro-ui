import { useCallback, useEffect, useRef, useState } from "react";
import { AgentChange, type AgentChangeReceipt } from "../../registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "../../registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "../../registry/ouro/components/ouro/button/button";
import { Message } from "../../registry/ouro/components/ouro/message/message";
import { Switch } from "../../registry/ouro/components/ouro/switch/switch";
import { Heading } from "../../registry/ouro/components/ouro/text/heading";

declare global {
  interface Window {
    agentChangeProof?: { turnOnAlerts: () => void; fail: () => void; reopen: () => void };
  }
}

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-span-full";

export function Journey() {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState<AgentChangeReceipt | null>(null);
  const [failure, setFailure] = useState(false);
  const [reported, setReported] = useState(false);
  const replay = useRef<HTMLButtonElement>(null);

  const turnOnAlerts = useCallback(() => {
    setFailure(false);
    setReported(false);
    setOpen(true);
    setEnabled(true);
    setChange({ id: "task-alerts-on", summary: "Task alerts: off to on", by: "Your agent", targets: ["task-alerts"] });
  }, []);

  useEffect(() => {
    window.agentChangeProof = {
      turnOnAlerts,
      fail: () => {
        setOpen(false);
        setChange(null);
        setFailure(true);
        setReported(false);
      },
      reopen: () => setOpen(true),
    };
    if (new URLSearchParams(location.search).has("auto")) window.agentChangeProof.turnOnAlerts();
    return () => { delete window.agentChangeProof; };
  }, [turnOnAlerts]);

  return (
    <div className={open ? "grid max-w-5xl gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]" : "grid max-w-xl gap-4"}>
      <div data-testid="conversation" className="grid content-start gap-4">
        <Heading level={1}>Conversation</Heading>
        <Message role="user" name="You" avatar={false}>Turn task alerts back on.</Message>
        {failure
          ? <Message role="assistant" name="Your agent" avatar={false}>
              I couldn't confirm whether task alerts were turned on because the service didn't respond.{" "}
              <Button variant="plain" size="inline" onClick={() => {
                turnOnAlerts();
                requestAnimationFrame(() => replay.current?.focus({ preventScroll: true }));
              }}>Retry</Button>
            </Message>
          : reported && <Message role="assistant" name="Your agent" avatar={false}>Task alerts are on.</Message>}
        <div>
          <Button ref={replay} variant="outline" tone="secondary" size="sm" onClick={turnOnAlerts}>Replay change</Button>
        </div>
      </div>
      {open && (
        <section aria-label="Agent settings" className="overflow-hidden rounded-ouro-xl border border-border bg-background">
          <div className="flex items-center justify-between gap-3 px-4 pt-4">
            <Heading level={2}>Agent settings</Heading>
            <Button variant="plain" size="sm" onClick={() => {
              setChange(null);
              setOpen(false);
              setReported(true);
              requestAnimationFrame(() => replay.current?.focus({ preventScroll: true }));
            }}>Close</Button>
          </div>
          <div className="p-4">
            <div data-testid="settings-scroll" className="max-h-[min(20rem,calc(100dvh-20rem))] min-h-32 overflow-y-auto rounded-ouro-lg bg-muted pb-2 [&_[data-slot=field-description]]:text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))] md:bg-transparent md:pb-3" style={{ paddingInline: "0.75rem", paddingBlockStart: "0.5rem", scrollPaddingBlockStart: "0.5rem", scrollPaddingBlockEnd: "0.5rem", scrollSnapType: "y mandatory", scrollbarGutter: "stable" }}>
              <div className="grid">
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Suggestions" description="Suggest next steps." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Saved context" description="Remember useful details." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Activity" description="Show recent activity." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Quick replies" description="Suggest replies in conversations." defaultChecked /></div>
                <AgentChange change={change} onDismiss={() => setChange(null)} style={{ scrollSnapAlign: "start" }}>
                  <AgentChangeTarget name="task-alerts" before={false} after={enabled} className="px-2 py-4">
                    {(value) => <Switch className={settingLayout} label="Task alerts" description="Notify me when a task finishes." checked={value} onCheckedChange={setEnabled} />}
                  </AgentChangeTarget>
                </AgentChange>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Sounds" description="Play a sound for alerts." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Weekly summary" description="Summarize the week's activity." defaultChecked /></div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
