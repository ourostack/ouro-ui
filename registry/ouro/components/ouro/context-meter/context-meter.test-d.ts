import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { ContextMeter, type ContextMeterProps } from "@/registry/ouro/components/ouro/context-meter/context-meter";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ used: 48000; limit: 200000 }>().toExtend<ContextMeterProps>();
expectTypeOf<{ used: 48000; limit: 200000; label: "Context"; estimated: true; breakdown: [{ label: "Tools"; tokens: 9000 }] }>().toExtend<ContextMeterProps>();
expectTypeOf<ComponentProps<typeof ContextMeter>>().toEqualTypeOf<ContextMeterProps>();

// The window and its use are both required.
expectTypeOf<{ used: 48000 }>().not.toExtend<ContextMeterProps>();
expectTypeOf<{ limit: 200000 }>().not.toExtend<ContextMeterProps>();

// Guessed props name the fix.
expectTypeOf<{ used: 1; limit: 2; max: 2 }>().not.toExtend<ContextMeterProps>();
expectTypeOf<{ used: 1; limit: 2; estimate: true }>().not.toExtend<ContextMeterProps>();

// @ts-expect-error contextWindow is not a prop.
createElement(ContextMeter, { used: 1, limit: 2, contextWindow: 2 });
