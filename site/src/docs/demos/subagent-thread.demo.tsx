import { type JSX } from "react";
import { SubagentThread } from "@/registry/ouro/components/ouro/subagent-thread/subagent-thread";

// The live demo at the top of docs/subagent-thread/: the component as an app would use it, with its props, nothing else.

export default function SubagentThreadDemo(): JSX.Element {
  return (
    <div className="grid w-full max-w-xl gap-1">
      <SubagentThread name="Research helper" task="Find three weeknight dinners" status="running" latest="Reading recipes/roast.md" steps={4} duration={38} onOpen={() => {}} />
      <SubagentThread name="Shopping helper" task="Build the grocery list" status="waiting" latest="Asking to add a package" steps={2} duration={12} onOpen={() => {}} />
      <SubagentThread name="Research helper" task="Check the oven temperatures" status="done" summary="All three bake at 200°C." steps={12} duration={64} onOpen={() => {}} />
    </div>
  );
}
