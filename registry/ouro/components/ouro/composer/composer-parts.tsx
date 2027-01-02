"use client";

import { $createCodeNode, $isCodeNode, CodeNode } from "@lexical/code-core";
import { createEmptyHistoryState, registerHistory } from "@lexical/history";
import { $createLinkNode, $isLinkNode, $toggleLink, LinkNode } from "@lexical/link";
import { $createListItemNode, $createListNode, $isListItemNode, $isListNode, ListItemNode, ListNode, registerList, type ListType } from "@lexical/list";
import { $convertFromMarkdownString, $convertToMarkdownString, registerMarkdownShortcuts, BOLD_STAR, CODE, INLINE_CODE, ITALIC_UNDERSCORE, LINK, ORDERED_LIST, QUOTE, STRIKETHROUGH, UNORDERED_LIST, type ElementTransformer, type TextFormatTransformer, type TextMatchTransformer, type Transformer } from "@lexical/markdown";
import { $createQuoteNode, $isQuoteNode, QuoteNode, registerRichText } from "@lexical/rich-text";
import { $findMatchingParent, $splitNode } from "@lexical/utils";
import { $addUpdateTag, $copyNode, $getNodeByKey, $createLineBreakNode, $createParagraphNode, $createTextNode, $getRoot, $isLineBreakNode, $isTextNode, $getSelection, $getPreviousSelection, $isRangeSelection, $isElementNode, $createRangeSelection, $createRangeSelectionFromDom, $setSelection, $getState, $setState, createState, CLEAR_HISTORY_COMMAND, COMMAND_PRIORITY_HIGH, COMMAND_PRIORITY_LOW, INDENT_CONTENT_COMMAND, OUTDENT_CONTENT_COMMAND, KEY_DOWN_COMMAND, KEY_TAB_COMMAND, createEditor, FOCUS_COMMAND, INPUT_COMMAND, SKIP_DOM_SELECTION_TAG, SKIP_SCROLL_INTO_VIEW_TAG, FORMAT_TEXT_COMMAND, INSERT_LINE_BREAK_COMMAND, INSERT_PARAGRAPH_COMMAND, KEY_ESCAPE_COMMAND, PASTE_COMMAND, type EditorState, type ElementNode, type LexicalEditor, type LexicalNode, type TextFormatType, type TextNode, type RangeSelection, type NodeKey, type SerializedLexicalNode, type Spread, CONTROLLED_TEXT_INSERTION_COMMAND, SELECTION_CHANGE_COMMAND, DecoratorNode, $isDecoratorNode, $isParagraphNode, $createTabNode, $nodesOfType } from "lexical";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { JSX, KeyboardEvent, MutableRefObject, Ref, RefObject } from "react";
import type { ComposerFormat, ComposerPicture } from "@/registry/ouro/components/ouro/composer/composer";
import type { EmojiCatalogue } from "@/registry/ouro/components/ouro/emoji/emoji";
import { emojiToken, splitEmojiText, toneOf } from "@/registry/ouro/components/ouro/emoji/emoji-styles";
import type { EmojiTextPart } from "@/registry/ouro/components/ouro/emoji/emoji-styles";
import type { TextAreaHighlight } from "@/registry/ouro/components/ouro/text-field/text-area";
import { describeHighlights, highlightTone, highlightsKey, moveHighlights, normalizeHighlights } from "@/registry/ouro/components/ouro/text-field/text-area-styles";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { lazyImport } from "@/registry/ouro/lib/ouro/lazy-import";
import { bindRichControl, drawPicture, pictureMarkdown, readPictureSource, writePictureSource, type PictureSize } from "@/registry/ouro/components/ouro/composer/composer-styles";

export { RichEditor };
export type { RichEditorHandle, RichEditorProps, RichKeys };

// Composer's rich mode, loaded only once a composer asks for it, so a page that never does pays for none of Lexical.

/** What Composer drives the rich editor with. @internal */
interface RichEditorHandle {
  /** Applies a format to the selection or the given offset range, or takes it away when the selection has it already. */
  format: (format: ComposerFormat, range?: { start: number; end: number }) => void;
  /** Puts text or Markdown in place of the selection. */
  insert: (text: string, options?: { format?: "text" | "markdown" }) => void;
  /** Puts the caret at the end of the text and focuses the editor. */
  focus: () => void;
  /** Opens or toggles a link on the current selection, as Mod+K does. */
  openLink: () => void;
  /** Pastes HTML (or plain text fallback) at the current selection through the allowlist. */
  pasteHtml: (html: string, text: string) => void;
}

/** The keys and presses the editor sees before Lexical does, which the box Composer draws hands it once it binds. @internal */
interface RichKeys {
  keyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  pointerDown: () => void;
}

/** @internal */
interface RichEditorProps {
  /** The conversation the editor shows; a change clears its undo history and closes an open link popover, so a reused editor starts clean. */
  conversation?: string | undefined;
  /** Whether the element answers its value and selection in Markdown offsets, read when asked. */
  markdownOffsets: boolean;
  /** The emoji whose `:shortcode:` tokens the editor draws as pictures. */
  catalogue?: EmojiCatalogue | undefined;
  /** The runs of the Markdown to mark, as Markdown offsets, which move with the text. */
  highlights?: readonly TextAreaHighlight[] | undefined;
  /** Turns a paste into Markdown before the allowlist reads the clipboard; `undefined` leaves the paste to the allowlist. */
  pasteText?: ((data: DataTransfer) => string | undefined) | undefined;
  /** Lets the app refuse a pasted or dropped picture (`false`), swap its address (a string), or take it as is (`true`). */
  acceptPicture?: ((file: File) => boolean | string | Promise<boolean | string>) | undefined;
  /** Told the pictures in the text whenever they change. */
  onPicturesChange?: ((pictures: ComposerPicture[]) => void) | undefined;
  /** Told the marks that came of an edit. */
  onHighlightsChange?: ((highlights: TextAreaHighlight[]) => void) | undefined;
  value: string;
  onValueChange: (value: string) => void;
  disabled: boolean;
  readOnly: boolean | undefined;
  /** Sees keys before the editor does, so Enter can send and a mark's key can format. */
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Enter sends, so Shift+Enter goes on with the block; otherwise Shift+Enter is a line break, as in a chat app's long-compose box. */
  enterSends: boolean;
  /** Set once a composed word lands as a plain insertText with no compositionend (ourostack/ouro-ui#3843), so Composer's keyDown can stop trusting a stale isComposing. */
  composedRef: MutableRefObject<boolean>;
  handleRef: Ref<RichEditorHandle>;
  /** The box Composer drew from its first frame: the editor binds to it, taking the words, caret and focus the person left there. */
  rootRef: RefObject<HTMLDivElement | null>;
  /** The box's frame, which the marks are measured in and the link popover is anchored to. */
  frameRef: RefObject<HTMLDivElement | null>;
  /** Where the editor puts its own key and press handlers, which the box calls first. */
  keysRef: RefObject<RichKeys | null>;
  /** Shared with RichBox so Mod+Shift+V pressed just before Lexical binds still pastes plain text. */
  plainPasteRef: MutableRefObject<boolean>;
  /** The id the marks' description takes, which the box adds to its description while there is one. */
  marksId: string;
  /** Told whether the text is empty, so the box shows its placeholder. */
  onEmptyChange: (empty: boolean) => void;
  /** Told whether the marks have a description, so the box points to it. */
  onDescribedChange: (described: boolean) => void;
}

// Underline has no CommonMark mark; `++` is the one Composer's plain mode writes too.
const UNDERLINE: TextFormatTransformer = { format: ["underline"], tag: "++", type: "text-format" };

// Backslash-escapes only a `* _ ~` that bare would read as part of a mark, so writing the value back out never changes a URL's or a handle's underscore or a lone star or tilde that pairs with nothing.
function escapeMarkText(text: string): string {
  return text.replaceAll(/[*_~]/g, (char, index: number, whole: string) => {
    // Stryker disable next-line ConditionalExpression: unescapeSafeMarkText re-derives bare-or-escaped from the exported string's own adjacency and overrides whichever branch runs here whenever this mark has no escaped same-mark neighbor in the output, so routing to the wrong branch below is unobservable; only an actual escape-vs-bare divergence inside each branch shows up.
    if (char === "_") {
      // CommonMark never opens or closes emphasis on an underscore flanked by word characters, so one there is always safe bare.
      const before = whole[index - 1];
      const after = whole[index + 1];
      // Stryker disable next-line ConditionalExpression: unescapeSafeMarkText applies this identical word-flank test to the same underscore in the exported string and strips or keeps the backslash itself, so forcing this escape is unobservable whenever the node-local and exported-string neighbors agree, which they do unless this underscore sits at a run boundary unescapeSafeMarkText reads differently.
      if (before !== undefined && after !== undefined && /\w/.test(before) && /\w/.test(after)) return char;
      return `\\${char}`;
    }
    // A star or tilde next to another of the same mark could open or close one with it, so only a mark with no neighbor of its kind goes out bare.
    const runStart = whole.slice(0, index).match(new RegExp(`\\${char}+$`))?.[0].length ?? 0;
    const runAfter = whole.slice(index + 1).match(new RegExp(`^\\${char}+`))?.[0].length ?? 0;
    // Stryker disable next-line ConditionalExpression: unescapeSafeMarkText strips any escape here back to bare unless an escaped same-mark neighbor sits right beside it in the exported string, so forcing an escape for a mark with no such neighbor leaves the final output unchanged.
    return runStart === 0 && runAfter === 0 ? char : `\\${char}`;
  });
}

// Stands for a backslash of a link's words, written out as two, until the escapes below are settled. Unicode keeps this code point for a program's own use, so no font or text holds it.
const WRITTEN_BACKSLASH = "\uFDD0";

