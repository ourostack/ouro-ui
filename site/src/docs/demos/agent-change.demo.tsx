import { useEffect, useRef, useState, type JSX } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

export default function AgentChangeDemo(): JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState<AgentChangeReceipt | null>(null);
  const [replay, setReplay] = useState(0);
  const [paneOpen, setPaneOpen] = useState(true);
  const setting = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const message = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let frame = 0;
    const show = () => {
      frame = requestAnimationFrame(() => {
        setEnabled(true);
        setChange({ id: String(replay), summary: "Turned on agent chat", by: "Your agent", targets: ["agent-chat"] });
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

  const dismiss = () => {
    const returnFocus = pane.current?.contains(document.activeElement) && document.activeElement?.getAttribute("data-ouro-part") === "dismiss";
    setChange(null);
    setPaneOpen(false);
    if (returnFocus) requestAnimationFrame(() => message.current?.focus());
  };

  return (
    <div className="grid w-full max-w-xl gap-4">
      {paneOpen ? (
        <div className="grid gap-4 rounded-ouro-xl bg-background p-4">
          <Heading level={2}>Agent settings</Heading>
          <AgentChange ref={pane} change={change} onDismiss={dismiss}>
            <div className="grid gap-3">
              <div ref={setting}>
                <AgentChangeTarget name="agent-chat" before={false} after={enabled} className="p-3">
                  {(value) => <Switch label="Agent chat" description="Ask your agent questions in chat." checked={value} onCheckedChange={setEnabled} />}
                </AgentChangeTarget>
              </div>
              <div className="px-3">
                <Switch label="Updates" description="Hear when your agent finishes." defaultChecked />
              </div>
            </div>
          </AgentChange>
        </div>
      ) : (
        <>
          <Heading level={2}>Conversation</Heading>
          <p className="m-0 text-sm">Agent chat is {enabled ? "on" : "off"}.</p>
          <TextField ref={message} label="Message" placeholder="Ask your agent" />
        </>
      )}
      <div aria-label="Demo controls" className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Preview</span>
        <Button variant="plain" size="sm" onClick={() => { setChange(null); setEnabled(false); setPaneOpen(true); setReplay((value) => value + 1); }}>
          Replay change
        </Button>
      </div>
    </div>
  );
}
