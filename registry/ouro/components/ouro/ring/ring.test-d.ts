import { createElement } from "react";
import { expectTypeOf } from "vitest";
import { Ring, type RingProps } from "@/registry/ouro/components/ouro/ring/ring";

expectTypeOf<{ label: "Size"; options: readonly [{ value: "small"; label: "Small" }] }>().toExtend<RingProps>();
expectTypeOf<{
  label: "Size";
  options: readonly [{ value: "small"; label: "Small" }, { value: "medium"; label: "Medium" }];
  value: "medium";
  onValueChange: (value: string) => void;
  disabled: true;
  className: "mt-4";
}>().toExtend<RingProps>();
expectTypeOf<NonNullable<RingProps["onValueChange"]>>().parameter(0).toEqualTypeOf<string>();
expectTypeOf<{ options: [{ value: "small"; label: "Small" }] }>().not.toExtend<RingProps>();
expectTypeOf<{ label: "Size" }>().not.toExtend<RingProps>();

type Guess = "items" | "onChange" | "selected";
type Accepted = { [K in Guess]: { label: "Size"; options: [{ value: "small"; label: "Small" }] } & Record<K, true> extends RingProps ? K : never }[Guess];
expectTypeOf<Accepted>().toEqualTypeOf<never>();

// @ts-expect-error label names the ring.
createElement(Ring, { options: [{ value: "small", label: "Small" }] });
// @ts-expect-error items is a hint: pass options.
createElement(Ring, { label: "Size", items: true });
