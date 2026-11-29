import { type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { AgentChange, type AgentChangeProps, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { type AgentChangeTargetProps } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";

expectTypeOf<{ change: null; onDismiss: () => void; children: "Settings" }>().toExtend<AgentChangeProps>();
expectTypeOf<{
  change: { summary: "Turned on agent chat"; by: "Your agent"; targets: ["agent-chat"] };
  onDismiss: () => void;
  onUndo: () => void;
  children: "Settings";
}>().toExtend<AgentChangeProps>();
expectTypeOf<{
  kind: "proposed";
  summary: "Agent chat";
  by: "Your agent";
  reason: "Only you can allow sending messages without asking each time.";
  acceptedSummary: "Enabled by you";
}>().toExtend<AgentChangeReceipt>();
expectTypeOf<{ name: "agent-chat"; before: false; after: boolean; children: (value: boolean) => string }>().toExtend<AgentChangeTargetProps<boolean>>();
expectTypeOf<ComponentProps<typeof AgentChange>>().toEqualTypeOf<AgentChangeProps>();

expectTypeOf<{ change: { summary: "Changed"; by: "Your agent" }; children: "Settings" }>().not.toExtend<AgentChangeProps>();
expectTypeOf<{ kind: "proposed"; summary: "Agent chat"; by: "Your agent" }>().not.toExtend<AgentChangeReceipt>();
expectTypeOf<{ name: "agent-chat"; before: false; after: "yes"; children: (value: boolean) => string }>().not.toExtend<AgentChangeTargetProps<boolean>>();
expectTypeOf<{ change: null; onDismiss: () => void; children: "Settings"; onClose: () => void }>().not.toExtend<AgentChangeProps>();