// Finds a backslash this library put in front of a mark that could not have meant a mark, and takes it back off, so a URL, a handle or a product name comes back the way it was typed.
function unescapeSafeMarkText(markdown: string): string {
  return markdown
    .replaceAll(/\\([*_~`])/g, (whole, char: string, index: number) => {
      const until = markdown.slice(0, index);
      if (until.endsWith(WRITTEN_BACKSLASH)) {
        // Without its escape, a mark after a written-out backslash is live, which is safe only while its line has no other to pair with.
        const line = until.slice(until.lastIndexOf("\n") + 1) + markdown.slice(index).split("\n", 1)[0]!;
        // An underscore with a letter after it closes nothing, so a line of only those has no pair.
        return line.split(char).length > 2 && (char !== "_" || /_(?!\w)/.test(line.replace(CARET, ""))) ? whole : char;
      }
      if (char === "`") return whole;
      if (char === "_") {
        const before = markdown[index - 1];
        const after = markdown[index + 2];
        return before !== undefined && after !== undefined && /\w/.test(before) && /\w/.test(after) ? char : whole;
      }
      const escapedBefore = until.endsWith(`\\${char}`);
      const escapedAfter = markdown.slice(index + 2).startsWith(`\\${char}`);
      return escapedBefore || escapedAfter ? whole : char;
    })
    .replaceAll(WRITTEN_BACKSLASH, "\\\\");
}

// Whether each bracket in a link's words has its partner there, so none of them reads as the bracket that ends the words. One in code never does.
function $bracketsPair(link: LinkNode): boolean {
  let open = 0;
  for (const node of link.getChildren()) {
    if ($isTextNode(node) && node.hasFormat("code")) continue;
    for (const char of node.getTextContent()) {
      if (char === "[") open += 1;
      else if (char === "]" && (open -= 1) < 0) return false;
    }
  }
  return open === 0;
}

// A link's words as Markdown reads them. A backslash before punctuation, or at the end where a closing mark or bracket follows, would escape what comes next, so one there has every backslash in the words go out doubled, which reads as the same words. A bracket without its partner is escaped, and so is a parenthesis straight after a bracket where the reader would take the two for the end of the words. A caret mark is no part of the words, so it changes none of this.
function $linkWords(node: TextNode): string {
  const text = node.getTextContent();
  const link = node.getParent();
  if (!$isLinkNode(link)) return text;
  let words = /\\(?:[!-/:-@[-`{-~]|$)/.test(text.replace(CARET, "")) ? text.replaceAll("\\", WRITTEN_BACKSLASH) : text;
  if (!$bracketsPair(link)) words = words.replaceAll(/[[\]]/g, "\\$&");
  return $endsEarly(link) ? words.replaceAll(/(\]\uE000?)\(/g, "$1\\(") : words;
}

// Whether a bracket and parenthesis in a link's words would read as the end of them. The library's own pattern says, given the rest of the line; a mark after the words goes around the text without its outer spaces, as the library writes it, except code and the marks written here, which hold them.
function $endsEarly(link: LinkNode): boolean {
  const words = link.getTextContent().replace(CARET, "").replaceAll("\\", "\\\\");
  const url = link.getURL().replaceAll(/[()\\]/g, "") + (link.getTitle() ? ' "title"' : "");
  const after = link.getNextSiblings().map((next) => {
    const text = next.getTextContent().replace(CARET, "");
    if ($isLinkNode(next)) return `[${text}](url)`;
    if (!$isTextNode(next) || next.getFormat() === 0) return text;
    return next.hasFormat("code") || $ownMark(next) ? `*${text}*` : text.replace(/\S(?:[^]*\S)?/, "*$&*");
  });
  const line = `${words}](${url})${after.join("").split("\n", 1)[0]!}`;
  return [...words.matchAll(/\]\(/g)].some(({ index }) => LINK.importRegExp!.exec(`[x${line.slice(index)}`)?.[1] === "x");
}

// Remembers which literal mark (star or underscore) a run of italic or bold text was typed with, so writing it back out gives the same mark rather than the array's other default.
const markState = createState("composerMark", { parse: (value: unknown) => (value === "star" || value === "underscore" ? value : null) });

// The mark written here rather than by the library: a star around italic, or underscores around bold, when the text was typed with it.
function $ownMark(node: TextNode): "*" | "__" | null {
  const mark = $getState(node, markState);
  if (mark === "star" && node.hasFormat("italic") && !node.hasFormat("bold")) return "*";
  return mark === "underscore" && node.hasFormat("bold") && !node.hasFormat("italic") ? "__" : null;
}

// Private-use markers a text node's content carries, right after import, to say which literal mark it was spelled with. Lexical's own delimiter scan only knows the array's one tag per format (star for bold, underscore for italic), so a star-spelled run of italic or an underscore-spelled run of bold is rewritten to the array's tag with one of these in front before that scan ever runs, and read back off, into state, once it has.
const STAR_ITALIC_MARKER = "\uE000";
const UNDERSCORE_BOLD_MARKER = "\uE001";

// Rewrites a lone `*text*` or `__text__` span to the syntax the array's BOLD_STAR/ITALIC_UNDERSCORE already parse, carrying a marker in the content so the mark it was spelled with is not lost. Left alone: a run already inside `**...**` or `_..._`, one next to its own kind (so `**`/`___` keep meaning what they already do), one starting with whitespace, and anything the library would already read as a fence, a link destination or a line of code, none of which this pass ever sees since it runs before those are stripped out: it is a span of a single `*` or a doubled `_` with nothing of its own kind touching either side.
function markPreservingSyntax(markdown: string): string {
  return markdown
    .replaceAll(/(?<!\*)\*(?!\*)([^*\s][^*]*?)\*(?!\*)/g, (_whole, content: string) => `_${STAR_ITALIC_MARKER}${content}_`)
    .replaceAll(/(?<!_)__(?!_)([^_\s][^_]*?)__(?!_)/g, (_whole, content: string) => `**${UNDERSCORE_BOLD_MARKER}${content}**`);
}

// Reads the marker `markPreservingSyntax` left at the front of an imported run's content, drops it from the text, and remembers the mark it names, so export spells the run back the way it was typed.
function $restoreMarkMemory(root: ElementNode) {
  for (const node of root.getChildren()) {
    if ($isTextNode(node)) {
      const text = node.getTextContent();
      if (text.startsWith(STAR_ITALIC_MARKER)) {
        node.setTextContent(text.slice(STAR_ITALIC_MARKER.length));
        $setState(node, markState, "star");
      } else if (text.startsWith(UNDERSCORE_BOLD_MARKER)) {
        node.setTextContent(text.slice(UNDERSCORE_BOLD_MARKER.length));
        $setState(node, markState, "underscore");
      }
    } else if ($isElementNode(node)) {
      $restoreMarkMemory(node);
    }
  }
}

// Reads Markdown into the editor the way every other call site here does, plus the marker pass above and below it, so a star-spelled italic or an underscore-spelled bold survives the round trip.
function $fromMarkdown(markdown: string, transformersArg: Transformer[], node?: ElementNode, shouldPreserveNewLines?: boolean) {
  $convertFromMarkdownString(markPreservingSyntax(markdown), transformersArg, node, shouldPreserveNewLines);
  $joinItemLines(node ?? $getRoot());
  $restoreMarkMemory(node ?? $getRoot());
  $keepLiteralBackslashes(node ?? $getRoot(), markdown);
}

// Markdown reads `\\` as one backslash, but a draft with no mark in it is plain text whose backslashes are its own, so each line goes back in as it was written.
function $keepLiteralBackslashes(root: ElementNode, markdown: string) {
  const lines = markdown.split("\n");
  if (!lines.some(literalBackslashLine) || !lines.every((line) => literalBackslashLine(line) || !/[*~`\uE000\\_]/.test(line))) return;
  const blocks = root.getChildren();
  // With new lines kept, Lexical's import makes each line a block of its own and gives it a text node, an empty line an empty one. Only a list item that takes the next line in, or a code fence, spans lines, and neither is a paragraph, so the check below turns that draft away.
  const leaves = blocks.map((block) => ($isParagraphNode(block) && block.getChildrenSize() === 1 ? block.getFirstChild() : null));
  if (!leaves.every((leaf): leaf is TextNode => $isTextNode(leaf) && leaf.getFormat() === 0)) return;
  leaves.forEach((leaf, i) => leaf.setTextContent(lines[i]!));
}

// A line indented under a list item, straight after it, is the item's next line: a line break in it, as `keepItemLines` writes one.
function $joinItemLines(root: ElementNode) {
  for (const node of root.getChildren()) {
    const list = node.getPreviousSibling();
    if (!$isParagraphNode(node) || !$isListNode(list)) continue;
    const first = node.getFirstChild();
    if (!$isTextNode(first) || !/^\s/.test(first.getTextContent())) continue;
    first.setTextContent(first.getTextContent().trimStart());
    $findMatchingParent(list.getLastDescendant()!, $isListItemNode)!.append($createLineBreakNode(), ...node.getChildren());
    node.remove();
  }
}

// A line break in a list item goes out as the item's next line, indented under its words, so a reader of Markdown keeps it in the item.
const keepItemLines = (list: ElementTransformer): ElementTransformer => ({
  ...list,
  export: (node, exportChildren, selection) =>
    list.export(
      node,
      (item) => {
        // Where Lexical writes the item's words: four spaces a level, after its marker.
        const depth = item.getParents().filter($isListNode).length - 1;
        const marker = (item.getParent() as ListNode).getListType() === "number" ? `${(item as ListItemNode).getValue()}. ` : "- ";
        return exportChildren(item).replaceAll("\n", `\n${" ".repeat(depth * 4 + marker.length)}`);
      },
      selection,
    ),
});

// `*text*` reads as italic like `_text_` does, but writes back out with the star it came in with, never the array's underscore default.
const ITALIC_STAR_MARK: TextMatchTransformer = {
  dependencies: [],
  export: (node) => {
    if (!$isTextNode(node) || $ownMark(node) !== "*") return null;
    return `*${escapeMarkText($linkWords(node))}*`;
  },
  regExp: /(?!)/,
  type: "text-match",
};

// `__text__` reads as bold like `**text**` does, but writes back out with the underscores it came in with, never the array's star default.
const BOLD_UNDERSCORE_MARK: TextMatchTransformer = {
  dependencies: [],
  export: (node) => {
    if (!$isTextNode(node) || $ownMark(node) !== "__") return null;
    return `__${escapeMarkText($linkWords(node))}__`;
  },
  regExp: /(?!)/,
  type: "text-match",
};

// Writes text through `$linkWords`, which changes only a link's words; code in one keeps its backslashes as they are.
const LINK_WORDS: TextMatchTransformer = {
  dependencies: [],
  export: (node, _exportChildren, exportFormat) => ($isTextNode(node) && !node.hasFormat("code") ? exportFormat(node, $linkWords(node)) : null),
  regExp: /(?!)/,
  type: "text-match",
};

type SerializedEmojiNode = Spread<{ token: string; name: string; src: string }, SerializedLexicalNode>;

// One emoji from the catalogue, drawn as its picture and written as the token it stands for, so the Markdown stays light text.
class EmojiNode extends DecoratorNode<null> {
  __token: string;
  __name: string;
  __src: string;
  static override getType(): string {
    return "ouro-emoji";
  }
  static override clone(node: EmojiNode): EmojiNode {
    return new EmojiNode(node.__token, node.__name, node.__src, node.__key);
  }
  static override importJSON(json: SerializedEmojiNode): EmojiNode {
    return new EmojiNode(json.token, json.name, json.src);
  }
  constructor(token: string, name: string, src: string, key?: NodeKey) {
    super(key);
    this.__token = token;
    this.__name = name;
    this.__src = src;
  }
  override exportJSON(): SerializedEmojiNode {
    return { ...super.exportJSON(), token: this.__token, name: this.__name, src: this.__src };
  }
  override createDOM(): HTMLElement {
    const picture = document.createElement("img");
    picture.alt = this.__name;
    picture.src = this.__src;
    picture.draggable = false;
    picture.className = "inline-block size-[1.25em] align-text-bottom";
    return picture;
  }
  // Stryker disable next-line BlockStatement: the picture never changes, and a node that is never dirty is never asked
  override updateDOM(): false {
    // Stryker disable next-line BooleanLiteral: the same
    return false;
  }
  override isInline(): true {
    return true;
  }
  override getTextContent(): string {
    return this.__token;
  }
}

// Stryker disable next-line MethodExpression: a token starts and ends with a colon, and a character with neither, so endsWith tells them apart as startsWith does
const $emojiNode = (found: Exclude<EmojiTextPart, string>) => new EmojiNode(found.source.startsWith(":") ? found.source : emojiToken(found.item, found.tone), found.item.name, toneOf(found.item, found.tone).src);

// Reads a token in as its picture; the transformer is made for the editor, which knows its catalogue. An emoji goes out as its text, the token.
const emojiTransformer = (catalogue: () => EmojiCatalogue | undefined): TextMatchTransformer => ({
  // Stryker disable next-line ArrayDeclaration: Lexical only checks that the class is registered, which the editor's nodes do
  dependencies: [EmojiNode],
  // A token holds no slash, bracket or parenthesis, so the colon after a link's address (`https://…):`) never starts one.
  importRegExp: /:[^\s:/()[\]]+:/,
  regExp: /:[^\s:/()[\]]+:$/,
  trigger: ":",
  replace: (node, match) => {
    // Stryker disable next-line ArrayDeclaration: with no catalogue the parts are not one emoji whatever they hold, so nothing is replaced
    const parts = catalogue() ? splitEmojiText(match[0], catalogue()!) : [];
    if (parts.length === 1 && typeof parts[0] !== "string") node.replace($emojiNode(parts[0]!));
  },
  type: "text-match",
});

// Puts text in at the selection, with the catalogue's emoji in it as pictures; `text` puts in each run between them.
function $insertWithEmoji(selection: RangeSelection, text: string, catalogue: EmojiCatalogue | undefined, put: (text: string) => void = (run) => selection.insertText(run)): void {
  for (const part of catalogue ? splitEmojiText(text, catalogue) : [text]) {
    if (typeof part === "string") put(part);
    else selection.insertNodes([$emojiNode(part)]);
  }
}

type SerializedPictureNode = Spread<{ id: string; src: string; alt: string; size?: PictureSize | undefined }, SerializedLexicalNode>;

// A picture the person pasted or dropped, written as `![alt](src)`, with its size as a hint at the end of the address when
// it is known, and drawn in its slot (`drawPicture`).
class PictureNode extends DecoratorNode<null> {
  __id: string;
  __src: string;
  __alt: string;
  __file: File | undefined;
  __size: PictureSize | undefined;
  static override getType(): string {
    return "ouro-picture";
  }
  static override clone(node: PictureNode): PictureNode {
    return new PictureNode(node.__id, node.__src, node.__alt, node.__file, node.__size, node.__key);
  }
  static override importJSON(json: SerializedPictureNode): PictureNode {
    return new PictureNode(json.id, json.src, json.alt, undefined, json.size);
  }
  constructor(id: string, src: string, alt: string, file?: File, size?: PictureSize, key?: NodeKey) {
    super(key);
    this.__id = id;
    this.__src = src;
    this.__alt = alt;
    this.__file = file;
    this.__size = size;
  }
  override exportJSON(): SerializedPictureNode {
    return { ...super.exportJSON(), id: this.__id, src: this.__src, alt: this.__alt, size: this.__size };
  }
  override createDOM(): HTMLElement {
    return drawPicture(this.__src, this.__alt, this.__size);
  }
  override updateDOM(prev: PictureNode): boolean {
    // A picture's size is set when it goes in and never changes after, so only its address and alt text can.
    return prev.__src !== this.__src || prev.__alt !== this.__alt;
  }
  override isInline(): true {
    return true;
  }
  override getTextContent(): string {
    return "";
  }
}

// A picture file's size in pixels, or `undefined` for one the browser can't decode as a bitmap (an SVG, in some).
const pictureSize = (file: File): Promise<PictureSize | undefined> =>
  createImageBitmap(file).then(
    (bitmap) => {
      const size = { width: bitmap.width, height: bitmap.height };
      // Its pixels are let go of at once, rather than when the bitmap is collected.
      bitmap.close();
      return size;
    },
    () => undefined,
  );

// A picture's alt text keeps the brackets out of it, which would end the Markdown early.
const pictureAlt = (alt: string) => alt.replace(/[[\]\n]/g, " ").trim();

// `![alt](src)` reads in as a picture of a `blob:` address, an image `data:` address or a web address, and writes back as it
// came; a size hint at the end of the address (`#ouro=160x90`) reads in as the picture's size, off the address apps see.
const PICTURE: TextMatchTransformer = {
  dependencies: Array.of(PictureNode),
  export: (node) => (node instanceof PictureNode ? `![${pictureAlt(node.__alt)}](${writePictureSource(node.__src, node.__size)})` : null),
  importRegExp: pictureMarkdown,
  regExp: /(?!)/,
  replace: (node, match) => {
    const { src, size } = readPictureSource(match[2]!);
    node.replace(new PictureNode(`picture-${pictureCount++}`, src, match[1]!, undefined, size));
  },
  type: "text-match",
};
let pictureCount = 0;

type SerializedMentionNode = Spread<{ name: string; id: string }, SerializedLexicalNode>;

// A person named in the Markdown as `@[Name](id)`, as an app's agent writes one: drawn as the person's name, as a sent
// message draws a mention, never as a link to the id; written back as the same Markdown. Its text is "@Name".
class MentionNode extends DecoratorNode<null> {
  __name: string;
  __id: string;
  // Stryker disable next-line BlockStatement: Lexical registers the class by its type, and no test reads the name it registers under
  static override getType(): string {
    // Stryker disable next-line StringLiteral: the same
    return "ouro-mention";
  }
  // Stryker disable next-line BlockStatement: Lexical clones a node it writes to, and a mention is only ever replaced whole
  static override clone(node: MentionNode): MentionNode {
    return new MentionNode(node.__name, node.__id, node.__key);
  }
  // Stryker disable next-line BlockStatement: the editor never saves its state as JSON, so nothing reads a mention back from it
  static override importJSON(json: SerializedMentionNode): MentionNode {
    return new MentionNode(json.name, json.id);
  }
  constructor(name: string, id: string, key?: NodeKey) {
    super(key);
    this.__name = name;
    this.__id = id;
  }
  // Stryker disable next-line BlockStatement: nothing saves the editor's state as JSON
  override exportJSON(): SerializedMentionNode {
    // Stryker disable next-line ObjectLiteral: the same
    return { ...super.exportJSON(), name: this.__name, id: this.__id };
  }
  override createDOM(): HTMLElement {
    const person = document.createElement("span");
    person.dataset.ouroMention = "";
    person.contentEditable = "false";
    person.textContent = this.__name;
    person.className = "font-semibold text-primary";
    return person;
  }
  // Stryker disable next-line BlockStatement: a mention never changes, and a node that is never dirty is never asked
  override updateDOM(): false {
    // Stryker disable next-line BooleanLiteral: the same
    return false;
  }
  // Stryker disable next-line BlockStatement: a mention is only ever made in a paragraph's text, where Lexical keeps a decorator in its line either way
  override isInline(): true {
    // Stryker disable next-line BooleanLiteral: the same
    return true;
  }
  override getTextContent(): string {
    return `@${this.__name}`;
  }
}

// `@[Name](id)` reads in as a mention and writes back as it came; one whose id is a web or mail address stays an "@" and a link.
const MENTION: TextMatchTransformer = {
  // Stryker disable next-line ArrayDeclaration: Lexical only checks that the class is registered, which the editor's nodes do
  dependencies: [MentionNode],
  export: (node) => (node instanceof MentionNode ? `@[${node.__name}](${node.__id})` : null),
  importRegExp: /@\[([^\]\n]+)\]\((?!https?:|mailto:)([^()\s]+)\)/,
  regExp: /(?!)/,
  replace: (node, match) => void node.replace(new MentionNode(match[1]!, match[2]!)),
  type: "text-match",
};

