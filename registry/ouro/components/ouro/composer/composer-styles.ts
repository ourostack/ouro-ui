import type { ComposerFormat } from "@/registry/ouro/components/ouro/composer/composer";
import { lazyImport } from "@/registry/ouro/lib/ouro/lazy-import";

export { CARET, armedAfter, armedFormats, armedMarkdown, htmlRuns, inPlainWords, linkEdit, normalizeLineBreaks, pasteMarkdown, richFormatEdit, safeHref, separateBlocks, unescapeSafeMarkText, bindRichControl, clearComposerDrafts, drawPicture, forgetRichEditor, loadRich, pictureMarkdown, preloadRichEditor, readPictureSource, writePictureSource, richEditorModule, composerDrafts, composerShortcuts, formatEdit, isApple, markFormats, pressed, richShortcuts };
export type { ArmedFormats, HtmlRun, RichControl, ComposerEdit, PictureSize, RichModule };

// The text edits and keys Composer's formatting uses, apart from the component so its file
// exports only components and types (React Fast Refresh).

type RichModule = typeof import("@/registry/ouro/components/ouro/composer/composer-parts");

// The module itself, once the import has settled, so a later mount in the same page draws it straight away instead of a plain box that swaps a tick later.
let richModule: RichModule | undefined;

const richLoader = () => lazyImport(() => import("@/registry/ouro/components/ouro/composer/composer-parts"), (loaded) => (richModule = loaded));
/** Loads the rich editor once, by a dynamic import, so Lexical stays out of a plain page's build. */
let loadRich = richLoader();

/** The rich editor's module once it has loaded, or `undefined` until then. */
function richEditorModule(): RichModule | undefined {
  return richModule;
}

/**
 * Loads the rich editor ahead of time, so the first `<Composer format="rich">` has the editor bound to its box from its first render, drawing formatting rather than Markdown marks, and takes focus once.
 * Call it at launch in an app that will show a rich Composer. Calls share the load. If navigation interrupts the fetch, the next request tries again. The page's own import of `composer-parts` does not fill this cache.
 *
 * @example
 * ```ts
 * void preloadRichEditor();
 * ```
 * Use it instead of waiting for the first Composer to load the editor itself, which a box mounted at launch cannot.
 * @group Chat
 */
async function preloadRichEditor(): Promise<void> {
  await loadRich();
}

/**
 * Forgets the loaded editor, so a test can start cold.
 *
 * @internal
 */
function forgetRichEditor(): void {
  loadRich = richLoader();
  richModule = undefined;
}

/** The unsent drafts of uncontrolled composers, by conversation, oldest first; it outlives a composer that unmounts. */
const composerDrafts = new Map<string | undefined, string>();

/**
 * Clears the unsent drafts.
 *
 * @internal
 */
function clearComposerDrafts(): void {
  composerDrafts.clear();
}

/**
 * Teams' keys for Composer's formats and its expand button, as `Kbd` and Toolbar's `shortcut`
 * take them: `mod` is ⌘ on Apple platforms and Ctrl elsewhere. Give them to your toolbar's
 * entries so their tooltips show them: `shortcut: composerShortcuts.bold`.
 *
 * @example
 * { label: "Bold", icon: BoldIcon, hideLabel: true, shortcut: composerShortcuts.bold, onClick: () => editor.current?.format("bold") }
 */
const composerShortcuts = {
  bold: ["mod", "b"],
  italic: ["mod", "i"],
  underline: ["mod", "u"],
  strike: ["mod", "alt", "x"],
  code: ["mod", "shift", "c"],
  expand: ["mod", "shift", "x"],
} as const satisfies Record<string, readonly string[]>;

/**
 * The keys of a rich composer (`format="rich"`): Teams' bold, italic and underline, with
 * strikethrough on ⌘⇧X and code on ⌘⇧E. ⌘⇧X is strikethrough there, so it no longer expands the box.
 */
const richShortcuts = {
  ...composerShortcuts,
  strike: ["mod", "shift", "x"],
  code: ["mod", "shift", "e"],
} as const satisfies Record<string, readonly string[]>;

