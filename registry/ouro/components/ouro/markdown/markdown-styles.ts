export { codeBarClass, codeSpanClass, headingSizes, itemClass, listClass, quoteClass, rootClass, ruleClass };

// Class strings for Markdown, apart from the component so its file exports only components (React Fast Refresh). Class
// strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The reply: its blocks a line's height apart, at the size of the text around it, so it reads as the reply it is.
 *
 * @internal
 */
const rootClass = "box-border grid min-w-0 gap-[0.75em] leading-relaxed pointer-fine:leading-5.5 wrap-break-word";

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
 * Inline code: the code font a step smaller, on the muted surface, wrapping at spaces, hyphens and slashes, and
 * breaking mid-word only when a single token is wider than the line.
 *
 * @internal
 */
const codeSpanClass = "rounded-ouro-sm bg-muted px-[0.3em] py-[0.1em] font-mono text-[0.875em] wrap-break-word";

/** @internal */
const ruleClass = "m-0 h-0 w-full border-0 border-t border-solid border-border";
/** Before the copy button arrives, a streaming code block still holds the bar's height, so the caption stays put. */
/** A streaming code block that has no copy button yet still holds the bar's height, so the caption stays put when the button arrives. */
const codeBarClass = "grid-rows-[minmax(calc(var(--spacing)*12),auto)_minmax(0,1fr)] [[data-ouro-message-content]_&]:grid-rows-[minmax(calc(var(--spacing)*11),auto)_minmax(0,1fr)]";
