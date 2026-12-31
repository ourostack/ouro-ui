import type { ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { IdeasBoard, IdeasRow, IdeasSpot, type IdeasBoardProps, type IdeasRowProps, type IdeasSpotProps } from "@/registry/ouro/components/ouro/ideas-board/ideas-board";
import type { Ideas } from "@/registry/ouro/lib/ouro/ideas";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ ideas: Ideas | undefined }>().toExtend<IdeasBoardProps>();
expectTypeOf<{ ideas: Ideas; headingLevel: 2; id: "ideas"; className: "mt-2" }>().toExtend<IdeasBoardProps>();
expectTypeOf<object>().not.toExtend<IdeasBoardProps>();
expectTypeOf<{ ideas: Ideas; headingLevel: 4 }>().not.toExtend<IdeasBoardProps>();
expectTypeOf<{ ideas: undefined; onOpen: () => void }>().toExtend<IdeasRowProps>();
expectTypeOf<{ ideas: Ideas }>().not.toExtend<IdeasRowProps>();
expectTypeOf<{ ideas: Ideas; spot: "recipe.timer"; children: "Timer" }>().toExtend<IdeasSpotProps>();
expectTypeOf<{ ideas: Ideas; children: "Timer" }>().not.toExtend<IdeasSpotProps>();
expectTypeOf<ComponentProps<typeof IdeasBoard>>().toEqualTypeOf<IdeasBoardProps>();
expectTypeOf<ComponentProps<typeof IdeasRow>>().toEqualTypeOf<IdeasRowProps>();
expectTypeOf<ComponentProps<typeof IdeasSpot>>().toEqualTypeOf<IdeasSpotProps>();
