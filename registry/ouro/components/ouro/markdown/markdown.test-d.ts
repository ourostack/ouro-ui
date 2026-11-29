import { type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { Markdown, type MarkdownProps } from "@/registry/ouro/components/ouro/markdown/markdown";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ children: "**Three** dinners" }>().toExtend<MarkdownProps>();
expectTypeOf<{ children: string; links: false; streaming: true; headingLevel: 2; className: "mt-2" }>().toExtend<MarkdownProps>();
expectTypeOf<ComponentProps<typeof Markdown>>().toEqualTypeOf<MarkdownProps>();

// The Markdown is the children, as text; a heading level is one of 2 to 6.
expectTypeOf<{ links: true }>().not.toExtend<MarkdownProps>();
expectTypeOf<{ children: 3 }>().not.toExtend<MarkdownProps>();
expectTypeOf<{ children: string; headingLevel: 1 }>().not.toExtend<MarkdownProps>();
expectTypeOf<{ children: string; headingLevel: 7 }>().not.toExtend<MarkdownProps>();

// Guessed props name the fix.
expectTypeOf<{ children: string; text: string }>().not.toExtend<MarkdownProps>();
expectTypeOf<{ children: string; content: string }>().not.toExtend<MarkdownProps>();
expectTypeOf<{ children: string; source: string }>().not.toExtend<MarkdownProps>();
expectTypeOf<{ children: string; allowHtml: true }>().not.toExtend<MarkdownProps>();
expectTypeOf<{ children: string; dangerouslySetInnerHTML: { __html: string } }>().not.toExtend<MarkdownProps>();
