// What agents write with agent-change: snippets whose cases are in agent-change.cases.ts.
import { AgentChange } from "@/registry/ouro/components/ouro/agent-change/agent-change";

export const agentChange01 = <AgentChange change={{ summary: "Text size set to Large", by: "Your agent" }} onClose={() => {}} />;
export const agentChange02 = <AgentChange change={{ text: "Text size set to Large", by: "Your agent" }} onDismiss={() => {}} />;
export const agentChangeOk01 = <AgentChange change={{ summary: "Text size set to Large", by: "Your agent", reason: "You asked" }} onDismiss={() => {}} onUndo={() => {}} showingLabel="Showing" className="mb-2" />;
