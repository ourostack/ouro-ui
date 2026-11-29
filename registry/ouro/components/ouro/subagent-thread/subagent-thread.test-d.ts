import { type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { SubagentThread, type SubagentThreadProps } from "@/registry/ouro/components/ouro/subagent-thread/subagent-thread";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ name: "Research helper"; task: "Find dinners"; status: "running" }>().toExtend<SubagentThreadProps>();
expectTypeOf<{
  name: "N";
  task: "T";
  status: "waiting";
  latest: "Asking to add a package";
  summary: "Found three";
  steps: 4;
  duration: 38;
  onOpen: () => void;
  open: true;
  openLabel: "Show steps";
  className: "mt-1";
}>().toExtend<SubagentThreadProps>();
expectTypeOf<ComponentProps<typeof SubagentThread>>().toEqualTypeOf<SubagentThreadProps>();

// name, task and status are required.
expectTypeOf<{ task: "T"; status: "done" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; status: "done" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; task: "T" }>().not.toExtend<SubagentThreadProps>();

// An unknown status and guessed props name the fix.
expectTypeOf<{ name: "N"; task: "T"; status: "completed" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; task: "T"; status: "done"; agent: "N" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; task: "T"; status: "done"; title: "T" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; task: "T"; status: "done"; description: "T" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; task: "T"; status: "done"; result: "R" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; task: "T"; status: "done"; state: "done" }>().not.toExtend<SubagentThreadProps>();
expectTypeOf<{ name: "N"; task: "T"; status: "done"; onClick: () => void }>().not.toExtend<SubagentThreadProps>();
