// The usage pages an install brings: a short page beside each component's source
// (dialog/confirm-dialog.usage.md) and an index of them all (components/ouro/README.md), so an agent with
// only the installed files finds the part for a job, and its props, without opening the source (#6925).
//
// scripts/gen-docs.mts writes them from the JSDoc and types the site's pages come from, and scripts/registry.mts
// ships each page with its component. They are short on purpose: agent shells cut a long output to a preview, so
// the index stays under INDEX_LIMIT characters, and a page over PAGE_LIMIT keeps the start of each long description.
//
// A page is `<stem>.usage.md`, never `<stem>.md`: shadcn resolves an import by a file's base name (#2757).

export const INDEX_PATH = "registry/ouro/components/ouro/README.md";
/** The most characters the index may hold: agents' shells were seen cutting outputs of about 30,000 characters. */
export const INDEX_LIMIT = 28_000;
/** The characters a page may hold before its props' descriptions are cut to their first sentences. */
const PAGE_LIMIT = 8_000;
/** The most characters of a prop's description, longest first. Agents opened the source for what a tighter cut had dropped. */
const PROP_LIMITS = [900, 450, 230];
/** What an app installs a shared helper into, as a path from the index. */
const fromIndex = (page: string): string => page.replace(/^registry\/ouro\/components\/ouro\//, "").replace(/^registry\/ouro\//, "../../");

/** The usage page beside a registry source file. */
export const usagePath = (file: string): string => file.replace(/\.tsx?$/, ".usage.md");

export interface UsageProp {
  name: string;
  required: boolean;
  type: string;
  default?: string | undefined;
  description: string;
}

export interface UsageMode {
  label: string;
  description: string;
  props: UsageProp[];
}

export interface Usage {
  /** The export's name: `ConfirmDialog`, `toast`. */
  name: string;
  /** The registry file that exports it. */
  file: string;
  group: string;
  purpose: string;
  summary: string;
  usage: string[];
  instead: string[];
  example: string;
  /** The props every mode takes; for a function, its parameters. */
  props: UsageProp[];
  modes: UsageMode[];
  /** React's attribute interfaces the props pass through, such as `ButtonHTMLAttributes`. */
  native: string[];
  returns?: string | undefined;
  /** The definitions of the registry types the props name. */
  types: string[];
  /** The registry file with the component's building-block parts, when it has one. */
  parts?: string | undefined;
}

/** Text as an app reads it: the default alias in imports (the CLI rewrites none in Markdown), and no claim footnotes. */
const installed = (text: string): string => text.replace(/\[\^[\w.-]+\]/g, "").replaceAll("@/registry/ouro/", "@/");

const sentencesOf = (text: string): string[] => text.match(/(?:`[^`]*`|[^`])+?(?:[.!?](?=\s+[A-Z`<]|\s*$)|$)/g) ?? [text];

/** The leading sentences of `text` that fit in `limit` characters, and always the first. */
export function brief(text: string, limit: number): string {
  const [first = "", ...rest] = sentencesOf(text);
  let out = first;
  for (const sentence of rest) {
    if (out.length + sentence.length > limit) break;
    out += sentence;
  }
  return out.trim();
}

/** An index line's text: the summary up to its first aside, when what is left still says what the part is. */
export function indexLine(summary: string): string {
  const text = installed(summary).replace(/\.$/, "");
  const cuts = [...text.matchAll(/(?<=[\w`]): |; | \(|, such as |, for /g)].map((match) => match.index);
  return text.slice(0, cuts.find((at) => at >= 24 && (text.slice(0, at).split("`").length - 1) % 2 === 0) ?? text.length);
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A field's JSDoc on one line: its first sentences and its default, which say a number's unit and what 0 means. */
const fieldDoc = (comment: string): string => {
  const [prose = "", ...tags] = oneLine(comment.replace(/^\/\*\*|\*\/$/g, "").replace(/^\s*\* ?/gm, "")).split(/\s(?=@\w)|^(?=@\w)/);
  const byDefault = tags.find((tag) => tag.startsWith("@default"));
  return [brief(prose, 230), byDefault].filter(Boolean).join(" ");
};

