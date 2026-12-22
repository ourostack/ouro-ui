import { type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { AgentChange, type AgentChangeInfo, type AgentChangeProps, type AgentChangeTargetProps } from "@/registry/ouro/components/ouro/agent-change/agent-change";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ change: AgentChangeInfo | null; onDismiss: (kind: "dismiss" | "changed") => void }>().toExtend<AgentChangeProps>();
expectTypeOf<{ change: null; onDismiss: () => void; onUndo: () => void; showingLabel: string; className: "mb-2" }>().toExtend<AgentChangeProps>();
expectTypeOf<{ summary: "Text size set to Large"; by: "Your agent"; reason: "You asked"; id: "r1"; targets: string[] }>().toExtend<AgentChangeInfo>();
expectTypeOf<{ name: "Text size"; before: "a"; after: "b"; children: (value: string) => null }>().toExtend<AgentChangeTargetProps<string>>();
expectTypeOf<ComponentProps<typeof AgentChange>>().toEqualTypeOf<AgentChangeProps>();

// change and onDismiss are required, and a change needs its summary and who made it.
expectTypeOf<{ change: null }>().not.toExtend<AgentChangeProps>();
expectTypeOf<{ onDismiss: () => void }>().not.toExtend<AgentChangeProps>();
expectTypeOf<{ summary: "x" }>().not.toExtend<AgentChangeInfo>();
