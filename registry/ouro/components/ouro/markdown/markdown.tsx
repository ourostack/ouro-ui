"use client";

import { useMemo, useState, type JSX, type ReactNode, type Ref } from "react";
import { CodeBlock } from "@/registry/ouro/components/ouro/code-block/code-block";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { codeBarClass, codeSpanClass, headingSizes, itemClass, listClass, quoteClass, rootClass, ruleClass } from "@/registry/ouro/components/ouro/markdown/markdown-styles";
import { Table } from "@/registry/ouro/components/ouro/table/table";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { parseMarkdown, type MarkdownBlock, type MarkdownInline } from "@/registry/ouro/lib/ouro/parse-markdown";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** Props for {@link Markdown}. */
export interface MarkdownProps {
  /** The agent's reply, as Markdown text. */
  children: string;
  /**
   * Whether a link opens. With `false` every link shows as its words alone, for apps whose agent text must stay data.
   * @default true
   * @claim "With `false` every link shows as its words alone" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > opens a link in a new tab, a mail link in place, and shows links as words with links off)
   */
  links?: boolean | undefined;
  /**
   * Called with the link's address when it is clicked or activated by keyboard. The browser's own navigation is cancelled, so the app decides where it opens (a desktop shell opens it in the person's browser).
   * @claim "Called with the link's address when it is clicked" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > hands a clicked link to onLinkClick and cancels the navigation)
   */
  onLinkClick?: ((href: string) => void) | undefined;
  /**
   * Whether the reply is still coming in. It marks the reply busy, code whose closing fence hasn't arrived yet
   * has no Copy until it does, and a link still arriving at the end shows its words alone until it closes, so they
   * don't move when it does. So does an emphasis or code mark still open at the end. A table's header waits for its
   * delimiter row, and its columns are laid out once, from its header, so its rows arrive without moving it.
   *
   * @claim "A table's header waits for its delimiter row" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > holds a streaming table's header until its delimiter row ends, then shows each row as it arrives, its header and alignment never changing)
   * @claim "its columns are laid out once, from its header" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > shows a streaming table's rows as they arrive without moving its header, and keeps its columns once the reply ends)
   * @claim "So does an emphasis or code mark still open at the end." registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > stays steady while it streams, and gives code its Copy once the fence closes)
   * @claim "a link still arriving at the end shows its words alone until it closes" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > keeps a link's words where they are while its address arrives)
   * @claim "It marks the reply busy" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > stays steady while it streams, and gives code its Copy once the fence closes)
   */
  streaming?: boolean | undefined;
  /** The heading level of a `#` in the reply, one below the section's heading; `##` is one more. @default 3 */
  headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
  /** Layout only: margins, width (`mt-2`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. The Markdown is the children: `<Markdown>{reply}</Markdown>`. */
  text?: { 'Pass the Markdown as children: <Markdown>{reply}</Markdown>': never };
  /** Not a prop. The Markdown is the children: `<Markdown>{reply}</Markdown>`. */
  content?: { 'Pass the Markdown as children: <Markdown>{reply}</Markdown>': never };
  /** Not a prop. The Markdown is the children: `<Markdown>{reply}</Markdown>`. */
  source?: { 'Pass the Markdown as children: <Markdown>{reply}</Markdown>': never };
  /**
   * Not a prop. Markdown never renders HTML; raw HTML in the reply shows as text.
   *
   * @claim "Markdown never renders HTML" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > shows raw HTML, unsafe links and images as words, and fetches nothing)
   */
  allowHtml?: { 'Markdown never renders HTML; raw HTML shows as text': never };
  /**
   * Not a prop. Markdown never renders HTML; raw HTML in the reply shows as text.
   *
   * @claim "Markdown never renders HTML" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > shows raw HTML, unsafe links and images as words, and fetches nothing)
   */
  dangerouslySetInnerHTML?: { 'Markdown never renders HTML; raw HTML shows as text': never };
}