// A private-use character put in front of a code block as it is written, so its first line is told from a line of words that starts with backticks. `separateBlocks` takes it off.
const CODE_MARKER = "\uE002";
const MARKED_CODE: typeof CODE = {
  ...CODE,
  export: (node, children) => {
    const written = CODE.export!(node, children);
    return written && `${CODE_MARKER}${written}`;
  },
};

const transformers: Transformer[] = [keepItemLines(UNORDERED_LIST), keepItemLines(ORDERED_LIST), QUOTE, MARKED_CODE, BOLD_STAR, ITALIC_UNDERSCORE, UNDERLINE, STRIKETHROUGH, INLINE_CODE, MENTION, PICTURE, LINK, ITALIC_STAR_MARK, BOLD_UNDERSCORE_MARK, LINK_WORDS];

const markCommands: Record<Exclude<ComposerFormat, "bullets" | "numbers" | "quote" | "codeBlock" | "link">, TextFormatType> = { bold: "bold", italic: "italic", underline: "underline", strike: "strikethrough", code: "code" };

// What a change from the app, rather than the person, carries, so the editor does not report it back.
// Stryker disable next-line StringLiteral: the tag is only compared with itself, so any other name reads the same.
const synced = "composer-sync";
// What an edit that Lexical took from the browser carries, so the box does not report it a second time.
// Stryker disable next-line StringLiteral: the tag is only compared with itself, so any other name reads the same.
const hadInput = "composer-input";
// Stryker disable next-line ArrayDeclaration: a list with one constant item runs an effect once, as an empty list does.
const MOUNT_ONLY: never[] = [];

// A quote ends on its empty last line, which the line break there makes; a list, a code block and a plain line each go on the way Enter goes on, which is a new paragraph outside a quote.
function leaveOrContinueBlock(editor: LexicalEditor): boolean {
  const selection = $getSelection();
  /* istanbul ignore next @preserve -- a line break is only asked for with a caret or a range */
  // Stryker disable next-line all: the same unreachable guard
  if (!$isRangeSelection(selection)) return false;
  const node = selection.anchor.getNode();
  const quote = $findMatchingParent(node, $isQuoteNode);
  if (quote) {
    const tail = quote.getLastChild();
    // Stryker disable next-line ConditionalExpression: a caret at the quote's end is placed on the text before it, so a last child that is no line break never meets the caret checks below.
    if (!$isLineBreakNode(tail)) return false;
    if (!selection.isCollapsed() || selection.anchor.offset !== quote.getChildrenSize() || !node.is(quote)) return false;
    tail.remove();
    const after = $createParagraphNode();
    quote.insertAfter(after);
    after.select();
    return true;
  }
  return editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
}

// The selection, or the end of the draft in a box nobody has been in yet.
function $rangeOrEnd(): RangeSelection {
  const selection = $getSelection();
  return $isRangeSelection(selection) ? selection : $getRoot().selectEnd();
}

// One line of the draft: a list item, with its list's type, how deep it is and the number it shows, or any other block.
interface DraftLine {
  block: ElementNode;
  list?: ListType;
  depth: number;
  number: number;
}
function $draftLines(block: ElementNode, depth = 0): DraftLine[] {
  if (!$isListNode(block)) return [{ block, depth, number: 1 }];
  const list = block.getListType();
  return (block.getChildren() as ListItemNode[]).flatMap((item) => {
    // A nested list sits in an item of its own, after the item it belongs to.
    const nested = item.getFirstChild();
    return $isListNode(nested) ? $draftLines(nested, depth + 1) : [{ block: item, list, depth, number: list === "number" ? item.getValue() : 1 }];
  });
}
// Moves a block's words, from its child at `at` on, to the end of another block, and a caret that was on the block itself, as in an empty one, with them.
function $moveWords(from: ElementNode, to: ElementNode, { anchor, focus }: RangeSelection, at = 0) {
  const shift = to.getChildrenSize() - at;
  const carets = [anchor, focus].filter((point) => point.key === from.getKey() && point.offset >= at).map((point) => ({ point, offset: point.offset + shift }));
  to.append(...from.getChildren().slice(at));
  for (const { point, offset } of carets) point.set(to.getKey(), offset, "element");
}
function $recast<T extends ElementNode>(from: ElementNode, to: T, selection: RangeSelection): T {
  $moveWords(from, to, selection);
  from.remove();
  return to;
}
// Splits a quote, or text with line breaks in it, into a block a line.
function $splitLines(block: ElementNode, selection: RangeSelection): ElementNode[] {
  const lines = [block];
  for (const lineBreak of block.getChildren().filter($isLineBreakNode).reverse()) {
    const line = $isQuoteNode(block) ? $createQuoteNode() : $createParagraphNode();
    block.insertAfter(line);
    $moveWords(block, line, selection, lineBreak.getIndexWithinParent() + 1);
    lineBreak.remove();
    lines.splice(1, 0, line);
  }
  return lines;
}
// Puts the lines that are still side by side back in one block.
function $joinLines([first, ...rest]: ElementNode[], selection: RangeSelection) {
  let into = first!;
  for (const line of rest) {
    if (into.getNextSibling()?.is(line)) {
      into.append($createLineBreakNode());
      $recast(line, into, selection);
    } else into = line;
  }
}
// Nothing but spaces, or the zero-width ones the draft is written without, which Markdown reads as a blank line.
const $isBlank = (block: ElementNode) => block.getChildren().every((node) => $isTextNode(node) && /^[\s\u200b]*$/.test(node.getTextContent()));
// Writes lists again from the draft's lines, each in a list of the type `typeOf` gives it. An item it gives none leaves
// its list for a block that `$made` makes, and the items around it keep their numbers. A list given as a line stays as it is.
function $rebuildLists(lines: DraftLine[], typeOf: (line: DraftLine) => ListType | undefined, $made: () => ElementNode, selection: RangeSelection) {
  const before = $getRoot().getChildren().filter((block) => $isListNode(block) && !lines.some((line) => line.block.is(block)));
  // The lists being written, outermost first, each with the depth its lines had. One whose parent has left the list moves out
  // with it, since Markdown reads an indented item under no parent as text or code.
  const open: { node: ListNode; depth: number }[] = [];
  // The number a list after blank lines goes on from, selected or not, since Markdown reads it as one list with the numbers before them.
  let next: number | undefined;
  for (const line of lines) {
    const { depth } = line;
    const type = typeOf(line);
    if (!type) {
      open.length = 0;
      const block = line.list ? $recast(line.block, $made(), selection) : line.block;
      if (!$isParagraphNode(block) || !$isBlank(block)) next = undefined;
      $getRoot().append(block);
      continue;
    }
    let closed: ListNode | undefined;
    for (let last = open.at(-1); last && last.depth >= depth; last = open.at(-1)) closed = open.pop()!.node;
    const outer = open.at(-1);
    // An item goes on the last list at its level, one that moved out to it included, while that list is of its type.
    const same = closed?.getListType() === type;
    const start = (type === "number" && !outer ? next : undefined) ?? (type === line.list ? line.number : 1);
    const node = same ? closed! : $createListNode(type, start);
    if (!same) {
      if (outer) outer.node.append($createListItemNode().append(node));
      else {
        $getRoot().append(node);
        next = start;
      }
    }
    open.push({ node, depth });
    node.append(line.list ? line.block : $recast(line.block, $createListItemNode(), selection));
    if (open.length === 1) next = type === "number" ? next! + 1 : undefined;
  }
  before.forEach((emptied) => emptied.remove());
}
// Puts the lines the selection touches in a list, or takes them out when each is in one of that type already. Lexical's own commands
// change every item of the list the selection is in, so the draft's lists are built again from its lines instead: each line
// the selection doesn't touch keeps its type and its place, and each block of words is moved, not copied, so the selection stays.
// A code block's text is what it says, so it takes no markers.
function $toggleList(list: ListType) {
  const selection = $rangeOrEnd();
  const touching = selection.getNodes();
  const inCode = touching.filter((node) => $findMatchingParent(node, $isCodeNode));
  if (inCode.length && touching.every((node) => $isElementNode(node) || inCode.includes(node))) return;
  const split = ($getRoot().getChildren() as ElementNode[]).filter((block) => !$isCodeNode(block)).map((block) => $splitLines(block, selection));
  const nodes = selection.getNodes();
  const lines = ($getRoot().getChildren() as ElementNode[]).flatMap((block) => $draftLines(block));
  const touched = lines.filter(({ block }) => !$isCodeNode(block) && nodes.some((node) => block.is(node) || block.isParentOf(node)));
  const end = selection.isBackward() ? selection.anchor : selection.focus;
  // A selection that ends before a line's first letter ends on the line above it.
  if (touched.length > 1 && end.offset === 0) {
    const last = touched.at(-1)!.block;
    if ([last, last.getFirstDescendant()].some((node) => end.getNode().is(node))) touched.pop();
  }
  // A blank line between the selected ones gets no marker.
  const written = touched.filter((line) => line.list || !$isBlank(line.block));
  const chosen = new Set(written.length ? written : touched);
  const off = [...chosen].every((line) => line.list === list);
  $rebuildLists(lines, (line) => (!chosen.has(line) ? line.list : off ? undefined : list), $createParagraphNode, selection);
  split.forEach((pieces) => $joinLines(pieces, selection));
}

// A private-use character that stands for a caret while the Markdown is written, so its place in it can be read.
const CARET = "\uE000";

// Stryker disable next-line StringLiteral: Lexical already writes a blank line where a text line meets a block, so naming a text line "" leaves the output as it was.
const textKind = "text";
const codeOpening = new RegExp(`^${CODE_MARKER}(\`+)`);
const lineKind = (line: string) => (/^\s*(?:[-*+]|\d+\.) /.test(line) ? "list" : line.startsWith(">") ? "quote" : textKind);

// Lexical writes the line after a block with no blank line between, which a reader of Markdown takes to be part of the block: a line after a list item belongs to the item. A blank line keeps each block its own.
function separateBlocks(markdown: string): string {
  const out: string[] = [];
  // The backticks that opened the code block the line is in, if it is in one.
  let opened: string | undefined;
  let before = "";
  for (const marked of markdown.split("\n")) {
    // A caret mark on a line is no text of it, so it takes the place of nothing in what kind the line is.
    const line = marked.replaceAll(CARET, "");
    const opening = codeOpening.exec(line)?.[1];
    // Code that has a fence of its own is written in a longer one, so only the line that closes it is the one that opened it again.
    const fence = opening !== undefined || line === opened;
    // Stryker disable next-line StringLiteral: a fence line is told apart by `fence`, not by its kind, so the kind's name is never compared.
    // A line indented under a list item is the item's own next line.
    const kind = fence ? "fence" : before === "list" && /^\s/.test(line) ? "list" : lineKind(line);
    // Nothing goes in before a line of code or the line that closes it: `before` is empty until then.
    if (line !== "" && before !== "" && (kind !== before || fence)) out.push("");
    if (fence) opened = opening;
    out.push(opening ? marked.slice(CODE_MARKER.length) : marked);
    // Stryker disable next-line StringLiteral: only that it is not empty matters, since a fence line is separated by `fence` whatever it follows.
    before = opened ? "" : fence ? "fence" : line === "" ? "" : kind;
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

const htmlFormats: Record<string, TextFormatType> = { B: "bold", STRONG: "bold", I: "italic", EM: "italic", U: "underline", S: "strikethrough", DEL: "strikethrough", STRIKE: "strikethrough", CODE: "code" };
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
function $nodesFromHtml(html: string, fallbackPlain: string): LexicalNode[][] {
  const lines: LexicalNode[][] = [];
  let line: LexicalNode[] = [];
  let pending = "";
  const endLine = () => {
    const first = line[0];
    if ($isTextNode(first)) first.setTextContent(first.getTextContent().trimStart());
    const last = line.at(-1);
    if ($isTextNode(last)) last.setTextContent(last.getTextContent().trimEnd());
    if (line.some((node) => !$isTextNode(node) || node.getTextContent() !== "")) {
      // Stryker disable next-line ConditionalExpression: an empty text node put in front of a line with no marker is dropped when the editor normalizes.
      if (pending) line.unshift($createTextNode(pending));
      pending = "";
      lines.push(line);
    }
    line = [];
  };
  const walk = (node: Node, formats: TextFormatType[], ws: HtmlWhiteSpace): LexicalNode[] => {
    if (node.nodeType === Node.TEXT_NODE) {
      const raw = node.textContent!;
      const text = whiteSpaceText[ws](raw);
      return text.split("\n").flatMap((part, index) => {
        const out = $createTextNode(part);
        formats.forEach((format) => out.toggleFormat(format));
        return index === 0 ? [out] : [$createLineBreakNode(), out];
      });
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const element = node as Element;
    const tag = element.tagName.toUpperCase();
    if (htmlSkipped.has(tag)) return [];
    if (tag === "BR") return [$createLineBreakNode()];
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
    const children = [...element.childNodes].flatMap((child) => {
      const made = walk(child, next, nextWs);
      if (block) line.push(...made);
      // Stryker disable next-line ArrayDeclaration: a block's children are never read, so what it returns here is unused.
      return block ? [] : made;
    });
    if (block) {
      endLine();
      return [];
    }
    // Stryker disable next-line StringLiteral: a missing href read as any other text is no address, so safeHref rejects both alike.
    const href = tag === "A" ? safeHref(element.getAttribute("href") ?? "") : undefined;
    if (!href) return children;
    const link = $createLinkNode(href);
    link.append(...children);
    return [link];
  };
  const body = new DOMParser().parseFromString(html, "text/html").body;
  // Unformatted HTML (spans/divs/paragraphs with no allowlisted marks or links) yields to text/plain so exact line breaks and blank lines survive.
  if (fallbackPlain && !hasRichHtml(body)) return [];
  // Stryker disable next-line ArrayDeclaration: an unknown format name toggles nothing.
  body.childNodes.forEach((child) => void line.push(...walk(child, [], "normal")));
  endLine();
  return lines;
}

// ⌘K: takes a link off a selection that holds one, makes a selected web address a link to itself, and otherwise gives back
// the selection, for the editor to ask for the address in its own popover; with just the caret, it still asks, and the
// typed address becomes the new link's own text.
/** Pastes HTML through the allowlist, or plain text (turning a bare web address over a selection into a link). */
function $insertHtmlOrText(selection: RangeSelection, html: string, text: string, catalogue: EmojiCatalogue | undefined): void {
  const href = safeHref(text);
  if (!selection.isCollapsed() && href && !/\s/.test(text.trim())) {
    $toggleLink(href);
    return;
  }
  const lines = html ? $nodesFromHtml(html, text) : [];
  if (lines.length === 0) {
    $insertWithEmoji(selection, text, catalogue, (run) => selection.insertRawText(run));
    return;
  }
  const [only] = lines;
  if (lines.length === 1) selection.insertNodes(only!);
  else selection.insertNodes(lines.map((nodes) => $createParagraphNode().append(...nodes)));
}

// The popover's own code, apart from the editor's so neither holds the page up for both; loaded as the first editor mounts, before anyone asks for a link.
let LinkForm: typeof import("@/registry/ouro/components/ouro/composer/composer-lazy").default | undefined;
const loadLinkForm = lazyImport(() => import("@/registry/ouro/components/ouro/composer/composer-lazy"), (module) => (LinkForm = module.default));

// A strip of the page, from the composer frame's top left.
interface LinkBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
// ⌘K: with the caret or selection in a link, gives back that link's words and address for the editor to edit in its own
// popover; makes a selected web address a link to itself, and otherwise gives back the selection, for the popover to ask
// for the address (with just the caret, the typed address becomes the new link's own text).
interface LinkAsk {
  selection: RangeSelection;
  address: string;
  label: string;
  existing: boolean;
}
function $linkOfSelection(selection: RangeSelection): LinkNode | null {
  for (const node of [selection.anchor.getNode(), selection.focus.getNode(), ...selection.getNodes()]) {
    const link = $isLinkNode(node) ? node : node.getParent();
    if ($isLinkNode(link)) return link;
  }
  return null;
}
function toggleLinkOfSelection(): LinkAsk | null {
  const selection = $rangeOrEnd();
  const link = $linkOfSelection(selection);
  if (link) return { selection: selection.clone(), label: link.getTextContent(), address: link.getURL(), existing: true };
  const label = selection.getTextContent();
  // Stryker disable next-line ConditionalExpression: a collapsed selection's getTextContent() is "", so removing this
  // branch still falls through to the !href return two lines down and clones the same selection either way.
  if (selection.isCollapsed()) return { selection: selection.clone(), label, address: "", existing: false };
  const href = safeHref(label);
  if (!href) return { selection: selection.clone(), label, address: "", existing: false };
  $toggleLink(href);
  return null;
}

// An input method's composition leaves a zero-width character in the text until it ends, which is no part of the message.
const NODES = [ListNode, ListItemNode, QuoteNode, CodeNode, LinkNode, EmojiNode, MentionNode, PictureNode];

// The keys that leave a Tab after Escape moving focus: Tab itself, and Shift and Option pressed for it.
const keepsTabLeaving = new Set(["Tab", "Shift", "Alt"]);

// Takes the tab off the start of the code line the caret is on, and says whether there was one. The block's text is
// read as a whole, since its lines end in line break nodes where they were typed and in "\n" inside a text node where
// they came in with the Markdown. A tab is always a node of its own, typed (see onTab) or read from the Markdown.
function $outdentCaretLine({ anchor }: RangeSelection, code: ElementNode): boolean {
  const children = code.getChildren();
  const before = (index: number) => children.slice(0, index).reduce((sum, child) => sum + child.getTextContentSize(), 0);
  const caret = anchor.type === "text" ? before(anchor.getNode().getIndexWithinParent()) + anchor.offset : before(anchor.offset);
  const text = code.getTextContent();
  const lineStart = text.slice(0, caret).lastIndexOf("\n") + 1;
  if (text[lineStart] !== "\t") return false;
  let index = 0;
  while (before(index + 1) <= lineStart) index++;
  children[index]!.remove();
  return true;
}
const PLAIN_MARKDOWN_UNSAFE = /[\\*_~`\n\uE000]/;
const PLAIN_BLOCK_LINE = /^\s*(?:[-*+]|\d+\.) |^>/;

// A line whose backslashes are the person's own words: each run of them stands before an `_`, with no mark that one could open and no `_` that could pair, so the engine keeps it as typed and sends it as typed, and neither import nor export may take a backslash off it or put one on. A backslash before anything else (`\-`, `\\ `) stays Markdown's escape.
function literalBackslashLine(line: string): boolean {
  if (!line.includes("\\") || /\\(?![\\_])|[*~`\uE000]/.test(line) || PLAIN_BLOCK_LINE.test(line)) return false;
  return !/(?<![\\\w])_|(?<!\\)_(?!\w)/.test(line);
}

/**
 * A single printable ASCII character: it cannot be a line break, a mention or an emoji, so typing it can skip their checks.
 * @internal
 */
function isPlainAsciiInsert(payload: string): boolean {
  if (payload.length !== 1) return false;
  const code = payload.charCodeAt(0);
  return code >= 0x20 && code < 0x7f;
}

/**
 * Whether the character before the caret can finish a Markdown shortcut: a trigger of an inline one, or a space after the
 * start of a block one. The checks Lexical's own update listener makes (a collapsed selection in a text node the update
 * changed) are left to it.
 * @internal
 */
function mayTriggerMarkdownShortcut(editorState: EditorState, triggers: ReadonlySet<string | undefined>, blockStarts: readonly RegExp[]): boolean {
  return editorState.read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection) && endsMarkdownShortcut(selection, triggers, blockStarts);
  });
}

