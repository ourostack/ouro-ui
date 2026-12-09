import { createElement, type ComponentProps, type ReactNode } from "react";
import { expectTypeOf } from "vitest";
import { ModelPicker, type ModelPickerEffort, type ModelPickerModel, type ModelPickerProps } from "@/registry/ouro/components/ouro/model-picker/model-picker";

// Type tests: `pnpm typecheck` compiles this file.

const models = [{ value: "gpt-6", name: "GPT-6", badge: "1x", efforts: ["medium", { value: "high", name: "High" }], defaultEffort: "medium" }] as const;

expectTypeOf<{ label: "Model"; models: typeof models }>().toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: [{ label: "Premium"; models: typeof models }]; value: null; effort: "high" }>().toExtend<ModelPickerProps>();
expectTypeOf<ComponentProps<typeof ModelPicker>>().toEqualTypeOf<ModelPickerProps>();
expectTypeOf<ModelPickerProps["onValueChange"]>().toEqualTypeOf<((value: string, effort: string | null) => void) | undefined>();
expectTypeOf<{ label: "Model"; models: []; disabledReason: "Loading models" }>().toExtend<ModelPickerProps>();

// A model may name its provider, for its mark, and bring a mark of its own.
expectTypeOf<ModelPickerModel["provider"]>().toEqualTypeOf<string | undefined>();
expectTypeOf<ModelPickerModel["mark"]>().toEqualTypeOf<ReactNode>();
expectTypeOf<{ label: "Model"; models: [{ value: "gpt-6"; name: "GPT-6"; provider: "OpenAI"; mark: ReactNode }]; searchPlaceholder: "Modelle suchen"; emptyLabel: "Keine Modelle" }>().toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: [{ value: "gpt-6"; name: "GPT-6"; provider: 1 }] }>().not.toExtend<ModelPickerProps>();

// The search shows from searchFrom models; the flags agents guess name it.
expectTypeOf<ModelPickerProps["searchFrom"]>().toEqualTypeOf<number | undefined>();
expectTypeOf<{ label: "Model"; models: typeof models; searchable: true }>().not.toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: typeof models; showSearch: true }>().not.toExtend<ModelPickerProps>();

// A model and an effort may carry the short form a narrow button shows; the fields agents guess name it.
expectTypeOf<ModelPickerModel["shortName"]>().toEqualTypeOf<string | undefined>();
expectTypeOf<ModelPickerEffort["shortName"]>().toEqualTypeOf<string | undefined>();
expectTypeOf<{ label: "Model"; models: [{ value: "sonnet"; name: "Claude Sonnet 5"; shortName: "Sonnet"; efforts: [{ value: "x"; name: "Extra high"; shortName: "X-high" }] }] }>().toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: [{ value: "sonnet"; name: "Claude Sonnet 5"; short: "Sonnet" }] }>().not.toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: [{ value: "sonnet"; name: "Claude Sonnet 5"; abbreviation: "Sonnet" }] }>().not.toExtend<ModelPickerProps>();

// Every control needs a name, and a list.
expectTypeOf<{ models: typeof models }>().not.toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model" }>().not.toExtend<ModelPickerProps>();

// Guessed props name the fix.
expectTypeOf<{ label: "Model"; models: typeof models; options: [] }>().not.toExtend<ModelPickerProps>();
expectTypeOf<{ label: "Model"; models: typeof models; selected: "gpt-6" }>().not.toExtend<ModelPickerProps>();

// @ts-expect-error onChange is not a prop.
createElement(ModelPicker, { label: "Model", models, onChange: () => {} });
