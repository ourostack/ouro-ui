import { useCallback, useEffect, useRef, useState } from "react";
import { AgentChange, type AgentChangeReceipt } from "../../registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "../../registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "../../registry/ouro/components/ouro/button/button";
import { Composer } from "../../registry/ouro/components/ouro/composer/composer";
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
  const [change, setChange] = useState<{ before: boolean; receipt: AgentChangeReceipt } | null>(null);
  const [failure, setFailure] = useState(false);
  const [message, setMessage] = useState("Turn task alerts on");
  const [sent, setSent] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const pane = useRef<HTMLElement>(null);

  const turnOnAlerts = useCallback(() => {
    setFailure(false);
    setReply(null);
    setSent("Turn task alerts on");
    setMessage("");
    setOpen(true);
    setEnabled(true);
    setChange({
      before: false,
      receipt: { id: "task-alerts-on", summary: "Task alerts: off to on", by: "Your agent", targets: ["task-alerts"] },
    });
  }, []);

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
    setFailure(false);
    if (next === enabled) {
      setReply(`Task alerts are already ${next ? "on" : "off"}.`);
      return;
    }
    setReply(null);
    setOpen(true);
    setEnabled(next);
    setChange({
      before: enabled,
      receipt: {
        id: `task-alerts-${next ? "on" : "off"}`,
        summary: `Task alerts: ${enabled ? "on" : "off"} to ${next ? "on" : "off"}`,
        by: "Your agent",
        targets: ["task-alerts"],
      },
    });
  };

  useEffect(() => {
    window.agentChangeProof = {
      turnOnAlerts,
      fail: () => {
        setOpen(false);
        setChange(null);
        setFailure(true);
        setMessage("");
        setSent("Turn task alerts on");
        setReply(null);
      },
      reopen: () => setOpen(true),
    };
    if (new URLSearchParams(location.search).has("auto")) window.agentChangeProof.turnOnAlerts();
    return () => { delete window.agentChangeProof; };
  }, [turnOnAlerts]);

  return (
    <div className={open ? "grid max-w-5xl gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]" : "grid max-w-xl gap-4"}>
      <div data-testid="conversation" className="grid content-start gap-2">
        <Heading level={1}>Conversation</Heading>
        {sent && <Message role="user" name="You" avatar={false}>{sent}</Message>}
        {failure
          ? <Message role="assistant" name="Your agent" avatar={false}>
              I couldn't confirm whether task alerts were turned on because the service didn't respond.{" "}
              <Button variant="plain" size="inline" onClick={() => {
                turnOnAlerts();
                requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
              }}>Retry</Button>
            </Message>
          : reply && <Message role="assistant" name="Your agent" avatar={false}>{reply}</Message>}
        <Composer
          ref={composer}
          label="Message"
          name="message"
          placeholder="Write a request"
          value={message}
          aria-invalid={error !== null || undefined}
          description={error ? <span role="status">{error}</span> : "Example: ask to turn task alerts on or off."}
          onValueChange={(text) => { setMessage(text); setError(null); }}
          onSend={send}
        />
      </div>
      {open && (
        <section ref={pane} aria-label="Agent settings" className="overflow-hidden rounded-ouro-xl border border-border bg-background">
          <div className="flex items-center justify-between gap-3 px-4 pt-4">
            <Heading level={2}>Agent settings</Heading>
            <Button variant="plain" size="sm" onClick={() => {
              const returnFocus = pane.current?.contains(document.activeElement);
              setChange(null);
              setOpen(false);
              setReply(`Task alerts are ${enabled ? "on" : "off"}.`);
              if (returnFocus) requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
            }}>Close pane</Button>
          </div>
          <div className="p-4">
            <div data-testid="settings-scroll" className={`max-h-[min(16rem,calc(100dvh-20rem))] min-h-32 overflow-y-auto border-y border-border ${change ? "pb-8" : "pb-6"}`} style={{ paddingInline: "0.75rem", paddingBlockStart: "0.5rem", scrollPaddingBlockStart: "0.5rem", scrollPaddingBlockEnd: "0.5rem", scrollSnapType: "y mandatory", scrollbarGutter: "stable" }}>
              <div className="grid">
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Suggestions" description="Suggest next steps." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Saved context" description="Remember useful details." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Activity" description="Show recent activity." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Quick replies" description="Suggest replies in conversations." defaultChecked /></div>
                <div className="grid min-h-20 content-center px-2" style={{ scrollSnapAlign: "start" }}><Switch className={settingLayout} label="Sounds" description="Play a sound for alerts." defaultChecked /></div>
                <AgentChange className="gap-1 [&>.sticky]:px-2" change={change?.receipt ?? null} showingLabel={`Turning task alerts ${enabled ? "on" : "off"}`} onDismiss={() => setChange(null)} style={{ scrollSnapAlign: "start" }}>
                  <AgentChangeTarget name="task-alerts" before={change?.before ?? enabled} after={enabled} className="scroll-mb-8 px-2 py-4">
                    {(value) => <Switch className={settingLayout} label="Task alerts" description="Notify me when a task finishes." checked={value} onCheckedChange={setEnabled} />}
                  </AgentChangeTarget>
                </AgentChange>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
