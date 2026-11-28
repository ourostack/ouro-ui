// What agents write with AgentChange: snippets whose cases are in agent-change.cases.ts.
import { AgentChange } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";

export const agentChange01 = <AgentChange change={{ summary: "Turned on agent chat", by: "Your agent" }} onDismiss={() => {}} onClose={() => {}}><span>Settings</span></AgentChange>;
export const agentChange02 = <AgentChange change={{ summary: "Turned on agent chat", by: "Your agent" }} onDismiss={() => {}} message="Turned on agent chat"><span>Settings</span></AgentChange>;
export const agentChangeOk01 = <AgentChange change={null} onDismiss={() => {}}><span>Settings</span></AgentChange>;
export const agentChangeOk02 = <AgentChange change={{ kind: "proposed", summary: "Agent chat", by: "Your agent", reason: "Only you can allow messages to be sent for you." }} onDismiss={() => {}}><AgentChangeTarget name="agent-chat" before={false} after={false}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget></AgentChange>;
