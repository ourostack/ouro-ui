export { codeSpanClass, fixedTableClass, headingSizes, itemClass, listClass, quoteClass, rootClass, ruleClass };

// Class strings for Markdown, apart from the component so its file exports only components (React Fast Refresh). Class
// strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The reply: its blocks a line's height apart, at the size of the text around it, so it reads as the reply it is.
 *
 * @internal
 */
const rootClass = "box-border grid min-w-0 gap-[0.75em] leading-relaxed wrap-break-word";

/**
 * A heading's size by its depth: `#` a step above the text, the rest the text's size in bold.
 *
 * @internal
 */
const headingSizes = { 1: "md", 2: "sm" } as const;

/** @internal */
const listClass = "m-0 grid min-w-0 gap-[0.375em] p-0 ps-[1.5em]";

/**
 * An item: a list item, so its number or bullet shows, with its blocks half a line apart.
 *
 * @internal
 */
const itemClass = "list-item min-w-0 ps-[0.25em] [&>:not(:first-child)]:mt-[0.5em]";

/**
 * A quote, behind a line at its start edge, as ThinkingBlock's reasoning is.
 *
 * @internal
 */
const quoteClass = "m-0 grid min-w-0 gap-[0.75em] border-0 border-s-2 border-solid border-border ps-[1em] text-muted-foreground";

/**
 * Inline code: the code font a step smaller, on the muted surface.
 *
 * @internal
 */
const codeSpanClass = "rounded-ouro-sm bg-muted px-[0.3em] py-[0.1em] font-mono text-[0.875em] [overflow-wrap:anywhere]";

/** @internal */
const ruleClass = "m-0 h-0 w-full border-0 border-t border-solid border-border";

/**
 * A table laid out from its header while the reply streams: its columns the same width, each at least 6rem, read from
 * `--ouro-markdown-columns`, so a narrow reply scrolls the table sideways rather than squeezing its columns.
 *
 * @claim "A table laid out from its header while the reply streams" registry/ouro/components/ouro/markdown/markdown-styles.ts verify:fileLine(registry/ouro/components/ouro/markdown/markdown-styles.ts, /\[&_table\]:table-fixed \[&_table\]:min-w-\[calc\(var\(--ouro-markdown-columns\)\*6rem\)\]/)
 * @internal
 */
const fixedTableClass = "[&_table]:table-fixed [&_table]:min-w-[calc(var(--ouro-markdown-columns)*6rem)]";