/** The formats that wrap the selection in a mark, which the keys apply. */
const markFormats = ["bold", "italic", "underline", "strike", "code"] as const;

/**
 * The marks Composer writes for each, light Markdown that the app renders.
 * @claim "The marks Composer writes for each" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > applies Teams' formatting keys, and takes each back with Undo and gives it again with Redo)
 */
const marks: Readonly<Record<(typeof markFormats)[number], string>> = { bold: "**", italic: "_", underline: "++", strike: "~~", code: "`" };

/**
 * One change to the text: `text` replaces the text from `from` to `to`, then `start` to `end`
 * (in the new text) is selected. A format is one change, so one Undo takes it back.
 *
 * @internal
 */
interface ComposerEdit {
  from: number;
  to: number;
  text: string;
  start: number;
  end: number;
}

/**
 * The change a format makes to `value` with `start` to `end` selected: a mark around the
 * selection, or taken away when it is there already; list or quote markers on the selected lines,
 * or taken away; or a code block around them.
 *
 * @internal
 */
function formatEdit(value: string, start: number, end: number, format: ComposerFormat): ComposerEdit {
  if (format === "codeBlock") return codeBlockEdit(value, start, end);
  if (format === "bullets" || format === "numbers" || format === "quote") return linesEdit(value, start, end, format);
  return markEdit(value, start, end, marks[format]);
}

/** Wraps the selection in `mark`, or unwraps it; spaces at its ends stay outside the marks, or they would not read as formatting. */
function markEdit(value: string, start: number, end: number, mark: string): ComposerEdit {
  const n = mark.length;
  const selected = value.slice(start, end);
  if (value.slice(Math.max(0, start - n), start) === mark && value.slice(end, end + n) === mark) {
    return { from: start - n, to: end + n, text: selected, start: start - n, end: end - n };
  }
  if (selected.length > 2 * n && selected.startsWith(mark) && selected.endsWith(mark)) {
    return { from: start, to: end, text: selected.slice(n, -n), start, end: end - 2 * n };
  }
  const core = selected.trim();
  if (core === "") return { from: end, to: end, text: mark + mark, start: end + n, end: end + n };
  const from = start + selected.indexOf(core);
  return { from, to: from + core.length, text: mark + core + mark, start: from + n, end: from + n + core.length };
}

const lineMarkers = { bullets: /^- /, numbers: /^\d+\. /, quote: /^> / } as const;

/**
 * Puts list or quote markers on the selected lines, numbering a numbered list, or takes them away when every line has one.
 * @claim "Puts list or quote markers on" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > marks the selected lines as a list or quote, numbering them, and takes the markers away when every line has one)
 */
function linesEdit(value: string, start: number, end: number, kind: keyof typeof lineMarkers): ComposerEdit {
  const from = value.slice(0, start).lastIndexOf("\n") + 1;
  // A selection that ends just after a line break ends on the line before it; one that ends inside a line finds the same break from a step back.
  const last = end > start ? end - 1 : end;
  const next = value.indexOf("\n", last);
  const to = next < 0 ? value.length : next;
  const lines = value.slice(from, to).split("\n");
  const written = lines.filter((line) => line.trim() !== "");
  const off = written.length > 0 && written.every((line) => lineMarkers[kind].test(line));
  let count = 0;
  const text = lines
    .map((line) => {
      if (off) return line.replace(lineMarkers[kind], "");
      if (line.trim() === "" && lines.length > 1) return line;
      count += 1;
      const marker = kind === "bullets" ? "- " : kind === "numbers" ? `${count}. ` : "> ";
      return marker + line.replace(/^(?:- |\d+\. |> )/, "");
    })
    .join("\n");
  return { from, to, text, start: from, end: from + text.length };
}

/** Fences the selection as a code block, on lines of its own. */
function codeBlockEdit(value: string, start: number, end: number): ComposerEdit {
  const open = `${start > 0 && value[start - 1] !== "\n" ? "\n" : ""}\`\`\`\n`;
  const close = `\n\`\`\`${end < value.length && value[end] !== "\n" ? "\n" : ""}`;
  const selected = value.slice(start, end);
  return { from: start, to: end, text: open + selected + close, start: start + open.length, end: start + open.length + selected.length };
}

