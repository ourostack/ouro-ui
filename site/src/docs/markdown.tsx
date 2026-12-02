import type { JSX, ReactNode } from "react";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import { CodeBlock, InlineCode } from "../components/code";
import { GITHUB } from "../paths";

/**
 * Renders the Markdown that scripts/gen-docs.mts writes. It is a small, fixed subset,
 * so a parser this size covers it: `#` headings, paragraphs, fenced code, pipe tables,
 * `-` lists, inline code, links and `**bold**`, and the claim syntax (docs/guides/claims.md): a link's
 * `"verify:…"` title, and footnotes (`[^id]` with `[^id]: <source> verify:<check>`), which
 * gather into a Claim sources list at the end. Anything else would be a gen-docs change, and the
 * docs tests would show it.
 */
export type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "code"; lang: string; text: string }
  | { kind: "list"; items: string[]; ordered?: true }
  | { kind: "table"; header: string[]; rows: string[][] }
  | { kind: "sources"; items: Array<{ id: string; text: string }> };

/** Splits a table row on unescaped pipes. */
function cells(line: string): string[] {
  return line
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

export function parse(markdown: string): Block[] {
  const lines = markdown.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const blocks: Block[] = [];
  const sources: Array<{ id: string; text: string }> = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const footnote = /^\[\^([^\]]+)\]:\s?(.*)$/.exec(line);
    if (line.trim() === "") {
      i++;
    } else if (footnote) {
      let text = footnote[2]!;
      i++;
      while (i < lines.length && /^\s{2,}\S/.test(lines[i]!)) text += ` ${lines[i++]!.trim()}`;
      sources.push({ id: footnote[1]!, text });
    } else if (line.startsWith("```")) {
      const lang = line.slice(3).trim();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) body.push(lines[i++]!);
      i++;
      blocks.push({ kind: "code", lang, text: body.join("\n") });
    } else if (/^#{1,6} /.test(line)) {
      const level = line.indexOf(" ");
      blocks.push({ kind: "heading", level, text: line.slice(level + 1).trim() });
      i++;
    } else if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith("|")) rows.push(cells(lines[i++]!));
      const [header = [], , ...body] = rows;
      blocks.push({ kind: "table", header, rows: body });
    } else if (line.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i]!.startsWith("- ")) items.push(lines[i++]!.slice(2).trim());
      blocks.push({ kind: "list", items });
    } else if (/^\d+\. /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i]!)) items.push(lines[i++]!.replace(/^\d+\. /, "").trim());
      blocks.push({ kind: "list", ordered: true, items });
    } else {
      const text: string[] = [];
      while (i < lines.length && lines[i]!.trim() !== "" && !/^(#{1,6} |```|\||- |\d+\. |\[\^[^\]]+\]:)/.test(lines[i]!)) text.push(lines[i++]!.trim());
      blocks.push({ kind: "paragraph", text: text.join(" ") });
    }
  }
  if (sources.length > 0) blocks.push({ kind: "sources", items: sources });
  return blocks;
}

/**
 * A claim's source (docs/guides/claims.md) as an address: a repository path (`path#L12@sha`),
 * `test:<file>::<name>` or `evidence:<path>` opens the file on GitHub; an address is itself.
 */
