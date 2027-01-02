import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { Picture, type PictureProps } from "@/registry/ouro/components/ouro/picture/picture";

// Type tests: `pnpm typecheck` compiles this file, and every `@ts-expect-error`
// fails the check if the line below it stops being an error.

expectTypeOf<ComponentProps<typeof Picture>>().toEqualTypeOf<PictureProps>();
createElement(Picture, { label: "A drawing", file: "a.png", emoji: "👀", paper: "#f4e6d0" });
// @ts-expect-error A picture is always named.
createElement(Picture, { file: "a.png", emoji: "👀" });
// @ts-expect-error The emoji shows until the file is there, so it is always given.
createElement(Picture, { label: "A drawing", file: "a.png" });
// @ts-expect-error The picture is a path in the app's files, never an address.
createElement(Picture, { label: "A drawing", src: "https://example.com/a.png", emoji: "👀" });