/**
 * An agent's reply, written in Markdown, drawn with Ouro's own parts: headings, paragraphs, lists, quotes, tables and
 * rules, with bold, italic, strikethrough, inline code and links; fenced code is a CodeBlock with Copy. It builds React
 * elements and never HTML: raw HTML in the reply shows as text, a link opens only to an `http:`, `https:` or `mailto:`
 * address, and an image stays its words as a link to it, so the reply never makes the page fetch or run anything.
 * While it streams in, a link or an emphasis or code mark still open at the end shows its words alone and an open fence
 * is code so far, so the words already drawn stay where they are as more arrives. It takes the size of the text around it.
 *
 * Use `Text` instead for the app's own words, and `CodeBlock` alone for code that isn't part of a reply.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/markdown
 *
 * @example
 * <Markdown streaming={!done}>{reply}</Markdown>
 * @claim "drawn with Ouro's own parts" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > draws headings, paragraphs, lists, quotes, rules, a table and code with Ouro's parts)
 * @claim "It builds React elements and never HTML" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > shows raw HTML, unsafe links and images as words, and fetches nothing)
 * @claim "While it streams in" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > stays steady while it streams, and gives code its Copy once the fence closes)
 * @claim "It takes the size of the text around it" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > takes the size of the text around it)
 */
