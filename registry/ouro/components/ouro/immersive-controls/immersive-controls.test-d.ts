import type { ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { ImmersiveControls, type ImmersiveControlsProps } from "@/registry/ouro/components/ouro/immersive-controls/immersive-controls";

// Type tests: `pnpm typecheck` compiles this file.

// A call site's props, typed as the component takes them.
const propsOf = <P>(value: P): P => value;

expectTypeOf<{ presented: boolean; children: null; top: null; topLabel: "Photo" }>().toExtend<ImmersiveControlsProps>();
expectTypeOf<{ presented: boolean; children: null; top: null; topLabel: "Photo"; bottom: null; bottomLabel: "Edit" }>().toExtend<ImmersiveControlsProps>();
expectTypeOf<ComponentProps<typeof ImmersiveControls>>().toEqualTypeOf<ImmersiveControlsProps>();

// A bar needs its name, and `presented` is required.
expectTypeOf<{ presented: boolean; children: null; top: null }>().not.toExtend<ImmersiveControlsProps>();
expectTypeOf<{ presented: boolean; children: null; bottom: null }>().not.toExtend<ImmersiveControlsProps>();
expectTypeOf<{ children: null; top: null; topLabel: "Photo" }>().not.toExtend<ImmersiveControlsProps>();

// Guessed props name the fix.
expectTypeOf<{ presented: true; children: null; open: true }>().not.toExtend<ImmersiveControlsProps>();
expectTypeOf<{ presented: true; children: null; footer: "x" }>().not.toExtend<ImmersiveControlsProps>();

// @ts-expect-error visible is not a prop.
propsOf<ComponentProps<typeof ImmersiveControls>>({ presented: true, children: null, visible: true });
