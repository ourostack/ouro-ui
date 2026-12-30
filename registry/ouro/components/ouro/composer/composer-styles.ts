import type { ComposerFormat } from "@/registry/ouro/components/ouro/composer/composer";
import { lazyImport } from "@/registry/ouro/lib/ouro/lazy-import";

export { CARET, armedAfter, armedFormats, armedMarkdown, endsInLetter, formatsAt, htmlRuns, isMark, linkEdit, movedRange, normalizeLineBreaks, pasteEdit, richFormatEdit, safeHref, separateBlocks, separatedOffset, startsWithLetter, unescapeSafeMarkText, bindRichControl, clearComposerDrafts, drawBox, drawPicture, forgetRichEditor, loadRich, pictureMarkdown, preloadRichEditor, readPictureSource, writePictureSource, richEditorModule, composerDrafts, composerShortcuts, formatEdit, isApple, markFormats, pressed, richShortcuts };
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
 * Draws text in the box as the editor draws plain lines: a paragraph to a line, with a line break in an empty one. A
 * picture's Markdown draws as the editor draws the picture, in its slot, and reads back as that Markdown, so a line with a
 * picture is as tall before the editor binds as after.
 *
 * @internal
 */
function drawBox(root: HTMLElement, text: string): void {
  root.replaceChildren(
    ...text.split("\n").map((line) => {
      const paragraph = document.createElement("p");
      if (!line) paragraph.append(document.createElement("br"));
      const run = (words: string) => {
        if (!words) return;
        const span = document.createElement("span");
        span.setAttribute("data-lexical-text", "true");
        span.textContent = words;
        paragraph.append(span);
      };
      let at = 0;
      for (const match of line.matchAll(new RegExp(pictureMarkdown, "g"))) {
        run(line.slice(at, match.index));
        const { src, size } = readPictureSource(match[2]!);
        const picture = drawPicture(src, match[1]!, size);
        picture.dataset.ouroMarkdown = match[0];
        paragraph.append(picture);
        at = match.index + match[0].length;
      }
      run(line.slice(at));
      return paragraph;
    }),
  );
}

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
  /** Its text is Markdown already, so it is written as it is. */
  raw?: boolean;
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

// Where an offset of `text` falls once its blocks are separated, which only ever puts blank lines in.
function separatedOffset(text: string, separated: string, offset: number): number {
  for (let from = 0, to = 0; ; from++, to++) {
    while (separated[to] !== text[from]) to++;
    if (from === offset) return to;
  }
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

// Backslash-escapes the characters Markdown would read as marks, so pasted words stay the words they were; an underscore inside a word, a star among spaces and a lone tilde are no marks.
const escapeMarks = (text: string) =>
  /[*_~`]/.test(text)
    ? text.replace(/(?<!\w)_|_(?!\w)|(?<!\s)\*|\*(?!\s)|~(?=~)|(?<=~)~|[`\\]/g, "\\$&")
    : text;

// Whether text starts or ends in what Markdown takes for part of a word, an accented letter too: neither a space nor punctuation.
const startsWithLetter = (text: string) => /^[^\s!-/:-@[-`{-~]/.test(text);
const endsInLetter = (text: string) => /[^\s!-/:-@[-`{-~]$/.test(text);

/**
 * Writes runs as Markdown. A mark opens and closes against a word, never a space or a line break, which would leave it
 * unread. `places` takes where the runs' words start and end in what is written.
 * @claim "A mark opens and closes against a word" registry/ouro/components/ouro/composer/composer.rich-prebind.test.tsx verify:fileLine(registry/ouro/components/ouro/composer/composer.rich-prebind.test.tsx, /name: "spaces round a selection".* expected: "a \*\*b\*\* c"/)
 */
// Stryker disable next-line ArrayDeclaration: only a caller that passes `places` reads it.
function runsMarkdown(runs: readonly HtmlRun[], places: [start: number, end: number][] = []): string {
  const pieces = runs.flatMap(({ text, formats, raw }, run) => (text.match(/\n|[^\S\n]+|\S+(?:[^\S\n]+\S+)*/g) ?? []).map((part) => ({ text: part, formats, raw, run })));
  let out = "";
  const open: { format: MarkFormat; mark: string }[] = [];
  const closeTo = (length: number) => {
    while (open.length > length) out += open.pop()!.mark;
  };
  pieces.forEach(({ text, formats, raw, run }, index) => {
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
        // `_` inside a word is no mark, and `*` is; a next word with a mark of its own is not against this one.
        const inWord = format === "italic" && formats.length === 1 && (endsInLetter(out) || (next?.formats.length === 0 && startsWithLetter(next.text)));
        const mark = inWord ? "*" : marks[format];
        out += mark;
        open.push({ format, mark });
      }
    }
    const start = places[run]?.[0] ?? out.length;
    out += raw || formats.includes("code") ? text : escapeMarks(text);
    places[run] = [start, out.length];
  });
  closeTo(0);
  return out;
}

