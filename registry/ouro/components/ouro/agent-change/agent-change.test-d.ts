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
expectTypeOf<{ summary: "Agent chat is on"; by: "Your agent" }>().toExtend<AgentChangeReceipt>();
expectTypeOf<{ name: "agent-chat"; before: false; after: boolean; children: (value: boolean) => string }>().toExtend<AgentChangeTargetProps<boolean>>();
expectTypeOf<ComponentProps<typeof AgentChange>>().toEqualTypeOf<AgentChangeProps>();
expectTypeOf<Parameters<AgentChangeProps["onDismiss"]>[0]>().toEqualTypeOf<"dismiss" | "changed">();

expectTypeOf<{ change: { summary: "Changed"; by: "Your agent" }; children: "Settings" }>().not.toExtend<AgentChangeProps>();
expectTypeOf<{ name: "agent-chat"; before: false; after: "yes"; children: (value: boolean) => string }>().not.toExtend<AgentChangeTargetProps<boolean>>();
expectTypeOf<{ change: null; onDismiss: () => void; children: "Settings"; onClose: () => void }>().not.toExtend<AgentChangeProps>();
