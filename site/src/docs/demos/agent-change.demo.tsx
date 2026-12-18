import { useState, type JSX } from "react";
import { AgentChange, AgentChangeTarget, type AgentChangeInfo } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";

// The live demo at the top of docs/agent-change/: a short pane the agent has just written to, with Undo,
// and a Replay button that brings the receipt back after Dismiss or Undo.

const receipt: AgentChangeInfo = { summary: "Reduce motion turned on", by: "Your agent", reason: "You asked for calmer screens" };

export default function AgentChangeDemo(): JSX.Element {
  const [change, setChange] = useState<AgentChangeInfo | null>(receipt);
  const [reduce, setReduce] = useState(true);
  const [round, setRound] = useState(1);
  return (
    <div className="grid w-full max-w-xl gap-3">
      <AgentChange
        key={round}
        change={change ? { ...change, id: `r${round}` } : null}
        onDismiss={() => setChange(null)}
        onUndo={() => {
          setReduce(false);
          setChange(null);
        }}
      >
        <AgentChangeTarget name="Reduce motion" before={false} after={reduce}>
          {(value) => <Switch label="Reduce motion" checked={value} onCheckedChange={setReduce} />}
        </AgentChangeTarget>
      </AgentChange>
      {change ? null : (
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setReduce(true);
              setRound((n) => n + 1);
              setChange(receipt);
            }}
          >
            Replay
          </Button>
        </div>
      )}
    </div>
  );
}