/** Whether the platform's command key is ⌘ (macOS, iOS, iPadOS) rather than Ctrl. */
function isApple(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod|ios/i.test(nav.userAgentData?.platform ?? nav.platform);
}

/**
 * Whether a key press is exactly the shortcut: its modifiers and no others, and its letter by
 * the physical key, so Option on a Mac, which changes the character, still matches.
 * @claim "Whether a key press is exactly" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > lists the keys for a toolbar's tooltips, and reads a press only with exactly its modifiers)
 */
function pressed(event: Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">, keys: readonly string[], apple: boolean): boolean {
  const mod = keys.includes("mod");
  return (
    event.metaKey === (mod && apple) &&
    event.ctrlKey === (mod && !apple) &&
    event.altKey === keys.includes("alt") &&
    event.shiftKey === keys.includes("shift") &&
    event.code === `Key${keys.at(-1)!.toUpperCase()}`
  );
}

/**
 * `![alt](src)`: a picture of a `blob:` address, an image `data:` address or a web address, as the rich box reads one in.
 *
 * @internal
 */
const pictureMarkdown = /!\[([^\]\n]*)\]\(((?:blob:|data:image\/|https?:)[^()\s]*)\)/;

/**
 * A picture as the rich box draws it, before its editor has loaded and after: a labelled, undraggable frame around a
 * decorative image, in a slot of a fixed size reserved from the first frame, so its line is as tall before the picture
 * decodes as after. A picture whose size is known (`size`, from its Markdown's hint) gets a slot of its own shape,
 * uncropped; one of unknown size fills a slot twice as wide as it is tall and is cropped, as a thumbnail is.
 *
 * @internal
 */
function drawPicture(src: string, alt: string, size?: PictureSize): HTMLSpanElement {
  const frame = document.createElement("span");
  frame.dataset.ouroPicture = "";
  frame.contentEditable = "false";
  frame.setAttribute("role", "img");
  frame.setAttribute("aria-label", alt || "picture");
  frame.className = size ? pictureFrameClass : `${pictureFrameClass} w-40`;
  if (size) frame.style.aspectRatio = `${size.width} / ${size.height}`;
  const picture = document.createElement("img");
  picture.alt = "";
  picture.src = src;
  picture.draggable = false;
  picture.className = "block size-full rounded-ouro-lg object-cover";
  frame.append(picture);
  return frame;
}

// A picture's slot: its height fixed, its width its own shape's or, for an unknown size, `w-40`.
const pictureFrameClass = "inline-block h-20 max-w-full align-text-bottom rounded-ouro-lg outline-2 outline-offset-2 outline-transparent data-selected:outline-ring";

/**
 * A picture's width and height in pixels, as its Markdown's size hint gives them.
 *
 * @internal
 */
interface PictureSize {
  width: number;
  height: number;
}

// The size hint at the end of a picture's address in the Markdown: `#ouro=160x90`. A fetch leaves a fragment off.
const sizeHint = /#ouro=([1-9]\d*)x([1-9]\d*)$/;

/**
 * A picture's address as its Markdown writes it, read into the address apps see, without the size hint, and the size
 * the hint gives.
 *
 * @internal
 */
function readPictureSource(written: string): { src: string; size?: PictureSize } {
  const hint = sizeHint.exec(written);
  return hint ? { src: written.slice(0, hint.index), size: { width: Number(hint[1]), height: Number(hint[2]) } } : { src: written };
}

/**
 * A picture's address as its Markdown writes it: with its size as a hint at the end, `#ouro=160x90`, unless its size is
 * unknown or the address has a fragment of its own.
 *
 * @internal
 */
function writePictureSource(src: string, size: PictureSize | undefined): string {
  return size && !src.includes("#") ? `${src}#ouro=${size.width}x${size.height}` : src;
}

/**
 * What a rich box answers to its `value`, its selection and the calls that change them, as a textarea does.
 *
 * @internal
 */