function endsMarkdownShortcut({ anchor }: RangeSelection, triggers: ReadonlySet<string | undefined>, blockStarts: readonly RegExp[]): boolean {
  const text = anchor.getNode().getTextContent();
  const last = text.charAt(anchor.offset - 1);
  return triggers.has(last) || (last === " " && blockStarts.some((start) => start.test(text)));
}

/**
 * Registers the Markdown shortcuts so a plain letter does not run their second editor update: they run only after a character that can finish one.
 * `onPending` is told true when one is about to run, and false as it does. `onSettled` is told once that update has reached the update listeners, or has changed nothing and so never will.
 * @internal
 */
function registerFastMarkdownShortcuts(editor: LexicalEditor, reading: Transformer[], onPending: (pending: boolean) => void, onSettled: () => void): () => void {
  // A text-match transformer with no trigger adds undefined, which no typed character is.
  const triggers = new Set<string | undefined>();
  const blockStarts: RegExp[] = [];
  for (const t of reading) {
    if (t.type === "text-format") triggers.add(t.tag.slice(-1));
    else if (t.type === "text-match") triggers.add(t.trigger);
    else blockStarts.push(t.type === "element" ? t.regExp : t.regExpStart);
  }
  const listen: LexicalEditor["registerUpdateListener"] = (listener) =>
    editor.registerUpdateListener((payload) => {
      if (mayTriggerMarkdownShortcut(payload.editorState, triggers, blockStarts)) listener(payload);
    });
  // registerMarkdownShortcuts reads only methods off the editor it is given (hasNode, isComposing, update and the two
  // register functions), each bound to the editor itself so the shortcuts' updates run on it.
  const update: LexicalEditor["update"] = (run) => {
    onPending(true);
    editor.update(() => {
      onPending(false);
      run();
      // Lexical commits this update in a microtask it queues after this one, so the second one here comes after the commit.
      // It drops an update that changed nothing without telling its listeners. Made to commit instead, that empty update
      // would end the undo step the typing is in.
      queueMicrotask(() => queueMicrotask(onSettled));
    });
  };
  const gated = new Proxy(editor, {
    get: (target, prop) => (prop === "registerUpdateListener" ? listen : prop === "update" ? update : Reflect.get(target, prop).bind(target)),
  });
  return registerMarkdownShortcuts(gated, reading);
}

// Fast path when every block is a plain ParagraphNode of unformatted TextNodes with no Markdown syntax: plain text and
// Markdown (and their character offsets) are identical, avoiding $convertToMarkdownString and scratch discrete updates.
function plainMarkdownIfSimple(editor: LexicalEditor): string | null {
  return editor.getEditorState().read(() => {
    const children = $getRoot().getChildren();
    let out = "";
    for (const [i, block] of children.entries()) {
      if (!$isParagraphNode(block)) return null;
      let line = "";
      for (const node of block.getChildren()) {
        if (!$isTextNode(node) || node.getFormat() !== 0) return null;
        const text = node.getTextContent();
        if (PLAIN_MARKDOWN_UNSAFE.test(text) && !literalBackslashLine(text)) return null;
        line += text;
      }
      line = line.replaceAll("\u200b", "");
      if (PLAIN_BLOCK_LINE.test(line)) return null;
      if (i > 0) out += "\n";
      out += line;
    }
    return out;
  });
}
const toMarkdown = (editor: LexicalEditor) => {
  const plain = plainMarkdownIfSimple(editor);
  // Stryker disable next-line ConditionalExpression: the conversion below reads the same text as the fast path, which only spares its work.
  if (plain !== null) return plain;
  return separateBlocks(unescapeSafeMarkText(editor.getEditorState().read(() => $convertToMarkdownString(transformers, undefined, true)).replaceAll("\u200b", "")));
};

// The editor's element answers as a textarea does, over the text without its marks, one line to each block, so Autocomplete finds a trigger at the caret and puts a pick in place of it.
const $isLeaf = (node: ElementNode) => !node.getChildren().some((child) => $isElementNode(child) && !child.isInline());
function $leaves(node: ElementNode): ElementNode[] {
  // Stryker disable next-line LogicalOperator,MethodExpression,ConditionalExpression: a block that is not a leaf holds only block children, so the filter keeps every child however it is written
  const blocks = node.getChildren().filter((child): child is ElementNode => $isElementNode(child) && !child.isInline());
  return blocks.flatMap((block) => ($isLeaf(block) ? [block] : $leaves(block)));
}
const $lengthBefore = (node: LexicalNode) => node.getPreviousSiblings().reduce((sum, sibling) => sum + sibling.getTextContentSize(), 0);
function $textOffset(node: LexicalNode, offset: number, type: "text" | "element"): number {
  const leaves = $leaves($getRoot());
  // Stryker disable next-line all: Lexical hands this shim element points only at offset 0 or at a line break, where both branches give the same sum
  let at = type === "text" ? offset : 0;
  // Stryker disable next-line all: an element point's offset is 0 here except beside a line break, which the element reduce and the fallback sum identically
  if (type === "element" && $isElementNode(node)) at = node.getChildren().slice(0, offset).reduce((sum, child) => sum + child.getTextContentSize(), 0);
  let cursor: LexicalNode | null = node;
  while (cursor && !leaves.some((candidate) => candidate.is(cursor))) {
    /* istanbul ignore else @preserve -- the loop ends at the root, so only the root lacks a parent and it stops the loop first */
    // Stryker disable next-line all: the root has no siblings, so $lengthBefore adds 0 for it
    if (cursor.getParent()) at += $lengthBefore(cursor);
    cursor = cursor.getParent();
  }
  const leaf = cursor as ElementNode | null;
  let start = 0;
  for (const candidate of leaves) {
    if (candidate.is(leaf)) return start + at;
    start += candidate.getTextContentSize() + 1;
  }
  /* istanbul ignore next @preserve -- unreachable: the point's leaf is always among the leaves */
  // Stryker disable next-line all: every point's leaf is in the leaves, so the loop returns before this fallback
  return start - 1 < 0 ? 0 : start - 1;
}
function $pointAt(element: ElementNode, offset: number): [LexicalNode, number, "text" | "element"] {
  let left = offset;
  const children = element.getChildren();
  for (const [index, child] of children.entries()) {
    const size = child.getTextContentSize();
    // Stryker disable next-line EqualityOperator: at left === size the next child, or the trailing point, gives the same position
    const fits = left <= size;
    if ($isDecoratorNode(child)) {
      // An emoji or a mention has no text point: the caret goes before it, or after it when the offset is past its text.
      // Stryker disable next-line EqualityOperator,StringLiteral: at left === size the next child gives the same position, and the point's kind is read only as "text"
      if (left <= size) return [element, left === size ? index + 1 : index, "element"];
    // Stryker disable next-line all: equivalent: a line break child has size 1 and the text branch would give the same offset
    } else if ($isLineBreakNode(child)) {
      // Stryker disable next-line all: equivalent: past offset 0 the loop continues to the same point
      if (left === 0) return [element, index, "element"];
    } else if (fits) {
      return $isElementNode(child) ? $pointAt(child, left) : [child, left, "text"];
    }
    left -= size;
  }
  // Stryker disable next-line all: the trailing point is reached only for a block ending in a line break, and its type is read back identically
  return [element, children.length, "element"];
}
// Stryker disable next-line StringLiteral: no test carries a zero-width mark, so the constant only matters to the editor's own caret marks
const MARK = "\u200b";
// Stryker disable next-line StringLiteral: no test puts a zero-width mark in the text, so what replaces it is never read
const withoutMarks = (text: string) => text.replaceAll(MARK, "");
type Point = readonly [key: string, offset: number, type: "text" | "element"];
// Where the text, without its marks, has the offset `clean`, as a point in a leaf.
function $pointOfText(clean: number): [LexicalNode, number, "text" | "element"] {
  const leaves = $leaves($getRoot());
  const raw = leaves.map((leaf) => leaf.getTextContent()).join("\n");
  let index = 0;
  // Stryker disable next-line all: the offset past the end of the raw text is clamped by the loop bound either way
  for (let seen = 0; seen < clean && index < raw.length; index++) /* istanbul ignore else @preserve -- no test text holds a zero-width mark */ if (raw[index] !== MARK) seen++;
  let from = 0;
  for (const leaf of leaves) {
    const size = leaf.getTextContentSize();
    if (index <= from + size) return $pointAt(leaf, index - from);
    from += size + 1;
  }
  /* istanbul ignore next @preserve -- unreachable: every offset lies within some leaf */
  // Stryker disable next-line all: every offset is within some leaf, so the fallback is unreachable
  return $pointAt(leaves.at(-1)!, leaves.at(-1)!.getTextContentSize());
}
function $selectText(cleanStart: number, cleanEnd: number) {
  const selection = $createRangeSelection();
  const [anchorNode, anchorOffset, anchorType] = $pointOfText(cleanStart);
  const [focusNode, focusOffset, focusType] = $pointOfText(cleanEnd);
  selection.anchor.set(anchorNode.getKey(), anchorOffset, anchorType);
  selection.focus.set(focusNode.getKey(), focusOffset, focusType);
  $setSelection(selection);
}

// The line breaks, words and pictures of a block, in order, with a link's own among them.
const $inlines = (node: LexicalNode): LexicalNode[] => ($isElementNode(node) ? node.getChildren().flatMap($inlines) : [node]);

// Puts an empty text node at a point. It takes no room in the text, and stays between the same two characters while the
// blocks around it split, move and join. Lexical drops it, and moves a selection on it to its neighbour, when it is removed.
function $markPoint({ key, offset, type }: { key: NodeKey; offset: number; type: "text" | "element" }): TextNode {
  // Stryker disable next-line StringLiteral: words in the marks would go again with them, and until then both offsets would count them alike.
  const mark = $createTextNode("");
  const node = $getNodeByKey(key)!;
  if (type === "element") (node as ElementNode).splice(offset, 0, [mark]);
  else if (offset === 0) node.insertBefore(mark);
  else (node as TextNode).splitText(offset)[0]!.insertAfter(mark);
  return mark;
}

// The blocks that have any of the text between two offsets.
function $blocksBetween(from: number, to: number): ElementNode[] {
  let at = 0;
  return $leaves($getRoot()).filter((leaf) => {
    const begin = at;
    const end = begin + leaf.getTextContentSize();
    at = end + 1;
    return begin <= to && end >= from;
  });
}

