// What agents write with subagent-thread: snippets whose cases are in subagent-thread.cases.ts.
import { SubagentThread } from "@/registry/ouro/components/ouro/subagent-thread/subagent-thread";

export const subagentThread01 = <SubagentThread name="Research helper" task="Find three dinners" status="running" title="Find three dinners" />;
export const subagentThread02 = <SubagentThread name="Research helper" task="Find three dinners" status="done" result="Found three" />;
export const subagentThread03 = <SubagentThread name="Research helper" task="Find three dinners" status="done" onClick={() => {}} />;
export const subagentThreadOk01 = <SubagentThread name="Research helper" task="Find three dinners" status="waiting" latest="Asking to add a package" summary="Found three" steps={4} duration={38} onOpen={() => {}} open={false} openLabel="Show steps" className="mt-1" />;
