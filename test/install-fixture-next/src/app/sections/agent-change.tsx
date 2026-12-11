import { AgentChange } from "@/components/ouro/agent-change/agent-change";

async function dismiss() {
  "use server";
}

// expect: data-ouro="agent-change"
// expect: Rendered on the server
export default function AgentChangeSection() {
  return <AgentChange change={{ summary: "Rendered on the server", by: "Your agent" }} onDismiss={dismiss} />;
}
