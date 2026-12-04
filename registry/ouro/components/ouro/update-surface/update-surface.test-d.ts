import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { UpdateSurface, type UpdateSurfaceProps } from "@/registry/ouro/components/ouro/update-surface/update-surface";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ state: "current"; appName: "Tandem" }>().toExtend<UpdateSurfaceProps>();
expectTypeOf<{
  state: "installing";
  appName: "Tandem";
  current: "1.3";
  version: "1.4";
  progress: 0.4;
  whatsNew: { text: "Faster" };
  back: { version: "1.2" };
  presentation: "prominent";
  onCheck: () => void;
  onGoBack: () => void;
  className: "mt-2";
}>().toExtend<UpdateSurfaceProps>();
expectTypeOf<ComponentProps<typeof UpdateSurface>>().toEqualTypeOf<UpdateSurfaceProps>();
void createElement;
