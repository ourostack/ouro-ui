import type { ComposerFormat } from "@/registry/ouro/components/ouro/composer/composer";
import { lazyImport } from "@/registry/ouro/lib/ouro/lazy-import";
import { parseMarkdown, type MarkdownBlock, type MarkdownInline } from "@/registry/ouro/lib/ouro/parse-markdown";

export { bindRichControl, clearComposerDrafts, drawPicture, forgetRichEditor, loadRich, pictureMarkdown, preloadRichEditor, readPictureSource, writePictureSource, richEditorModule, composerDrafts, composerShortcuts, formatEdit, isApple, markFormats, pressed, richShortcuts };
export type { RichControl, ComposerEdit, PictureSize, RichModule };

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
 * or taken away; a code block around them; or a link.
 *
 * @internal
 */
function formatEdit(value: string, start: number, end: number, format: ComposerFormat): ComposerEdit {
  if (format === "link") return linkEdit(value, start, end);
  if (format === "codeBlock") return codeBlockEdit(value, start, end);
  if (format === "bullets" || format === "numbers" || format === "quote") return linesEdit(value, start, end, format);
  return markEdit(value, start, end, marks[format]);
}

// Link's grammar, as Ouro's Markdown reads it: `[words](address "title")`, where the words may hold code and brackets in pairs.
const code = "(?<!`)`+(?!`)[^`\\n]+`+(?!`)";
const plainWords = String.raw`${code}|\\[^]|(?!${code})[^\\[\]]`;
const linkWords = String.raw`(?:${plainWords}|\[(?:${plainWords}|\[(?:${plainWords})*\])*\])*`;
const linkAddress = String.raw`<[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*`;
const linkEnd = String.raw`(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)`;
// A mention, `@[Name](id)`, and a picture, `![words](address)`, look like links, and a link can't hold one.
const token = String.raw`!\[${linkWords}\]\(\s*(?:${linkAddress})${linkEnd}|@\[[^\]\n]+\]\((?!https?:|mailto:)[^()\s]+\)`;
const linkParts = new RegExp(String.raw`${code}|\\[^]|(?<token>${token})|\[(?<words>${linkWords})\]\(\s*(?<address>${linkAddress})${linkEnd}`, "g");
const codeOrBracket = new RegExp(String.raw`${code}|\\[^]|[\\[\]]`, "g");
const codeOrEscape = new RegExp(String.raw`${code}|\\(?:([[\]]|\\$)|[^])`, "g");
const fenceLine = /\n[ \t>]*(?:`{3,}|~{3,})[ \t]*/g;

// A link to try in a draft, and the words that stand for ones not written yet.
const triedAddress = "https://ouro.invalid/";
const triedWords = "\uE000";

/**
 * What the draft is sent as, as Ouro's Markdown reads it, leaving out the tried link but not the words it holds, so two
 * drafts that differ only by that link compare equal. `linked` says whether the link works, and `marked` whether its words
 * start with the stand-in ones. With `bare`, every link counts as its words, since a web address stops being a link of its
 * own inside another.
 * @claim "every link counts as its words" test:registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > sends %s as it read before, with a link in it verify:testExists(registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > sends %s as it read before, with a link in it)
 * @claim "two drafts that differ only by that link compare equal" test:registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > sends %s as it read before, with a link in it verify:testExists(registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > sends %s as it read before, with a link in it)
 */
function sentAs(value: string, bare = false): { message: string; linked: boolean; marked: boolean } {
  let linked = false;
  let marked = false;
  const flat = (part: MarkdownBlock | MarkdownInline | unknown[] | string | undefined): unknown[] => {
    if (typeof part !== "object" || Array.isArray(part)) return [part];
    if (part.type === "text") return [...part.text].filter((char) => char !== triedWords);
    if (part.type === "link") {
      const tried = part.href === triedAddress;
      linked ||= tried;
      const first = part.children[0]!;
      marked ||= tried && first.type === "text" && first.text.startsWith(triedWords);
      if (tried || bare) return part.children.flatMap(flat);
    }
    return part.type === "paragraph" && part.children.flatMap(flat).length === 0 ? [] : [part];
  };
  const message = JSON.stringify(parseMarkdown(value), (_, part: unknown) => (Array.isArray(part) ? part.flatMap(flat) : part));
  return { message, linked, marked };
}

const applied = (value: string, { from, to, text }: Pick<ComposerEdit, "from" | "to" | "text">) => value.slice(0, from) + text + value.slice(to);

/**
 * Links the selection and selects what is still to write: the address, or the words when the selection is the address or
 * nothing. In a link already there it selects the address, and with the address selected it leaves only the words. A
 * selection that can't be a link's words, with a mention, a picture or several blocks in it, stays as it is and the link
 * goes after it, in the first place where it works and the rest of the message is sent as before.
 */
function linkEdit(value: string, start: number, end: number): ComposerEdit {
  const unchanged = { from: end, to: end, text: "", start, end };
  linkParts.lastIndex = 0;
  for (let match = linkParts.exec(value); match; match = linkParts.exec(value)) {
    const [whole] = match;
    const { words, address } = match.groups as { words?: string; address: string };
    const from = match.index;
    const to = from + whole.length;
    if (from >= end || to <= start) continue;
    if (words === undefined) {
      start = Math.min(start, from);
      end = Math.max(end, to);
      continue;
    }
    const at = from + whole.indexOf(address, words.length + 3);
    // Code can look like a link, as `handlers[0](event)` does, and so can a bracket in one block with an address in another. A link may still start inside.
    if (!sentAs(applied(value, { from, to: at + address.length, text: `[${triedWords}${value.slice(from + 1, at)}${triedAddress}` })).marked) {
      linkParts.lastIndex = from + 1;
      continue;
    }
    if (start !== at || end !== at + address.length) return { from: at, to: at + address.length, text: address, start: at, end: at + address.length };
    return unlinkEdit(value, from, to, words);
  }
  const written = value.slice(start, end);
  start += written.length - written.trimStart().length;
  end = start + written.trim().length;
  const selected = value.slice(start, end);
  const words = selected.replaceAll(codeOrBracket, (part) => (part.length > 1 ? part : `\\${part}`));
  const link = (address: string) => ({ from: start, to: end, text: `[${words}](${address})` });
  const tried = sentAs(applied(value, link(triedAddress)), true);
  // A message leaves out the words after a code block's language and a table row's extra cells, so there it reads the same with a link that isn't sent.
  if (!tried.linked || tried.message !== sentAs(value, true).message) {
    // In a code block that never closes, no link works anywhere, so nothing changes.
    return emptyLinkEdit(value, end) ?? unchanged;
  }
  // A bracket in an address would end the link early.
  if (/^(?:https?:\/\/|mailto:)\S+$/i.test(selected)) return { ...link(selected.replaceAll("(", "%28").replaceAll(")", "%29")), start: start + 1, end: start + 1 + words.length };
  const at = start + words.length + 3;
  return { ...link("https://"), start: at, end: at + "https://".length };
}

/**
 * Puts a link with no words yet at `at`, or in the first place after it where the link works and the rest of the message
 * is sent as before: the end of the line, then a paragraph of its own after the line, a code block or the whole draft.
 * `undefined` when there is none.
 * @claim "Puts a link with no words yet at `at`" test:registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > sends %s as it read before, with a link in it verify:testExists(registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > sends %s as it read before, with a link in it)
 * @claim "`undefined` when there is none" test:registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > changes nothing in a code block that never closes, where no link works verify:testExists(registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > changes nothing in a code block that never closes, where no link works)
 */
function emptyLinkEdit(value: string, at: number): ComposerEdit | undefined {
  const before = sentAs(value).message;
  const lineEnd = at + value.slice(at).search(/\n|$/);
  // Stryker disable next-line MethodExpression: only a draft with more fences after the caret than that, and no place for a link before them, tells; the cap spares reading a long draft again for each.
  const fences = [...value.slice(at).matchAll(fenceLine)].slice(0, 20).map((fence) => at + fence.index + fence[0].length);
  const apart = [lineEnd, ...fences, value.trimEnd().length].map((from) => ({ from, open: "\n\n", close: from < value.length ? "\n" : "" }));
  const places = [{ from: at, open: "", close: "" }, { from: lineEnd, open: "", close: "" }, ...apart];
  const place = places.find(({ from, open, close }) => {
    const tried = sentAs(applied(value, { from, to: from, text: `${open}[${triedWords}](${triedAddress})${close}` }));
    return tried.linked && tried.message === before;
  });
  if (place === undefined) return undefined;
  const { from, open, close } = place;
  const caret = from + open.length + 1;
  return { from, to: from, text: `${open}[](https://)${close}`, start: caret, end: caret };
}

/**
 * Takes the link from `from` to `to` off its words, with the empty lines Link put around it when it had none.
 * @claim "with the empty lines Link put around it when it had none" test:registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > gives back %s on the third press at most verify:testExists(registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping plain links > gives back %s on the third press at most)
 */
function unlinkEdit(value: string, from: number, to: number, words: string): ComposerEdit {
  if (value.startsWith("\n\n[]", from - 2)) {
    const whole = { from: from - 2, to: Math.min(to + 1, value.length), text: "" };
    const without = applied(value, whole);
    const again = emptyLinkEdit(without, whole.from) ?? whole;
    if (applied(without, again) === value.slice(0, from) + "[](https://)" + value.slice(to)) return { ...whole, start: whole.from, end: whole.from };
  }
  const plain = words.replaceAll(codeOrEscape, (part: string, bracket?: string) => bracket ?? part);
  // An escape stays where the words would read differently without it.
  const same = sentAs(applied(value, { from, to, text: plain })).message === sentAs(applied(value, { from, to, text: words })).message;
  const text = same ? plain : words;
  return { from, to, text, start: from, end: from + text.length };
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