export function sourceHref(source: string): string {
  if (/^https?:\/\//.test(source)) return source;
  const path = source.replace(/^test:/, "").replace(/::[\s\S]*$/, "").replace(/^evidence:/, "");
  const [, file = "", line, commit] = /^([^#@]*)(?:#L(\d+))?(?:@(\w+))?$/.exec(path) ?? [];
  return `${GITHUB}/blob/${commit ?? "main"}/${file}${line ? `#L${line}` : ""}`;
}

/** A source as words: what the link opens, named by its kind and what it checks, never the raw path. */
export function sourceLabel(source: string): string {
  if (/^https?:\/\//.test(source)) return `The page at ${new URL(source).hostname}`;
  if (source.startsWith("evidence:")) return `The recorded evidence in ${source.slice(9).split("/").pop()}`;
  if (source.startsWith("test:")) {
    const name = source.includes("::") ? source.slice(source.indexOf("::") + 2).trim() : "";
    return name ? `The test that proves it: ${name}` : `The test file ${source.slice(5).split("/").pop()}`;
  }
  return `The source file ${source.replace(/[#@].*$/, "").split("/").pop()}`;
}

/** A check as words, for a reader; the raw `verify:` form stays in the link's title for machines. */
export function checkLabel(check: string): string {
  const call = /^(\w+)\(([\s\S]*)\)$/.exec(check);
  if (!call) return check;
  const [, kind, args] = call;
  if (kind === "testExists") return `A test with this name exists: ${args!.split("::").pop()}`;
  if (kind === "fileLine") return `A line matching ${args!.slice(args!.indexOf(",") + 1).trim()} is in ${args!.slice(0, args!.indexOf(",")).split("/").pop()}`;
  if (kind === "urlOk") return "The page it cites opens";
  return check;
}

/** A footnote's body: its sources as links, then its checks as words. */
function sourceBody(text: string): ReactNode[] {
  const at = text.search(/(?:^|\s)verify:/);
  const sources = (at === -1 ? text : text.slice(0, at)).split(/\s*;\s*/).map((source) => source.trim()).filter(Boolean);
  const checks = at === -1 ? [] : text.slice(at).split(/(?:^|\s+)verify:/).map((check) => check.trim()).filter(Boolean);
  const out: ReactNode[] = [];
  sources.forEach((source, index) => {
    if (index > 0) out.push("; ");
    out.push(
      <a key={`source-${index}`} data-test-harness="" href={sourceHref(source)} title={source} data-ouro-allow="leaked-value odd-timestamp" data-ouro-allow-why="a source names its test or file as written" className="font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere]">
        {sourceLabel(source)}
      </a>,
    );
  });
  if (checks.length > 0)
    out.push(
      " ",
      <details key="checks" className="mt-1 text-sm text-muted-foreground">
        <summary className="cursor-pointer">Checks</summary>
        <ul className="mt-1 space-y-1">
          {checks.map((check, index) => (
            <li key={index}>
              <span title={`verify:${check}`} data-ouro-allow="leaked-value odd-timestamp" data-ouro-allow-why="a check names its test, file or pattern as written" className="[overflow-wrap:anywhere]">{checkLabel(check)}</span>
            </li>
          ))}
        </ul>
      </details>,
    );
  return out;
}

/** A heading's anchor: `Use instead when` becomes `use-instead-when`, and a footnote mark (`[^id]`) is left out. */
export function slug(text: string): string {
  return text
    .replace(/\[\^[^\]]+\]/g, "")
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Inline code, links and `**bold**`. `link` maps a Markdown href to the site's. */
export function inline(text: string, link: (href: string) => string = (href) => href): ReactNode[] {
  const out: ReactNode[] = [];
  // A code span is a run of backticks and the text up to the next run of as many, as in CommonMark, so `` a `b` `` holds
  // its backticks; one space inside each end is dropped.
  const pattern = /(`+)(?!`)([\s\S]*?[^`])\1(?!`)|\[\^([^\]]+)\]|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\*\*(?=\S)([\s\S]*?\S)\*\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    if (match[1] !== undefined) out.push(<InlineCode key={match.index}>{/^ .* $/s.test(match[2]!) && match[2]!.trim() ? match[2]!.slice(1, -1) : match[2]}</InlineCode>);
    else if (match[3] !== undefined)
      out.push(
        <sup key={match.index} className="ms-1 whitespace-nowrap">
          <a data-test-harness="" href={`#source-${slug(match[3])}`} aria-label={`Source: ${match[3]}`} className="text-primary underline underline-offset-2">
            {match[3]}
          </a>
        </sup>,
      );
    else if (match[6] !== undefined) out.push(<strong key={match.index}>{inline(match[6], link)}</strong>);
    else
      out.push(
        <a key={match.index} data-test-harness="" href={link(match[5]!)} className="font-medium text-primary underline underline-offset-4">
          {inline(match[4]!, link)}
        </a>,
      );
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Running text, with its last two words held on one line (`whitespace-nowrap`), so a paragraph or a list item ends on two
 * words wherever the browser's `text-wrap: pretty` breaks its lines, and a hyphenated last word doesn't split at its
 * hyphen. A last word over 15 characters, such as a path, and words in a code span, a link or a footnote mark are left
 * free to wrap.
 */
export function prose(text: string, link?: (href: string) => string): ReactNode[] {
  const tail = /(?<= )[^\s`[\]()*]{1,15} [^\s`[\]()*]{1,15}$/.exec(text);
  if (!tail) return inline(text, link);
  return [
    ...inline(text.slice(0, tail.index), link),
    <span key="tail" className="whitespace-nowrap">
      {tail[0]}
    </span>,
  ];
}

export function Markdown({ blocks, link }: { blocks: Block[]; link?: (href: string) => string }): JSX.Element {
  // Each scrollable table is a named region; name it after its section, uniquely.
  const labels = new Map<number, string>();
  const used = new Set<string>();
  let section = "Table";
  blocks.forEach((block, index) => {
    if (block.kind === "heading") section = block.text.replace(/`/g, "");
    if (block.kind !== "table") return;
    let label = section;
    for (let n = 2; used.has(label); n++) label = `${section} (${n})`;
    used.add(label);
    labels.set(index, label);
  });
  return (
    <>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading":
            return block.level <= 2 ? (
              <Heading key={index} level={2} size="lg" id={slug(block.text)} className="mt-14 mb-4">
                {inline(block.text, link)}
              </Heading>
            ) : (
              <Heading key={index} level={3} size="sm" id={slug(block.text)} className="mt-8 mb-3">
                {inline(block.text, link)}
              </Heading>
            );
          case "paragraph":
            return (
              <Text key={index} className="my-3 max-w-[68ch]">
                {prose(block.text, link)}
              </Text>
            );
          case "code":
            return <CodeBlock key={index} code={block.text} className="my-4" />;
          case "list": {
            const List = block.ordered ? "ol" : "ul";
            return (
              <List key={index} className={`my-3 grid max-w-[68ch] gap-2 ps-5 marker:text-muted-foreground ${block.ordered ? "list-decimal" : "list-disc"}`}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Text as="span">{prose(item, link)}</Text>
                  </li>
                ))}
              </List>
            );
          }
          case "table":
            return <Table key={index} label={labels.get(index)!} header={block.header} rows={block.rows} link={link} />;
          case "sources":
            return (
              <section key={index} aria-labelledby="claim-sources" className="mt-14">
                <Heading level={2} size="lg" id="claim-sources" className="mb-4">
                  Claim sources
                </Heading>
                <ul className="grid max-w-[68ch] gap-2" data-ouro-allow="lone-word" data-ouro-allow-why="a source is a path, a test name or a check as written, which breaks where its characters allow">
                  {block.items.map((item) => (
                    <li key={item.id} id={`source-${slug(item.id)}`}>
                      <Text as="span">
                        <span className="font-medium text-foreground">{item.id}:</span> {sourceBody(item.text)}
                      </Text>
                    </li>
                  ))}
                </ul>
              </section>
            );
        }
      })}
    </>
  );
}

function Table({
  label,
  header,
  rows,
  link,
}: {
  label: string;
  header: string[];
  rows: string[][];
  link?: ((href: string) => string) | undefined;
}) {
  // From 640px up, a table under hairlines that scrolls sideways on its own if it must (a tab
  // stop, so a keyboard can scroll it), with a soft shadow at an edge that has more (styles.css). On phones, one block per row between hairlines: the first
  // cell as its title, short cells as labeled lines, the last cell as a paragraph. Neither is boxed,
  // and the page never scrolls sideways.
  const last = header.length - 1;
  return (
    <>
    <dl aria-label={label} className="my-4 grid border-t border-border/70 sm:hidden">
      {rows.map((row, rowIndex) => (
        <div key={rowIndex} className="grid gap-1.5 border-b border-border/70 py-4">
          <dt className="text-sm font-medium text-foreground">{inline(row[0] ?? "", link)}</dt>
          {row.slice(1).map((cell, cellIndex) =>
            cell === "" ? null : cellIndex + 1 === last && last > 1 ? (
              <dd key={cellIndex} className="m-0 text-sm leading-6 text-muted-foreground">
                {inline(cell, link)}
              </dd>
            ) : (
              <dd key={cellIndex} className="m-0 text-sm leading-6 text-muted-foreground">
                <span className="text-foreground">{header[cellIndex + 1]}:</span> {inline(cell, link)}
              </dd>
            ),
          )}
        </div>
      ))}
    </dl>
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      data-test-harness="" className="docs-scroll-x my-4 hidden overflow-x-auto rounded-ouro-sm outline-ring focus-visible:outline-2 focus-visible:outline-offset-4 sm:block [&_code]:[overflow-wrap:normal]"
    >
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            {header.map((cell, index) => (
              <th key={index} scope="col" className="px-3 py-2.5 align-bottom font-medium text-foreground first:ps-0 last:pe-0">
                {inline(cell, link)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border/70 last:border-b-0">
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={
                    cellIndex === 0
                      ? "py-2.5 pe-3 ps-0 align-top whitespace-nowrap text-foreground"
                      : "px-3 py-2.5 align-top leading-6 text-muted-foreground last:pe-0"
                  }
                >
                  {inline(cell, link)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}
