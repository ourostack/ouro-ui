import { SubagentThread } from "@/components/ouro/subagent-thread/subagent-thread";

// expect: data-ouro="subagent-thread"
// expect: Rendered on the server
export default function SubagentThreadSection() {
  return <SubagentThread name="Research helper" task="Rendered on the server" status="done" summary="Found three" steps={12} duration={64} />;
}