interface RichControl {
  readValue: (root: HTMLElement) => string;
  readSelection: (root: HTMLElement) => { start: number; end: number };
  setSelectionRange: (root: HTMLElement, start: number, end: number) => void;
  setRangeText: (root: HTMLElement, text: string, start: number, end: number) => void;
}

// One set of accessors and methods serves every box, looking each one's answers up here. Closures made for each box and
// put on it would grow the engine's shared description of a div with each mount, and keep a box that has gone alive.
const richControls = new WeakMap<HTMLElement, RichControl[]>();
const activeControl = (root: HTMLElement) => richControls.get(root)?.at(-1);
const richControlNames = ["value", "selectionStart", "selectionEnd", "setSelectionRange", "setRangeText"] as const;
const richControlAccessors: PropertyDescriptorMap = {
  value: { configurable: true, get(this: HTMLElement) { return activeControl(this)?.readValue(this) ?? ""; } },
  selectionStart: { configurable: true, get(this: HTMLElement) { return activeControl(this)?.readSelection(this).start ?? 0; } },
  selectionEnd: { configurable: true, get(this: HTMLElement) { return activeControl(this)?.readSelection(this).end ?? 0; } },
};
const richControlMethods = {
  setSelectionRange(this: HTMLElement, start: number, end: number) {
    activeControl(this)?.setSelectionRange(this, start, end);
  },
  setRangeText(this: HTMLElement, text: string, start: number, end: number) {
    activeControl(this)?.setRangeText(this, text, start, end);
  },
};

/**
 * Gives a rich box its `value`, selection and the calls that change them, from `control`; the last one bound answers, as
 * the editor's does over the plain box it binds to. Returns what takes it off again, which leaves the box without them once
 * the last is gone.
 *
 * @internal
 */
function bindRichControl(root: HTMLElement, control: RichControl): () => void {
  const bound = richControls.get(root);
  if (bound) bound.push(control);
  else {
    richControls.set(root, [control]);
    Object.defineProperties(root, richControlAccessors);
    Object.assign(root, richControlMethods);
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const left = richControls.get(root)!;
    left.splice(left.lastIndexOf(control), 1);
    if (left.length > 0) return;
    richControls.delete(root);
    for (const name of richControlNames) Reflect.deleteProperty(root, name);
  };
}

type MarkFormat = (typeof markFormats)[number];
const isMark = (format: ComposerFormat): format is MarkFormat => (markFormats as readonly string[]).includes(format);

/**
 * A run of a line of text that shares its formats and its link; a line break is a run of its own, "\n".
 *
 * @internal
 */
interface HtmlRun {
  text: string;
  formats: readonly MarkFormat[];
  link?: { href: string } | undefined;
}

// Finds a backslash this library put in front of a `* _ ~` that could not have meant a mark, and takes it back off, so a URL, a handle or a product name comes back the way it was typed.
function unescapeSafeMarkText(markdown: string): string {
  return markdown.replaceAll(/\\([*_~])/g, (whole, char: string, index: number) => {
    if (char === "_") {
      const before = markdown[index - 1];
      const after = markdown[index + 2];
      return before !== undefined && after !== undefined && /\w/.test(before) && /\w/.test(after) ? char : whole;
    }
    const escapedBefore = markdown.slice(0, index).endsWith(`\\${char}`);
    const escapedAfter = markdown.slice(index + 2).startsWith(`\\${char}`);
    return escapedBefore || escapedAfter ? whole : char;
  });
}

// A private-use character that stands for a caret while the Markdown is written, so its place in it can be read.
const CARET = "\uE000";

// Stryker disable next-line StringLiteral: Lexical already writes a blank line where a text line meets a block, so naming a text line "" leaves the output as it was.
const textKind = "text";
const lineKind = (line: string) => (/^\s*(?:[-*+]|\d+\.) /.test(line) ? "list" : line.startsWith(">") ? "quote" : textKind);

