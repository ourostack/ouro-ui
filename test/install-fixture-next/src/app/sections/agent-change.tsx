import { AgentChange } from "@/components/ouro/agent-change/agent-change";

async function dismiss() {
  "use server";
}

// expect: data-ouro="agent-change"
// expect: Agent settings on the server
export default function AgentChangeSection() {
  return <AgentChange change={null} onDismiss={dismiss}>Agent settings on the server</AgentChange>;
}
