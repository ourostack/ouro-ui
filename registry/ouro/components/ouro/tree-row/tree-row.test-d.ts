import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { TreeRow, type TreeRowProps } from "@/registry/ouro/components/ouro/tree-row/tree-row";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ label: "Builds" }>().toExtend<TreeRowProps>();
expectTypeOf<{ label: "Builds"; expanded: true; onToggle: (expanded: boolean) => void; trailing: null; face: null; selected: true }>().toExtend<TreeRowProps>();
expectTypeOf<ComponentProps<typeof TreeRow>>().toEqualTypeOf<TreeRowProps>();

// Guessed props name the fix.
expectTypeOf<{ label: "x"; active: true }>().not.toExtend<TreeRowProps>();
expectTypeOf<{ label: "x"; open: true }>().not.toExtend<TreeRowProps>();

// @ts-expect-error active is not a prop.
createElement(TreeRow, { label: "x", active: true });