// Splits the block with a line break at this offset of the text into two there. Between two blocks, or past either end, there is none.
function $splitLineAt(offset: number, splits: (leaf: ElementNode) => boolean) {
  let at = 0;
  for (const leaf of $leaves($getRoot())) {
    for (const node of $inlines(leaf)) {
      if (at === offset && $isLineBreakNode(node) && splits(leaf)) {
        const parent = node.getParentOrThrow();
        // Both halves of a code block keep all of its opening line, part of which `$splitNode` leaves off the second.
        if ($isCodeNode(parent)) {
          const second = $copyNode(parent, true);
          parent.insertAfter(second);
          second.append(...node.getNextSiblings());
        } else $splitNode(parent, node.getIndexWithinParent());
        node.remove();
        // A link that began with the break has no words left before it.
        if ($isLinkNode(parent) && parent.isEmpty()) parent.remove();
        return;
      }
      at += node.getTextContentSize();
    }
    at++;
  }
}

const $written = (transformer: TextMatchTransformer, node: LexicalNode) => transformer.export!(node, () => "", String);

// Code shows its text as it is, so a link, a mention or a picture becomes the Markdown it is sent as, and formats come off.
function $toLiteral(node: LexicalNode) {
  if ($isLinkNode(node)) {
    const words = node.getChildren();
    const address = $written(LINK, node)!.slice("[".length);
    for (const part of [$createTextNode("["), ...words, $createTextNode(address)]) node.insertBefore(part);
    node.remove();
    words.forEach($toLiteral);
  } else if ($isTextNode(node)) {
    node.setFormat(0);
  } else if (!$isLineBreakNode(node) && !(node instanceof PictureNode && /^(?:blob|data):/.test(node.__src))) {
    // The address of a picture that is still only in this browser says nothing as text: `$movePicturesOut` keeps it a picture.
    node.replace($createTextNode($written(MENTION, node) ?? $written(PICTURE, node) ?? node.getTextContent()));
  }
}

const $isPicture = (node: LexicalNode): node is PictureNode => node instanceof PictureNode;
const $isPictureLine = (block: ElementNode) => !block.isEmpty() && block.getChildren().every($isPicture);

// Code is sent as its text alone, so the pictures in it move to a line below. Those that were in the draft before go straight
// under it, ahead of what followed them. One added to the code goes after the pictures already below it.
function $movePicturesOut(code: ElementNode, isAdded: (picture: PictureNode) => boolean) {
  const pictures = $inlines(code).filter($isPicture);
  const added = pictures.filter(isAdded);
  const moved = pictures.filter((picture) => !added.includes(picture));
  pictures.forEach((picture) => picture.remove());
  if (moved.length > 0) code.insertAfter($createParagraphNode().append(...moved));
  if (added.length === 0) return;
  // A draft that is read back in has a blank line between the code and its pictures.
  let line: ElementNode | undefined;
  for (let next: LexicalNode | null = code.getNextSibling(); next && $isParagraphNode(next) && ($isBlank(next) || $isPictureLine(next)); next = next.getNextSibling()) {
    if ($isPictureLine(next)) line = next;
  }
  if (line) line.append(...added);
  else code.insertAfter($createParagraphNode().append(...added));
}

function $joinBlocks(block: ElementNode, next: ElementNode): ElementNode {
  block.append($createLineBreakNode(), ...next.getChildren());
  next.remove();
  return block;
}

// Puts the lines the selection touches in a quote or a code block, or takes them out when each is in one already.
function $toggleBlock(selection: RangeSelection, format: "quote" | "codeBlock") {
  const quoting = format === "quote";
  const isBlock: (node: LexicalNode | null | undefined) => node is ElementNode = quoting ? $isQuoteNode : $isCodeNode;
  const backward = selection.isBackward();
  const [first, last] = backward ? [selection.focus, selection.anchor] : [selection.anchor, selection.focus];
  // Marking the end moves no point before it, but Lexical may move the selection's own points as nodes go in, so the start is copied.
  const early = { key: first.key, offset: first.offset, type: first.type };
  const end = $markPoint(last);
  const start = $markPoint(early);

  // A block's lines are parted by line break nodes where they were typed, and by "\n" inside a text node where they came in with the Markdown.
  for (const node of $getRoot().getAllTextNodes()) {
    const lines = node.getTextContent().split("\n");
    // Stryker disable next-line ConditionalExpression: a text of one line would only be replaced with its copy; this spares it.
    if (lines.length === 1) continue;
    for (const [index, line] of lines.entries()) {
      if (index > 0) node.insertBefore($createLineBreakNode());
      node.insertBefore($copyNode(node).setTextContent(line));
    }
    node.remove();
  }

  const text = $leaves($getRoot()).map((leaf) => leaf.getTextContent()).join("\n");
  // Stryker disable next-line StringLiteral: a mark is asked for its own offset 0, which is 0 whatever the kind of the point.
  const [startAt, endAt] = [$textOffset(start, 0, "text"), $textOffset(end, 0, "text")];
  const from = text.slice(0, startAt).lastIndexOf("\n") + 1;
  // A selection that ends at the start of a line doesn't touch that line.
  const to = `${text}\n`.indexOf("\n", Math.max(startAt, endAt - 1));
  const remove = $blocksBetween(from, to).every(isBlock);
  // A list item goes in whole, as it does when a list changes, so no line of it is left behind with a marker of its own.
  for (const offset of [to, from - 1]) $splitLineAt(offset, (leaf) => remove || !(isBlock(leaf) || $isListItemNode(leaf)));

  const $made = quoting ? $createQuoteNode : () => $createCodeNode();
  const touched = $blocksBetween(from, to);
  const there = touched.filter(isBlock).map((leaf) => leaf.getKey());
  const lines = ($getRoot().getChildren() as ElementNode[]).flatMap((block) => (touched.some((leaf) => block.isParentOf(leaf)) ? $draftLines(block) : [{ block, depth: 0, number: 1 }]));
  $rebuildLists(lines, ({ block, list }) => (touched.some((leaf) => leaf.is(block)) ? undefined : list), $made, selection);

  let whole: ElementNode | null = null;
  const coded: ElementNode[] = [];
  for (const leaf of $blocksBetween(from, to)) {
    if (!remove && !quoting && there.includes(leaf.getKey())) {
      // Code that was there keeps its language, so the lines around it go into blocks of their own.
      whole = null;
      continue;
    }
    if (remove) {
      leaf.replace($createParagraphNode(), true);
      continue;
    }
    const inBlock: boolean = isBlock(leaf);
    const made: ElementNode = inBlock ? leaf : leaf.replace($made(), true);
    if (!quoting) made.getChildren().forEach($toLiteral);
    // Quotes one after the other are sent as one, so they are shown as one.
    const before: LexicalNode | null = quoting ? made.getPreviousSibling() : whole;
    whole = isBlock(before) ? $joinBlocks(before, made) : made;
    if (!quoting) coded.push(whole);
  }
  const after = whole?.getNextSibling();
  if (quoting && whole && isBlock(after)) $joinBlocks(whole, after);
  coded.forEach((code) => $movePicturesOut(code, () => false));

  const [anchor, focus] = backward ? [end, start] : [start, end];
  selection.anchor.set(anchor.getKey(), 0, "text");
  selection.focus.set(focus.getKey(), 0, "text");
  // Code shows no marks, so what is typed in it next has none.
  if (!quoting) selection.format = 0;
  // Lexical puts a copy in the selection's place each time it replaces a block, so it is given this one back.
  $setSelection(selection);
  // The later mark goes last: beside a picture or a mention a point counts the nodes before it, and the start's mark is one of them.
  start.remove();
  // Stryker disable next-line CallExpression: Lexical drops an empty text node by itself as the update ends.
  end.remove();
}

// The selection the person has: the page's when it is inside the editor, else the editor's own.
function $currentSelection(editor: LexicalEditor) {
  const dom = window.getSelection();
  // Stryker disable next-line OptionalChaining: the root element is set for as long as the editor is mounted, so the guard cannot see null
  return dom && editor.getRootElement()?.contains(dom.anchorNode) ? $createRangeSelectionFromDom(dom, editor) : $getSelection();
}
const $plainValue = () => withoutMarks($leaves($getRoot()).map((leaf) => leaf.getTextContent()).join("\n"));
function readPlainValue(editor: LexicalEditor): string {
  return editor.read($plainValue);
}
function readControl(editor: LexicalEditor) {
  return editor.read(() => {
    const leaves = $leaves($getRoot());
    const raw = leaves.map((leaf) => leaf.getTextContent()).join("\n");
    const value = withoutMarks(raw);
    const selection = $currentSelection(editor);
    if (!$isRangeSelection(selection)) return { value, start: value.length, end: value.length };
    const a = withoutMarks(raw.slice(0, $textOffset(selection.anchor.getNode(), selection.anchor.offset, selection.anchor.type))).length;
    const b = withoutMarks(raw.slice(0, $textOffset(selection.focus.getNode(), selection.focus.offset, selection.focus.type))).length;
    return { value, start: Math.min(a, b), end: Math.max(a, b) };
  });
}

// Where the Markdown has a point of the editor's text: a caret mark is put there in a copy of the editor, and the Markdown is written with it in.
function markdownIndex(scratch: LexicalEditor, state: EditorState, [key, offset, type]: Point): number {
  scratch.setEditorState(state);
  scratch.update(
    () => {
      const node = $getNodeByKey(key)!;
      if (type === "text") (node as TextNode).spliceText(offset, 0, CARET);
      else (node as ElementNode).splice(offset, 0, [$createTextNode(CARET)]);
    },
    { discrete: true },
  );
  return toMarkdown(scratch).indexOf(CARET);
}
// The last text offset whose point is at or before the Markdown offset `target`: a place among Markdown marks is the point just inside them.
function textOffsetOf(editor: LexicalEditor, scratch: LexicalEditor, target: number): number {
  const plain = plainMarkdownIfSimple(editor);
  if (plain !== null) return Math.min(Math.max(target, 0), plain.length);
  const state = editor.getEditorState();
  let low = 0;
  let high = readControl(editor).value.length;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    const point = editor.read((): Point => {
      const [node, offset, type] = $pointOfText(mid);
      return [node.getKey(), offset, type];
    });
    if (markdownIndex(scratch, state, point) <= target) low = mid;
    else high = mid - 1;
  }
  return low;
}
// The Markdown, with the selection's ends as offsets into it.
function readMarkdownControl(editor: LexicalEditor, scratch: LexicalEditor, value: string) {
  if (plainMarkdownIfSimple(editor) !== null) return readControl(editor);
  const points = editor.read((): Point[] | undefined => {
    const selection = $currentSelection(editor);
    return $isRangeSelection(selection) ? [selection.anchor, selection.focus].map((point): Point => [point.key, point.offset, point.type]) : undefined;
  });
  if (!points) return { value, start: value.length, end: value.length };
  const state = editor.getEditorState();
  const [anchor, focus] = points as [Point, Point];
  const a = markdownIndex(scratch, state, anchor);
  const b = anchor[0] === focus[0] && anchor[1] === focus[1] ? a : markdownIndex(scratch, state, focus);
  return { value, start: Math.min(a, b), end: Math.max(a, b) };
}