export function Markdown(props: MarkdownProps): JSX.Element {
  const {
    children,
    links = true,
    onLinkClick,
    streaming = false,
    headingLevel = 3,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    text,
    content,
    source,
    allowHtml,
    dangerouslySetInnerHTML,
  } = props;
  useAppearanceClassNameCheck(
    "Markdown",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; Markdown sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "Markdown",
    process.env.NODE_ENV !== "production"
      ? () => [
          typeof children !== "string" && ["children must be the Markdown text, a string", "<Markdown>{reply}</Markdown>"],
          text !== undefined && ["text is not a prop; the Markdown is the children", "<Markdown>{reply}</Markdown>"],
          content !== undefined && ["content is not a prop; the Markdown is the children", "<Markdown>{reply}</Markdown>"],
          source !== undefined && ["source is not a prop; the Markdown is the children", "<Markdown>{reply}</Markdown>"],
          allowHtml !== undefined && ["allowHtml is not a prop; Markdown never renders HTML", "<Markdown>{reply}</Markdown>"],
          dangerouslySetInnerHTML !== undefined && ["dangerouslySetInnerHTML is not a prop; Markdown never renders HTML", "<Markdown>{reply}</Markdown>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const blocks = useMemo(() => parseMarkdown(typeof children === "string" ? children : "", { streaming }), [children, streaming]);
  const context: Context = { links, onLinkClick, streaming, headingLevel };
  return (
    <div ref={ref} data-ouro="markdown" data-slot="markdown" aria-busy={streaming || undefined} className={cn(rootClass, className)}>
      {renderBlocks(blocks, context)}
    </div>
  );
}

interface Context {
  links: boolean;
  onLinkClick: ((href: string) => void) | undefined;
  streaming: boolean;
  headingLevel: number;
}

function renderBlocks(blocks: readonly MarkdownBlock[], context: Context): ReactNode[] {
  return blocks.map((block, index) => renderBlock(block, index, context));
}

function renderBlock(block: MarkdownBlock, key: number, context: Context): ReactNode {
  switch (block.type) {
    case "paragraph":
      return (
        <p key={key} data-slot="markdown-paragraph" className="m-0 min-w-0">
          {renderInline(block.children, context)}
        </p>
      );
    case "heading": {
      const level = Math.min(6, context.headingLevel + block.depth - 1) as 2 | 3 | 4 | 5 | 6;
      return (
        <Heading key={key} data-slot="markdown-heading" level={level} size={block.depth === 1 ? headingSizes[1] : headingSizes[2]} className="mt-[0.25em]">
          {renderInline(block.children, context)}
        </Heading>
      );
    }
    case "list": {
      const items = block.items.map((item, index) => (
        <li key={index} data-slot="markdown-item" className={itemClass}>
          {renderBlocks(item, context)}
        </li>
      ));
      return block.ordered ? (
        <ol key={key} data-slot="markdown-list" start={block.start === 1 ? undefined : block.start} className={cn(listClass, "list-decimal")}>
          {items}
        </ol>
      ) : (
        <ul key={key} data-slot="markdown-list" className={cn(listClass, "list-disc")}>
          {items}
        </ul>
      );
    }
    case "quote":
      return (
        <blockquote key={key} data-slot="markdown-quote" className={quoteClass}>
          {renderBlocks(block.children, context)}
        </blockquote>
      );
    case "code":
      return (
        <CodeBlock
          key={key}
          data-slot="markdown-code"
          code={block.code}
          language={block.language === "" ? undefined : block.language}
          copy={!(context.streaming && block.open)}
          className={context.streaming && block.open && block.language !== "" ? codeBarClass : undefined}
        />
      );
    case "rule":
      return <hr key={key} data-slot="markdown-rule" className={ruleClass} />;
    case "table":
      return <MarkdownTable key={key} block={block} context={context} />;
  }
}

/**
 * Splits inline code after forward slashes and backslashes with `<wbr>` break opportunities, so file paths wrap
 * between segments instead of inside names while copying still copies only the text.
 */
function pathBreaks(text: string): ReactNode[] {
  return text.split(/(?<=[/\\])(?=.)/).flatMap((part, i) => (i ? [<wbr key={i} />, part] : [part]));
}

function renderInline(runs: readonly MarkdownInline[], context: Context): ReactNode[] {
  return runs.map((run, key) => {
    switch (run.type) {
      case "text":
        return run.text;
      case "break":
        return <br key={key} />;
      case "code":
        return (
          <code key={key} data-slot="markdown-code-span" className={codeSpanClass}>
            {pathBreaks(run.text)}
          </code>
        );
      case "strong":
        return (
          <strong key={key} data-slot="markdown-strong" className="font-semibold">
            {renderInline(run.children, context)}
          </strong>
        );
      case "em":
        return (
          <em key={key} data-slot="markdown-em" className="italic">
            {renderInline(run.children, context)}
          </em>
        );
      case "del":
        return (
          <del key={key} data-slot="markdown-del" className="line-through">
            {renderInline(run.children, context)}
          </del>
        );
      case "link":
        return context.links ? (
          <Link key={key} data-slot="markdown-link" data-ouro-control="markdown" data-ouro-part="link" href={run.href} external={!run.href.startsWith("mailto:")} onClick={context.onLinkClick ? (e) => { e.preventDefault(); context.onLinkClick?.(run.href); } : undefined}>
            {renderInline(run.children, context)}
          </Link>
        ) : (
          renderInline(run.children, context)
        );
    }
  });
}

/**
 * A table of the reply. One that first draws while the reply streams lays its columns out once, from its header: each the
 * same width, at least 6rem, scrolling sideways past that, with every cell wrapping inside its column. Its rows then
 * arrive without moving its header, as a table laid out from its rows would each time a wider one came, and it keeps that
 * layout once the reply ends, so the finished table doesn't reflow either.
 *
 * @claim "Its rows then arrive without moving its header" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > shows a streaming table's rows as they arrive without moving its header, and keeps its columns once the reply ends)
 * @claim "lays its columns out once, from its header" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > shows a streaming table's rows as they arrive without moving its header, and keeps its columns once the reply ends)
 */
function MarkdownTable({ block, context }: { block: Extract<MarkdownBlock, { type: "table" }>; context: Context }): JSX.Element {
  const [fixed] = useState(context.streaming);
  const headers = block.header.map((cell) => plainText(cell));
  return (
    <Table
      data-slot="markdown-table"
      caption={headers.join(", ")}
      hideCaption
      // Set on the table itself, which no class of Markdown reaches, so it adds no rule to the page's style sheet.
      ref={
        fixed
          ? (table: HTMLTableElement | null) => {
              if (table) Object.assign(table.style, { tableLayout: "fixed", minWidth: `${headers.length * 6}rem` });
            }
          : undefined
      }
      columns={block.header.map((_, column) => ({
        key: String(column),
        header: headers[column]!,
        align: block.align[column],
        // Only a column with long text wraps: a wrapping column is at least 192px wide, and short ones fit as they are.
        // In columns laid out from the header, every cell wraps inside its column.
        wrap: fixed || block.rows.some((row) => plainText(row[column]!).length > 32),
        cell: (row: MarkdownInline[][]) => renderInline(row[column]!, context),
      }))}
      rows={block.rows}
    />
  );
}

/** A cell's words without their marks, for a table's caption and headers. */
function plainText(runs: readonly MarkdownInline[]): string {
  return runs
    .map((run) => {
      if ("children" in run) return plainText(run.children);
      // A table's cell is one line, so it holds no break.
      // Stryker disable next-line ConditionalExpression: a break never reaches a table's cell.
      /* istanbul ignore else @preserve -- a break never reaches a table's cell */ if ("text" in run) return run.text;
      // Stryker disable next-line StringLiteral: a break never reaches a table's cell.
      /* istanbul ignore next @preserve -- a break never reaches a table's cell */
      return "";
    })
    .join("");
}