const linkMarkdown = (label: string, href: string): string | undefined => (/[[\]\n]/.test(label) || /[()\s]/.test(href) ? undefined : `[${label}](${href})`);

/** A stretch of a line's Markdown between its marks, and where in the line it starts; a `whole` one is a link or a picture, which only the editor changes inside. */
interface LineRun extends HtmlRun {
  from: number;
  whole?: boolean;
}

const lineLead = /\s*(?:(?:[-+*]|\d+\.) |> ?)?/;

/**
 * A line's Markdown as its runs, or `undefined` for one these edits would not write back just as it is, such as a mark
 * left open, which is the editor's to change.
 */
function lineRuns(line: string): LineRun[] | undefined {
  const runs: LineRun[] = [];
  const open: string[] = [];
  let from = 0;
  const end = (to: number, next: number, whole = false) => {
    runs.push({ text: line.slice(from, to), formats: open.map((mark) => markTokens[mark]!), raw: true, from, whole });
    from = next;
  };
  // Stryker disable next-line EqualityOperator: a turn past the line's end finds no mark and moves on.
  for (let i = lineLead.exec(line)![0].length; i < line.length; ) {
    const rest = line.slice(i);
    const code = open.at(-1) === "`";
    const link = code ? undefined : /^!?\[[^\]]*\]\([^)]*\)/.exec(rest)?.[0];
    if (link) {
      end(i, i);
      i += link.length;
      end(i, i, true);
      continue;
    }
    const mark = code ? /^`/.exec(rest)?.[0] : /^(?:\\[^\w\s]|\*\*|__|\+\+|~~|[*_`])/.exec(rest)?.[0];
    const [before, after] = [line[i - 1] ?? "", rest[mark?.length ?? 1] ?? " "];
    const closes = open.at(-1) === mark && /\S/.test(before);
    if (!mark || mark.startsWith("\\") || (mark === "_" && /\w/.test(before) && /\w/.test(after)) || (!closes && /\s/.test(after))) {
      i += mark?.length ?? 1;
      continue;
    }
    end(i, i + mark.length);
    if (closes) open.pop();
    else open.push(mark);
    i += mark.length;
  }
  end(line.length, line.length);
  return runsMarkdown(runs) === line ? runs : undefined;
}

const markTokens: Readonly<Record<string, MarkFormat>> = {
  "**": "bold",
  // Stryker disable next-line StringLiteral: bold is written back as `**`, so a line with `__` is the editor's whatever this says.
  __: "bold",
  _: "italic",
  "*": "italic",
  "++": "underline",
  "~~": "strike",
  "`": "code",
};

/** The part of a run from `start` to `end` in its line; `null` where that would split a link or an escaped character. */
function runPart(run: LineRun, start: number, end: number): LineRun | null | undefined {
  const [from, to] = [Math.max(start, run.from), Math.min(end, run.from + run.text.length)];
  if (from > to) return undefined;
  const text = run.text.slice(from - run.from, to - run.from);
  const escaped = (at: number) => !run.formats.includes("code") && /(?<!\\)(?:\\\\)*\\$/.test(run.text.slice(0, at - run.from));
  if (text !== "" && text !== run.text && (run.whole || escaped(from) || escaped(to))) return null;
  return { ...run, text, from };
}

