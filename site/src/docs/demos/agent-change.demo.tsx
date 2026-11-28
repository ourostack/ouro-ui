import { useEffect, useState, type JSX } from "react";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

export default function AgentChangeDemo(): JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [change, setChange] = useState<AgentChangeReceipt | null>(null);
  const [replay, setReplay] = useState(0);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setEnabled(true);
      setChange({ id: String(replay), summary: "Turned on agent chat", by: "Your agent", targets: ["agent-chat"] });
    });
    return () => cancelAnimationFrame(frame);
  }, [replay]);

  return (
    <div className="grid w-full max-w-xl gap-4">
      <Heading level={2}>Agent settings</Heading>
      <AgentChange change={change} onDismiss={() => setChange(null)}>
        <div className="grid gap-3">
          <AgentChangeTarget name="agent-chat" before={false} after={enabled} className="p-3">
            {(value) => <Switch label="Agent chat" description="Let your agent help with chat." checked={value} onCheckedChange={setEnabled} />}
          </AgentChangeTarget>
          <div className="px-3">
            <Switch label="Updates" description="Hear when your agent finishes." defaultChecked />
          </div>
        </div>
      </AgentChange>
      <Button variant="outline" size="sm" className="justify-self-start" onClick={() => { setChange(null); setEnabled(false); setReplay((value) => value + 1); }}>
        Replay change
      </Button>
    </div>
  );
}
