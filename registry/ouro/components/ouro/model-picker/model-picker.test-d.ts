import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { ModelPicker, type ModelPickerProps } from "@/registry/ouro/components/ouro/model-picker/model-picker";

// Type tests: `pnpm typecheck` compiles this file.

const models = [{ value: "gpt-6", name: "GPT-6", badge: "1x", efforts: ["medium", { value: "high", name: "High" }], defaultEffort: "medium" }] as const;

expectTypeOf<{ label: "Model"; models: typeof models }>().toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: [{ label: "Premium"; models: typeof models }]; value: null; effort: "high" }>().toExtend<ModelPickerProps>();
expectTypeOf<ComponentProps<typeof ModelPicker>>().toEqualTypeOf<ModelPickerProps>();
expectTypeOf<ModelPickerProps["onValueChange"]>().toEqualTypeOf<((value: string, effort: string | null) => void) | undefined>();
expectTypeOf<{ label: "Model"; models: []; disabledReason: "Loading models" }>().toExtend<ModelPickerProps>();

// Every control needs a name, and a list.
expectTypeOf<{ models: typeof models }>().not.toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model" }>().not.toExtend<ModelPickerProps>();

// Guessed props name the fix.
expectTypeOf<{ label: "Model"; models: typeof models; options: [] }>().not.toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: typeof models; selected: "gpt-6" }>().not.toExtend<ModelPickerProps>();

// @ts-expect-error onChange is not a prop.
createElement(ModelPicker, { label: "Model", models, onChange: () => {} });
