import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AgentChange, type AgentChangeReceipt } from "../../registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "../../registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "../../registry/ouro/components/ouro/button/button";
import { Composer } from "../../registry/ouro/components/ouro/composer/composer";
import { Message } from "../../registry/ouro/components/ouro/message/message";
import { ScrollArea } from "../../registry/ouro/components/ouro/scroll-area/scroll-area";
import { Switch } from "../../registry/ouro/components/ouro/switch/switch";
import { Heading } from "../../registry/ouro/components/ouro/text/heading";

declare global {
  interface Window {
    agentChangeProof?: { turnOnAlerts: () => void; reopen: () => void };
  }
}

const settingLayout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-span-full";

export function Journey() {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [agentOpened, setAgentOpened] = useState(false);
  const [change, setChange] = useState<{ before: boolean; receipt: AgentChangeReceipt } | null>(null);
  const [lastChange, setLastChange] = useState<{ before: boolean; receipt: AgentChangeReceipt } | null>(null);
  const [message, setMessage] = useState("Turn task alerts on");
  const [sent, setSent] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undone, setUndone] = useState(false);
  const [showRequest, setShowRequest] = useState(0);
  const serial = useRef(0);
  const composer = useRef<HTMLTextAreaElement>(null);
  const pane = useRef<HTMLElement>(null);
  const setting = useRef<HTMLDivElement>(null);
  const showFrame = useRef(0);

  // Removing the receipt can clamp a snap between rows; fit the target with its preceding rows.
  const keepRowsWhole = useCallback(() => {
    const target = setting.current;
    if (target === null) return;
    const scroller = target.closest<HTMLElement>("[data-scroll-viewport]")!;
    const bottom = target.getBoundingClientRect().bottom;
    const first = [...target.parentElement!.children].find((row) =>
      bottom - row.getBoundingClientRect().top <= scroller.clientHeight - 4,
    ) ?? target;
    const top = scroller.getBoundingClientRect().top + scroller.clientTop;
    scroller.scrollTo({ top: scroller.scrollTop + first.getBoundingClientRect().top - top, behavior: "instant" });
  }, []);

  useLayoutEffect(() => {
    if (change === null) return;
    const target = setting.current!;
    const viewport = target.closest<HTMLElement>("[data-scroll-viewport]")!;
    const scroller = viewport.parentElement!;
    const previous = target.previousElementSibling as HTMLElement | null;
    const original = scroller.style.maxHeight;
    let frame = 0;
    let observed = false;
    const reposition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(keepRowsWhole);
    };
    const fitRows = () => {
      scroller.style.maxHeight = original;
      const available = scroller.clientHeight;
      const targetHeight = target.getBoundingClientRect().height;
      const previousHeight = previous?.getBoundingClientRect().height ?? 0;
      const gap = Number.parseFloat(getComputedStyle(target.parentElement!).rowGap);
      const withPrevious = targetHeight + previousHeight + gap + 16;
      scroller.style.maxHeight = `${Math.min(available, withPrevious <= available ? withPrevious : targetHeight + 16)}px`;
    };
    fitRows();
    const observer = new ResizeObserver(() => {
      fitRows();
      if (observed) reposition();
      observed = true;
    });
    observer.observe(target);
    if (previous !== null) observer.observe(previous);
    const resize = () => {
      fitRows();
      reposition();
    };
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(frame);
      scroller.style.maxHeight = original;
    };
  }, [change, keepRowsWhole]);

  const settleRows = () => {
    cancelAnimationFrame(showFrame.current);
    showFrame.current = requestAnimationFrame(keepRowsWhole);
  };

  useEffect(() => {
    if (showRequest === 0) return;
    showFrame.current = requestAnimationFrame(() => {
      keepRowsWhole();
      setting.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(showFrame.current);
  }, [keepRowsWhole, showRequest]);

  const turnOnAlerts = useCallback(() => {
    setReply(null);
    setSent("Turn task alerts on");
    setMessage("");
    setOpen(true);
    setAgentOpened(true);
    setEnabled(true);
    setUndone(false);
    const nextChange = {
      before: false,
      receipt: { id: "task-alerts-on", summary: "Task alerts: off to on", by: "Your agent", targets: ["task-alerts"] },
    };
    setChange(nextChange);
    setLastChange(nextChange);
  }, []);

  const send = (text: string) => {
    const request = text.trim();
    const normalized = request.replace(/[.!?]+$/, "").toLowerCase();
    cancelAnimationFrame(showFrame.current);
    if (normalized === "show task alerts") {
      setError(null);
      setMessage("");
      setSent(request);
      setReply(`Task alerts are ${enabled ? "on" : "off"}.`);
      setUndone(false);
      setChange(null);
      setOpen(true);
      setAgentOpened(false);
      setShowRequest((previous) => previous + 1);
      return;
    }
    if (!/^turn task alerts (?:back )?(on|off)$/.test(normalized)) {
      setError("This example can't do that. Ask to turn task alerts on or off, or show them.");
      return;
    }
    const next = normalized.endsWith("on");
    setError(null);
    setMessage("");
    setSent(request);
    setUndone(false);
    if (next === enabled) {
      setReply(`Task alerts are already ${next ? "on" : "off"}.`);
      return;
    }
    setReply(null);
    if (!open) setAgentOpened(true);
    setOpen(true);
    setEnabled(next);
    const nextChange = {
      before: enabled,
      receipt: {
        id: String(++serial.current),
        summary: `Task alerts: ${enabled ? "on" : "off"} to ${next ? "on" : "off"}`,
        by: "Your agent",
        targets: ["task-alerts"],
      },
    };
    setChange(nextChange);
    setLastChange(nextChange);
  };

  const review = () => {
    if (lastChange === null) return;
    if (!open) setAgentOpened(true);
    setOpen(true);
    setChange({ ...lastChange, receipt: { ...lastChange.receipt, id: String(++serial.current) } });
  };

  const close = () => {
    const returnFocus = pane.current?.contains(document.activeElement);
    cancelAnimationFrame(showFrame.current);
    setChange(null);
    setOpen(false);
    setAgentOpened(false);
    setReply(`${undone ? "Undid: task alerts" : "Task alerts"} are ${enabled ? "on" : "off"}.`);
    if (returnFocus) requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    window.agentChangeProof = {
      turnOnAlerts,
      reopen: () => { setOpen(true); setAgentOpened(false); setShowRequest((previous) => previous + 1); },
    };
    if (new URLSearchParams(location.search).has("auto")) window.agentChangeProof.turnOnAlerts();
    return () => { delete window.agentChangeProof; };
  }, [turnOnAlerts]);

  return (
    <div className={open ? "grid max-w-5xl gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]" : "grid max-w-xl gap-4"}>
      <div data-testid="conversation" className="grid content-start gap-2">
        <Heading level={1}>Conversation</Heading>
        {sent && <Message role="user" name="You" avatar={false}>{sent}</Message>}
        <Composer
          ref={composer}
          label="Message"
          name="message"
          placeholder="Write a request"
          value={message}
          aria-invalid={error !== null || undefined}
          description={error ? <span role="status">{error}</span> : reply ? <><span role="status">{reply}</span>{lastChange !== null && <Button variant="plain" size="inline" className="ms-2" onClick={review}>Review change</Button>}</> : sent === null ? "Ask to turn task alerts on or off, or show them." : undefined}
          onValueChange={(text) => { setMessage(text); setError(null); }}
          onSend={send}
        />
      </div>
      {open && (
        <section ref={pane} aria-label="Agent settings" className="grid gap-4 overflow-hidden rounded-ouro-xl border border-border bg-muted px-4 pt-4 [--ouro-scroller-surface:var(--muted)]">
          <div className="flex items-center justify-between gap-3">
            <Heading level={2} size="md">Agent settings</Heading>
            {(!agentOpened || change === null) && <Button variant="plain" size="sm" onClick={close}>Close</Button>}
          </div>
          <div className="border-t border-border">
            <ScrollArea label="Settings options" className="min-h-32 max-h-[min(16rem,calc(100dvh-23rem))] pointer-coarse:min-h-40 [&_[data-scroll-viewport]]:snap-y [&_[data-scroll-viewport]]:snap-mandatory [&_[data-scroll-viewport]]:scroll-pt-0 [&_[data-ouro-part=highlight]]:snap-end!">
            <div className={`grid gap-2 ${change ? "pb-4" : "pb-24"}`}>
              <div className="snap-start px-3 py-2"><Switch className={settingLayout} label="Activity" description="Show recent activity." defaultChecked /></div>
              <div className="snap-start px-3 py-2"><Switch className={settingLayout} label="Quick replies" description="Offer suggested replies." defaultChecked /></div>
              <div className="snap-start px-3 py-2"><Switch className={settingLayout} label="Suggestions" description="Suggest next steps." defaultChecked /></div>
              <AgentChange
                ref={setting}
                className="snap-start gap-0 [&>.sticky]:px-3"
                change={change?.receipt ?? null}
                dismissLabel={agentOpened ? "Dismiss settings" : "Dismiss change"}
                onDismiss={(reason) => {
                  if (reason === "dismiss" && agentOpened) close();
                  else {
                    setChange(null);
                    if (reason === "changed") setAgentOpened(false);
                    settleRows();
                  }
                }}
                onUndo={() => {
                  if (change !== null) {
                    setEnabled(change.before);
                    setReply(`Undid: task alerts are ${change.before ? "on" : "off"}.`);
                    setUndone(true);
                  }
                  setChange(null);
                  setLastChange(null);
                  setAgentOpened(false);
                  settleRows();
                }}
              >
                <AgentChangeTarget name="task-alerts" before={change?.before ?? enabled} after={enabled} className="scroll-mb-3 px-3 pt-2 pb-3">
                  {(value) => <Switch className={settingLayout} label="Task alerts" description="Notify when tasks finish." checked={value} onCheckedChange={(next) => { setEnabled(next); setLastChange(null); setUndone(false); setReply(null); }} />}
                </AgentChangeTarget>
              </AgentChange>
            </div>
            </ScrollArea>
          </div>
        </section>
      )}
    </div>
  );
}