/** Where the line an offset is in starts and ends, with its runs, unless it is code or one only the editor can change. */
function lineAt(value: string, at: number): { from: number; to: number; runs: LineRun[] } | undefined {
  const from = value.slice(0, at).lastIndexOf("\n") + 1;
  const next = value.indexOf("\n", at);
  const to = next < 0 ? value.length : next;
  const runs = (value.slice(0, from).match(/^```/gm)?.length ?? 0) % 2 === 0 ? lineRuns(value.slice(from, to)) : undefined;
  return runs && { from, to, runs };
}

/** A line's runs before and after an offset in the text, and the formats on there. */
function splitLine(value: string, at: number): { from: number; to: number; before: LineRun[]; after: LineRun[]; formats: readonly MarkFormat[] } | undefined {
  const line = lineAt(value, at);
  if (!line) return undefined;
  const here = at - line.from;
  // The last run ends where the line does, so there is always one.
  const index = line.runs.findIndex((run) => here <= run.from + run.text.length);
  const run = line.runs[index]!;
  // Inside a mark's own characters, a link or an escape is no place for words.
  const [left, right] = [runPart(run, 0, here), runPart(run, here, Infinity)];
  if (!left || !right) return undefined;
  return { from: line.from, to: line.to, before: [...line.runs.slice(0, index), left], after: [right, ...line.runs.slice(index + 1)], formats: run.formats };
}

/**
 * The formats on at an offset of a rich composer's Markdown, or `undefined` where only the editor can tell.
 *
 * @internal
 */
function formatsAt(value: string, at: number): readonly MarkFormat[] | undefined {
  const formats = splitLine(value, at)?.formats;
  // Code takes no other mark inside it.
  return formats?.includes("code") ? undefined : formats;
}

// Stryker disable next-line ArrayDeclaration: a line break takes no format, whatever it says.
const lineBreak: HtmlRun & { selected?: boolean } = { text: "\n", formats: [] };

/** A link's runs written as one, its label's marks inside it; `undefined` where Markdown cannot hold the link. */
function writeLinks(runs: readonly HtmlRun[]): HtmlRun[] | undefined {
  const out: HtmlRun[] = [];
  for (let i = 0; i < runs.length; ) {
    const { link } = runs[i]!;
    let end = i + 1;
    if (!link) out.push(runs[i]!);
    else {
      while (runs[end]?.link === link) end++;
      const text = linkMarkdown(runsMarkdown(runs.slice(i, end)), link.href);
      if (!text) return undefined;
      out.push({ text, formats: [], raw: true });
    }
    i = end;
  }
  return out;
}

/**
 * A formatted paste over `start` to `end` as the Markdown the rich editor would make of it, for a paste that lands before
 * the editor binds; `undefined` where only the editor can write it.
 *
 * @internal
 */
function pasteEdit(value: string, start: number, end: number, html: string, plain: string): ComposerEdit | undefined {
  const [first, last] = [splitLine(value, start), splitLine(value, end)];
  if (!first || !last) return undefined;
  const lines = htmlRuns(html, plain) ?? [[{ text: normalizeLineBreaks(plain), formats: first.formats }]];
  const words = lines.flat().filter((run) => !run.link);
  // Markdown has no way to write a backtick inside code, and would read a link, a picture or an underline in words that spell one.
  if (lines.flat().some((run) => run.formats.includes("code") && run.text.includes("`")) || /\]\(|\+\+/.test(words.map((run) => run.text).join(""))) return undefined;
  const pasted = writeLinks(lines.flatMap((line, index) => (index > 0 ? [lineBreak, ...line] : line)));
  if (!pasted) return undefined;
  // Stryker disable next-line ArrayDeclaration: the caret is looked for past the runs before it, and there is always one.
  const places: [number, number][] = [];
  const written = [...first.before, ...pasted];
  const text = runsMarkdown([...written, ...last.after], places);
  // The caret goes where the paste ends, before a mark that opens the words after it, or a space typed there would break
  // that mark. Where the paste and those words share a mark or change each other's, it goes where those words start.
  const alone = runsMarkdown(written);
  const caret = first.from + (text.startsWith(alone) ? alone.length : places.find((place, run) => place !== undefined && run >= written.length)![0]);
  return { from: first.from, to: last.to, text, start: caret, end: caret };
}

/** The runs of the lines `start` to `end` touches, those between them marked; `undefined` where only the editor can tell. */
function selectedRuns(value: string, start: number, end: number): { from: number; to: number; lines: (LineRun & { selected: boolean })[][] } | undefined {
  const lines: (LineRun & { selected: boolean })[][] = [];
  const first = value.slice(0, start).lastIndexOf("\n") + 1;
  let from = first;
  let to: number;
  do {
    const line = lineAt(value, from);
    if (!line) return undefined;
    to = line.to;
    const lead = lineLead.exec(value.slice(from, to))![0].length;
    const [left, right] = [Math.max(start - from, lead), Math.max(end - from, lead)];
    const parts = line.runs.flatMap((run) =>
      ([[0, left, false], [left, right, true], [right, Infinity, false]] as const).map(([a, b, selected]) => {
        const part = runPart(run, a, b);
        return part && { ...part, selected };
      }),
    );
    if (parts.includes(null)) return undefined;
    lines.push(parts.filter((part) => part != null && part.text !== "") as (LineRun & { selected: boolean })[]);
    from = to + 1;
  } while (from < end);
  return { from: first, to, lines };
}

/**
 * A mark put on the selection of a rich composer's Markdown, or taken off one that has it throughout, line by line and past
 * a list's or quote's marker; `undefined` where only the editor can tell what the selection holds.
 *
 * @internal
 */
function richFormatEdit(value: string, start: number, end: number, format: MarkFormat): ComposerEdit | undefined {
  const picked = selectedRuns(value, start, end);
  if (!picked) return undefined;
  const selected = picked.lines.flat().filter((run) => run.selected && run.text.trim() !== "");
  // What is an escape or a mark outside code is plain characters inside it, and the other way round.
  if (selected.length === 0 || (format === "code" && selected.some((run) => /[\\*_~`+[]/.test(run.text)))) return undefined;
  const off = selected.every((run) => run.formats.includes(format));
  const runs = picked.lines.flatMap((line, index) => [
    ...(index > 0 ? [lineBreak] : []),
    ...line.map((run) => (run.selected ? { ...run, formats: off ? run.formats.filter((one) => one !== format) : [...run.formats.filter((one) => one !== format), format] } : run)),
  ]);
  const places: [number, number][] = [];
  const text = runsMarkdown(runs, places);
  const now = places.filter((_place, run) => runs[run]!.selected && runs[run]!.text.trim() !== "");
  // An underscore against a letter is no mark, so italic inside a bold word would be read back as plain.
  if (now.some(([from, to]) => /\w_$/.test(text.slice(0, from)) || /^_\w/.test(text.slice(to)))) return undefined;
  return { from: picked.from, to: picked.to, text, start: picked.from + now[0]![0], end: picked.from + now.at(-1)![1] };
}

/**
 * The selection made a link to `address`, or to itself; `undefined` where that is not an address or only the editor can tell.
 *
 * @internal
 */
function linkEdit(value: string, start: number, end: number, address = value.slice(start, end)): ComposerEdit | undefined {
  const words = value.slice(start, end);
  const href = safeHref(address);
  if (!href || words.trim() === "" || words.includes("\n")) return undefined;
  const picked = selectedRuns(value, start + words.search(/\S/), start + words.trimEnd().length);
  if (!picked) return undefined;
  const link = { href };
  const runs = picked.lines[0]!.map((run) => (run.selected ? { ...run, link } : run));
  const at = runs.findIndex((run) => run.link);
  const written = at < 0 ? undefined : writeLinks(runs);
  if (!written) return undefined;
  const places: [number, number][] = [];
  const text = runsMarkdown(written, places);
  const [from, to] = places[at]!;
  return { from: picked.from, to: picked.to, text, start: picked.from + from + 1, end: picked.from + to - `](${href})`.length };
}

/**
 * Where a range of `before` is in `now`, after one change that did not touch it; `undefined` after one that did. Words
 * typed at a caret become its range, and one that `grows` takes in a change among its words. `at` is the caret the change
 * left, which tells it from the same words beside it.
 *
 * @internal
 */
function movedRange({ start, end }: { start: number; end: number }, before: string, now: string, caret: boolean, at?: number, grows = false): { start: number; end: number } | undefined {
  const by = now.length - before.length;
  const most = Math.min(before.length, now.length);
  const typed = at !== undefined && before.endsWith(now.slice(at));
  // The change is what is left between the words both texts start with and those both end with.
  let tail = typed ? now.length - at : 0;
  let from = 0;
  while (from < most - tail && before[from] === now[from]) from++;
  while (!typed && tail < most - from && before.at(-1 - tail) === now.at(-1 - tail)) tail++;
  const to = before.length - tail;
  if ((caret && start <= from && to <= end) || (grows && start < from && to < end)) return { start, end: end + by };
  if (start >= to) return { start: start + by, end: end + by };
  return end <= from ? { start, end } : undefined;
}

/**
 * Formats turned on or off at a caret before the editor binds, and the `words` typed there since, between `before` and
 * `after`; `on` is the formats the caret was in already, and `marks` says which was pressed, and at what offset in those words.
 *
 * @internal
 */
interface ArmedFormats {
  before: string;
  words: string;
  after: string;
  on: readonly MarkFormat[];
  marks: { at: number; format: MarkFormat }[];
}

/**
 * The armed formats once the box's text has changed, with the caret at `caret`: words typed at them join them, a change
 * elsewhere moves them, and a change over them ends them.
 *
 * @internal
 */
function armedAfter(armed: ArmedFormats, text: string, caret: number): ArmedFormats | null {
  const { before, words, after } = armed;
  const now = text.slice(before.length, Math.max(before.length, text.length - after.length));
  const by = now.length - words.length;
  const into = caret - before.length;
  // The same letter typed before or after them would read the same, so the caret says where it went. A letter typed right
  // before them takes the formats of what it follows, which is theirs only at the start of a line.
  const typedHere = into <= now.length && into >= (by > 0 ? 1 : 0) && (words === "" || into !== by || /(^|\n)$/.test(before));
  if (typedHere && text === before + now + after) {
    // Where the change ended in the words as they were: a press after it moves with them, and one at it too, unless the words were typed on from it.
    const end = into - by;
    const moved = (at: number) => (at > end || (at === end && at > 0 && at < words.length) ? at + by : Math.min(at, into));
    return { ...armed, words: now, marks: armed.marks.map(({ at, format }) => ({ at: moved(at), format })) };
  }
  if (words === "") return null;
  const past = text.startsWith(before + words) && { ...armed, after: text.slice(before.length + words.length) };
  // The same letter typed after them reads as one typed before them too.
  if (past && into > now.length) return past;
  if (text.endsWith(words + after)) return { ...armed, before: text.slice(0, text.length - words.length - after.length) };
  return past || null;
}

/**
 * The formats on at the end of the armed words up to an offset: a press turns its format on, or off where it was on, and the next one back.
 *
 * @internal
 */
function armedFormats({ words, on, marks: pressed }: ArmedFormats, offset = words.length): MarkFormat[] {
  const odd = (format: MarkFormat) => pressed.filter((one) => one.format === format && one.at <= offset).length % 2 === 1;
  return [...on.filter((format) => !odd(format)), ...markFormats.filter((format) => !on.includes(format) && odd(format))];
}

/**
 * The box's Markdown with the armed words marked, and where an offset in its text without those marks falls in it.
 *
 * @internal
 */
function armedMarkdown(armed: ArmedFormats): { text: string; at: (offset: number) => number } {
  const { before, words, after } = armed;
  const plain = before + after;
  const cuts = [...new Set([0, ...armed.marks.map((one) => one.at)])];
  const typed = cuts.map((at, index) => ({ text: words.slice(at, cuts[index + 1]), formats: armedFormats(armed, at), raw: true }));
  const line = splitLine(plain, before.length);
  const places: [number, number][] = [];
  const text = line ? plain.slice(0, line.from) + runsMarkdown([...line.before, ...typed, ...line.after], places) + plain.slice(line.to) : before + runsMarkdown(typed) + after;
  // Words that go on from a mark before them start inside it, so earlier than they did in the box.
  const joined = line && places[line.before.length];
  const first = joined ? line.from + joined[0] : before.length;
  const at = (offset: number) => {
    const into = offset - before.length;
    if (into <= 0) return Math.min(offset, first);
    if (into > words.length) return offset + text.length - plain.length - words.length;
    let place = first;
    for (const char of words.slice(0, into)) place = text.indexOf(char, place) + char.length;
    return place;
  };
  return { text, at };
}