// Lexical writes the line after a block with no blank line between, which a reader of Markdown takes to be part of the block: a line after a list item belongs to the item. A blank line keeps each block its own.
function separateBlocks(markdown: string): string {
  const out: string[] = [];
  let fenced = false;
  let before = "";
  for (const marked of markdown.split("\n")) {
    // A caret mark on a line is no text of it, so it takes the place of nothing in what kind the line is.
    const line = marked.replaceAll(CARET, "");
    const fence = line.startsWith("```");
    // Stryker disable next-line StringLiteral: a fence line is told apart by `fence`, not by its kind, so the kind's name is never compared.
    // A line indented under a list item is the item's own next line.
    const kind = fence ? "fence" : before === "list" && /^\s/.test(line) ? "list" : lineKind(line);
    // The line that closes a fence is a fence too; one inside it is the code's.
    if (!fenced && line !== "" && before !== "" && (kind !== before || fence)) out.push("");
    if (fence) fenced = !fenced;
    out.push(marked);
    // Stryker disable next-line StringLiteral: only that it is not empty matters, since a fence line is separated by `fence` whatever it follows.
    before = fenced ? "" : fence ? "fence" : line === "" ? "" : kind;
  }
  return out.join("\n");
}

// Only these addresses become links: a pasted `javascript:` address never does.
const safeHref = (text: string): string | undefined => {
  try {
    const url = new URL(text);
    if (["http:", "https:", "mailto:"].includes(url.protocol)) return url.href;
  } catch {
    /* not an address */
  }
  return undefined;
};

const htmlFormats: Record<string, MarkFormat> = { B: "bold", STRONG: "bold", I: "italic", EM: "italic", U: "underline", S: "strike", DEL: "strike", STRIKE: "strike", CODE: "code" };
const htmlBlocks = new Set(["P", "DIV", "LI", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "TR"]);
const htmlRichBlocks = new Set(["LI", "UL", "OL", "BLOCKQUOTE", "PRE"]);
const htmlSkipped = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "IFRAME", "OBJECT", "NOEMBED", "NOFRAMES", "TITLE", "SVG"]);
const normalizeLineBreaks = (text: string) => text.replace(/\r\n?|\u2028|\u2029/g, "\n");

type HtmlWhiteSpace = "normal" | "pre" | "pre-line";

const whiteSpaceText: Record<HtmlWhiteSpace, (raw: string) => string> = {
  normal: (raw) => raw.replace(/\s+/g, " "),
  "pre-line": (raw) => normalizeLineBreaks(raw).replace(/[ \t\f]+/g, " "),
  pre: normalizeLineBreaks,
};

function htmlWhiteSpace(element: Element, inherited: HtmlWhiteSpace): HtmlWhiteSpace {
  const style = element.getAttribute("style");
  if (!style) return inherited;
  let mode = inherited;
  for (const m of style.matchAll(/(?:^|;)\s*white-space\s*:\s*([a-z-]+)/gi)) {
    const v = m[1]!.toLowerCase();
    if (v === "pre" || v === "pre-wrap" || v === "break-spaces") mode = "pre";
    else if (v === "pre-line") mode = "pre-line";
    else if (v === "normal" || v === "nowrap" || v === "collapse") mode = "normal";
  }
  return mode;
}

function hasRichHtml(root: Element): boolean {
  for (const child of root.children) {
    const tag = child.tagName.toUpperCase();
    if (htmlSkipped.has(tag)) continue;
    if (tag in htmlFormats || htmlRichBlocks.has(tag)) return true;
    if (child.matches("a[href]") && safeHref(child.getAttribute("href")!)) return true;
    if (hasRichHtml(child)) return true;
  }
  return false;
}

