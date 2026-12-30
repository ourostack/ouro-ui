import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { OuroScreen, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import type { ComposedNode, ScreenCatalog } from "@/registry/ouro/lib/ouro/a2ui-core";

declare const catalog: ScreenCatalog;
declare const tree: ComposedNode;
expectTypeOf<ComponentProps<typeof OuroScreen>>().toEqualTypeOf<OuroScreenProps>();
createElement(OuroScreen, { catalog, tree, onEvent: async () => tree, onProblems: () => {} });
// @ts-expect-error Every answer returns the raw tree used to check the next event.
createElement(OuroScreen, { catalog, tree, onEvent: () => {}, onProblems: () => {} });
// @ts-expect-error An invalid tree must be reported.
createElement(OuroScreen, { catalog, tree, onEvent: () => tree });