// The marks' looks, by tone: a tint and a line under the run, dotted for most and dashed for the two that warn, so colour is not the only sign of a mark.
const markTones = {
  primary: "bg-primary/10 border-primary border-dotted",
  secondary: "bg-muted border-muted-foreground border-dotted",
  success: "bg-success/10 border-success border-dotted",
  destructive: "border-destructive border-dashed",
  warning: "border-warning border-dashed",
} as const;
interface MarkBox {
  tone: keyof typeof markTones;
  left: number;
  top: number;
  width: number;
  height: number;
}
// The Text node a leaf's DOM element actually holds: a code-formatted leaf nests its text inside an extra wrapper element.
function domTextNode(dom: Node): Text {
  let node = dom;
  while (node.nodeType !== Node.TEXT_NODE) node = node.firstChild!;
  return node as Text;
}
// Where the DOM has the text offset `clean`.
function domPoint(editor: LexicalEditor, clean: number): [Node, number] {
  return editor.read(() => {
    const [node, offset, type] = $pointOfText(clean);
    const dom = editor.getElementByKey(node.getKey())!;
    return type === "text" ? [domTextNode(dom), offset] : [dom, offset];
  });
}
// The lines of text, and the emoji pictures, a range holds. Its own client rects also hold the box of each element it
// wholly holds, as wide as the editor: a blank line's paragraph, a list and its items, which would mark the empty space
// beside and between the words.
function textRects(range: Range): DOMRect[] {
  const root = range.commonAncestorContainer;
  if (root.nodeType === Node.TEXT_NODE) return [...range.getClientRects()];
  const rects: DOMRect[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => (node.nodeType === Node.TEXT_NODE || node.nodeName === "IMG" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const part = document.createRange();
    part.selectNode(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    rects.push(...part.getClientRects());
  }
  return rects;
}
// The boxes that cover the marked runs, placed from the top left of `frame`.
function measureMarks(editor: LexicalEditor, scratch: LexicalEditor, frame: HTMLElement, marks: readonly TextAreaHighlight[]): MarkBox[] {
  const origin = frame.getBoundingClientRect();
  const boxes: MarkBox[] = [];
  for (const mark of marks) {
    const range = document.createRange();
    range.setStart(...domPoint(editor, textOffsetOf(editor, scratch, mark.start)));
    range.setEnd(...domPoint(editor, textOffsetOf(editor, scratch, mark.end)));
    const seen = new Set<string>();
    for (const rect of textRects(range)) {
      const at = `${rect.left},${rect.top},${rect.width},${rect.height}`;
      if (rect.width === 0 || seen.has(at)) continue;
      seen.add(at);
      boxes.push({ tone: highlightTone(mark) as keyof typeof markTones, left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height });
    }
  }
  return boxes;
}
/**
 * The editor of Composer's `format="rich"`: binds Lexical to the contenteditable box Composer draws, which then reads
 * and writes light Markdown.
 *
 * @internal
 */
function RichEditor({ conversation, acceptPicture, onPicturesChange, value, onValueChange, disabled, readOnly, onKeyDown, enterSends, composedRef, handleRef, rootRef, frameRef, keysRef, plainPasteRef, marksId, onEmptyChange, onDescribedChange, markdownOffsets, catalogue, highlights, onHighlightsChange, pasteText }: RichEditorProps): JSX.Element {
  const editorRef = useRef<LexicalEditor | null>(null);
  const shownConversation = useRef(conversation);
  // The Markdown the editor holds, and the callbacks as of the last render, which its listeners read.
  const held = useRef(value);
  const report = useRef(onValueChange);
  useEffect(() => {
    report.current = onValueChange;
  });
  // The marks that fit the text now: new `highlights` are taken as given, and when the text changes they move with it.
  const marksKey = highlightsKey(highlights);
  // Stryker disable next-line ObjectLiteral: a start with no key matches nothing, so the first render fills it in the same way before anything is drawn.
  const [track, setTrack] = useState(() => ({ key: marksKey, text: value, ranges: normalizeHighlights(highlights, value.length), moved: false }));
  let ranges = track.ranges;
  if (track.key !== marksKey || track.text !== value) {
    const same = track.key === marksKey;
    ranges = same ? moveHighlights(track.ranges, track.text, value, null) : normalizeHighlights(highlights, value.length);
    setTrack({ key: marksKey, text: value, ranges, moved: same && highlightsKey(ranges) !== highlightsKey(track.ranges) });
  }
  const marksChange = useRef(onHighlightsChange);
  useEffect(() => {
    marksChange.current = onHighlightsChange;
  });
  useEffect(() => {
    if (track.moved) marksChange.current?.(track.ranges);
  }, [track]);
  // ⌘K over words that aren't an address asks for one in the editor's own popover: the selection it links, and the address typed.
  const [linking, setLinking] = useState<(LinkAsk & { original: string; range: Range }) | null>(null);
  const linkAnchor = useRef<HTMLSpanElement>(null);
  // Where the link field opens, and the selected words it leaves marked, from the frame's top left.
  const [linkPlace, setLinkPlace] = useState<{ anchor: LinkBox; words: LinkBox[] }>();
  // A link popover open for the last conversation's words closes with it.
  const [linkConversation, setLinkConversation] = useState(conversation);
  if (linkConversation !== conversation) {
    setLinkConversation(conversation);
    setLinking(null);
  }
  const linkingRange = linking?.range;
  useLayoutEffect(() => {
    if (!linkingRange) return;
    const frame = frameRef.current!;
    const root = rootRef.current!;
    const viewport = window.visualViewport!;
    const measure = () => {
      const origin = frame.getBoundingClientRect();
      const box = root.getBoundingClientRect();
      // Only what shows: the draft scrolls inside the box, and the box may be partly scrolled off the page or out of a panel.
      let top = viewport.offsetTop;
      let bottom = top + viewport.height;
      for (let around: HTMLElement | null = root; around && around !== document.body; around = around.parentElement) {
        if (getComputedStyle(around).overflowY === "visible") continue;
        const edges = around.getBoundingClientRect();
        top = Math.max(top, edges.top);
        bottom = Math.min(bottom, edges.bottom);
      }
      const shown = (rects: DOMRect[]): LinkBox[] =>
        rects
          .map((rect) => {
            const from = Math.max(rect.top, top);
            return { x: rect.left - origin.left, y: from - origin.top, width: rect.width, height: Math.max(0, Math.min(rect.bottom, bottom) - from) };
          })
          .filter((rect) => rect.height);
      const words = linkingRange.collapsed ? [] : shown(textRects(linkingRange));
      const [anchor] = [...words, ...shown([linkingRange.getBoundingClientRect(), box]), { x: 0, y: 0, width: origin.width, height: origin.height }];
      setLinkPlace({ anchor: anchor!, words });
    };
    // Stryker disable next-line CallExpression: the observer reports the frame's size as soon as it observes it, which measures once more.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    // Any scroller, the box's own included: a scroll doesn't bubble, but it is captured on its way down.
    document.addEventListener("scroll", measure, true);
    // The on-screen keyboard changes what shows of the page, and panning a zoomed page moves it.
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    // Stryker disable next-line BlockStatement: what is measured after the link field has closed is not drawn.
    return () => {
      // Stryker disable next-line CallExpression: what is measured after the link field has closed is not drawn.
      observer.disconnect();
      // Stryker disable next-line CallExpression,StringLiteral,BooleanLiteral: what is measured after the link field has closed is not drawn.
      document.removeEventListener("scroll", measure, true);
      // Stryker disable next-line CallExpression,StringLiteral: what is measured after the link field has closed is not drawn.
      viewport.removeEventListener("resize", measure);
      // Stryker disable next-line CallExpression,StringLiteral: what is measured after the link field has closed is not drawn.
      viewport.removeEventListener("scroll", measure);
    };
  }, [linkingRange, frameRef, rootRef]);
  const linkHref = linking ? safeHref(linking.address) : undefined;
  // Back to the words with the caret where it was, the link added or not. With no words to wrap (the caret alone asked),
  // the typed address becomes the new link's own text instead.
  // Cancelling (no address, not unlinking) leaves an existing link as it was.
  const endLinking = (href: string | undefined, label?: string, unlink = false) => {
    const { selection } = linking!;
    const editing = linking!.existing && (!!href || unlink);
    const collapsed = selection.isCollapsed();
    setLinking(null);
    editorRef.current!.update(() => {
      // Stryker disable next-line CallExpression: a test's popover never moves the real document selection away from the editor, so skipping the restore reads the same selection either way; a person who tabbed to the popover's own field would lose their place without it.
      $setSelection(selection.clone());
      if (editing) {
        const link = $linkOfSelection(selection);
        // Stryker disable next-line ConditionalExpression: a selection whose nodes are still there still sits in the link the popover opened in (a value swapped in meanwhile builds new nodes, and reading the old ones throws first); the guard only narrows the type.
        /* istanbul ignore if @preserve -- the link the popover opened in is still under its selection; the guard only narrows the type */
        if (!link) return;
        if (!href) return void $toggleLink(null);
        link.setURL(href);
        // New words take the first word's formatting.
        if (label && label !== link.getTextContent()) {
          const [first, ...rest] = link.getAllTextNodes();
          first!.setTextContent(label);
          rest.forEach((node) => node.remove());
        }
        return;
      }
      if (!href) return;
      if (!collapsed) {
        if (label && label !== selection.getTextContent()) {
          const link = $createLinkNode(href);
          link.append($createTextNode(label));
          $getSelection()!.insertNodes([link]);
          return;
        }
        $toggleLink(href);
        return;
      }
      const current = $getSelection();
      // Stryker disable next-line ConditionalExpression: current is $getSelection() right after $setSelection(selection.clone())
      // set that very RangeSelection, so it is always one here; the guard only narrows its type for insertNodes below.
      /* istanbul ignore if @preserve -- current is the RangeSelection $setSelection just set; the guard only narrows the type */
      if (!$isRangeSelection(current)) return;
      const link = $createLinkNode(href);
      link.append($createTextNode(label || href));
      current.insertNodes([link]);
    },
    // Stryker disable next-line ObjectLiteral,BooleanLiteral: discrete only forces this update's DOM reconciliation to flush before the function returns; a test that reads the result afterwards, as every one here does, cannot tell a flushed render from a microtask-later one apart.
    { discrete: true });
    // Stryker disable next-line ObjectLiteral,BooleanLiteral,CallExpression: jsdom and Chromium's headless layout have nothing to scroll to keep in place and nowhere else for focus to land, so a test cannot tell this call, preventScroll or its absence apart; a long composer keeps the page where it was and the caret's affordance in view with it.
    rootRef.current!.focus({ preventScroll: true });
  };
  // Stryker disable next-line ArrayDeclaration: the first measure replaces whatever the boxes start as, before a test or a person reads the layer (the effect that measures runs as the box mounts).
  const [boxes, setBoxes] = useState<MarkBox[]>([]);
  const rangesKey = highlightsKey(ranges);
  const marksDescription = describeHighlights(value, ranges);
  const described = useRef(onDescribedChange);
  useLayoutEffect(() => {
    described.current(marksDescription !== "");
  }, [marksDescription]);
  // A press places the caret where it lands; any other way in puts it at the end.
  const pressed = useRef(false);
  // Escape gives the next Tab back to moving focus (KEY_TAB_COMMAND below).
  // Stryker disable next-line BooleanLiteral: the editor's focus clears it before any key can read it.
  const tabLeaves = useRef(false);
  const inMarkdown = useRef(markdownOffsets);
  useEffect(() => {
    inMarkdown.current = markdownOffsets;
  });
  const emoji = useRef(catalogue);
  const readingRef = useRef<Transformer[]>(transformers);
  const placeRef = useRef<((offset: number) => number) | null>(null);
  const pasting = useRef(pasteText);
  const accepting = useRef(acceptPicture);
  const picturesReport = useRef(onPicturesChange);
  const lastPictures = useRef<string | null>(null);
  // The blob addresses made here, given back when the box leaves the page.
  const madeRef = useRef(new Set<string>());
  const sendsOnEnter = useRef(enterSends);
  useEffect(() => {
    emoji.current = catalogue;
    pasting.current = pasteText;
    accepting.current = acceptPicture;
    picturesReport.current = onPicturesChange;
    sendsOnEnter.current = enterSends;
  });
  const showEmpty = useRef(onEmptyChange);
  // Stryker disable next-line BlockStatement,CallExpression: the box passes its state setter, which React keeps the same from render to render.
  useEffect(() => {
    showEmpty.current = onEmptyChange;
  });

  useEffect(() => {
    const editor = createEditor({
      // Stryker disable next-line StringLiteral: the namespace only labels the editor.
      namespace: "ouro-composer",
      nodes: NODES,
      // Lexical writes underline and strikethrough as classes only, and text that is bold and italic as a `<strong>` alone, so italic needs its class too.
      // A list keeps its bullets and numbers, which Tailwind's reset takes away from every ul and ol.
      // A link takes the accent and a soft underline, as Link does, not the browser's bare blue.
      theme: { code: "block", text: { italic: "italic", underline: "underline", strikethrough: "line-through", underlineStrikethrough: "underline line-through" }, list: { ul: "list-disc ps-5", ol: "list-decimal ps-5" }, link: "text-primary underline decoration-current/40 decoration-1 underline-offset-4" },
      // Stryker disable next-line BlockStatement: Lexical reports an error only for a state it cannot reach from the commands under test.
      onError: /* istanbul ignore next @preserve -- Lexical reports an error only for a state the commands under test cannot reach. */ (error) => {
        throw error;
      },
    });
    const root = rootRef.current!;
    // What the person wrote in the box before the editor arrived, and where their caret is, read through the box's own
    // value and selection before the editor answers them; the editor draws its own lines in their place.
    const focused = document.activeElement === root;
    const typed = root as unknown as { value: string; selectionStart: number; selectionEnd: number };
    const before = focused
      ? { text: typed.value, start: typed.selectionStart, end: typed.selectionEnd }
      : { text: typed.value, start: 0, end: 0 };
    held.current = before.text;
    // Some sequences never fire compositionend after an input method commits a word (ourostack/ouro-ui#3843): a plain insertText while composition is still open is the only other signal that word landed, so a later Enter's stale isComposing is not trusted past it.
    let composing = false;
    const compositionStart = () => {
      composing = true;
      composedRef.current = false;
    };
    const compositionEnd = () => {
      composing = false;
    };
    const committedWithoutEnd = (event: Event) => {
      const { inputType } = event as InputEvent;
      if (composing && (inputType === "insertText" || inputType === "insertReplacementText")) composedRef.current = true;
    };
    root.addEventListener("compositionstart", compositionStart);
    root.addEventListener("compositionend", compositionEnd);
    root.addEventListener("beforeinput", committedWithoutEnd);
    // What reads Markdown in, which turns a token into the emoji's picture when the catalogue lists it.
    const reading = [emojiTransformer(() => emoji.current), ...transformers];
    readingRef.current = reading;
    // Puts each image file in at the caret, or at `point` for a drop, after the app has had its say.
    const made = madeRef.current;
    // Pictures go in one at a time, in the order they came, though reading each one's size takes a while.
    let adding = Promise.resolve();
    const addPictures = (files: File[], point?: { x: number; y: number }) => (adding = adding.then(() => addPicturesInTurn(files, point)));
    const addPicturesInTurn = async (files: File[], point?: { x: number; y: number }) => {
      for (const file of files) {
        const verdict = (await accepting.current?.(file)) ?? true;
        if (verdict === false) continue;
        let src = verdict;
        if (src === true) {
          src = URL.createObjectURL(file);
          made.add(src);
        }
        // Its size, read from the file before it goes in, so the box draws it in its own shape and the Markdown keeps it.
        const size = await pictureSize(file);
        const id = `picture-${pictureCount++}`;
        editor.update(
          () => {
            if (point) {
              const range = document.caretPositionFromPoint?.(point.x, point.y);
              const dom = window.getSelection();
              if (range && dom) {
                dom.setBaseAndExtent(range.offsetNode, range.offset, range.offsetNode, range.offset);
                $setSelection($createRangeSelectionFromDom(dom, editor));
              } else $setSelection(null);
              point = undefined;
            }
            const selection = $getSelection();
            const at = $isRangeSelection(selection) ? selection : $getRoot().selectEnd();
            at.insertNodes([new PictureNode(id, src as string, "", file, size)]);
          },
        );
      }
    };
    const dropPictures = (event: DragEvent) => {
      const files = [...(event.dataTransfer?.files ?? [])].filter((file) => file.type.startsWith("image/"));
      if (files.length === 0) return;
      event.preventDefault();
      void addPictures(files, { x: event.clientX, y: event.clientY });
    };
    const overPictures = (event: DragEvent) => {
      if ([...(event.dataTransfer?.items ?? [])].some((item) => item.type.startsWith("image/"))) event.preventDefault();
    };
    root.addEventListener("drop", dropPictures);
    root.addEventListener("dragover", overPictures);
    editorRef.current = editor;
    // A copy of the editor that Markdown offsets are worked out in, made when first asked.
    let scratch: LexicalEditor | undefined;
    // Stryker disable next-line ObjectLiteral,StringLiteral,BlockStatement: the copy only receives the editor's own state and writes a mark into it, so its options, namespace and error handler are never read
    const copy = () => (scratch ??= createEditor({ namespace: "ouro-composer-offsets", nodes: NODES, onError: /* istanbul ignore next @preserve -- the copy only writes text into states that already hold */ (error) => { throw error; } }));
    // Value reads depend only on the Lexical editor state and format mode; keeping them separate from selectionStart/selectionEnd
    // avoids calling window.getSelection() (which forces synchronous layout on a dirty DOM) or running scratch markdown offset passes.
    let lastMarkdown: { state: EditorState; value: string } | undefined;
    const readMarkdown = () => {
      const state = editor.getEditorState();
      if (lastMarkdown && lastMarkdown.state === state) return lastMarkdown.value;
      const value = toMarkdown(editor);
      lastMarkdown = { state, value };
      return value;
    };
    let lastPlain: { state: EditorState; value: string } | undefined;
    const readValue = () => {
      if (inMarkdown.current) return readMarkdown();
      const state = editor.getEditorState();
      if (lastPlain && lastPlain.state === state) return lastPlain.value;
      const value = readPlainValue(editor);
      lastPlain = { state, value };
      return value;
    };
    // One editor state and one DOM selection read the same every time, and an app reads selectionStart and
    // selectionEnd one after another, as often as it likes on each key: each pair is read once.
    let last: { key: unknown[]; read: ReturnType<typeof readControl> } | undefined;
    const read = () => {
      // A document with a window always has a selection: getSelection is null only in a frame that has none.
      const { anchorNode, anchorOffset, focusNode, focusOffset } = window.getSelection()!;
      const key = [editor.getEditorState(), inMarkdown.current, anchorNode, anchorOffset, focusNode, focusOffset];
      const prior = last;
      if (prior && key.every((part, i) => part === prior.key[i])) return prior.read;
      last = { key, read: inMarkdown.current ? readMarkdownControl(editor, copy(), readMarkdown()) : readControl(editor) };
      // Stryker disable next-line ConditionalExpression: a Markdown box that stored this entry marks it plain, and the value read only reuses an entry of its own mode, so the store changes nothing it reads
      if (!inMarkdown.current) lastPlain = { state: key[0] as EditorState, value: last.read.value };
      return last.read;
    };
    // The text offset a Markdown offset stands at.
    const place = (offset: number) => (inMarkdown.current ? textOffsetOf(editor, copy(), offset) : offset);
    placeRef.current = place;
    // Puts Markdown in place of the Markdown between two offsets, and the caret after it.
    const putMarkdown = (text: string, start: number, end: number) => {
      const markdown = toMarkdown(editor);
      const [from, to] = [Math.min(Math.max(Math.min(start, end), 0), markdown.length), Math.min(Math.max(Math.max(start, end), 0), markdown.length)];
      editor.update(() => $fromMarkdown(markdown.slice(0, from) + text + markdown.slice(to), reading, undefined, true), { discrete: true });
      const at = textOffsetOf(editor, copy(), from + text.length);
      // Stryker disable next-line ObjectLiteral,BooleanLiteral: the caret is placed in the same task either way, so only when it is drawn differs
      editor.update(() => $selectText(at, at), { discrete: true });
    };
    const unbindControl = bindRichControl(root, {
      readValue,
      readSelection: read,
      setSelectionRange: (_root, start: number, end: number) => {
        const [from, to] = [place(start), place(end)];
        editor.update(() => $selectText(from, to), { discrete: true });
      },
      setRangeText: (_root, text: string, start: number, end: number) => {
        if (inMarkdown.current) {
          if (root.getAttribute("contenteditable") !== "true") return;
          putMarkdown(text, start, end);
          return;
        }
        editor.update(
          () => {
            $selectText(start, end);
            const selection = $getSelection();
            /* istanbul ignore else @preserve -- $selectText has just made a range selection */
            // Stryker disable next-line ConditionalExpression: $selectText has just made a range selection, so the guard only narrows the type
            if ($isRangeSelection(selection)) selection.insertText(text);
          },
          // Stryker disable next-line ObjectLiteral,BooleanLiteral: editor.read, which value and the offsets use, sees a pending update as an applied one
          { discrete: true },
        );
      },
    });
    // Brings the line the caret is on inside the box's padding, once the page has laid it out.
    let revealFrame = 0;
    const revealCaret = () => {
      // Stryker disable next-line CallExpression: a second reveal in the same frame finds the caret already in view and moves nothing; dropping the first only spares its work.
      cancelAnimationFrame(revealFrame);
      revealFrame = requestAnimationFrame(() => {
        if (root.scrollHeight <= root.clientHeight) return;
        const selection = document.getSelection()!;
        if (document.activeElement !== root || !selection.isCollapsed || !root.contains(selection.focusNode)) return;
        const caret = selection.getRangeAt(0).getBoundingClientRect();
        // A caret in an empty line has no box of its own to measure.
        if (!caret.height) return;
        const box = root.getBoundingClientRect();
        const style = getComputedStyle(root);
        const above = Math.ceil(box.top + parseFloat(style.paddingTop) - caret.top);
        const below = Math.ceil(caret.bottom - box.bottom + parseFloat(style.paddingBottom));
        root.scrollTop += Math.max(below, 0) - Math.max(above, 0);
      });
    };
    const viewport = new ResizeObserver(revealCaret);
    viewport.observe(root);
    // Tab is how a person moves on, and the browser moves focus for it, except where formatting expects it: a list item
    // nests under the one before it (Shift+Tab brings a nested one back out), and a code block indents its line (Shift+Tab
    // takes a tab back off). Where there is nothing to nest or take off, focus moves. Option+Tab, which Safari moves focus
    // with while its keyboard setting is off, is Tab here too; Ctrl+Tab and Command+Tab are the browser's and the system's.
    // After Escape, Tab moves focus whatever the caret is in.
    // Leaves the event alone where focus should move; prevents it where the key nests, indents or takes an indent off.
    const onTab = (event: globalThis.KeyboardEvent): void => {
      // Focus leaves, and coming back to the editor (FOCUS_COMMAND below) arms Tab to indent again.
      if (tabLeaves.current) return;
      // Stryker disable next-line OptionalChaining,LogicalOperator: a key reaches the editor only while it has a selection, which holds a node.
      const node: LexicalNode = $getSelection()?.getNodes()[0] ?? /* istanbul ignore next @preserve -- a key reaches the editor only while it has a selection */ $getRoot();
      const item = $findMatchingParent(node, $isListItemNode);
      if (item) {
        const nests = event.shiftKey ? item.getParents().filter($isListNode).length > 1 : item.getPreviousSibling() !== null;
        if (!nests) return;
        event.preventDefault();
        editor.dispatchCommand(event.shiftKey ? OUTDENT_CONTENT_COMMAND : INDENT_CONTENT_COMMAND, undefined);
        return;
      }
      const code = $findMatchingParent(node, $isCodeNode);
      if (!code) return;
      if (!event.shiftKey) {
        event.preventDefault();
        // A tab of its own, as the Markdown reads one in, in every engine.
        ($getSelection() as RangeSelection).insertNodes([$createTabNode()]);
        return;
      }
      if ($outdentCaretLine($getSelection() as RangeSelection, code)) event.preventDefault();
    };
    // Stryker disable next-line BooleanLiteral: nothing reports before the root is attached, as the first state carries the synced tag, so the start value is never read
    let attaching = false;
    // A typed character that starts a Markdown shortcut is reported once, with what the shortcut makes of it. Reported on its
    // own first, it could come back as the value after the shortcut had run, and the box would read it in and lose the caret.
    let shortcutPending = false;
    let unreported: { markdown: string; hadInput: boolean } | null = null;
    const tell = (markdown: string, announced: boolean) => {
      held.current = markdown;
      report.current(markdown);
      if (!announced) root.dispatchEvent(new InputEvent("input", { bubbles: true }));
    };
    const tellUnreported = () => {
      if (!unreported) return;
      const { markdown, hadInput: announced } = unreported;
      unreported = null;
      tell(markdown, announced);
    };
    const stops = [
      registerRichText(editor),
      editor.registerNodeTransform(CodeNode, (code) => $movePicturesOut(code, (picture) => $getNodeByKey(picture.getKey(), editor.getEditorState()) === null)),
      registerHistory(editor, createEmptyHistoryState(), 300),
      registerList(editor),
      registerFastMarkdownShortcuts(editor, reading, (pending) => void (shortcutPending = pending), tellUnreported),
      // A selectionchange gives the caret the format of the text it sits in, unless it comes within 200 ms of the editor placing the caret with a format of its own. A loaded page reports it later, and the plain caret a typed-out **bold** leaves at the bold's end turned bold, taking the next words with it (ourostack/ouro-ui#6054). So a selectionchange that leaves the selection where it was keeps its format, however late it comes.
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          // The editor's own updates notify this command too, and a format command at the caret must keep its change.
          // Stryker disable next-line BooleanLiteral: no other handler of this command is registered on the editor, so whether this one stops the chain changes nothing.
          if (window.event?.type !== "selectionchange") return false;
          const selection = $getSelection();
          const before = $getPreviousSelection();
          if ($isRangeSelection(selection) && $isRangeSelection(before)) {
            const kept = selection.clone();
            kept.format = before.format;
            kept.style = before.style;
            if (kept.is(before)) {
              selection.format = before.format;
              selection.style = before.style;
            }
          }
          // Stryker disable next-line BooleanLiteral: no other handler of this command is registered on the editor, so whether this one stops the chain changes nothing.
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      // An emoji the system inserts goes in as its picture, with the token that stands for it as its text.
      editor.registerCommand(
        CONTROLLED_TEXT_INSERTION_COMMAND,
        (payload) => {
          // A key at a time hands over a string; a composition, a drop or a paste hands over the
          // native event instead, and is left to Lexical's own insertion, which this line's test covers.
          const selection = $getSelection();
          if (typeof payload !== "string" || !$isRangeSelection(selection)) return false;
          const plainAscii = isPlainAsciiInsert(payload);
          const normalized = plainAscii ? payload : normalizeLineBreaks(payload);
          const hasEmoji = !plainAscii && emoji.current ? splitEmojiText(normalized, emoji.current).some((part) => typeof part !== "string") : false;
          // Plain typing (no emoji, no line break) is handed back to Lexical, whose own insertion of the same text is identical.
          if (plainAscii || (!hasEmoji && !normalized.includes("\n"))) {
            // The first letter fits on an empty box: keep Lexical's selection update without measuring every ancestor to scroll it.
            if (held.current === "") $addUpdateTag(SKIP_SCROLL_INTO_VIEW_TAG);
            return false;
          }
          // A line dictation or an input method delivers whole, unlike a key at a time, keeps its line break the way a plain-text paste does: as raw text, not spliced into a text node where it would be lost to whitespace collapsing.
          $insertWithEmoji(selection, normalized, emoji.current, (run) => selection.insertRawText(run));
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      // Where Enter sends, Shift+Enter is how a block goes on: a list starts its next item, a code block its next line, a plain line a new paragraph, and a quote stays on one line until an empty one leaves it. Where it doesn't, Enter goes on with the block and Shift+Enter is a line break.
      editor.registerCommand(INSERT_LINE_BREAK_COMMAND, () => sendsOnEnter.current && leaveOrContinueBlock(editor), COMMAND_PRIORITY_HIGH),
      // Escape is not a request to leave the box: Lexical would blur it, which drops a keyboard person's place. It does
      // give the next Tab back to moving focus, wherever the caret is, so a list or a code block never traps the keyboard.
      editor.registerCommand(
        KEY_ESCAPE_COMMAND,
        () => {
          tabLeaves.current = true;
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      // Any other key ends that: the person is writing again.
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event) => {
          if (event.key === "Tab" && event.altKey && !event.ctrlKey && !event.metaKey) {
            onTab(event);
            // Stryker disable next-line BooleanLiteral: Lexical reads no Tab with Option held, so nothing runs after this either way.
            return true;
          }
          if (!keepsTabLeaving.has(event.key)) tabLeaves.current = false;
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      // What the handler returns only decides whether rich text's own Tab handler, which moves no caret, runs after it.
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (event) => {
          onTab(event);
          // Stryker disable next-line BooleanLiteral: rich text's own Tab handler only closes a format trigger, which no Tab here leaves open.
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      // A caret is placed only when the box takes focus, so that loading it never moves focus.
      editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          const placed = pressed.current;
          pressed.current = false;
          // Stryker disable next-line ConditionalExpression: a press puts the caret where it landed after this focus, over the end-of-text caret.
          if (!placed) {
            // A discrete update after the focus settles; a plain one lets two editors focused in one tick take focus from each other every frame.
            queueMicrotask(() => {
              // Stryker disable next-line ObjectLiteral,BooleanLiteral: discrete only changes whether the selection's DOM update flushes before this returns; the focus-settling test sees the same final state, and the flush difference shows only in WebKit.
              if (document.activeElement === editor.getRootElement()) editor.update(() => $getRoot().selectEnd(), { discrete: true });
            });
          }
          tabLeaves.current = false;
          // Stryker disable next-line BooleanLiteral: no other focus handler is registered, so whether this one stops the chain changes nothing.
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      // A paste goes through the allowlist; ⌘⇧V, and a clipboard with no formatting, paste the text alone. A web address pasted over a selection makes the selection a link.
      editor.registerCommand(
        PASTE_COMMAND,
        (event) => {
          const data = (event as ClipboardEvent).clipboardData;
          const plain = plainPasteRef.current;
          plainPasteRef.current = false;
          const selection = $getSelection();
          // Stryker disable next-line BooleanLiteral: with no clipboard text or caret, the handlers after this one have nothing to insert either way.
          if (!data || !$isRangeSelection(selection)) return false;
          event.preventDefault();
          const files = plain ? [] : [...data.files].filter((file) => file.type.startsWith("image/"));
          if (files.length > 0) {
            void addPictures(files);
            return true;
          }
          const given = plain ? undefined : pasting.current?.(data);
          if (given !== undefined) {
            // The Markdown goes in once this update has ended, as the editorRef's setRangeText puts it in.
            queueMicrotask(() => {
              const { start, end } = readMarkdownControl(editor, copy(), readMarkdown());
              putMarkdown(given, start, end);
            });
            return true;
          }
          const text = normalizeLineBreaks(data.getData("text/plain"));
          const html = plain ? "" : data.getData("text/html");
          $insertHtmlOrText(selection, html, text, emoji.current);
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      // Lexical handles some keys in beforeinput and lets the browser insert others: only the former need a synthetic input event.
      editor.registerCommand(
        INPUT_COMMAND,
        () => {
          $addUpdateTag(hadInput);
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerUpdateListener(({ tags, dirtyElements, dirtyLeaves }) => {
        revealCaret();
        // Stryker disable next-line ConditionalExpression,BooleanLiteral: a move of the caret alone leaves the Markdown as held, the empty state as shown and the pictures as reported, so the lines below end with the same page whether or not they run; the guard only spares their work.
        if (!dirtyElements.size && !dirtyLeaves.size) return;
        const markdown = readMarkdown();
        showEmpty.current(markdown === "");
        if (picturesReport.current) {
          const pictures = editor.getEditorState().read(() => $nodesOfType(PictureNode).map((node) => ({ id: node.__id, src: node.__src, alt: node.__alt, file: node.__file })));
          const key = JSON.stringify(pictures.map(({ id, src, alt }) => [id, src, alt]));
          if (key !== lastPictures.current) {
            lastPictures.current = key;
            picturesReport.current(pictures);
          }
        }
        const waited = unreported;
        unreported = null;
        if (attaching || tags.has(synced) || markdown === held.current) return;
        if (shortcutPending) {
          unreported = { markdown, hadInput: tags.has(hadInput) };
          return;
        }
        // The browser's own input event stands for the typed text, not for what a shortcut made of it.
        tell(markdown, tags.has(hadInput) || (waited !== null && waited.hadInput && waited.markdown === markdown));
      }),
    ];
    editor.update(
      () => {
        $fromMarkdown(held.current, reading, undefined, true);
      },
      // Stryker disable next-line ObjectLiteral,ArrayDeclaration,StringLiteral,BooleanLiteral: the history keeps nothing for the update that fills an empty editor, so no test can tell its tag, and an update that waits a microtask instead of running at once shows the same content by the time a test or a person looks.
      // A box the person isn't in keeps out of the page's selection, which would move focus into it.
      { tag: focused ? [synced, "history-merge"] : [synced, "history-merge", SKIP_DOM_SELECTION_TAG], discrete: true },
    );
    // Attach the DOM root after initial markdown state is built so Lexical's initial update never calls window.getSelection() on a dirty DOM (forcing synchronous layout on mount/reveal).
    // Stryker disable next-line BooleanLiteral: the editor's own listener sees no change while the root attaches to a state it already holds, so this guard is never read
    attaching = true;
    try {
      editor.setRootElement(root);
    } finally {
      attaching = false;
    }
    if (focused) {
      const [from, to] = [textOffsetOf(editor, copy(), before.start), textOffsetOf(editor, copy(), before.end)];
      // Stryker disable next-line ObjectLiteral,BooleanLiteral: a selection that waits a microtask is in place before the person's next key or a test's next read.
      editor.update(() => $selectText(from, to), { discrete: true });
    }
    // Words typed in the box before the editor bound, which the box has reported already unless the app's value is behind.
    if (held.current !== value) report.current(held.current);
    // Stryker disable next-line BlockStatement: nothing is left on the page to read once the box has gone.
    return () => {
      // Stryker disable next-line BlockStatement,ArrowFunction,CallExpression: the cleanup runs as the box leaves the page, where nothing is left to read.
      stops.forEach((stop) => stop());
      // Stryker disable next-line CallExpression: the box has left the page, so there is no size left to follow.
      viewport.disconnect();
      // Stryker disable next-line CallExpression: a frame that runs after the box has left finds focus elsewhere and moves nothing.
      cancelAnimationFrame(revealFrame);
      root.removeEventListener("compositionstart", compositionStart);
      root.removeEventListener("compositionend", compositionEnd);
      root.removeEventListener("beforeinput", committedWithoutEnd);
      root.removeEventListener("drop", dropPictures);
      root.removeEventListener("dragover", overPictures);
      made.forEach((src) => URL.revokeObjectURL(src));
      // Stryker disable next-line CallExpression: the editor is dropped with the box, so the cleared root is never read.
      editor.setRootElement(null);
      unbindControl();
      editorRef.current = null;
      keysRef.current = null;
      placeRef.current = null;
    };
  }, MOUNT_ONLY); // eslint-disable-line react-hooks/exhaustive-deps

  // The boxes over the marked runs, measured from the editor once it exists and again as its text, size or scroll change.
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: with no ranges the measure yields no boxes, and the layer is not drawn for none either way.
    if (ranges.length === 0) return;
    const editor = editorRef.current!;
    const root = rootRef.current!;
    // Stryker disable next-line StringLiteral,BlockStatement: the copy's namespace is never read, and its onError only receives the editor's own states.
    const scratch = createEditor({ namespace: "ouro-composer-marks", nodes: NODES, onError: /* istanbul ignore next @preserve -- the copy only receives the editor's own states */ (error) => { throw error; } });
    const measure = () => {
      const frame = frameRef.current;
      // Stryker disable next-line ConditionalExpression,BlockStatement: the box's own cleanup clears its root, and that update arrives after the frame is gone.
      if (frame) setBoxes(measureMarks(editor, scratch, frame, ranges));
    };
    // Stryker disable next-line CallExpression: the observer reports the box's size as soon as it observes it, which measures once more.
    measure();
    const stop = editor.registerUpdateListener(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    root.addEventListener("scroll", measure);
    return () => {
      stop();
      observer.disconnect();
      root.removeEventListener("scroll", measure);
    };
  }, [rangesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A value the app sets, such as the empty one after a send, replaces what the editor holds.
  // No dependency array: a controlled parent can re-render with the same value after an editor mutation
  // (e.g. rejecting an edit or batching "" -> text -> "" on send), where [value] skips syncing Lexical back.
  useLayoutEffect(() => {
    const editor = editorRef.current;
    const switched = conversation !== shownConversation.current;
    shownConversation.current = conversation;
    // Under React <Activity>, revealing a hidden composer runs layout effects before the passive mount effect re-binds Lexical.
    if (!editor) return;
    if (value !== held.current) {
      held.current = value;
      const focused = document.activeElement === editor.getRootElement();
      // Where the person's caret or selection is, in the box's own words, to keep if the value reads back as the same words.
      const kept = focused && !switched ? readControl(editor) : null;
      editor.update(
        () => {
          // Stryker disable next-line ConditionalExpression,StringLiteral: an empty value converts to the same empty paragraph either way; this only spares the conversion.
          if (value === "") {
            const root = $getRoot();
            const line = root.getFirstChild();
            const selection = $getSelection();
            // Removing the only text leaf leaves the native caret where it was; replacing the paragraph makes Lexical set the selection again, laying out the new message mid-commit.
            if (!switched && !editor.isComposing() && root.getChildrenSize() === 1 && $isParagraphNode(line) &&
                !line.getFormat() && !line.getIndent() && !line.getTextFormat() && !line.getTextStyle() &&
                $isRangeSelection(selection) && selection.isCollapsed() && !selection.format && !selection.style) {
              line.clear().setDirection(null).selectStart();
              $addUpdateTag(SKIP_DOM_SELECTION_TAG);
              return;
            }
            root.clear().append($createParagraphNode());
          } else {
            $fromMarkdown(value, readingRef.current, undefined, true);
            // The same words in other Markdown (a saved draft's escapes) leave the caret or selection where the person had it.
            if (kept?.value === $plainValue()) {
              $selectText(kept.start, kept.end);
              return;
            }
          }
          // Stryker disable next-line ConditionalExpression: the conversion leaves the caret at the end already.
          if (focused) $getRoot().selectEnd();
        },
        // A box the person isn't in keeps out of the page's selection, which would move focus into it: an app's draft written
        // while the person is in a dialog or another field leaves them there. Clearing to empty needs no scrollIntoViewIfNeeded
        // ancestor geometry walk (which forces style/layout on every send).
        // Stryker disable next-line ObjectLiteral,ArrayDeclaration,StringLiteral,BooleanLiteral: the held-Markdown guard in the update listener already keeps an app-set value from being reported or undone.
        { tag: focused ? (value === "" ? [synced, "history-merge", SKIP_SCROLL_INTO_VIEW_TAG] : [synced, "history-merge"]) : [synced, "history-merge", SKIP_DOM_SELECTION_TAG], discrete: true },
      );
    }
    if (switched) editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
  });

  useEffect(() => {
    editorRef.current!.setEditable(!disabled && !readOnly);
  }, [disabled, readOnly]);

  const focus = () => {
    const root = rootRef.current!;
    // After Enter sends, focus is already in the editor; skipping the redundant discrete selectEnd avoids forcing Lexical's scrollIntoView layout pass before the box clears.
    if (document.activeElement === root) return;
    const editor = editorRef.current!;
    // Stryker disable next-line ObjectLiteral,BooleanLiteral,ArrowFunction,CallExpression: the focus call below puts the caret at the end through the focus command, and this update only moves it there sooner.
    editor.update(() => $getRoot().selectEnd(), { discrete: true });
    // Stryker disable next-line ObjectLiteral,BooleanLiteral,CallExpression: setting the selection in the update above already focuses the box, so this call only adds the no-scroll option; scrolling on focus is the browser's, which a test cannot tell from the caret moving.
    root.focus({ preventScroll: true });
  };
  const openLink = () => {
    const native = document.getSelection()!;
    const range = native.rangeCount ? native.getRangeAt(0).cloneRange() : document.createRange();
    if (!rootRef.current!.contains(range.commonAncestorContainer)) {
      range.selectNodeContents(rootRef.current!);
      range.collapse();
    }
    let ask: LinkAsk | null = null;
    // Stryker disable next-line ObjectLiteral,BooleanLiteral: the updater runs synchronously either way, so `ask` holds its answer by the next line regardless; discrete only changes when the resulting render flushes, which a test polling for the popover afterwards cannot tell apart.
    editorRef.current!.update(() => void (ask = toggleLinkOfSelection()), { discrete: true });
    const asked = ask as LinkAsk | null;
    if (!asked) return;
    const show = () => setLinking({ ...asked, original: asked.label, range });
    if (LinkForm) return show();
    // Asked before the popover's code arrived: it opens then, unless the person has typed, moved the caret, left or changed conversation meanwhile (two empty drafts share an editor state).
    const editor = editorRef.current!;
    const at = editor.getEditorState();
    const asking = shownConversation.current;
    void loadLinkForm(() => {
      if (shownConversation.current === asking && editor.getEditorState() === at && document.activeElement === rootRef.current) show();
    });
  };
  // Stryker disable next-line ArrayDeclaration: a constant dependency runs the effect once, as an empty list does.
  useEffect(() => void loadLinkForm(), []);
  const pasteHtml = (html: string, text: string) => {
    editorRef.current!.update(
      () => {
        const selection = $getSelection();
        $insertHtmlOrText($isRangeSelection(selection) ? selection : $getRoot().selectEnd(), html, text, emoji.current);
      },
      // Stryker disable next-line ObjectLiteral,BooleanLiteral: discrete only flushes the DOM synchronously; a test polling for the pasted Markdown sees the same content either way.
      { discrete: true },
    );
  };
  // The box hands the editor its keys and presses first, once the editor has bound to it.
  useEffect(() => {
    keysRef.current = {
      // A press places the caret where it lands, after the focus that would put it at the end.
      // Stryker disable next-line BlockStatement: a press places its own caret after focus, so the flag only spares the end-of-text one.
      pointerDown: () => {
        // Stryker disable next-line BooleanLiteral: a press places its own caret after focus, so the flag only spares the end-of-text one.
        pressed.current = true;
      },
      // The box calls this in its capture phase, before the editor's own listener, so a key the composer takes never reaches it.
      keyDown: (event) => {
        const mod = event.metaKey || event.ctrlKey;
        if (mod && event.shiftKey && !event.altKey && event.key.toLowerCase() === "v") plainPasteRef.current = true;
        if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k" && !readOnly) {
          event.preventDefault();
          openLink();
        }
        onKeyDown(event);
        if (event.defaultPrevented) event.stopPropagation();
      },
    };
  });

  useImperativeHandle(handleRef, () => ({
    format: (format, range) => {
      if (readOnly) return;
      if (format === "link") {
        openLink();
        return;
      }
      if (format === "bullets" || format === "numbers") {
        editorRef.current!.update(() => $toggleList(format === "bullets" ? "bullet" : "number"));
        return;
      }
      if (format === "quote" || format === "codeBlock") {
        const selected = range && ([placeRef.current!(range.start), placeRef.current!(range.end)] as const);
        editorRef.current!.update(() => {
          if (selected) $selectText(...selected);
          $toggleBlock($rangeOrEnd(), format);
          if (selected) {
            // The range is what was typed since the format was asked for, so the caret goes on from its end.
            const { anchor, focus } = $rangeOrEnd();
            anchor.set(focus.key, focus.offset, focus.type);
          }
          // Its own step to undo, even straight after typing.
        }, { discrete: true, tag: "history-push" });
        return;
      }
      const command = markCommands[format];
      if (range) {
        const [from, to] = [placeRef.current!(range.start), placeRef.current!(range.end)];
        editorRef.current!.update(
          () => {
            $selectText(from, to);
            const selection = $getSelection();
            /* istanbul ignore else @preserve -- $selectText has just made a range selection */
            // Stryker disable next-line ConditionalExpression: $selectText has just made a range selection, so the guard only narrows the type
            if ($isRangeSelection(selection)) selection.formatText(command);
          },
          // Stryker disable next-line ObjectLiteral,BooleanLiteral: the update below runs in the same task, and any read after sees the formatted text either way.
          { discrete: true },
        );
        editorRef.current!.update(
          () => {
            const selection = $getSelection();
            /* istanbul ignore else @preserve -- the update above left a range selection */
            // Stryker disable next-line ConditionalExpression: the update above left a range selection, so the guard only narrows the type
            if ($isRangeSelection(selection)) {
              const end = selection.focus;
              selection.anchor.set(end.key, end.offset, end.type);
              const node = end.getNode();
              /* istanbul ignore else @preserve -- formatting a non-empty text range ends in a TextNode */
              // Stryker disable next-line ConditionalExpression: formatting a non-empty text range ends in a TextNode, so the guard only narrows the type
              if ($isTextNode(node)) selection.format = node.getFormat();
            }
          },
          // Stryker disable next-line ObjectLiteral,BooleanLiteral: a selection that waits a microtask is in place before the person's next key or a test's next read.
          { discrete: true },
        );
        return;
      }
      editorRef.current!.dispatchCommand(FORMAT_TEXT_COMMAND, command);
    },
    insert: (text, options) => {
      if (readOnly) return;
      if (options?.format === "markdown") {
        editorRef.current!.update(() => {
          const selection = $rangeOrEnd().clone();
          const fragment = $createParagraphNode();
          $fromMarkdown(text, readingRef.current, fragment, true);
          const blocks = fragment.getChildren();
          const only = blocks[0];
          const nodes = blocks.length === 1 && $isParagraphNode(only) ? only.getChildren() : blocks;
          $setSelection(selection);
          selection.insertNodes(nodes);
        });
        return;
      }
      editorRef.current!.update(() => {
        $insertWithEmoji($rangeOrEnd(), text, emoji.current);
      });
    },
    focus,
    openLink,
    pasteHtml,
  }));

  // The box, its placeholder and its form field are Composer's, drawn before this module arrives; the editor adds the marks
  // over the text, their description and the link popover.
  return (
    <>
      {ranges.length > 0 && boxes.length > 0 && (
        <div aria-hidden="true" data-slot="composer-marks" data-ouro-composer-marks="" className="pointer-events-none absolute inset-0 overflow-hidden">
          {boxes.map((box, index) => (
            <span key={index} data-slot="composer-mark" data-ouro-highlight={box.tone} style={{ left: box.left, top: box.top, width: box.width, height: box.height }} className={cn("absolute rounded-xs border-b-2 forced-colors:border-[CanvasText]", markTones[box.tone])} />
          ))}
        </div>
      )}
      {marksDescription && (
        <span id={marksId} hidden>
          {marksDescription}
        </span>
      )}
      {linking && linkPlace && (
        <>
          <span ref={linkAnchor} aria-hidden="true" data-slot="composer-link-anchor" data-ouro-composer-link-anchor="" className="pointer-events-none absolute" style={{ left: linkPlace.anchor.x, top: linkPlace.anchor.y, width: linkPlace.anchor.width, height: linkPlace.anchor.height }} />
          {linkPlace.words.length > 0 && (
            <div aria-hidden="true" data-slot="composer-link-selection" data-ouro-composer-link-selection="" className="pointer-events-none absolute inset-0 overflow-hidden">
              {linkPlace.words.map((rect, index) => <span key={index} data-slot="composer-link-selection-rect" className="absolute bg-primary/10" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }} />)}
            </div>
          )}
        </>
      )}
      {linking && LinkForm && linkPlace && (
        <LinkForm
          ask={linking}
          href={linkHref}
          anchor={linkAnchor}
          onChange={(change) => setLinking({ ...linking, ...change })}
          onEnd={endLinking}
        />
      )}
    </>
  );
}