// The allowlist for a formatted paste: bold, italic, underline, strikethrough, code, links to http, https and mailto addresses, line breaks and paragraphs. A list item, quote or heading comes in as a line, a list item and a quote with the Markdown that starts them; every other tag, style and attribute is dropped, keeping its text.
// Returns `undefined` when the paste's plain text goes in instead.
function htmlRuns(html: string, fallbackPlain: string): HtmlRun[][] | undefined {
  const lines: HtmlRun[][] = [];
  let line: HtmlRun[] = [];
  let pending = "";
  const words = (run: HtmlRun | undefined) => run !== undefined && !run.link && run.text !== "\n";
  const endLine = () => {
    const first = line[0];
    if (words(first)) first!.text = first!.text.trimStart();
    const last = line.at(-1);
    if (words(last)) last!.text = last!.text.trimEnd();
    line = line.filter((run) => run.text !== "");
    if (line.length > 0) {
      if (pending) line.unshift({ text: pending, formats: [] });
      pending = "";
      lines.push(line);
    }
    line = [];
  };
  const walk = (node: Node, formats: readonly MarkFormat[], ws: HtmlWhiteSpace, link: HtmlRun["link"]): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      whiteSpaceText[ws](node.textContent!)
        .split("\n")
        .forEach((text, index) => {
          if (index > 0) line.push({ text: "\n", formats: [], link });
          line.push({ text, formats, link });
        });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    const tag = element.tagName.toUpperCase();
    if (htmlSkipped.has(tag)) return;
    if (tag === "BR") {
      line.push({ text: "\n", formats: [], link });
      return;
    }
    const format = htmlFormats[tag];
    const next = format && !formats.includes(format) ? [...formats, format] : formats;
    const nextWs: HtmlWhiteSpace = tag === "PRE" ? "pre" : htmlWhiteSpace(element, ws);
    const block = htmlBlocks.has(tag);
    if (block) endLine();
    if (tag === "LI") {
      const parent = element.parentElement;
      // Stryker disable next-line OptionalChaining: a list item parsed from a body has a parent element, so the access never meets null.
      pending = parent?.tagName === "OL" ? `${[...parent.children].indexOf(element) + 1}. ` : "- ";
    }
    if (tag === "BLOCKQUOTE") pending = "> ";
    // Stryker disable next-line StringLiteral: a missing href read as any other text is no address, so safeHref rejects both alike.
    const href = tag === "A" ? safeHref(element.getAttribute("href") ?? "") : undefined;
    // One object a link, so its runs stay one link and two links side by side stay two.
    const own = href ? { href } : link;
    element.childNodes.forEach((child) => walk(child, next, nextWs, own));
    if (block) endLine();
  };
  const body = new DOMParser().parseFromString(html, "text/html").body;
  // Unformatted HTML (spans/divs/paragraphs with no allowlisted marks or links) yields to text/plain so exact line breaks and blank lines survive.
  if (fallbackPlain && !hasRichHtml(body)) return undefined;
  body.childNodes.forEach((child) => walk(child, [], "normal", undefined));
  endLine();
  return lines.length > 0 ? lines : undefined;
}

// Backslash-escapes the characters Markdown would read as marks, so pasted words stay the words they were.
const escapeMarks = (text: string) => (/[*_~`]/.test(text) ? text.replace(/[*_~`\\]/g, "\\$&") : text);

/**
 * Writes runs as Markdown. A mark opens and closes against a word, never a space or a line break, which would leave it
 * unread; `before` and `after` are the characters around the runs, since `_` inside a word is no mark there and `*` is.
 */
function runsMarkdown(runs: readonly HtmlRun[], before: string, after: string, write: (text: string) => string): string {
  const pieces = runs.flatMap(({ text, formats }) => (text.match(/\n|[^\S\n]+|\S+(?:[^\S\n]+\S+)*/g) ?? []).map((part) => ({ text: part, formats })));
  let out = "";
  const open: { format: MarkFormat; mark: string }[] = [];
  const closeTo = (length: number) => {
    while (open.length > length) out += open.pop()!.mark;
  };
  pieces.forEach(({ text, formats }, index) => {
    const next = pieces[index + 1];
    const blank = text.trim() === "";
    // A space keeps only the marks that go on past it.
    const wanted = blank ? formats.filter((format) => text !== "\n" && next?.formats.includes(format)) : formats;
    // Code takes no other mark inside it.
    const kept = open.findIndex(({ format }) => !wanted.includes(format) || (format === "code" && wanted.length !== open.length));
    closeTo(kept < 0 ? open.length : kept);
    if (!blank) {
      const opening = wanted.filter((format) => !open.some((one) => one.format === format));
      for (const format of [...opening.filter((one) => one !== "code"), ...opening.filter((one) => one === "code")]) {
        const inWord = format === "italic" && formats.length === 1 && (/\w/.test(out.at(-1) ?? before) || /\w/.test(next?.text[0] ?? after));
        const mark = inWord ? "*" : marks[format];
        out += mark;
        open.push({ format, mark });
      }
    }
    out += formats.includes("code") ? text : write(text);
  });
  closeTo(0);
  return out;
}