/** A type as a reader needs it: each field's JSDoc in short, and no hint members, which only make the type checker name a fix (`title?: { 'The message…': never }`). */
export const plainType = (text: string): string =>
  text
    .replace(/\/\*\*[\s\S]*?\*\//g, (comment) => `/** ${fieldDoc(comment)} */`)
    .replace(/\s*\|\s*\((?:string|number|boolean) & \{ (?:'[^']*'|"(?:[^"\\]|\\.)*"): never;? \}\)/g, "")
    .replace(/^(?:\s*\/\*\*[^\n]*\*\/\n)?\s*\w+\?: \{ (?:'[^']*'|"(?:[^"\\]|\\.)*"): never;? \}(?: \| undefined)?;\n/gm, "")
    .replace(/^export\s+/, "")
    .replace(/\n\s*\n/g, "\n");

const propLine = (prop: UsageProp, limit: number): string => {
  const value = prop.default ? ` = ${oneLine(prop.default)}` : "";
  const description = prop.description ? `. ${brief(installed(oneLine(prop.description)), limit)}` : "";
  return `- ${oneLine(prop.name)}${prop.required ? "*" : ""}: ${installed(oneLine(plainType(prop.type)))}${value}${description}`;
};

/** "With columns and rows and sort" as a list, once it is long enough to need one. */
const shortLabel = (label: string): string => (label.split(" and ").length > 3 ? label.replaceAll(" and ", ", ") : label);

const isFunction = (usage: Usage): boolean => /^[a-z]/.test(usage.name);

/** One export's part of a usage page, with as much of each prop's description as keeps it short. */
export function usageSection(usage: Usage): string {
  const cuts = PROP_LIMITS.map((limit) => sectionWith(usage, limit));
  return cuts.find((text) => text.length <= PAGE_LIMIT) ?? cuts.at(-1)!;
}

function sectionWith(usage: Usage, limit: number): string {
  const from = installed(`@/${usage.file.replace(/\.tsx?$/, "")}`);
  // A paragraph that introduces a list says nothing without it, and a list item nothing without its paragraph.
  const advice = usage.usage.find((paragraph) => !/:$|^- /.test(paragraph));
  const values = usage.native.some((name) => /^(Input|Textarea|Select)/.test(name)) ? ", `value`, `defaultValue` and `onChange`" : " and `onClick`";
  const list = (each: UsageProp[]) => each.map((prop) => propLine(prop, limit)).join("\n");
  // Whether each mode has a prop that picks it: Text's `lines` and `truncate` can both be left out.
  const oneMode = usage.modes.every((mode) => mode.props.some((prop) => prop.required)) ? "exactly one" : "at most one";
  return [
    `# ${usage.name}`,
    brief(installed(usage.purpose), 600),
    `\`\`\`tsx\nimport { ${usage.name} } from "${from}";\n\n${installed(usage.example)}\n\`\`\``,
    usage.instead.map((sentence) => `- ${installed(sentence)}`).join("\n"),
    advice ? brief(installed(advice), 700) : "",
    usage.props.length > 0 ? `${isFunction(usage) ? "Parameters" : "Props"} (* is required):\n${list(usage.props)}` : "",
    usage.modes.length > 0
      ? `${usage.props.length > 0 ? "And the" : "The"} props of ${oneMode} of these; mixing them is a type error.\n\n${usage.modes
          .map((mode) => [`${shortLabel(mode.label)}${mode.description ? `. ${brief(installed(mode.description), 230)}` : ":"}`, list(mode.props)].filter(Boolean).join("\n"))
          .join("\n\n")}`
      : "",
    usage.returns ? `Returns \`${installed(oneLine(usage.returns))}\`.` : "",
    usage.native.length > 0 ? `It also takes the element's own attributes and handlers, such as \`id\`, \`aria-*\`${values}.` : "",
    usage.types.length > 0 ? `\`\`\`ts\n${installed(usage.types.map(plainType).join("\n"))}\n\`\`\`` : "",
    usage.parts ? `For a layout these props can't express, see the parts in \`${usage.parts.split("/").at(-1)}\`.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const MATCHES = "Generated from the source beside it and installed with it, so the two match.";

/** The exports each file has, which share its page: first the one the file is named after (`toast` in toast.ts), whose line stands for the page in the index. */
function byFile(usages: Usage[]): Map<string, Usage[]> {
  const stem = (file: string) => file.split("/").at(-1)!.replace(/\.tsx?$/, "").replaceAll("-", "").toLowerCase();
  const other = (usage: Usage) => Number(usage.name.toLowerCase() !== stem(usage.file));
  return new Map([...Map.groupBy(usages, (usage) => usage.file)].map(([file, each]) => [file, each.toSorted((a, b) => other(a) - other(b))]));
}

/** The index: how to use the pages, then one line per page, by group. */
export function indexPage(usages: Usage[], groups: string[], release: string): string {
  const lines = [...byFile(usages)].map(([file, [usage]]) => ({ page: fromIndex(usagePath(file)), usage: usage! }));
  const sections = groups.flatMap((group) => {
    const own = lines.filter(({ usage }) => usage.group === group);
    return own.length > 0 ? [`## ${group}\n\n${own.map(({ page, usage }) => `- ${page}: ${indexLine(usage.summary)}`).join("\n")}`] : [];
  });
  return `# Ouro UI: find the part for a job

Find the job below, then print the pages it names from this folder, three or four at a time so your shell doesn't cut the output:

    cat dialog/confirm-dialog.usage.md button/button.usage.md

Each page has the import, an example, every prop with its type, and when to use another part. It is generated from the source beside it and installed with it, so the two match and you don't need to read both. Only a copy this app has edited can differ.

A page that isn't here is a part this app hasn't added. Add it by its page's name: \`npx shadcn@latest add ourostack/ouro-ui/confirm-dialog#${release}\`, or for a page in lib/ouro with \`lib-\` before the name, \`ourostack/ouro-ui/lib-toast#${release}\`. Imports are written with the default alias, \`@/components\` and \`@/lib\`; use this app's own from components.json, which also say where the two folders are.

${sections.join("\n\n")}
`;
}

/** Every usage page and the index, by path. */
export function kitPages(usages: Usage[], groups: string[], release: string): Map<string, string> {
  const pages = new Map<string, string>();
  for (const [file, each] of byFile(usages)) {
    const [first, ...rest] = each.map(usageSection);
    // The note goes under the first heading, where a reader deciding whether to open the source as well sees it.
    pages.set(usagePath(file), `${[first!.replace("\n\n", `\n\n${MATCHES}\n\n`), ...rest].join("\n\n")}\n`);
  }
  const index = indexPage(usages, groups, release);
  if (index.length > INDEX_LIMIT) throw new Error(`${INDEX_PATH} is ${index.length} characters, over ${INDEX_LIMIT}, where agents' shells cut an output to a preview. Shorten the longest first sentences of the components' JSDoc.`);
  pages.set(INDEX_PATH, index);
  return pages;
}