const linkMarkdown = (label: string, href: string): string | undefined => (/[[\]\n]/.test(label) || /[()\s]/.test(href) ? undefined : `[${label}](${href})`);

/**
 * A formatted paste as the Markdown the rich editor would make of it, for a paste that lands before the editor binds.
 *
 * @internal
 */
function pasteMarkdown(html: string, plain: string, before: string, after: string): string | undefined {
  const lines = htmlRuns(html, plain);
  if (!lines) return unescapeSafeMarkText(escapeMarks(normalizeLineBreaks(plain)));
  // Only the editor can write a backtick inside code.
  if (lines.some((line) => line.some((run) => run.formats.includes("code") && run.text.includes("`")))) return undefined;
  const text = lines.map((line) => {
    let out = "";
    for (let i = 0; i < line.length; ) {
      const { link } = line[i]!;
      let end = i + 1;
      while (end < line.length && line[end]!.link === link) end++;
      const runs = line.slice(i, end);
      const label = runsMarkdown(runs, link ? "" : (out.at(-1) ?? before), link || end < line.length ? "" : after, escapeMarks);
      out += (link && linkMarkdown(label, link.href)) ?? label;
      i = end;
    }
    return out;
  });
  return unescapeSafeMarkText(text.join("\n"));
}

const spans = /(\*\*|__|\+\+|~~|`|\*|_)(?=\S)(.+?)\1|!?\[[^\]]*\]\([^)]*\)/g;
const hasMarks = (text: string) => /[*`[\\]|~~|\+\+|(?<!\w)_|_(?!\w)/.test(text);

/**
 * Whether an offset is in the Markdown's plain words, where an edit up to `to` can go in as Markdown of its own; inside a
 * mark, a link or a code block, or against another mark, it would not read as one, so it waits for the editor.
 *
 * @internal
 */
function inPlainWords(value: string, at: number, to = at): boolean {
  const before = value.slice(0, at);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  if (/[*_~+`]$/.test(line) || /^[*_~+`]/.test(value.slice(to))) return false;
  return (before.match(/^```/gm)?.length ?? 0) % 2 === 0 && !hasMarks(line.replace(/^\s*\* /, "").replace(spans, ""));
}

const markTokens: Readonly<Record<string, MarkFormat>> = { "**": "bold", __: "bold", _: "italic", "*": "italic", "++": "underline", "~~": "strike", "`": "code" };
const markToken = /\*\*|__|\+\+|~~|`|\*|_/g;

/**
 * A mark put on the selection of a rich composer's Markdown, or taken off a selection it is around, line by line and past a
 * list's or quote's marker; `undefined` where only the editor can tell what the selection holds.
 *
 * @internal
 */
function richFormatEdit(value: string, start: number, end: number, format: ComposerFormat): ComposerEdit | undefined {
  const selected = value.slice(start, end);
  if (!isMark(format)) {
    const edit = formatEdit(value, start, end, format);
    if (selected.trim() === "" || hasMarks(selected) || !inPlainWords(value, edit.from, edit.to)) return undefined;
    return edit;
  }
  const around = value.slice(0, start).match(/(?:\*\*|\+\+|~~|`|\*|_)*$/)![0].match(markToken) ?? [];
  const closing = [...around].reverse().join("");
  const held = value.startsWith(closing, end) ? around : [];
  const width = held.join("").length;
  const [from, to] = [start - width, end + width];
  if (!inPlainWords(value, from, to) || hasMarks(selected) || selected.trim() === "" || (width > 0 && selected.includes("\n"))) return undefined;
  const now = held.map((token) => markTokens[token]!);
  const formats = now.includes(format) ? now.filter((one) => one !== format) : [...now, format];
  const text = selected
    .split("\n")
    .map((line, index, lines) => {
      const lead = index > 0 || from === 0 || value[from - 1] === "\n" ? /^\s*(?:(?:[-+]|\d+\.) |> ?)?/.exec(line)![0] : "";
      return lead + runsMarkdown([{ text: line.slice(lead.length), formats }], lead || (index > 0 ? "" : value.slice(0, from)).slice(-1), index < lines.length - 1 ? "" : value.slice(to, to + 1), (words) => words);
    })
    .join("\n");
  const core = selected.trim();
  const at = text.indexOf(core);
  return at < 0 ? { from, to, text, start: from, end: from + text.length } : { from, to, text, start: from + at, end: from + at + core.length };
}

/**
 * The selection made a link to `address`, or to itself; `undefined` where it is no address or only the editor can tell.
 *
 * @internal
 */
function linkEdit(value: string, start: number, end: number, address = value.slice(start, end)): ComposerEdit | undefined {
  const selected = value.slice(start, end);
  const core = selected.trim();
  const href = safeHref(address);
  if (!href || core === "" || !inPlainWords(value, start, end) || hasMarks(selected)) return undefined;
  const text = linkMarkdown(core, href);
  if (!text) return undefined;
  const from = start + selected.indexOf(core);
  return { from, to: from + core.length, text, start: from + 1, end: from + 1 + core.length };
}

/**
 * Formats turned on or off at a caret before the editor binds, and the `words` typed there since, between `before` and
 * `after`; `marks` says at which of those words' offsets each was pressed.
 *
 * @internal
 */
interface ArmedFormats {
  before: string;
  words: string;
  after: string;
  marks: { at: number; format: MarkFormat }[];
}

/**
 * The armed formats once the box's text has changed: words typed at them join them, a change elsewhere moves them, and a
 * change over them ends them.
 *
 * @internal
 */
function armedAfter(armed: ArmedFormats, text: string): ArmedFormats | null {
  const { before, words, after } = armed;
  if (text.length >= before.length + after.length && text.startsWith(before) && text.endsWith(after)) {
    const now = text.slice(before.length, text.length - after.length);
    return { ...armed, words: now, marks: armed.marks.map(({ at, format }) => ({ at: Math.min(at, now.length), format })) };
  }
  if (words === "") return null;
  if (text.endsWith(words + after)) return { ...armed, before: text.slice(0, text.length - words.length - after.length) };
  if (text.startsWith(before + words)) return { ...armed, after: text.slice(before.length + words.length) };
  return null;
}

/**
 * The formats on at the end of the armed words up to an offset: a press turns its format on, and the next one off again.
 *
 * @internal
 */
function armedFormats({ words, marks: pressed }: ArmedFormats, offset = words.length): MarkFormat[] {
  return markFormats.filter((format) => pressed.filter((one) => one.format === format && one.at <= offset).length % 2 === 1);
}

/**
 * The box's Markdown with the armed words marked, and where an offset in its text without those marks falls in it.
 *
 * @internal
 */
function armedMarkdown(armed: ArmedFormats): { text: string; at: (offset: number) => number } {
  const { before, words, after } = armed;
  const cuts = [...new Set([0, ...armed.marks.map((one) => one.at)])].filter((at) => at < words.length);
  const runs = cuts.map((at, index) => ({ text: words.slice(at, cuts[index + 1]), formats: armedFormats(armed, at) }));
  const marked = runsMarkdown(runs, before.slice(-1), after.slice(0, 1), (part) => part);
  const at = (offset: number) => {
    const into = offset - before.length;
    if (into <= 0) return offset;
    if (into > words.length) return offset + marked.length - words.length;
    let place = 0;
    for (const char of words.slice(0, into)) place = marked.indexOf(char, place) + char.length;
    return before.length + place;
  };
  return { text: before + marked + after, at };
}
