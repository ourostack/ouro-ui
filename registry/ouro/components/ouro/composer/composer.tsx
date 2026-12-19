"use client";

import "@/registry/ouro/lib/ouro/last-input";
import { Children, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ClipboardEvent, FocusEventHandler, FormEventHandler, HTMLAttributes, JSX, KeyboardEvent, MouseEvent, ReactElement, ReactNode, Ref, RefObject, TextareaHTMLAttributes } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import type { RichEditor, RichEditorHandle, RichEditorProps, RichKeys } from "@/registry/ouro/components/ouro/composer/composer-parts";
import { bindRichControl, composerDrafts, composerShortcuts, drawPicture, formatEdit, isApple, loadRich, markFormats, pictureMarkdown, pressed, readPictureSource, richEditorModule, richShortcuts, type RichControl } from "@/registry/ouro/components/ouro/composer/composer-styles";
import type { EmojiCatalogue } from "@/registry/ouro/components/ouro/emoji/emoji";
import { emojiTextToTokens } from "@/registry/ouro/components/ouro/emoji/emoji-styles";
import { Kbd } from "@/registry/ouro/components/ouro/kbd/kbd";
import { TextArea, type TextAreaHighlight } from "@/registry/ouro/components/ouro/text-field/text-area";
import { describeHighlights, normalizeHighlights } from "@/registry/ouro/components/ouro/text-field/text-area-styles";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { insertText } from "@/registry/ouro/lib/ouro/insert-text";
import { ariaKeyShortcuts } from "@/registry/ouro/lib/ouro/key-shortcuts";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { useResize, type ResizeRange } from "@/registry/ouro/lib/ouro/use-resize";
import { rubberband, spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { attachRef, useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { usePlatform } from "@/registry/ouro/lib/ouro/use-platform";

/** What sent the message: the Enter key in the box, or a press of the send button. */
export type ComposerSendEvent = KeyboardEvent<HTMLTextAreaElement | HTMLDivElement> | MouseEvent<HTMLButtonElement>;

/**
 * What the bubbling `ouro-composer-move` event carries while the box expands or collapses, so the
 * surroundings can follow on transforms: a thread that makes room, a header that keeps its place.
 * Listen on the composer's root or above; use `playing` to know when the move is over.
 *
 * @example
 * element.addEventListener("ouro-composer-move", (event) => {
 *   const { from, to, playing } = (event as CustomEvent<ComposerMove>).detail;
 * });
 */
export interface ComposerMove {
  /** The height the box showed when the move began, in pixels. */
  from: number;
  /** The height it ends at, in pixels. */
  to: number;
  /** Settles when the move has ended or the box has expanded or collapsed again and cut it short. */
  playing: Promise<void>;
}

/** The message a reply quotes, for Composer's `quote`: who wrote it and a line of what they wrote. */
export interface ComposerQuote {
  /** Who wrote the quoted message: "Ana Lind", or "You". */
  author: string;
  /**
   * What they wrote, or its start. One line shows, cut with an ellipsis.
   * @claim "One line shows, cut with" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > shows the quote inside the frame above the text: a bar, the author in semibold and the excerpt on one line, cut with an ellipsis)
   */
  excerpt: string;
  /**
   * What the quote shows in place of `author`, when plain text cannot draw it: a name with its
   * emoji as pictures (`<EmojiText text={name} catalogue={catalogue} />`). `author` stays the
   * name in the remove button's and screen readers' words.
   *
   * @claim "What the quote shows in place of `author`" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > shows authorContent and excerptContent in place of the author and the excerpt, while screen readers hear the text)
   */
  authorContent?: ReactNode;
  /**
   * What the quote shows in place of `excerpt`, when plain text cannot draw it: the line with its
   * emoji as pictures (`<EmojiText text={line} catalogue={catalogue} />`), on one line, cut with an
   * ellipsis. `excerpt` stays what screen readers hear.
   *
   * @claim "What the quote shows in place of `excerpt`" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > shows authorContent and excerptContent in place of the author and the excerpt, while screen readers hear the text)
   */
  excerptContent?: ReactNode;
  /** The author's picture, before the name: an `Avatar` element, `<Avatar name="Ana" src={url} alt="" size="xs" />`. */
  avatar?: ReactElement | undefined;
  /** Removes the quote: called by the remove button, and by Escape while the box is empty. Set `quote` to `undefined` in it. */
  onRemove: () => void;
  /** Makes the quote a button that shows the quoted message, as by scrolling to it. */
  onActivate?: (() => void) | undefined;
  /** What screen readers hear in place of the author's name, before the excerpt. @default `Quoting ${author}` */
  label?: string | undefined;
  /** The remove button's name, which its tooltip shows too. @default `Remove quote from ${author}` */
  removeLabel?: string | undefined;
}

/**
 * A format Composer applies to the selected text, as light Markdown: `bold` (`**`), `italic`
 * (`_`), `underline` (`++`), `strike` (`~~`) and `code` (a backtick) wrap it in marks, `bullets`,
 * `numbers` and `quote` mark its lines, and `codeBlock` fences them.
 */
export type ComposerFormat = "bold" | "italic" | "underline" | "strike" | "code" | "bullets" | "numbers" | "quote" | "codeBlock";

/** What an app's formatting bar, emoji button or link dialog changes the text with: `editorRef`. */
export interface ComposerEditor {
  /** Applies a format to the selection, or takes it away when the selection has it already. */
  format: (format: ComposerFormat) => void;
  /** Puts text in place of the selection, or at the caret: an emoji, a link. */
  insert: (text: string) => void;
}

/** A picture in a rich Composer's text: pasted or dropped at the caret, or read in from `![alt](src)`. */
export interface ComposerPicture {
  /** Names the picture while it is in the box; it does not reach the Markdown. */
  id: string;
  /** The address the picture draws from and the Markdown writes, without the Markdown's size hint (`#ouro=1200x800`). */
  src: string;
  /** What a screen reader says of the picture; empty reads as "picture". */
  alt: string;
  /** The file the person pasted or dropped, for an app that uploads it. Absent for a picture read in from Markdown. */
  file?: File | undefined;
}

/** The props Composer adds to the `<textarea>` attributes it passes through. */
export interface ComposerOwnProps {
  /**
   * What the message box is for, read as its name: "Message Mia", "Reply in thread". Required:
   * the box shows `placeholder`, which is not a label.
   */
  label: string;
  /**
   * Called with the text when the person sends: Enter in the box (see `sendOn`) or the send
   * button. The event says which, and `event.isTrusted` that a person did it. It is not called
   * while the text is blank (unless there are `attachments`), while `sending`, or with
   * `sendDisabledReason` set. Without `value`, the box clears after it.
   */
  onSend: (text: string, event: ComposerSendEvent) => void;
  /** The text, for a controlled composer; pair it with `onValueChange`, and clear it yourself once the message is sent. */
  value?: string | undefined;
  /** The starting text, for an uncontrolled composer, which clears itself after a send. */
  defaultValue?: string | undefined;
  /**
   * Which conversation this box writes to, such as its id. An uncontrolled composer keeps the unsent draft of a conversation in
   * memory, so it is back when the person returns, and shows `defaultValue` for one with no draft; it holds a bounded number of
   * drafts, and a controlled one is the app's to keep and reset.
   *
   * @claim "An uncontrolled composer keeps the unsent draft of a conversation in memory, so it is back when the person returns, and shows `defaultValue` for one with no draft; it holds a bounded number of drafts, and a controlled one is the app's to keep and reset." registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer drafts > gives a draft back when the person returns to its conversation)
   */
  conversation?: string | undefined;
  /** Called with the new text when it changes. */
  onValueChange?: ((value: string) => void) | undefined;
  /** An example of what to write, shown on the first line while the box is empty. */
  placeholder?: string | undefined;
  /**
   * Which key sends. `enter`: Enter sends and Shift+Enter starts a new line, as chat apps do.
   * `mod-enter`: Ctrl+Enter (Command+Enter on a Mac) sends and Enter starts a new line, for
   * long messages. Enter never sends while an input method is composing a word or while a
   * suggestion list (`Autocomplete`) is open, and an `expanded` composer sends on Ctrl+Enter.
   * @default "enter"
   * @claim "Enter never sends while an input" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer > never sends on the Enter that ends a word an input method is composing)
   * @claim "Enter never sends while an input" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > never sends while a suggestion list is open, Ctrl+Enter included)
   * @claim "and an `expanded` composer sends on" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > starts a new line on Enter and sends on Ctrl+Enter or Command+Enter, whatever sendOn says)
   */
  sendOn?: "enter" | "mod-enter" | (string & { 'Use "enter" (Shift+Enter is a new line) or "mod-enter"': never }) | undefined;
  /** The send button's name, which its tooltip shows too. @default "Send" */
  sendLabel?: string | undefined;
  /** Draw `sendLabel` beside the send icon, on a solid button, for a message that is weighty to send, such as an email. The tooltip goes, since the label is on show. @default false */
  showSendLabel?: boolean | undefined;
  /** The send button's icon, for a box whose button doesn't send a new message (an edit's Save takes a check mark). @default a paper plane */
  sendIcon?: ReactNode | undefined;
  /** An answer is streaming: the button becomes Stop, enabled, and a press calls this. Enter still sends the next message. */
  onStop?: (() => void) | undefined;
  /** The Stop button's name, which its tooltip shows too. @default "Stop" */
  stopLabel?: string | undefined;
  /** The `aria-keyshortcuts` value of the Stop button, for a key the caller binds to the same stop. */
  stopKeys?: string | undefined;
  /** The message is on its way: the send button shows a spinner, and nothing more sends until it is done. */
  sending?: boolean | undefined;
  /** What screen readers hear when `sending` turns on. @default "Sending" */
  sendingLabel?: string | undefined;
  /** While `sending`, Return still calls `onSend`, for an app that queues the next message behind the one on its way; the button keeps its spinner. @default false */
  sendWhileSending?: boolean | undefined;
  /**
   * Sending is off, and why: "Sending is off while you review the draft". The person can still
   * write; the send button is disabled, the reason shows under the box and is read with it,
   * and pressing Enter says it again. `hideSendDisabledReason` leaves the line out.
   */
  sendDisabledReason?: string | undefined;
  /**
   * Keeps the `sendDisabledReason` line from being drawn under the box. Sending stays off, the
   * reason is still the box's description for screen readers, and Enter still says it. For two
   * composers side by side, so the reason shows under the one being written in only.
   * @claim "For two composers side by side" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer states > with hideSendDisabledReason, keeps the reason as the box's description and says it on Enter, but draws no line for it)
   */
  hideSendDisabledReason?: boolean | undefined;
  /** Disables the whole composer: the box and the send button. */
  disabled?: boolean | undefined;
  /**
   * Files waiting to go with the message, shown in a row inside the box under the text:
   * `Attachment` items with `onRemove`. Pass it only when there are some; with it, the
   * message can be sent without text.
   */
  attachments?: ReactNode;
  /** A name for the attachments row, for screen readers. @default "Attachments" */
  attachmentsLabel?: string | undefined;
  /**
   * The message this one replies to, shown inside the box above the text until it is sent or
   * removed: a bar, the author, a line of what they wrote and a remove button. Screen readers
   * hear it as part of the text's description. Escape in the empty box removes it, as the
   * remove button does, and that Escape goes no further, so a dialog around the composer stays
   * open. The quote fades in (opacity only, and not at all with reduced motion) and takes no
   * focus: focus stays in the box. It stays after a send, so clear it in `onSend`.
   *
   * @claim "Screen readers hear it as part" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > describes the text with the quote, so screen readers hear what the reply quotes)
   * @claim "Escape in the empty box removes" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > removes the quote on Escape while the box is empty, and that Escape goes no further)
   * @claim "Escape in the empty box removes" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > leaves Escape alone while the box has text, while an input method composes, or after the app's onKeyDown prevents it)
   * @claim "The quote fades in (opacity" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > fades in with opacity only, and not at all with reduced motion)
   * @claim "takes no focus: focus stays in" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > leaves focus in the box when a quote appears)
   * @claim "It stays after a send, so" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > stays after a send until the app clears it)
   */
  quote?: ComposerQuote | undefined;
  /** Buttons before the send button: emoji, attach a file, show formatting. Ouro `Button`s with `variant="plain"` and an `aria-label`. */
  actions?: ReactNode;
  /**
   * Tools shown above the text, inside the box: a formatting bar. In a composer that expands, it
   * shows only while expanded; otherwise pass it only while it should show.
   */
  toolbar?: ReactNode;
  /** A quiet line under the box, read as the text's description: what the marks mean, a character count. */
  description?: ReactNode;
  /**
   * A quiet line inside the box, above the text and the `toolbar`: what to know before writing, such as the status
   * messages of the people it goes to. It is part of the box, so a person's drag taller and an expand take it with them.
   */
  context?: ReactNode;
  /**
   * An image emoji catalogue. With it, an emoji typed into the box (from the system's emoji
   * panel, say) or pasted goes in as its `:shortcode:` token, the token `Autocomplete` and
   * `EmojiPicker` insert, so the text holds the catalogue's emoji only as tokens, which
   * `EmojiText` draws as its images. That includes an emoji joined from others and one with a
   * skin tone, which become the catalogue's emoji or tone for it; an emoji the catalogue does
   * not list stays as it is. The caret lands after what went in, and one undo takes it out.
   * In `format="rich"` the box draws a token as the emoji's picture and the value stays the token.
   *
   * @claim "goes in as its `:shortcode:` token" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer with a catalogue > puts a typed emoji in as its token, with the caret after it, in one step undo takes out)
   * @claim "or pasted goes in as its" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer with a catalogue > puts pasted emoji in as their tokens, including joined and toned ones, and leaves those it does not list)
   */
  catalogue?: EmojiCatalogue | undefined;
  /**
   * Ranges of the text to mark in place, as TextArea's `highlights`: words an assistant suggested, spelling notes. In `format="rich"` the ranges are indexes into the Markdown `value`, which the box marks over the formatted text.
   *
   * @example
   * ```tsx
   * <Composer label="Message" format="rich" defaultValue="Meet at noon" highlights={[{ start: 8, end: 12, label: "Suggested time" }]} />
   * ```
   */
  highlights?: readonly TextAreaHighlight[] | undefined;
  /** Called with the highlights moved to fit the text after the person edits it, as TextArea's; in rich mode the ranges stay Markdown indexes. */
  onHighlightsChange?: ((highlights: TextAreaHighlight[]) => void) | undefined;
  /**
   * The bigger box for a long message, as a chat app's format button opens: taller (`expandedRows`,
   * growing to `expandedMaxRows`), with the `toolbar`, and Enter starts a new line while Ctrl+Enter
   * (Command+Enter on a Mac) or the send button sends, whatever `sendOn` says. It is the same text
   * either way, and the caret stays where it was. ⌘⇧X (Ctrl+Shift+X off Apple platforms) expands and
   * collapses it, as in Teams, and the expand button's tooltip shows the key. Escape collapses it,
   * and that Escape goes no further. The box takes its new height at once and a clip over its frame opens or closes to it, its border and focus ring drawn whole
   * along the clip's edge in every frame, with the toolbar fading and sliding as it comes and goes; with reduced motion nothing is clipped and the toolbar only fades in.
   * While it runs the frame carries `data-ouro-moving`, and a bubbling `ouro-composer-move` event (`ComposerMove`) tells
   * the surroundings the heights it moves between.
   * Controlled; pair it with `onExpandedChange`, or use `defaultExpanded`.
   *
   * @claim "Enter starts a new line while" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > starts a new line on Enter and sends on Ctrl+Enter or Command+Enter, whatever sendOn says)
   * @claim "It is the same text either" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > keeps the text, focus and the caret when it expands and collapses)
   * @claim "expands and collapses it, as in Teams" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > expands and collapses on Command+Shift+X, and shows the key in the expand button's tooltip)
   * @claim "Escape collapses it, and that Escape" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > collapses on Escape, and that Escape goes no further)
   * @claim "The box takes its new height at once" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded motion > moves one way in steps the curve allows, with no layout of the page around it, and ends on one line)
   * @claim "its border and focus ring drawn whole along the clip's edge in every frame" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded motion > keeps its border and focus ring whole along the clip's edge in every frame of the move, both ways)
   * @claim "nothing is clipped and the toolbar only fades in" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded motion > only fades the toolbar in with reduced motion, on the ease-out token as an entry does, and clips nothing)
   */
  expanded?: boolean | undefined;
  /** Whether it starts expanded, for an uncontrolled composer that the expand button opens; `false` to start small. */
  defaultExpanded?: boolean | undefined;
  /**
   * Called when the person expands or collapses it: the expand button, or Escape. With it, or with
   * `defaultExpanded`, the expand button shows first among the actions.
   * @claim "With it, or with `defaultExpanded`, the" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > shows the expand button first among the actions, pressed while expanded, with the toolbar only while expanded)
   */
  onExpandedChange?: ((expanded: boolean) => void) | undefined;
  /** The expand button's name, which its tooltip shows too. @default "Expand" */
  expandLabel?: string | undefined;
  /** Lines the expanded box starts with. @default 6 */
  expandedRows?: number | undefined;
  /**
   * Lines the expanded box grows to before it scrolls, or fewer where 40% of the window's height holds fewer (see `rows`).
   * @default 20
   * @claim "or fewer where 40% of the window's height holds fewer" registry/ouro/components/ouro/composer/composer.height.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.height.test.tsx::Composer height > stops growing at a share of the window, under maxRows, then scrolls)
   */
  expandedMaxRows?: number | undefined;
  /**
   * Puts an edge along the box's top that the person drags, or reaches with the keyboard, to make the text taller: ArrowUp and
   * ArrowDown move it by a line, Home takes it to the `rows` height and End to its ceiling. It lands on whole lines, counts the
   * text's padding and border, and the box keeps the height after a send. Name it with `resizeLabel`, and keep the height with
   * `height` and `onHeightChange`, or start it with `defaultHeight`.
   * Dragged, the box follows the pointer between lines and gives less and less past its floor and ceiling, as a rubber band
   * does; let go, it springs to the whole lines it lands on, and with reduced motion it lands at once.
   * @claim "Dragged, the box follows the pointer between lines and gives less and less past its floor and ceiling" registry/ouro/components/ouro/composer/composer.resize.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.resize.test.tsx::Composer resizable edge spring > follows the pointer between whole lines, gives less and less past its ceiling and floor, and springs back to whole lines on release)
   * @claim "with reduced motion it lands at once" registry/ouro/components/ouro/composer/composer.resize.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.resize.test.tsx::Composer resizable edge spring > lands at once with reduced motion and from the keys, and a new drag takes the box from where a spring left it)
   *
   * @example
   * <Composer resizable resizeLabel="Resize the reply box" onHeightChange={(px) => save(px)} />
   */
  resizable?: boolean | undefined;
  /** The resize edge's name, read aloud. Use it with `resizable`. @default "Resize the message box" */
  resizeLabel?: string | undefined;
  /**
   * How tall the frame may be made, in px, read as a drag or a key starts. Use it with `resizable` where the room around the box
   * is the app's, such as a reply box that must leave a message showing above it. @default the larger of `maxRows`' height and a share of the window
   */
  tallest?: ((frame: HTMLElement) => number) | undefined;
  /**
   * The text's height in px, for a composer whose app keeps it; pair it with `onHeightChange`. `null` is the `rows` height.
   * It lands on the nearest whole line.
   */
  height?: number | null | undefined;
  /** The text's starting height in px, for a composer that keeps it itself. */
  defaultHeight?: number | null | undefined;
  /** Called when the person lets go of the edge, or presses a key on it, with the height the text holds in px, or `null` at the `rows` height. */
  onHeightChange?: ((height: number | null) => void) | undefined;
  /**
   * Lines the box starts with. How tall it gets from there:
   * - It grows a line at a time as the words wrap, and shrinks the same way as they are deleted or a send clears them. Each change
   *   eases the box's height over the base duration on the ease-out curve, its foot (the caret and the send button) still, so
   *   the box and what sits above it move together rather than jumping.
   * - It stops at `maxRows` lines, or at 40% of the window's height if that is less, so a long message leaves room for
   *   what it answers. Past that the words scroll.
   * - Reduced motion takes each new height at once. So does a change of the box's width, a drag of the resize edge, and an expand or collapse, which move by their own rules.
   *
   * @default 1
   * @claim "Each change eases the box's height" registry/ouro/components/ouro/composer/composer.height.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.height.test.tsx::Composer height > grows one way from the old height to the new one over several frames as a line comes, and shrinks the same way as a send clears it (quoting: %s))
   * @claim "It stops at `maxRows` lines, or at 40% of the window's height if that is less" registry/ouro/components/ouro/composer/composer.height.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.height.test.tsx::Composer height > stops growing at a share of the window, under maxRows, then scrolls)
   * @claim "Reduced motion takes each new height at once" registry/ouro/components/ouro/composer/composer.height.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.height.test.tsx::Composer height > eases the frame's height to a new line, and takes it at once with reduced motion)
   */
  rows?: number | undefined;
  /**
   * Lines it grows to before it scrolls, or fewer where 40% of the window's height holds fewer (see `rows`). While the words
   * run past the box, a thin thumb at the text's inline end shows how far down they go, in every engine, overlay scrollbars
   * included (the browser's own scrollbar is hidden).
   * @default 10
   * @claim "or fewer where 40% of the window's height holds fewer" registry/ouro/components/ouro/composer/composer.height.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.height.test.tsx::Composer height > stops growing at a share of the window, under maxRows, then scrolls)
   * @claim "While the words run past the box, a thin thumb at the text's inline end shows how far down they go" registry/ouro/components/ouro/composer/composer.scroll.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.scroll.test.tsx::Composer scroll thumb > shows a thumb beside %s text only while it runs past the box, sized and placed by the scroll, with no scrollbar of the browser's own)
   */
  maxRows?: number | undefined;
  /** The form field name the text submits under. */
  name?: string | undefined;
  /** Layout only: margins, width, grid placement (`mt-2`). Appearance classes warn in development. */
  className?: string | undefined;
  /** The `<textarea>`. */
  ref?: Ref<HTMLTextAreaElement> | undefined;
  /**
   * Teams' formatting keys in the box: ⌘B bold, ⌘I italic, ⌘U underline, ⌘⌥X strikethrough and
   * ⌘⇧C code (Ctrl for ⌘, Alt for ⌥, off Apple platforms), each as a `ComposerFormat`.
   * `composerShortcuts` (from `composer-styles`) has the keys, for your toolbar's tooltips.
   *
   * @claim "Teams' formatting keys in the box" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > applies Teams' formatting keys, and takes each back with Undo and gives it again with Redo)
   */
  formatting?: boolean | undefined;
  /**
   * `"rich"` makes the text box a rich-text editor: bold, italic, underline, strikethrough and
   * code, as the keys ⌘B, ⌘I, ⌘U, ⌘⇧X and ⌘⇧E, and as light Markdown typed (`**bold**`, `_italic_`,
   * `++underline++`, `~~strike~~`, a backtick for code). `value`, `defaultValue` and `onSend` stay
   * Markdown text, the shape the plain box has. The editor loads on first use, so a page with only
   * plain composers pays nothing for it. Until it arrives, the editor's own box shows from the first
   * frame and takes plain typing, and the editor binds to that same box, keeping the words, the caret
   * and the focus; on the server a plain textarea shows. A paste keeps only what an allowlist names: bold, italic, underline, strikethrough, code,
   * web and mail links, line breaks, and lists and quotes as lines with their Markdown marks; scripts,
   * styles, attributes and other links are dropped and their text kept. ⌘⇧V pastes the text only, a web
   * address pasted over selected text links it, and ⌘K links the selection or takes its link off: over
   * words that aren't an address it asks for one in its own popover, never the browser's prompt, and
   * with just the caret it still asks, the typed address becoming the new link's own text.
   * A `value` or `defaultValue` spelling italic with a star (`*italic*`) or bold with underscores
   * (`__bold__`) reads the same way and writes back out with that same mark, rather than switching
   * to the keys' own underscore or star; plain text keeps a star, an underscore or a tilde bare
   * where no pair of marks is near enough to read as formatting.
   * An `Autocomplete` around the composer works as around the plain box, for mentions and emoji
   * shortcodes: `ref` is the editor's element, which answers `value`, `selectionStart` and
   * `selectionEnd` over the text without its marks, and an input method's composition does not pick.
   * Attachments show as they do on the plain box. In rich mode `onPaste`
   * does not apply (`catalogue`, `highlights` and `pasteText` do: see their notes), and ⌘⇧X is strikethrough rather than expanding the box. Use `"plain"` (the default) for text only.
   * Tab moves focus on and Shift+Tab back, as in a plain box, except in a list, where Tab nests an item under the one before it and Shift+Tab brings a nested one back out,
   * and in a code block, where Tab indents the line and Shift+Tab takes the indent off. Where there is nothing to nest or take off, focus moves; after Escape, Tab moves focus wherever the caret is.
   *
   * @claim "Tab moves focus on and Shift+Tab back, as in a plain box" registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx::Composer rich Tab > moves focus on with Tab and back with Shift+Tab in plain text, leaving the words as they were)
   * @claim "in a list, where Tab nests an item under the one before it" registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx::Composer rich Tab > nests a list item under the one before it with Tab, keeping focus, and brings it back out with Shift+Tab)
   * @claim "in a code block, where Tab indents the line" registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx::Composer rich Tab > indents a code line with Tab and takes the indent back off with Shift+Tab, then moves focus back once there is none)
   * @claim "Where there is nothing to nest or take off, focus moves" registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx::Composer rich Tab > moves focus on from a list item that has nothing to nest under, and back from one at the outer level)
   * @claim "after Escape, Tab moves focus wherever the caret is" registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-tab.test.tsx::Composer rich Tab > after Escape, Tab moves focus on even where it would nest, and the next key gives Tab back to the list)
   *
   * @claim "`value`, `defaultValue` and `onSend` stay Markdown text" registry/ouro/components/ouro/composer/composer.rich.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich.test.tsx::Composer rich mode > shows Markdown marks as formatting, and writes formatting back out as the same Markdown)
   * @claim "over words that aren't an address it asks for one in its own popover, never the browser's prompt" registry/ouro/components/ouro/composer/composer.rich-paste.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-paste.test.tsx::Composer rich paste > asks for an address in its own popover, never the browser's prompt, and links the words it was asked over)
   * @claim "with just the caret it still asks, the typed address becoming the new link's own text" registry/ouro/components/ouro/composer/composer.rich-paste.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-paste.test.tsx::Composer rich paste > asks for a link with just the caret too, the typed address becoming the new link's own text)
   * @claim "as the keys ⌘B, ⌘I, ⌘U, ⌘⇧X and ⌘⇧E" registry/ouro/components/ouro/composer/composer.rich.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich.test.tsx::Composer rich mode > formats with the keys: mod+B, mod+I, mod+U, mod+Shift+X for strikethrough and mod+Shift+E for code)
   * @claim "so a page with only plain composers pays nothing for it" scripts/composer-weight.test.mjs verify:testExists(scripts/composer-weight.test.mjs::a page with a plain Composer loads no Lexical with it: the rich editor is a chunk fetched on first use)
   * @claim "the editor binds to that same box, keeping the words, the caret" registry/ouro/components/ouro/composer/composer.rich-frame-one.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-frame-one.test.tsx::Composer rich mode, before its editor has loaded > draws the editor's own box from the first frame, and the editor binds to that same box, keeping the words, the caret and the focus)
   * @claim "on the server a plain textarea shows" registry/ouro/components/ouro/composer/composer.rich.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich.test.tsx::Composer rich mode > renders the plain textarea on the server, so a server render never touches the editor)
   * @claim "reads the same way and writes back out with that same mark" registry/ouro/components/ouro/composer/composer.rich.test.tsx verify:fileLine(registry/ouro/components/ouro/composer/composer.rich.test.tsx, /a star-spelled italic run.*Hi \*there[*]/) verify:fileLine(registry/ouro/components/ouro/composer/composer.rich.test.tsx, /an underscore-spelled bold run.*__bold__/)
   * @claim "plain text keeps a star, an underscore or a tilde bare where no pair of marks is near enough to read as formatting" registry/ouro/components/ouro/composer/composer.rich.test.tsx verify:fileLine(registry/ouro/components/ouro/composer/composer.rich.test.tsx, /a lone star with no partner, as in a sum.*2\*3=6/) verify:fileLine(registry/ouro/components/ouro/composer/composer.rich.test.tsx, /a mention with an underscore in its name.*@quiet_fox hi/)
   */
  format?: "plain" | "rich" | (string & { 'Use "plain" (the default) or "rich"': never }) | undefined;
  /**
   * What the rich editor's element (`ref`) answers `value`, `selectionStart`, `selectionEnd`,
   * `setSelectionRange` and `setRangeText` over. `"text"` (the default) is the text without its
   * marks, which is what an `Autocomplete` around the composer reads. `"markdown"` is the Markdown
   * `value` and `onValueChange` carry, so an app that keeps its draft as Markdown, such as one
   * co-edited by another writer, compares `element.value` with its draft and places a caret by the
   * same offsets: `setRangeText` replaces a range of the Markdown with Markdown and leaves the caret
   * after it. It reads at the time it is asked, so the prop can change while the box is open. It
   * does nothing with `format="plain"`, where the textarea reads its own text.
   *
   * @example
   * ```tsx
   * <Composer label="Reply" format="rich" offsets="markdown" ref={box} onSend={send} />
   * ```
   */
  offsets?: "text" | "markdown" | (string & { 'Use "text" (the default) or "markdown"': never }) | undefined;
  /**
   * A handle that formats the text and inserts into it, for a formatting bar, an emoji button or
   * a link dialog. Every change it makes, a key's format and a `pasteText` paste go through the
   * browser's own editing, as typing does, so Undo (⌘Z) and Redo (⌘⇧Z) step through them. WebKit
   * (Safari) can join changes made in a row into one step, as it joins typing.
   *
   * @claim "so Undo (⌘Z) and Redo" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > formats and inserts from editorRef, each a step that Undo takes back)
   * @claim "can join changes made in a row" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > applies Teams' formatting keys, and takes each back with Undo and gives it again with Redo)
   * @claim "so Undo (⌘Z) and Redo" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer formatting > puts a paste through pasteText, as one step that Undo takes back)
   */
  editorRef?: Ref<ComposerEditor> | undefined;
  /**
   * Turns a paste into the box's text, such as formatted text into Markdown: return the text, or
   * `undefined` for the browser's own paste. With `format="rich"` the text is Markdown, and it
   * goes in as formatting before the clipboard's HTML reaches the allowlist.
   *
   * @example
   * <Composer format="rich" pasteText={(data) => data.getData("text/plain").replace(/^/gm, "> ")} />
   */
  pasteText?: ((data: DataTransfer) => string | undefined) | undefined;
  /**
   * Decides what becomes of a picture pasted or dropped into a `format="rich"` box: `false` refuses
   * it, a string is the address to show and write instead (an upload's URL), and `true`, or leaving
   * the prop out, takes it as a `blob:` address. Non-image files are not offered to it.
   *
   * @example
   * <Composer format="rich" acceptPicture={(file) => file.size < 5_000_000} />
   */
  acceptPicture?: ((file: File) => boolean | string | Promise<boolean | string>) | undefined;
  /**
   * Told the pictures in the text, with the file that was pasted or dropped, whenever they
   * change. The Markdown writes a picture as `![alt](src)`. A pasted or dropped picture's Markdown
   * also carries its size, as a hint at the end of its address (`![](blob:…#ouro=1200x800)`), so the
   * box draws it in its own shape, uncropped, when the text loads again; a picture without one fills a
   * thumbnail's slot. Renderers ignore the hint, since a browser leaves an address's fragment off when
   * it fetches it, and `src` here never has it.
   *
   * @claim "A pasted or dropped picture's Markdown also carries its size" registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx::Composer pictures > writes a pasted picture's size into its Markdown as a hint, and leaves the hint off the address it reports)
   * @claim "A pasted or dropped picture's Markdown also carries its size" registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx::Composer pictures > draws a picture whose Markdown gives its size in a slot of its own shape, uncropped)
   * @claim "Renderers ignore the hint, since a browser leaves an address's fragment off" https://www.rfc-editor.org/rfc/rfc3986#section-3.5 verify:urlOk(https://www.rfc-editor.org/rfc/rfc3986#section-3.5)
   * @claim "Renderers ignore the hint, since a browser leaves an address's fragment off" registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx::Composer pictures > reads a signed address with its own query string and a data address back out unchanged apart from the size hint)
   * @example
   * <Composer format="rich" onPicturesChange={(pictures) => upload(pictures.flatMap((p) => p.file ?? []))} />
   */
  onPicturesChange?: ((pictures: ComposerPicture[]) => void) | undefined;

  /** Not a prop. Sending calls `onSend`: `<Composer onSend={(text) => send(text)}>`. */
  onSubmit?: { 'Use <Composer onSend={(text) => send(text)}>': never };
  /** Not a prop. Ouro UI uses `sendOn`: `<Composer sendOn="mod-enter">`. */
  submitOnEnter?: { 'Use <Composer sendOn="enter"> or sendOn="mod-enter"': never };
  /** Not a prop. Ouro UI uses `sendOn`: `<Composer sendOn="mod-enter">`. */
  enterToSend?: { 'Use <Composer sendOn="enter"> or sendOn="mod-enter"': never };
  /** Not a prop. Ouro UI uses `sending`: `<Composer sending>`. */
  loading?: { 'Use <Composer sending>': never };
  /** Not a prop. Ouro UI uses `sendDisabledReason`: `<Composer sendDisabledReason="Sending is off">`. */
  sendDisabled?: { 'Use <Composer sendDisabledReason="Sending is off">': never };
  /** Not a prop. The message a reply quotes is `quote`: `<Composer quote={{ author: "Ana", excerpt: "Lunch?", onRemove }}>`. */
  replyTo?: { 'Use <Composer quote={{ author: "Ana", excerpt: "Lunch?", onRemove }}>': never };
  /** Not a prop. A composer with a resize edge takes `resizable`: `<Composer resizable resizeLabel="Resize the box">`. */
  resize?: { 'Use <Composer resizable resizeLabel="Resize the box">': never };
  /** Not a prop. A composer that expands takes `defaultExpanded` or `onExpandedChange`: `<Composer defaultExpanded={false}>`. */
  expandable?: { 'Use <Composer defaultExpanded={false}> or expanded with onExpandedChange': never };
}

/** Props for {@link Composer}: its own props and the `<textarea>` attributes it passes through (`onKeyDown`, `onPaste`, `readOnly`). */
export type ComposerProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, keyof ComposerOwnProps | "children"> & ComposerOwnProps;

const sendKeys = ["enter", "mod-enter"] as const;
const draftLimit = 50;

// One frame for the whole composer, with the field's border and one focus outline while the
// text has focus (the frame's data-ouro-composer-focused: a textarea or the rich editor, which
// the keyboard can type into, matches :focus-visible whenever it has focus); the textarea inside draws neither. An app sets the border (--ouro-composer-border), a shadow
// (--ouro-composer-shadow, none by default) and the focus outline's colour (--ouro-composer-focus-stroke).
const frameClass =
  "relative box-border flex min-w-0 flex-col rounded-ouro-lg border border-solid border-(--ouro-composer-border,var(--input)) bg-card text-card-foreground [box-shadow:var(--ouro-composer-shadow,none)] " +
  "motion-safe:[transition:border-color_var(--ouro-duration-fast)_ease] ouro-field-cue outline-(--ouro-composer-focus-stroke,var(--ring)) outline-offset-2 data-[ouro-composer-focused]:outline-2 data-[ouro-composer-focused]:outline-solid " +
  "[&_textarea:focus-visible]:outline-0 group/frame " +
  // --ouro-composer-inset needs no grow-start override: animation-fill-mode both already
  // applies the reveal keyframe's own "from" (--ouro-composer-gap) the instant data-ouro-moving is
  // set, mid-flight reversal included, which the turned-round-mid-way tests below measure directly.
  // The clip itself (moveClip) is set inline while a move runs, and only with motion.
  // The frame's layout height eases with the clip: its top margin pulls the margin box up by the
  // hidden part, so what sits around it moves with the visible edge rather than in one frame.
  "data-[ouro-moving]:[margin-block-start:calc(var(--ouro-composer-margin)-var(--ouro-composer-inset))] " +
  "data-[ouro-moving=grow]:motion-safe:animate-[ouro-composer-reveal_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both] " +
  "data-[ouro-moving=shrink]:motion-safe:animate-[ouro-composer-conceal_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both] " +
  // While it moves, the content rides the clip's edge (rideClass), and what that carries past the foot is cut there.
  "motion-safe:data-[ouro-moving]:overflow-clip";

// The thumb that shows the text scrolls: thin, in the muted foreground the browser's own scrollbar takes in ScrollArea,
// a hair in from the text's inline end, and solid in forced colors. An empty span, it is 4px wide from its padding alone,
// with a class the page already has.
const scrollThumbClass =
  "pointer-events-none absolute px-0.5 rounded-full bg-muted-foreground opacity-50 forced-colors:bg-[CanvasText]";

// The text's scroll stays inside the box, and its own scrollbar is hidden, since the thumb shows where the words are. Inline,
// so the page's stylesheet carries nothing more for it.
const textScroll = { overscrollBehavior: "contain", scrollbarWidth: "none" } as const;

// While the frame moves, its clip cuts its own top edge away, so this layer, outside the clip, draws the frame's border
// and focus ring along the clip's edge, on the same keyframes: the box reads whole, and focused, in every frame.
const ringClass =
  "pointer-events-none absolute inset-x-0 box-border hidden h-[calc(var(--ouro-composer-full)-var(--ouro-composer-inset))] " +
  "data-[ouro-moving]:motion-safe:block " +
  "data-[ouro-moving=grow]:motion-safe:animate-[ouro-composer-reveal_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both] " +
  "data-[ouro-moving=shrink]:motion-safe:animate-[ouro-composer-conceal_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both]";

// The resize edge sits over the frame's top border: 8px tall, 4px above it. Its resting line
// stays visible; the highlight fades in on a mouse's hover or a drag. Keyboard focus has its own outline.
const resizeEdgeClass =
  "group/edge absolute inset-x-0 -top-1 z-10 flex h-2 cursor-ns-resize touch-none items-center rounded-ouro-sm outline-ring " +
  "focus-visible:outline-2 focus-visible:outline-solid";
const resizeLineClass =
  "pointer-events-none block h-0.5 w-full rounded-ouro-sm bg-ring opacity-0 transition-opacity duration-(--ouro-duration-fast) ease-[ease] " +
  "absolute inset-x-0 pointer-fine:group-hover/edge:opacity-60 group-data-[dragging]/edge:opacity-100";

// The toolbar fades and slides up into place when the box expands, and out when it collapses; with
// reduced motion it only fades in. It waits with the clip for the frames the clip waits.
const toolbarClass =
  "flex min-w-0 flex-wrap items-center gap-0.5 border-0 border-b border-solid border-border px-1 py-1 " +
  "group-data-[ouro-moving=grow]/frame:motion-safe:animate-[ouro-composer-toolbar-in_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both] " +
  "group-data-[ouro-moving=grow]/frame:motion-reduce:animate-[ouro-composer-fade-in_var(--ouro-duration-fast)_var(--ouro-ease-out)] " +
  "group-data-[ouro-moving=shrink]/frame:motion-safe:animate-[ouro-composer-toolbar-in_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both_reverse]";

// While the box expands or collapses, its parts ride the clip's edge: each runs the clip's own keyframes on a length of its
// own (--ouro-composer-inset, over its own --ouro-composer-gap) and is translated by it, so every frame draws them from the
// same main-thread timeline as the clip, a stalled one included, and nothing of them is composited apart from it. They wait
// with the frame's for its first frames, and the frame sets their gaps and shifts (--ouro-composer-*-travel,
// --ouro-composer-*-shift) for each move.
const rideClass =
  "group-data-[ouro-moving=grow]/frame:motion-safe:animate-[ouro-composer-reveal_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both] " +
  "group-data-[ouro-moving=shrink]/frame:motion-safe:animate-[ouro-composer-conceal_var(--ouro-duration-slow)_var(--ouro-ease-drawer)_both]";
// The context stays on the clip's edge: it rides the frame's own gap. It is drawn over the content, on the card, so a toolbar
// that a collapse carries up goes under it and then under the edge.
const contextClass =
  `flex min-w-0 flex-col gap-1 px-3 pt-2 text-sm text-muted-foreground ${rideClass} group-data-[ouro-moving]/frame:motion-safe:[translate:0_var(--ouro-composer-inset)] ` +
  "group-data-[ouro-moving]/frame:motion-safe:z-1 group-data-[ouro-moving]/frame:motion-safe:bg-card";
// Everything under the context (the toolbar, the quote, the text's row and the attachments) goes from where it was drawn to where it rests.
const contentClass =
  `flex min-w-0 flex-col ${rideClass} group-data-[ouro-moving]/frame:[--ouro-composer-gap:var(--ouro-composer-travel)] ` +
  "group-data-[ouro-moving]/frame:motion-safe:[translate:0_calc(var(--ouro-composer-shift)_+_var(--ouro-composer-inset))]";
// Text that the box's new width rewraps fades from the lines it was drawn with (drawn-text, a copy at the width it had) to its
// new ones (next-text, a copy at the new width), the two summed so the words they share stay whole, while the text itself
// waits unseen under them. The fade runs on --ouro-state, ouro-base's registered percentage, so the main thread draws it
// with the clip and nothing of it is composited; with reduced motion it is an opacity fade over a moment.
// The copies are cut to the text's row and drawn under its buttons, so the lines a box of the other size holds never cover what is beside or below it.
const rewrapClass = "pointer-events-none absolute inset-0 -z-1 isolate overflow-clip";
const copyClass =
  "absolute start-0 top-0 [opacity:var(--ouro-state)] motion-safe:[transition:--ouro-state_var(--ouro-duration-slow)_var(--ouro-ease-drawer)] " +
  "motion-reduce:[transition:opacity_var(--ouro-duration-fast)_var(--ouro-ease-out)]";

// The buttons, which a collapse puts beside the text and an expand under it, go there inside the text's row.
const actionsClass =
  "ms-auto flex shrink-0 items-center gap-[calc(4px_+_var(--spacing))] pe-(--ouro-composer-action-pad) py-(--ouro-composer-action-pad) has-[[data-ouro=model-picker]]:max-w-max has-[[data-ouro=model-picker]]:grow-[999] has-[[data-ouro=model-picker]]:basis-0 [--ouro-model-picker-align:flex-end] [--ouro-model-picker-flow:row-reverse] " +
  `${rideClass} group-data-[ouro-moving]/frame:[--ouro-composer-gap:var(--ouro-composer-actions-travel)] ` +
  "group-data-[ouro-moving]/frame:motion-safe:[translate:0_calc(var(--ouro-composer-actions-shift)_+_var(--ouro-composer-inset))]";

// The quote: a box on the muted surface with a hairline, which fades in when it appears after the
// composer is on screen (not with reduced motion); a quote there at mount is drawn at once.
const quoteBoxClass =
  "flex min-w-0 items-center gap-2 rounded-ouro-inner [--ouro-fr:var(--radius-ouro-lg)] [--ouro-fi:0.5rem] bg-muted pe-1 ring-1 ring-border/60 forced-colors:border forced-colors:border-solid " +
  "transition-opacity duration-(--ouro-duration-base) ease-(--ouro-ease-out) motion-reduce:transition-none";
const quoteFadeClass = "starting:opacity-0";
const quoteBodyClass = "flex min-w-0 flex-1 items-center gap-2 p-1.5";
// The quote as a button: it highlights while hovered rather than scaling, as a wide row does, and
// with two lines of text it is taller than a touch target already.
const quoteButtonClass =
  `${quoteBodyClass} m-0 cursor-pointer rounded-ouro-inner [--ouro-fr:var(--radius-ouro-lg)] [--ouro-fi:0.5rem] border-0 bg-transparent text-start font-[inherit] text-inherit pointer-fine:hover:bg-accent ` +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid";

// The most of the window's height the text takes, whatever maxRows says, so a long message leaves room for what it answers.
// Inline on the text, so the page's stylesheet carries nothing for it.
const windowCap = "40dvh";

// Eases the frame's height as the text gains or loses a line (typing, a paste, a send that clears it), as a CSS transition on
// the base duration and the ease-out curve, so the box and what sits around it move together rather than jumping. It eases
// on the text's own size changes, by as much as the text changed, so easing the frame starts nothing more. A width change
// (the window resizing), the resize edge (a drag or its keys) and an expand or collapse take the new height at once, as
// reduced motion does. `growthRef` gets `stop`, which ends an easing where it is, and `take`, which the composer calls in the
// commit where the resize edge changes the text's lines, so the report that follows eases nothing, wherever focus has gone by then.
function useEasedGrowth(frameRef: RefObject<HTMLDivElement | null>, rich: boolean, growthRef: RefObject<{ stop: () => void; take: () => void; ease: () => void } | null>): void {
  useLayoutEffect(() => {
    const frame = frameRef.current!;
    const text = frame.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]")!;
    let seen: { height: number; width: number } | null = null;
    const settle = () => {
      frame.removeAttribute("data-growing");
      frame.style.height = "";
      frame.style.overflow = "";
      frame.style.justifyContent = "";
      frame.style.transition = "";
    };
    const ended = (event: TransitionEvent) => {
      // Stryker disable next-line ConditionalExpression,LogicalOperator: no part inside the frame transitions its height, so only the frame's own ending reaches here with that name.
      if (event.target !== frame || event.propertyName !== "height") return;
      // The easing has finished, and it ends finished: Chromium before 160 lets a finished transition go only in a style update
      // that still lists it, and cancels it in one that doesn't (chromium/chromium@4ed5c80ec4ad). So the frame shows
      // its whole box again and reads its style while its height and transition are still set, and only then lets go of those.
      frame.style.overflow = "";
      void getComputedStyle(frame).overflow;
      settle();
    };
    const ease = (height: number, width: number) => {
      // A change of width alone is kept for the height change it brings, which a measured box (WebKit's) reports a pass later.
      // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: a report with no change of height has nothing to ease, and the check below finds it the same; in Chromium, where mutation testing runs, a change of width comes in the same report as the height it brings.
      if (Math.abs(seen!.height - height) < 0.5) return;
      const before = seen!;
      seen = { height, width };
      const current = frame.getBoundingClientRect().height;
      // An easing still running marks the frame.
      const running = frame.hasAttribute("data-growing");
      // A line that comes while one eases takes the frame on from where that easing has it.
      // Stryker disable next-line ConditionalExpression: with nothing easing, settling clears styles nothing set, the same as not settling.
      if (running) settle();
      const to = frame.getBoundingClientRect().height;
      // The frame was as much shorter or taller as the text was, or, partway through an easing, where that easing had it.
      const from = running ? current : to - (height - before.height);
      // Stryker disable next-line all: away from an easing the frame is always as far from its new height as the text moved, more than half a pixel above; only a line that lands just where an easing had the frame leaves nothing to ease, which no test can time.
      if (Math.abs(to - from) < 0.5) return;
      // Stryker disable next-line EqualityOperator: no test changes the width by exactly half a pixel.
      if (Math.abs(before.width - width) > 0.5 || frame.hasAttribute("data-ouro-moving")) return;
      // Stryker disable next-line EqualityOperator: the heights differ by half a pixel or more here, so they are never equal.
      const direction = to > from ? "grow" : "shrink";
      if (matchMedia(reducedQuery).matches) {
        // Taken at once, a line still marks the frame for a frame, so what reads the state sees it come or go.
        frame.setAttribute("data-growing", direction);
        requestAnimationFrame(() => frame.removeAttribute("data-growing"));
        return;
      }
      // The frame shows its foot, where the caret and the send button are, while the words above wait for its top edge.
      frame.style.overflow = "hidden";
      frame.style.justifyContent = "flex-end";
      frame.style.height = `${from}px`;
      // The transition runs from the height just set, so the style is read before the target goes in.
      void getComputedStyle(frame).height;
      // Inline, and only here, where motion is allowed, so the page's stylesheet carries nothing for it.
      frame.style.transition = "height var(--ouro-duration-base) var(--ouro-ease-out)";
      frame.setAttribute("data-growing", direction);
      frame.style.height = `${to}px`;
    };
    const observer = new ResizeObserver(([entry]) => {
      const size = entry!.borderBoxSize[0]!;
      // Keep seen current across mount and width resizes without mutating frame height inside ResizeObserver delivery.
      seen = { height: size.blockSize, width: size.inlineSize };
    });
    observer.observe(text);
    frame.addEventListener("transitionend", ended);
    growthRef.current = {
      stop: settle,
      take: () => {
        // Before the first report there is nothing to ease from, and that report reads the text as it is.
        // Stryker disable next-line ConditionalExpression: reading the text before its first report sets what that report sets, at the cost of a layout read at mount.
        if (!seen) return;
        const box = text.getBoundingClientRect();
        seen = { height: box.height, width: box.width };
      },
      ease: () => {
        // Ease text-driven height changes in the commit that grew or shrank the box, before ResizeObserver delivery,
        // so rewinding the frame's height does not shrink an ancestor observed on body mid-delivery in WebKit.
        if (!seen) return;
        const box = text.getBoundingClientRect();
        ease(box.height, box.width);
      },
    };
    // Stryker disable next-line BlockStatement: the cleanup only lets go of a frame that is going, which nothing reads afterwards.
    return () => {
      // Stryker disable next-line all: as above.
      observer.disconnect();
      // Stryker disable next-line all: as above.
      frame.removeEventListener("transitionend", ended);
      // Stryker disable next-line all: as above.
      settle();
    };
  },
  // Stryker disable next-line ArrayDeclaration: the refs never change, and a switch to the rich editor re-runs it by `rich`.
  [frameRef, rich, growthRef]);
}

// The text's own scrollbar is hidden, since overlay scrollbars (macOS, iOS, Android) show none at rest; this thumb shows
// where the words are whenever they run past the box, in every engine, beside the text at its inline end. It follows the
// scroll, a resize and every edit, read once a frame. It is drawn only: a wheel, a finger, the keyboard and a selection scroll the text.
function useScrollIndicator(bodyRef: RefObject<HTMLDivElement | null>, thumbRef: RefObject<HTMLSpanElement | null>, rich: boolean): void {
  useLayoutEffect(() => {
    const body = bodyRef.current!;
    const thumb = thumbRef.current!;
    // The text is drawn whenever the body is.
    const text = body.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]")!;
    let frame = 0;
    const update = () => {
      frame = 0;
      const hidden = text.scrollHeight - text.clientHeight;
      // Stryker disable next-line EqualityOperator: a pixel of overflow is rounding, not words out of sight.
      thumb.hidden = hidden <= 1;
      // Stryker disable next-line ConditionalExpression: a hidden thumb's place is never seen, and the report that shows it places it first.
      if (thumb.hidden) return;
      const style = getComputedStyle(text);
      const padTop = parseFloat(style.paddingTop);
      const track = text.clientHeight - padTop - parseFloat(style.paddingBottom);
      const size = Math.max(track * (text.clientHeight / text.scrollHeight), Math.min(track, parseFloat(style.lineHeight)));
      const at = text.getBoundingClientRect();
      const around = body.getBoundingClientRect();
      // The text has no border of its own in the box, so its padding is all there is between its edge and its lines.
      thumb.style.top = `${at.top - around.top + padTop + (track - size) * Math.min(1, text.scrollTop / hidden)}px`;
      thumb.style.height = `${size}px`;
      // A hair in from the text's inline end.
      thumb.style.insetInlineEnd = `${(style.direction === "rtl" ? at.left - around.left : around.right - at.right) + 2}px`;
    };
    const soon = () => {
      // Stryker disable next-line ConditionalExpression: a second frame asked for in the same frame reads the same sizes.
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(soon);
    observer.observe(text);
    text.addEventListener("scroll", soon);
    text.addEventListener("input", soon);
    // Stryker disable next-line BlockStatement: the cleanup only lets go of a box that is going, which nothing can read afterwards.
    return () => {
      // Stryker disable next-line all: as above, releasing what watches a box that is going.
      observer.disconnect();
      // Stryker disable next-line all: as above.
      text.removeEventListener("scroll", soon);
      // Stryker disable next-line all: as above.
      text.removeEventListener("input", soon);
      // Stryker disable next-line all: as above.
      cancelAnimationFrame(frame);
    };
  },
  // Stryker disable next-line ArrayDeclaration: the refs never change, and a switch to the rich editor re-runs it by `rich`.
  [bodyRef, thumbRef, rich]);
}

/** The text's line height and its padding and border in px, and its height now. */
function textMetrics(frame: HTMLElement): { line: number; offset: number; now: number } {
  const text = frame.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]")!;
  const style = getComputedStyle(text);
  const size = parseFloat(style.fontSize);
  const line = parseFloat(style.lineHeight) || size * 1.5;
  const offset = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
  return { line, offset, now: text.getBoundingClientRect().height };
}

function ComposerEdge({ label, read, onResize, onPull }: { label: string; read: () => ResizeRange; onResize: (px: number, settled: boolean) => void; onPull: (px: number, range: ResizeRange) => void }): JSX.Element {
  const { props } = useResize({ label, read, onResize, onPull });
  // A drag that ends with the pointer off the edge drops the highlight at once, not in a fade that a
  // look right after the drag finds half-lit; the next pointer entry brings the fade back.
  const [released, setReleased] = useState(false);
  return (
    <div
      {...props}
      data-released={released ? "" : undefined}
      onPointerEnter={() => setReleased(false)}
      onPointerUp={(event) => {
        // Stryker disable next-line OptionalChaining: useResize always returns this handler, so the call reads the same without the guard.
        props.onPointerUp?.(event);
        const rect = event.currentTarget.getBoundingClientRect();
        setReleased(event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom);
      }}
      data-ouro-control="composer" data-slot="composer-resize-edge" data-ouro-part="resize-edge" className={resizeEdgeClass}>
      <TouchTarget />
      <span aria-hidden="true" data-slot="composer-resize-rule" className="pointer-events-none block h-px w-full bg-input" />
      <span aria-hidden="true" data-slot="composer-resize-line" data-ouro-part="resize-line" className={resizeLineClass} style={released ? { transition: "none" } : undefined} />
    </div>
  );
}

/**
 * Tracks whether a quote arrived with a mount or conversation switch (`key={conversation}`): those draw at once, while a
 * quote added later within the same conversation fades in.
 */
function QuoteStrip({
  quote,
  children,
}: {
  quote: ComposerQuote | undefined;
  children: (quote: ComposerQuote, initialQuote: ComposerQuote | undefined) => JSX.Element;
}): JSX.Element | null {
  const [initialQuote, setInitialQuote] = useState(quote);
  if (initialQuote && quote === undefined) setInitialQuote(undefined);
  return quote ? children(quote, initialQuote) : null;
}

/**
 * What the quote shows: the bar, the avatar, the author and the excerpt. Screen readers hear the
 * label ("Quoting Ana") in place of the author's name, then the excerpt.
 */
function QuoteBody({ quote, id }: { quote: ComposerQuote; id: string }): JSX.Element {
  return (
    <>
      <span aria-hidden="true" data-ouro-composer-quote-bar="" className="w-ouro-1 shrink-0 self-stretch rounded-full bg-primary forced-colors:bg-[Highlight]" />
      {quote.avatar}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={`${id}-quote`} className="sr-only">
          {quote.label ?? `Quoting ${quote.author}`}:{" "}
        </span>
        <span aria-hidden="true" data-ouro-composer-quote-author="" className="truncate text-xs font-semibold text-foreground">
          {quote.authorContent ?? quote.author}
        </span>
        <span id={`${id}-excerpt`} data-ouro-composer-quote-excerpt="" className="truncate text-sm text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]">
          {quote.excerptContent === undefined ? (
            quote.excerpt
          ) : (
            <>
              <span aria-hidden="true">{quote.excerptContent}</span>
              <span className="sr-only">{quote.excerpt}</span>
            </>
          )}
        </span>
      </span>
    </>
  );
}

/** A cross: remove. */
function RemoveIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="size-ouro-4 shrink-0">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

const reducedQuery = "(prefers-reduced-motion: reduce)";

// The visible height a running move has left to clear: how far its clip has the frame's top edge down, in px. ouro-base
// registers the inset as a <length> starting at 0, so it always reads as one.
const clipTop = (frame: HTMLElement) => parseFloat(getComputedStyle(frame).getPropertyValue("--ouro-composer-inset"));

// How far an element's translate moves it down now, in px: 0 with none.
const shiftOf = (element: HTMLElement) => parseFloat(getComputedStyle(element).translate.split(" ")[1]!) || 0;

/**
 * Where the text's row (the body) lies below the frame's top, and its buttons below the row's, in the layout, past the
 * translates they ride on: read from their boxes, which keep the fractions of a pixel that offsetTop rounds away.
 */
function places(frame: HTMLElement, content: HTMLElement, body: HTMLElement, actions: HTMLElement): { top: number; actions: number } {
  const row = body.getBoundingClientRect().top;
  return { top: row - shiftOf(content) - frame.getBoundingClientRect().top, actions: actions.getBoundingClientRect().top - shiftOf(actions) - row };
}

const textSelector = "textarea, [data-ouro-composer-editor]";
/** The text's own box (the textarea, or the rich editor) as it is drawn: its size and how far it is scrolled. */
type TextPlace = { width: number; height: number; scroll: number };
function textPlace(body: HTMLElement): TextPlace {
  const box = body.querySelector<HTMLElement>(textSelector)!;
  return { width: box.offsetWidth, height: box.offsetHeight, scroll: box.scrollTop };
}

/** A canvas the text's lines are measured on, made the first time it is needed. */
let ruler: CanvasRenderingContext2D | null | undefined;

/**
 * Whether a plain box's widest line fits `width` (its offset width) unbroken, read off a canvas in the text's own font, so a
 * copy of the box need not be laid out to find it: true when that line is clear of the edge by a fiftieth of the width.
 * What a canvas would measure otherwise than the box draws it (a tab, letter or word spacing, a text transform, the rich
 * editor) is left to the copy: null.
 */
function fitsUnbroken(text: HTMLElement, width: number): boolean | null {
  // Stryker disable next-line ConditionalExpression,LogicalOperator,StringLiteral: only sends the question to the copy, which answers it the same.
  if (!(text instanceof HTMLTextAreaElement) || text.value.includes("\t")) return null;
  const style = getComputedStyle(text);
  // Stryker disable next-line ConditionalExpression,LogicalOperator,StringLiteral: only sends the question to the copy, which answers it the same.
  if (style.letterSpacing !== "normal" || style.wordSpacing !== "0px" || style.textTransform !== "none" || style.font === "") return null;
  ruler ??= document.createElement("canvas").getContext("2d");
  // Stryker disable next-line ConditionalExpression: every test browser has a canvas; without one the copy answers.
  /* istanbul ignore next @preserve -- every test browser has a canvas */ if (!ruler) return null;
  ruler.font = style.font;
  const room = width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
  // A line's trailing spaces hang past the edge without breaking it.
  const widest = Math.max(...text.value.split("\n").map((line) => ruler!.measureText(line.trimEnd()).width));
  // Stryker disable next-line EqualityOperator,ArithmeticOperator: the margin keeps a line the canvas and the layout might measure apart on the copy's side of the question, and no test can lay a line out at the margin's edge in both engines.
  return widest < room * 0.98 ? true : null;
}

/**
 * Crossfades the text from the lines it was drawn with, at `drawn`'s size, to the ones it has at `next`'s: copies of its box at
 * the size it had and at the new one, in the body, which the move carries with it, hidden from assistive technology and the
 * pointer. The fade waits as long as the clip does. Returns what takes the copies away; they also go a frame after the fade
 * ends. Text whose lines fit the narrower box unbroken breaks alike in both, and is left as it is: it returns null.
 */
function crossfadeText(frame: HTMLElement, body: HTMLElement, drawn: TextPlace, next: TextPlace): (() => void) | null {
  const box = body.firstElementChild as HTMLElement;
  const copyOf = (place: TextPlace) => {
    const copy = box.cloneNode(true) as HTMLElement;
    const text = copy.matches(textSelector) ? copy : copy.querySelector<HTMLElement>(textSelector)!;
    // The copy is no control, and names nothing the page holds once; it keeps what styles it.
    for (const element of [copy, ...copy.querySelectorAll("*")]) {
      for (const name of element.getAttributeNames()) if (/^(id|name|for|data-ouro|data-ouro-control|data-ouro-part|data-lexical.*)$/.test(name)) element.removeAttribute(name);
    }
    copy.classList.add(...copyClass.split(" "));
    copy.style.width = `${place.width}px`;
    // The sizes were read as offset sizes, which take in the padding and the border, and hold whatever bounds the text grows within.
    for (const element of [copy, text]) element.style.boxSizing = "border-box";
    Object.assign(text.style, { height: `${place.height}px`, minHeight: "0", maxHeight: "none" });
    return { copy, text };
  };
  if (fitsUnbroken(box.matches(textSelector) ? box : box.querySelector<HTMLElement>(textSelector)!, Math.min(drawn.width, next.width))) return null;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  layer.className = rewrapClass;
  box.after(layer);
  // Lines that fit the narrower box unbroken fit both, and both boxes break them alike.
  const narrower = Math.min(drawn.width, next.width);
  const unbroken = copyOf({ ...next, width: narrower });
  unbroken.text.style.whiteSpace = "pre";
  layer.append(unbroken.copy);
  // A text box's overflow ends at its padding's edge, so a line that runs on into the end padding would read as fitting,
  // though the box breaks it at its content's edge: the copy has no end padding, and is narrower by as much.
  const endPadding = parseFloat(getComputedStyle(unbroken.text).paddingInlineEnd);
  unbroken.text.style.paddingInlineEnd = "0px";
  unbroken.copy.style.width = `${narrower - endPadding}px`;
  if (unbroken.text.scrollWidth <= unbroken.text.clientWidth) {
    layer.remove();
    return null;
  }
  unbroken.copy.remove();
  const sides = [
    { "data-ouro-part": "drawn-text", place: drawn, from: "100%", to: "0%" },
    { "data-ouro-part": "next-text", place: next, from: "0%", to: "100%" },
  ] as const;
  const copies = sides.map(({ "data-ouro-part": part, place, from, to }) => {
    const { copy, text } = copyOf(place);
    copy.setAttribute("data-ouro-part", part);
    copy.style.setProperty("--ouro-state", from);
    layer.append(copy);
    text.scrollTop = place.scroll;
    return { copy, to };
  });
  // Summed, so a word both copies draw in one place stays whole through the fade.
  layer.firstElementChild!.classList.add("mix-blend-plus-lighter");
  // Stryker disable next-line StringLiteral: the styles read whether the attribute is there, not its value.
  frame.setAttribute("data-ouro-composer-rewrap", "");
  const end = () => {
    // The fades of a crossfade a turned move took away settle too, and leave the one that replaced it alone.
    if (!layer.isConnected) return;
    layer.remove();
    frame.removeAttribute("data-ouro-composer-rewrap");
  };
  // Each copy starts where it is drawn, and its fade is held there until the clip plays.
  for (const { copy, to } of copies) {
    // Stryker disable next-line StringLiteral: reading any of the copy's computed style settles its start the same.
    void getComputedStyle(copy).getPropertyValue("--ouro-state");
    copy.style.setProperty("--ouro-state", to);
  }
  const fades = layer.getAnimations({ subtree: true });
  for (const fade of fades) fade.pause();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const fade of fades) fade.play();
      // A fade cut short goes with its layer, which end then leaves alone.
      void Promise.allSettled(fades.map((fade) => fade.finished)).then(() => requestAnimationFrame(end));
    }),
  );
  return end;
}

/**
 * The frame's clip while it expands or collapses: its own box with its top edge `--ouro-composer-inset` down, the top
 * corners traced in the frame's corner shape, so the ring drawn over that edge (`data-ouro-composer-ring`) meets the box
 * exactly. The sides and foot reach past the box, where nothing of the frame but its outline paints, which the ring draws too.
 */
function moveClip(frame: HTMLElement): string {
  const style = getComputedStyle(frame);
  const radius = parseFloat(style.borderTopLeftRadius);
  // The computed corner-shape is always superellipse(k), its keywords included (round is k = 1, square k = infinity).
  const shape =
    style.getPropertyValue("corner-shape") ||
    // Stryker disable next-line StringLiteral: every test browser draws corner-shape, so this round fallback is never read there.
    /* istanbul ignore next @preserve -- an engine without corner-shape draws round corners; every test browser has it */ "superellipse(1)";
  // A notch's k is -infinity, whose exponent below would make 1 ** Infinity, NaN in JS; at -16 the corner is already a notch to well under a pixel.
  const n = 2 ** Math.max(-16, Number(shape.slice(13, -1).replace("infinity", "Infinity")));
  const top = (y: number) => `calc(var(--ouro-composer-inset) + ${y.toFixed(3)}px)`;
  // The corner from the left edge to the top edge, in px from the box's corner, sampled finely enough to lie within a tenth of a pixel.
  const corner = Array.from({ length: 13 }, (_, i) => {
    const t = (i / 12) * (Math.PI / 2);
    const along = (v: number) => 1 - Math.max(0, v) ** (2 / n);
    return [radius * along(Math.cos(t)), radius * along(Math.sin(t))] as const;
  });
  const left = corner.map(([x, y]) => `${x.toFixed(3)}px ${top(y)}`);
  const right = [...corner].reverse().map(([x, y]) => `calc(100% - ${x.toFixed(3)}px) ${top(y)}`);
  return `polygon(-4px calc(100% + 4px), -4px ${top(radius)}, ${left.join(", ")}, ${right.join(", ")}, calc(100% + 4px) ${top(radius)}, calc(100% + 4px) calc(100% + 4px))`;
}

/** Arrows: out to expand, in to collapse. */
function ExpandIcon({ expanded }: { expanded: boolean }): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-ouro-5 shrink-0">
      <path d={expanded ? "M4 11h5v5M11 4v5h5M9 11l-5 5M11 9l5-5" : "M11 4h5v5M9 16H4v-5M16 4l-5 5M4 16l5-5"} />
    </svg>
  );
}

/** A rounded square, for Stop. */
function StopIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" data-slot="composer-stop-icon" viewBox="0 0 20 20" fill="currentColor" className="size-ouro-5 shrink-0">
      <rect x="5.5" y="5.5" width="9" height="9" rx="1.5" />
    </svg>
  );
}

/** A paper plane. */
function SendIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="size-ouro-5 shrink-0 rtl:-scale-x-100">
      <path d="M3.5 3.2 17 10 3.5 16.8 5.6 10z" />
      <path d="M5.6 10h5.4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Puts text in at the caret, in place of the browser's own insertion, with the catalogue's
 * tokens for the emoji it lists, when it has any; otherwise the browser inserts it as usual.
 * One edit, so one undo takes it out.
 */
function insertTokens(control: HTMLTextAreaElement, event: { preventDefault(): void }, text: string, catalogue: EmojiCatalogue): void {
  const tokens = emojiTextToTokens(text, catalogue);
  if (tokens === text) return;
  event.preventDefault();
  insertText(control, control.selectionStart, control.selectionEnd, tokens);
}

// The app's own id and data-/aria- attributes, which the plain textarea already gets through its own {...rest}
// spread (`TextareaHTMLAttributes`): picked out so the rich editor's root can carry them too, since it takes
// named props instead of a spread.
function ownAttrsOf(rest: object): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (key === "id" || key.startsWith("data-") || key.startsWith("aria-")) picked[key] = value;
  }
  return picked;
}

/** The props that are set, so an unset one leaves the box's own in place. */
function definedOnly(props: HTMLAttributes<HTMLDivElement>) {
  return Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined));
}

/**
 * Keeps `data-ouro-composer-focused` on a composer's frame while its text box has focus, naming the box: `editor` for the rich editor and
 * `text` for a textarea. The frame's styles read the attribute instead of a `:has()` on the focused element, which the browser re-checks as
 * keys are typed. The frame's `data-ouro-composer-invalid` comes from its props.
 */
function bindComposerFrameFocus(frame: Element): () => void {
  const sync = (target: EventTarget | null) => {
    const box = target instanceof Element && frame.contains(target) && (target.matches("[data-ouro-composer-editor]") ? "editor" : target.matches("textarea") && "text");
    if (box) frame.setAttribute("data-ouro-composer-focused", box);
    else frame.removeAttribute("data-ouro-composer-focused");
  };
  sync(frame.ownerDocument.activeElement);
  // The listeners are dropped only as the composer unmounts, when its frame and they go anyway: whether the signal reaches them shows in no test.
  const listening = new AbortController();
  // Stryker disable next-line ObjectLiteral: equivalent; see above.
  frame.addEventListener("focusin", (event) => sync(event.target), { signal: listening.signal });
  // Stryker disable next-line ObjectLiteral: equivalent; see above.
  frame.addEventListener("focusout", (event) => sync((event as FocusEvent).relatedTarget), { signal: listening.signal });
  // Stryker disable next-line all: equivalent; see above.
  return () => listening.abort();
}

// Stryker disable next-line ArrayDeclaration: any list that never changes runs an effect once, as an empty one does.
const MOUNT_ONLY: never[] = [];

// Until the rich editor binds, its box holds plain lines, one to each paragraph, drawn as the editor draws them.
/** The box's text, and the offset in it of a point in its DOM (the end when the point isn't in it). */
function readBox(root: Node, stop: Node | null = null, stopAt = 0): { text: string; at: number } {
  const kids = root.childNodes;
  if (stop === null && kids.length <= 1) {
    // An empty box, a bare run, or one plain paragraph is read without a walk.
    const only = kids[0];
    if (!only) return { text: "", at: 0 };
    const quick = only.nodeType === 3 ? only : only.nodeName === "P" && !(only as Element).hasAttribute("data-ouro-markdown") ? only.firstChild : undefined;
    if (quick === null || (quick && quick.nodeType === 3 && quick.nextSibling === null) || (quick?.nodeName === "BR" && quick.nextSibling === null)) {
      const text = quick?.nodeType === 3 ? (quick as Text).data : "";
      return { text, at: text.length };
    }
  }
  let text = "";
  let at = -1;
  const visit = (node: Node, children: NodeListOf<ChildNode>, top: boolean) => {
    for (let i = 0; i < children.length; i++) {
      const child = children[i]!;
      if (top && i > 0) text += "\n";
      if (node === stop && i === stopAt) at = text.length;
      if (child.nodeType === 3) {
        if (child === stop) at = text.length + stopAt;
        text += (child as Text).data;
      } else if (child.nodeName === "BR") text += child.nextSibling ? "\n" : "";
      else if (child instanceof HTMLElement && child.dataset.ouroMarkdown !== undefined) text += child.dataset.ouroMarkdown;
      else visit(child, child.childNodes, false);
    }
    if (node === stop && at < 0) at = text.length;
  };
  visit(root, kids, true);
  return { text, at: at < 0 ? text.length : at };
}

/** The DOM point at an offset in the box's text. */
function boxPoint(root: Node, offset: number): [Node, number] {
  let point: [Node, number] = [root, 0];
  let text = "";
  const visit = (node: Node) => {
    if (node instanceof Text) {
      // Stryker disable next-line EqualityOperator: the end of one run and the start of the next, or a line's start and its first run's, are one caret in a box of plain runs.
      if (text.length <= offset) point = [node, Math.min(offset - text.length, node.data.length)];
      text += node.data;
    } else if (node.nodeName === "BR") text += node.nextSibling ? "\n" : "";
    else if (node instanceof HTMLElement && node.dataset.ouroMarkdown !== undefined) {
      // A picture is one unit: an offset inside its Markdown is the caret before it, its end the caret after.
      const markdown = node.dataset.ouroMarkdown;
      const index = Array.prototype.indexOf.call(node.parentNode!.childNodes, node);
      const side = offset < text.length + markdown.length ? index : index + 1;
      // Stryker disable next-line EqualityOperator: at the offset where the picture starts, the caret before it and the caret at the end of the text before it are one place.
      if (text.length <= offset) point = [node.parentNode!, side];
      text += markdown;
    } else node.childNodes.forEach(visit);
  };
  root.childNodes.forEach((block, i) => {
    if (i > 0) text += "\n";
    if (text.length <= offset) point = [block, 0];
    visit(block);
  });
  return point;
}

/**
 * Draws text in the box as the editor draws plain lines: a paragraph to a line, with a line break in an empty one. A
 * picture's Markdown draws as the editor draws the picture, in its slot, and reads back as that Markdown, so a line with a
 * picture is as tall before the editor binds as after.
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

function selectBox(root: HTMLElement, start: number, end: number): void {
  const range = document.createRange();
  range.setStart(...boxPoint(root, start));
  range.setEnd(...boxPoint(root, end));
  getSelection()!.removeAllRanges();
  getSelection()!.addRange(range);
}

/** What the plain box answers, in a textarea's terms, until the editor binds over it. */
const plainBoxControl: RichControl = {
  readValue: (root) => readBox(root).text,
  readSelection: (root) => {
    const selection = getSelection()!;
    // A point outside the box is never met in its walk, so it reads as the end, as a textarea's caret does when it has none.
    const at = (node: Node | null, offset: number) => readBox(root, node, offset).at;
    const [anchor, focus] = [at(selection.anchorNode, selection.anchorOffset), at(selection.focusNode, selection.focusOffset)];
    return { start: Math.min(anchor, focus), end: Math.max(anchor, focus) };
  },
  setSelectionRange: selectBox,
  setRangeText: (root, text, start, end) => {
    if (root.getAttribute("contenteditable") !== "true") return;
    const now = readBox(root).text;
    drawBox(root, now.slice(0, start) + text + now.slice(end));
    if (document.activeElement === root) selectBox(root, start + text.length, start + text.length);
    root.dispatchEvent(new InputEvent("input", { bubbles: true }));
  },
};

type RichBoxHandle = Pick<RichEditorHandle, "format" | "insert" | "focus">;

type RichBoxProps = Omit<RichEditorProps, "handleRef" | "rootRef" | "frameRef" | "keysRef" | "plainPasteRef" | "marksId" | "onEmptyChange" | "onDescribedChange"> & {
  /** The rich editor's module's component, once it has loaded. */
  Editor: typeof RichEditor | undefined;
  /** Asks Composer to bind the rich editor now when a rich-only action (format, link, HTML paste) or interaction lands before the idle bind. */
  onNeedEditor: () => void;
  handleRef: Ref<RichBoxHandle>;
  label: string;
  placeholder: string | undefined;
  describedBy: string | undefined;
  rows: number;
  maxRows: number;
  className: string;
  "data-slot": string;
  /** Focus the box when it mounts, with the caret at the end. */
  autoFocus: boolean;
  /** The caret of a focused plain box this one mounts in place of, read as it mounts, which then takes that focus and caret. */
  focusFrom: RefObject<{ start: number; end: number } | null>;
  /** The form field name the Markdown submits under. */
  name?: string | undefined;
  /** Points an app's ref, such as Autocomplete's, at the box, which reads and selects text as a textarea does. */
  controlRef?: Ref<HTMLDivElement> | undefined;
  /** The handlers Autocomplete watches; the box announces an input after a change the person makes. */
  onInput?: FormEventHandler<HTMLDivElement> | undefined;
  onSelect?: FormEventHandler<HTMLDivElement> | undefined;
  onFocus?: FocusEventHandler<HTMLDivElement> | undefined;
  onBlur?: FocusEventHandler<HTMLDivElement> | undefined;
  /** The role and states a wrapping Autocomplete sets (combobox, expanded, controls, active suggestion), which the box carries over its own textbox role. */
  comboboxProps: HTMLAttributes<HTMLDivElement>;
  /** The app's own `id` and any `data-*`/`aria-*` attribute it set on Composer. */
  ownAttrs: Record<string, unknown>;
};

/**
 * The rich editor's own box, drawn from the first frame: the editor's module binds to this same element when it arrives,
 * so nothing is swapped. Until then the box takes plain typing, answers value and selection as the editor will, and hands
 * the editor its words, caret and focus.
 */
function RichBox({ Editor, onNeedEditor, handleRef, label, value, onValueChange, placeholder, disabled, readOnly, describedBy, rows, maxRows, className, "data-slot": slot, onKeyDown, autoFocus, focusFrom, name, controlRef, onInput, onSelect, onFocus, onBlur, comboboxProps, ownAttrs, pasteText, highlights, ...editorProps }: RichBoxProps): JSX.Element {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<RichEditorHandle | null>(null);
  // The editor's own key and press handlers, there once it has bound to the box.
  const keysRef = useRef<RichKeys | null>(null);
  // Format, link or rich paste actions pressed before the editor bound, replayed right after RichEditor's mount effect.
  const pendingRef = useRef<(() => void)[]>([]);
  // ⌘⇧V was pressed, so the paste that follows takes the clipboard's text alone; shared with RichEditor in case it binds between keydown and paste.
  const plainPasteRef = useRef(false);
  const held = useRef(value);
  const [empty, setEmpty] = useState(value === "");
  // A mount that has the editor already points at the marks' description from its first render, so the editor's report of
  // it changes nothing.
  const [described, setDescribed] = useState(() => Editor !== undefined && describeHighlights(value, normalizeHighlights(highlights, value.length)) !== "");
  const marksId = useId();
  const describing = [describedBy, described ? marksId : undefined].filter(Boolean).join(" ") || undefined;
  const select = (start: number, end: number) => selectBox(rootRef.current!, start, end);
  const focusEnd = () => {
    // Stryker disable next-line ObjectLiteral,BooleanLiteral: a headless browser has nothing to scroll here, so a test cannot tell preventScroll from its absence; a long page stays where it was.
    rootRef.current!.focus({ preventScroll: true });
    const end = readBox(rootRef.current!).text.length;
    select(end, end);
  };
  useLayoutEffect(() => {
    const root = rootRef.current!;
    const unbind = bindRichControl(root, plainBoxControl);
    drawBox(root, value);
    const from = focusFrom.current;
    if (from) {
      // Stryker disable next-line ObjectLiteral,BooleanLiteral,CallExpression: a headless browser has nothing to scroll here, so a test cannot tell preventScroll from its absence, and the selection placed next focuses an editable box in either engine; the call keeps a long page where it was.
      root.focus({ preventScroll: true });
      select(from.start, from.end);
    } else if (autoFocus) focusEnd();
    // The box is drawn and focused once, at mount, as the editor binds to it once.
    return unbind;
  }, MOUNT_ONLY); // eslint-disable-line react-hooks/exhaustive-deps
  // A value the app sets, such as a draft read or the empty one after a send, replaces what the box holds, until the editor
  // takes that over.
  useLayoutEffect(() => {
    if (keysRef.current) return;
    held.current = value;
    const root = rootRef.current!;
    if (readBox(root).text === value) return;
    drawBox(root, value);
    setEmpty(value === "");
    if (document.activeElement === root) select(value.length, value.length);
  }, [value]);
  const typed = () => {
    const text = readBox(rootRef.current!).text;
    setEmpty(text === "");
    if (text === held.current) return;
    held.current = text;
    onValueChange(text);
  };
  const insertPlain = (text: string) => {
    if (document.activeElement !== rootRef.current) focusEnd();
    // Stryker disable next-line BooleanLiteral: insertText shows no interface, so the browser ignores showUI either way.
    document.execCommand("insertText", false, text.replace(/\r\n?|\u2028|\u2029/g, "\n"));
  };
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: on initial mount before Editor arrives, pendingRef is always empty so splicing it is a no-op.
    if (Editor) for (const run of pendingRef.current.splice(0)) run();
  }, [Editor]);
  useImperativeHandle(handleRef, () => ({
    format: (kind) => {
      if (keysRef.current) return editorRef.current!.format(kind);
      if (readOnly) return;
      const root = rootRef.current! as HTMLDivElement & { selectionStart: number; selectionEnd: number };
      const at = document.activeElement === root && root.selectionStart === root.selectionEnd ? { offset: root.selectionStart, before: readBox(root).text.slice(0, root.selectionStart) } : null;
      pendingRef.current.push(() => {
        const ed = editorRef.current!;
        const el = rootRef.current! as HTMLDivElement & { value: string; selectionStart: number; selectionEnd: number };
        // If a format toggle like Mod+B landed at a collapsed caret and the person kept typing before Lexical bound,
        // apply the format across what they typed since and keep it active at the caret.
        if (at !== null && el.selectionStart === el.selectionEnd && el.selectionStart > at.offset && el.value.slice(0, at.offset) === at.before) {
          ed.format(kind, { start: at.offset, end: el.selectionStart });
          return;
        }
        ed.format(kind);
      });
      onNeedEditor();
    },
    insert: (text) => (keysRef.current ? editorRef.current!.insert(text) : readOnly || insertPlain(text)),
    focus: () => (keysRef.current ? editorRef.current!.focus() : focusEnd()),
  }));
  return (
    <div ref={frameRef} data-slot={slot} className={cn("relative grid", className)} data-ouro-allow="first-paint-swap" data-ouro-allow-why="A page hydrating server HTML swaps the plain textarea the server drew for this box (ourostack/ouro-ui#3308)">
      {name !== undefined && <input type="hidden" name={name} value={value} disabled={disabled} />}
      <div
        {...definedOnly(ownAttrs as HTMLAttributes<HTMLDivElement>)}
        ref={(element) => {
          rootRef.current = element;
          return attachRef(controlRef, element);
        }}
        // Once the editor binds, its own listener takes each input event and stops it before it reaches this one.
        onInput={(event) => {
          typed();
          onInput?.(event);
        }}
        onSelect={onSelect}
        onFocus={onFocus}
        onBlur={onBlur}
        // Until the editor binds, plain text (and pasteText Markdown) goes in at once; HTML without pasteText replays once Lexical binds.
        onPaste={(event) => {
          if (keysRef.current || event.defaultPrevented) return;
          const plain = plainPasteRef.current;
          plainPasteRef.current = false;
          event.preventDefault();
          const given = pasteText?.(event.clipboardData);
          if (given !== undefined) {
            insertPlain(given);
            return;
          }
          const html = plain ? "" : event.clipboardData.getData("text/html");
          if (html) {
            const fallback = event.clipboardData.getData("text/plain");
            pendingRef.current.push(() => editorRef.current!.pasteHtml(html, fallback));
            onNeedEditor();
            return;
          }
          insertPlain(event.clipboardData.getData("text/plain"));
        }}
        role="textbox"
        aria-multiline={comboboxProps.role === "combobox" ? undefined : "true"}
        aria-label={label}
        aria-placeholder={comboboxProps.role === "combobox" ? undefined : placeholder}
        aria-describedby={describing}
        aria-disabled={disabled || undefined}
        aria-readonly={readOnly || undefined}
        {...definedOnly(comboboxProps)}
        contentEditable={!disabled && !readOnly}
        // A read-only box stays in the tab order, as a read-only textarea does, so its text can be read and copied.
        tabIndex={readOnly && !disabled ? 0 : undefined}
        suppressContentEditableWarning
        spellCheck
        data-ouro-control="composer"
        data-ouro-part="editor"
        data-slot="composer-rich-editor"
        data-ouro-composer-editor=""
        // Lines are read from the font, so the box grows from `rows` to `maxRows` as the textarea does. The rest is what the
        // editor sets on the box it binds to, there from the first frame so its lines wrap the same before and after.
        style={{ minHeight: `${rows}lh`, maxHeight: `min(${maxRows}lh, ${windowCap})`, userSelect: "text", whiteSpace: "pre-wrap", wordBreak: "break-word", ...textScroll }}
        // Stryker disable next-line ArrowFunction: a press places its own caret after focus, so the editor's flag only spares the end-of-text one.
        onPointerDownCapture={() => (keysRef.current ? keysRef.current.pointerDown() : onNeedEditor())}
        // The capture phase is before the editor's own listener, so a key the composer takes never reaches it. Before the
        // editor binds, Mod+Shift+V marks plain paste, Mod+K queues the link popover, and any editing key triggers bind.
        onKeyDownCapture={(event) => {
          if (keysRef.current) return keysRef.current.keyDown(event);
          const mod = event.metaKey || event.ctrlKey;
          if (mod && event.shiftKey && !event.altKey && event.key.toLowerCase() === "v") plainPasteRef.current = true;
          if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k" && !readOnly) {
            event.preventDefault();
            event.stopPropagation();
            pendingRef.current.push(() => editorRef.current!.openLink());
            onNeedEditor();
            return;
          }
          onKeyDown(event);
          if (event.defaultPrevented) event.stopPropagation();
          else if (event.key !== "Escape" && event.key !== "Tab") onNeedEditor();
        }}
        className="col-start-1 row-start-1 m-0 box-content block min-w-0 overflow-y-auto border-0 bg-transparent px-0 py-(--ouro-text-area-py) text-base leading-6 text-inherit outline-0 [--ouro-text-area-py:calc(var(--spacing)*3)] [overflow-wrap:anywhere] whitespace-pre-wrap sm:pointer-fine:text-sm sm:pointer-fine:leading-5 [&_p]:m-0 [&_strong]:font-semibold [&_code]:rounded-ouro-sm [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.9em]"
      />
      {empty && placeholder && (
        <span aria-hidden="true" data-slot="composer-rich-placeholder" data-ouro-composer-placeholder="" className="pointer-events-none col-start-1 row-start-1 min-w-0 py-(--ouro-text-area-py) text-base leading-6 text-muted-foreground [--ouro-text-area-py:calc(var(--spacing)*3)] sm:pointer-fine:text-sm sm:pointer-fine:leading-5">
          {placeholder}
        </span>
      )}
      {Editor && <Editor {...editorProps} highlights={highlights} pasteText={pasteText} value={value} onValueChange={onValueChange} disabled={disabled} readOnly={readOnly} onKeyDown={onKeyDown} handleRef={editorRef} rootRef={rootRef} frameRef={frameRef} keysRef={keysRef} plainPasteRef={plainPasteRef} marksId={marksId} onEmptyChange={setEmpty} onDescribedChange={setDescribed} />}
    </div>
  );
}

// Nothing changes whether this is a client render after hydration, so nothing is subscribed to.
// Stryker disable next-line ArrowFunction: React ignores what the unsubscribe returns, so an unsubscribe that returns undefined is the same.
const subscribeNothing = () => () => {};
const onClient = () => true;
// Stryker disable next-line ArrowFunction: undefined is as false as false in the state initializer's test, so a server snapshot of undefined is no different there.
const onServer = () => false;

/**
 * A chat message box: text that grows from one line as the person writes, a send button, and
 * room for the rest of a composer, in one frame with one focus outline. Enter sends and
 * Shift+Enter starts a new line, or `sendOn="mod-enter"` for Ctrl+Enter, and Enter never
 * sends mid-word in an input method. A press anywhere around the text, out to the frame's
 * edge, puts the caret where it lands, as in a text field. `actions` holds the buttons before Send (emoji, attach,
 * formatting), `toolbar` a formatting bar above the text while it is on, `attachments`
 * the files waiting to go, and `quote` the message a reply quotes, which Escape in the empty
 * box removes. `sendDisabledReason` turns sending off and says why, while the
 * person can still write, and `highlights` marks words in the text, as TextArea's do.
 *
 * The text is plain text, so emoji from an image catalogue go in as `:shortcode:` tokens: an
 * `Autocomplete` trigger with `catalogue` inserts them as the person types `:` and a few
 * letters, and an `EmojiPicker` with `catalogue` in `actions` gives its `selection.token` to
 * put at the caret. `EmojiText` draws the tokens as the catalogue's images once the message
 * is sent. Given the `catalogue` too, Composer puts an emoji typed from the system's emoji
 * panel or pasted in as its token as well.
 *
 * Use `TextArea` instead for a long text that is saved rather than sent, and `Message` for
 * a message once it is sent.
 *
 * For native-host quiet reading, see the [Resting caret guide](https://ui.ouroboros.bot/docs/resting-caret/).
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/composer
 *
 * @example
 * <Composer label="Message Mia" placeholder="Write a message" onSend={(text) => send(text)} />
 *
 * @example
 * <Composer
 *   label="Reply"
 *   value={text}
 *   onValueChange={setText}
 *   onSend={(text) => { send(text); setText(""); }}
 *   highlights={[{ start: 0, end: 22, label: "Suggested by your assistant" }]}
 *   description="Your assistant's suggestions are underlined."
 *   actions={<Button variant="plain" aria-label="Attach a file" onClick={attach}><PaperclipIcon /></Button>}
 *   attachments={files.length > 0 && files.map((file) => <Attachment key={file.name} name={file.name} onRemove={() => remove(file)} />)}
 *   sendDisabledReason={offline ? "You're offline. Sending resumes when you reconnect." : undefined}
 * />
 *
 * @example
 * <Composer
 *   label="Reply to Ana"
 *   quote={quoted && { author: quoted.author, excerpt: quoted.text, onRemove: () => setQuoted(undefined), onActivate: () => scrollTo(quoted.id) }}
 *   onSend={(text) => { send(text, quoted?.id); setQuoted(undefined); }}
 * />
 *
 * @example
 * <Composer label="Reply" defaultExpanded={false} toolbar={<Toolbar label="Formatting" items={formatting} />} onSend={(text) => send(text)} />
 * @claim "Enter sends and Shift+Enter starts" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer > starts a new line on Shift+Enter, and sends on Ctrl+Enter or Command+Enter too)
 * @claim "Enter sends and Shift+Enter starts" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer > never sends on the Enter that ends a word an input method is composing)
 * @claim "an `Autocomplete` trigger with `catalogue` inserts them" registry/ouro/components/ouro/autocomplete/autocomplete.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/autocomplete/autocomplete.catalogue.test.tsx::Autocomplete with a catalogue > inserts the picked emoji's token and a space in a Composer, which EmojiText draws as its image)
 * @claim "gives its `selection.token` to put at the caret" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > chooses an emoji: onSelect gets its id, name, token, tone and catalogue item, and the token draws as its image)
 * @claim "A press anywhere around the" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer presses around the text > puts the caret at the start of the text on a press in the box's top left corner)
 * @claim "A press anywhere around the" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer presses around the text > puts the caret at the end of a line on a press between the line and the send button (%s gap))
 * @claim "room for the rest of a composer" registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer > draws one focus outline, on the frame, while the text has focus, and none on the text itself)
 */
export function Composer(props: ComposerProps): JSX.Element {
  const platform = usePlatform();
  const {
    label,
    onSend,
    value,
    defaultValue,
    conversation,
    onValueChange,
    placeholder,
    sendOn: sendOnProp = "enter",
    sendLabel = "Send",
    showSendLabel = false,
    sendIcon,
    onStop,
    stopLabel = "Stop",
    stopKeys,
    sending = false,
    sendWhileSending = false,
    sendingLabel = "Sending",
    sendDisabledReason,
    hideSendDisabledReason = false,
    disabled = false,
    attachments,
    attachmentsLabel = "Attachments",
    quote,
    actions,
    toolbar: toolbarProp,
    description,
    highlights,
    onHighlightsChange,
    catalogue,
    expanded: expandedProp,
    defaultExpanded,
    onExpandedChange,
    expandLabel = "Expand",
    expandedRows = 6,
    expandedMaxRows = 20,
    resizable = false,
    resizeLabel = "Resize the message box",
    tallest,
    context,
    height: heightProp,
    defaultHeight,
    onHeightChange,
    rows: rowsProp = 1,
    maxRows: maxRowsProp = 10,
    name,
    className,
    ref,
    formatting = false,
    format: formatMode = "plain",
    editorRef,
    offsets = "text",
    pasteText,
    acceptPicture,
    onPicturesChange,
    onKeyDown,
    onPaste,
    "aria-describedby": describedByProp,
    // Guard props (hint types), dropped here so they never reach the DOM.
    onSubmit,
    submitOnEnter,
    enterToSend,
    loading,
    sendDisabled,
    replyTo,
    expandable: expandableHint,
    resize: resizeHint,
    ...rest
  } = props;
  const [ownExpanded, setOwnExpanded] = useState(defaultExpanded ?? false);
  const expandable = expandedProp !== undefined || defaultExpanded !== undefined || onExpandedChange !== undefined;
  // The person can expand and collapse it: the composer holds the state, or the app listens.
  const canExpand = expandedProp === undefined ? expandable : onExpandedChange !== undefined;
  const expanded = expandedProp ?? ownExpanded;
  const baseRows = expanded ? expandedRows : rowsProp;
  const baseMaxRows = expanded ? expandedMaxRows : maxRowsProp;
  // The text's lines and padding as drawn, which a height in px is counted in; measured before paint once the edge is on.
  const [metrics, setMetrics] = useState<{ line: number; offset: number } | undefined>();
  const [ownHeight, setOwnHeight] = useState<number | null>(defaultHeight ?? null);
  const [dragLines, setDragLines] = useState<number | null>(null);
  const heldHeight = heightProp === undefined ? ownHeight : heightProp;
  const heldLines = resizable && metrics ? Math.round(((heldHeight ?? 0) - metrics.offset) / metrics.line) : 0;
  const rows = Math.max(baseRows, dragLines ?? heldLines);
  const maxRows = Math.max(baseMaxRows, rows);
  // The frame, and its height after the last render, from which it grows or shrinks when the box expands or collapses.
  const frameRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLSpanElement | null>(null);
  // With the height, the top of the text's row (the body) in the frame and of the buttons in that row, which a move keeps where they were drawn.
  const height = useRef<{ expanded: boolean; px: number; top: number; actions: number; text: TextPlace | null } | null>(null);
  // Takes away the copies of the text a rewrap crossfades between, while there are any.
  const fadeRef = useRef<(() => void) | null>(null);
  // A running move: the body's top and the buttons' top in it, in the layout the move holds, and how it takes in a part that mounts mid-way.
  const move = useRef<{ end: (duringEffect?: boolean) => void; join: () => void; full: number; top: number; actions: number } | null>(null);
  // A collapse keeps the toolbar on screen while it fades out; the render that collapses sets this.
  const [wasExpanded, setWasExpanded] = useState(expanded);
  const [leaving, setLeaving] = useState(false);
  if (wasExpanded !== expanded) {
    setWasExpanded(expanded);
    // Stryker disable next-line ConditionalExpression,LogicalOperator: a leaving flag set when it need not be is cleared by the move's end, and the toolbar it keeps is the same one the app passed.
    setLeaving(!expanded && expandable && toolbarProp !== undefined && !matchMedia(reducedQuery).matches);
  }
  const toolbar = expandable && !expanded && !leaving ? undefined : toolbarProp;
  // Any other value is enter, as the default; expanded, Enter is a new line.
  const modEnter = expanded || sendOnProp === "mod-enter";
  const [own, setOwn] = useState(() => composerDrafts.get(conversation) ?? defaultValue ?? "");
  const [ownConversation, setOwnConversation] = useState(conversation);
  const kept = composerDrafts;
  // The effect below fills it after every render, before any cleanup reads it.
  const latest = useRef<{ conversation: string | undefined; own: string; defaultValue: string | undefined; controlled: boolean }>(undefined as never);
  useEffect(() => {
    latest.current = { conversation, own, defaultValue, controlled: value !== undefined };
  });
  // A composer that unmounts, such as the box of a conversation a phone leaves for the list, leaves its draft for the next one.
  useEffect(
    () => () => {
      const { conversation: id, own: draft, defaultValue: initial, controlled } = latest.current;
      if (id === undefined || controlled) return;
      kept.delete(id);
      if (draft !== "" && draft !== initial) kept.set(id, draft);
      if (kept.size > draftLimit) kept.delete(kept.keys().next().value);
    },
    // Stryker disable next-line ArrayDeclaration: `kept` is the module's one store, so the dependency never changes.
    [kept],
  );
  // A controlled box holds its own text, so a switch leaves the drafts alone and sets nothing: no second render.
  if (value === undefined && conversation !== ownConversation) {
    // The draft left behind waits for its conversation; the oldest of more than `draftLimit` are dropped.
    // A box with no conversation has no draft to keep, and the store is shared with every other box.
    if (ownConversation !== undefined) {
      kept.delete(ownConversation);
      if (own !== "") kept.set(ownConversation, own);
      if (kept.size > draftLimit) kept.delete(kept.keys().next().value);
    }
    setOwn(kept.get(conversation) ?? defaultValue ?? "");
    setOwnConversation(conversation);
  }
  const text = value ?? own;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // The plain box's caret if it had focus as it went, read as React detaches its ref, before it leaves the page: the
  // editor's box that mounts in its place (hydration, or an app turning rich on) then takes that focus and caret.
  const plainFocus = useRef<{ start: number; end: number } | null>(null);
  // Kept from the first render, so React never detaches and reattaches the ref as the Composer redraws.
  const [ownTextarea] = useState(() => (element: HTMLTextAreaElement | null) => {
    textareaRef.current = element;
    plainFocus.current = null;
    return () => {
      plainFocus.current = element && document.activeElement === element ? { start: element.selectionStart, end: element.selectionEnd } : null;
      textareaRef.current = null;
    };
  });
  const setRef = useMergedRef(ref, ownTextarea);
  const richRef = useRef<RichBoxHandle | null>(null);
  // Some sequences commit an input method's word as a plain insertText with no compositionend (ourostack/ouro-ui#3843): the rich editor sets this once it sees that happen, so a later Enter whose isComposing still reads true (the browser's own composition session never closed) is trusted as composing only until then.
  const richComposed = useRef(false);
  // In rich mode the client draws the editor's own box from its first render, and the editor's module binds to that same
  // element once it has loaded (at once, for a page that already loaded it, such as by preloadRichEditor()), keeping the
  // words, caret and focus: nothing is swapped. A mount that hydrates server HTML draws the plain box the server drew (the
  // server snapshot is false), then the editor's box; the plain box's focus goes with it, as it does when an app turns rich on.
  const clientRender = useSyncExternalStore(subscribeNothing, onClient, onServer);
  const needsRichNow = text !== "";
  const [rich, setRich] = useState<{ Editor: typeof RichEditor } | undefined>(() => {
    if (!needsRichNow) return undefined;
    const warm = richEditorModule();
    return warm ? { Editor: warm.RichEditor } : undefined;
  });
  const [richRequested, setRichRequested] = useState(false);
  const needRich = () => {
    const warm = richEditorModule();
    // Stryker disable next-line ConditionalExpression: fast path sets the cached module in one render instead of an extra richRequested effect pass.
    if (warm) return setRich({ Editor: warm.RichEditor });
    setRichRequested(true);
  };
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator,StringLiteral: loading the editor in plain mode changes nothing a person or a test can read, as the box below also needs the rich format.
    if (formatMode !== "rich" || rich !== undefined) return;
    let live = true;
    let outer = 0;
    let inner = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bind = () => {
      const warm = richEditorModule();
      // Stryker disable next-line ConditionalExpression: fast path avoids one resolved-Promise microtask when the module is already cached.
      if (warm) return setRich({ Editor: warm.RichEditor });
      void loadRich().then(({ RichEditor: Editor }) => {
        // Stryker disable next-line ConditionalExpression: only a load that outlives an unmount skips this, and the dynamic import settles before a test can unmount in between.
        if (live) setRich({ Editor });
      });
    };
    if (needsRichNow || richRequested) bind();
    else {
      // Wait past the painted frames and settle window before binding Lexical to an idle empty box; any pointer or key interaction binds immediately.
      outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => {
          timer = setTimeout(bind, 450);
        });
      });
    }
    return () => {
      // Stryker disable next-line BooleanLiteral: a load that settles after the cleanup is ignored only by this flag, and no test can unmount in between.
      live = false;
      // Stryker disable next-line CallExpression: cancelling the pending animation frame on unmount only stops scheduling an idle bind for a box that is gone.
      cancelAnimationFrame(outer);
      // Stryker disable next-line CallExpression: cancelling the pending animation frame on unmount only stops scheduling an idle bind for a box that is gone.
      cancelAnimationFrame(inner);
      // Stryker disable next-line CallExpression: cancelling the pending idle timer on unmount only stops scheduling an idle bind for a box that is gone.
      clearTimeout(timer);
    };
  }, [formatMode, rich, needsRichNow, richRequested]);
  const richOn = formatMode === "rich" && clientRender;
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  useScrollIndicator(bodyRef, thumbRef, richOn);
  const growthRef = useRef<{ stop: () => void; take: () => void; ease: () => void } | null>(null);
  useEasedGrowth(frameRef, richOn, growthRef);
  // The lines the resize edge holds (a drag, a key, a release, or the height an app passes) change the text's height in this
  // commit, which a line's easing leaves alone.
  useLayoutEffect(() => growthRef.current!.take(), [dragLines, heldLines]);
  useLayoutEffect(() => growthRef.current!.ease(), [text]);
  useLayoutEffect(() => {
    // Stryker disable next-line ConditionalExpression: heldLines reads the metrics only while resizable, so measuring without the edge changes nothing drawn.
    if (!resizable) return;
    const next = textMetrics(frameRef.current!);
    // Stryker disable next-line ConditionalExpression: a changed offset alone is re-read by the next dependency change, and only a restyle between renders could tell.
    if (metrics?.line !== next.line || metrics.offset !== next.offset) setMetrics(next);
  }, [resizable, metrics, baseRows, ownHeight, heldHeight]);
  // The edge reads only once the frame is drawn: its first read waits for the passive effects.
  const edgeMetrics = () => textMetrics(frameRef.current!);
  const readEdge = (): ResizeRange => {
    const m = edgeMetrics();
    const least = Math.round(baseRows * m.line + m.offset);
    const room = tallest ? tallest(frameRef.current!) : null;
    const most = room !== null ? Math.max(least, Math.floor(m.now + room - frameRef.current!.getBoundingClientRect().height)) : Math.max(Math.round(baseMaxRows * m.line + m.offset), Math.floor(window.innerHeight * 0.6));
    return { least, most, step: m.line, offset: m.offset, now: Math.round(m.now) };
  };
  // A drag of the edge: the frame follows the pointer between whole lines and gives past the floor and the ceiling, as a
  // rubber band does, and on release springs from where the pointer left it to the whole lines it lands on.
  const held = useRef<{ chrome: number } | null>(null);
  const settling = useRef<SpringHandle | null>(null);
  // Stryker disable next-line BooleanLiteral: a landing with no drag before it finds the frame at its own height, so its spring has nowhere to go.
  const landing = useRef(false);
  // A release that lands on the lines the box already has still renders once, so the spring below runs.
  const [, setLandings] = useState(0);
  const pullTo = (px: number, range: ResizeRange) => {
    const frame = frameRef.current!;
    // Stryker disable next-line ConditionalExpression: taking the frame's measure again on each move reads the same chrome, its own height cleared first.
    if (!held.current) {
      settling.current?.stop();
      settling.current = null;
      // A line still easing stops where it is going: its transition would trail the pointer, and the spring after the release.
      if (frame.hasAttribute("data-growing")) growthRef.current!.stop();
      // Measured as it is on screen, a spring's height included, so a press mid-spring takes the box from where it is.
      held.current = { chrome: frame.getBoundingClientRect().height - edgeMetrics().now };
      frame.style.overflow = "hidden";
      frame.style.justifyContent = "flex-end";
    }
    // Between the floor and the ceiling the frame is where the pointer is; past either, it gives by the rubber band.
    const within = Math.min(Math.max(px, range.least), range.most);
    const shown = within + rubberband(px - within, range.most);
    frame.style.height = `${held.current.chrome + shown}px`;
  };
  const resizeTo = (px: number, settled: boolean) => {
    if (settled && held.current) {
      landing.current = true;
      // Stryker disable next-line ArithmeticOperator: any change of the count renders once.
      setLandings((count) => count + 1);
    }
    const m = edgeMetrics();
    const lines = Math.round((px - m.offset) / m.line);
    if (!settled) {
      setDragLines(lines);
      return;
    }
    setDragLines(null);
    const next = lines <= baseRows ? null : Math.round(lines * m.line + m.offset);
    setOwnHeight(next);
    onHeightChange?.(next);
  };
  const focusText = () => (richOn ? richRef.current!.focus() : textareaRef.current!.focus({ preventScroll: true }));
  const id = useId();
  const hasAttachments = Children.toArray(attachments).length > 0;
  const blocked = disabled || sending || sendDisabledReason !== undefined;
  const ready = !blocked && (text.trim() !== "" || hasAttachments);

  useAppearanceClassNameCheck(
    "Composer",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; Composer takes its colors from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "Composer",
    process.env.NODE_ENV !== "production"
      ? () => [
          !(sendKeys as readonly string[]).includes(sendOnProp) && [`sendOn="${String(sendOnProp)}" is not a key; use "enter" or "mod-enter"`, '<Composer sendOn="enter">'],
          // Stryker disable next-line StringLiteral: the example only shows in the console message.
          !(["plain", "rich"] as readonly string[]).includes(formatMode) && [`format="${String(formatMode)}" is not a format; use "plain" or "rich"`, '<Composer format="rich">'],
          // Stryker disable next-line StringLiteral: the example only shows in the console message.
          !(["text", "markdown"] as readonly string[]).includes(offsets) && [`offsets="${String(offsets)}" is not an offset; use "text" or "markdown"`, '<Composer format="rich" offsets="markdown">'],
          onSubmit !== undefined && ["onSubmit is not a prop; sending calls onSend", "<Composer onSend={(text) => send(text)}>"],
          submitOnEnter !== undefined && ["submitOnEnter is not a prop", '<Composer sendOn="enter">'],
          enterToSend !== undefined && ["enterToSend is not a prop", '<Composer sendOn="enter">'],
          loading !== undefined && ["loading is not a prop", "<Composer sending>"],
          sendDisabled !== undefined && ["sendDisabled is not a prop; say why sending is off", '<Composer sendDisabledReason="Sending is off">'],
          replyTo !== undefined && ["replyTo is not a prop; the message a reply quotes is quote", '<Composer quote={{ author: "Ana", excerpt: "Lunch?", onRemove }}>'],
          resizeHint !== undefined && ["resize is not a prop; a composer with a resize edge takes resizable", '<Composer resizable resizeLabel="Resize the box">'],
          expandableHint !== undefined && ["expandable is not a prop; defaultExpanded or onExpandedChange shows the expand button", "<Composer defaultExpanded={false}>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  // A controlled composer reads its text from value, so its own copy is never read.
  const change = (next: string) => {
    setOwn(next);
    onValueChange?.(next);
  };
  const send = (event: ComposerSendEvent) => {
    if (sendDisabledReason !== undefined && !disabled) announce(sendDisabledReason);
    const queued = sendWhileSending && sending && !disabled && sendDisabledReason === undefined && (text.trim() !== "" || hasAttachments);
    if (!ready && !queued) return;
    onSend(text, event);
    setOwn("");
    // After a press of Send, the person goes on writing; after Enter, focus is there already. No
    // box around the composer scrolls for it.
    focusText();
  };
  const setExpanded = (next: boolean) => {
    if (!move.current && height.current?.expanded === expanded && Number.isFinite(height.current.px)) {
      height.current.px = frameRef.current!.offsetHeight;
      Object.assign(height.current, places(frameRef.current!, contentRef.current!, bodyRef.current!, actionsRef.current!));
      height.current.text = textPlace(bodyRef.current!);
    }
    setOwnExpanded(next);
    onExpandedChange?.(next);
  };
  const toggleExpanded = () => {
    setExpanded(!expanded);
    // The person goes on writing where they were: the textarea keeps its caret while it has no focus.
    focusText();
  };
  const removeQuote = () => {
    quote!.onRemove();
    // The remove button goes with the quote, so focus goes back to the text, scrolling no box around it.
    focusText();
  };

  useLayoutEffect(() => bindComposerFrameFocus(frameRef.current!), MOUNT_ONLY); // eslint-disable-line react-hooks/exhaustive-deps
  // The frame's invalid mark, from the props, for the styles a focused invalid box keeps.
  // Stryker disable next-line StringLiteral: equivalent; the styles read whether the attribute is there, not its value.
  const frameInvalid = rest["aria-invalid"] === true || rest["aria-invalid"] === "true" ? "" : undefined;
  // A released drag lands here, once the text has taken its whole lines: the frame springs from where the pointer left it.
  useLayoutEffect(() => {
    if (!landing.current) return;
    landing.current = false;
    const frame = frameRef.current!;
    const from = frame.getBoundingClientRect().height;
    frame.style.height = "";
    const to = frame.getBoundingClientRect().height;
    held.current = null;
    const done = () => {
      settling.current = null;
      frame.style.height = "";
      frame.style.overflow = "";
      frame.style.justifyContent = "";
    };
    // Stryker disable next-line StringLiteral: the spring writes its first height in the next animation frame, before the browser paints, so no frame shows the box without this one.
    frame.style.height = `${from}px`;
    settling.current = spring({ from, to, element: frame, onUpdate: (value) => void (frame.style.height = `${value}px`), onRest: done });
  });
  // An unmount mid-spring stops it, so no frame writes to a box that has gone.
  // Stryker disable next-line ArrowFunction,ArrayDeclaration: a spring left running on a box that has gone writes to nothing a test can read.
  useEffect(() => () => void settling.current?.stop(), []);

  // After every render, once TextArea has fitted the box: a render that expands or collapses it
  // gives the frame its new height at once and clips it from the old one, the clip running to
  // nothing (a collapse reads its short height in a layout pass of its own first, then keeps the
  // toolbar and the old height while the clip closes). Nothing lays out while it runs.
  useLayoutEffect(() => {
    const frame = frameRef.current!;
    const body = bodyRef.current!;
    const content = contentRef.current!;
    const actions = actionsRef.current!;
    const running = move.current;
    // A render that leaves the box expanded or collapsed as it was lets the move run on, with whatever it mounted riding along.
    // Stryker disable next-line ConditionalExpression,OptionalChaining: a render that changes nothing during a move and one that restarts it with the same result differ only in frames a test cannot sample.
    if (running && height.current?.expanded === expanded) {
      running.join();
      return;
    }
    // Let the browser take the initial layout in its own frame, without forcing it in the commit.
    if (height.current === null) {
      const first = { expanded, px: Number.NaN, top: Number.NaN, actions: Number.NaN, text: null as TextPlace | null };
      height.current = first;
      requestAnimationFrame(() => {
        if (height.current !== first) return;
        first.px = frame.offsetHeight;
        Object.assign(first, places(frame, content, body, actions));
        first.text = textPlace(body);
      });
      return;
    }
    // A render before the first frame has measured the box, in the mode it mounted in, has nothing to move from and reads no height.
    if (Number.isNaN(height.current.px) && height.current.expanded === expanded) return;
    // A render that changes nothing about the box reads no layout in its commit: the height it would read
    // is taken in the next frame, where the browser has laid out anyway.
    if (!running && height.current.expanded === expanded) {
      const settled = height.current;
      requestAnimationFrame(() => {
        if (height.current !== settled) return;
        settled.px = frame.offsetHeight;
        Object.assign(settled, places(frame, content, body, actions));
        settled.text = textPlace(body);
      });
      return;
    }
    // Only an expand or collapse gets here, which measures the box at its natural height, so a line's easing still running stops first.
    growthRef.current!.stop();
    const inset = running ? clipTop(frame) : 0;
    // Where a move this one turns round has drawn the body and its buttons, and how tall it shows the box: their layout, moved by their translates now.
    const drawn = running ? { top: running.top - inset + shiftOf(content), actions: running.actions + shiftOf(actions), shown: running.full - inset } : null;
    running?.end(true);
    const toolbarElement = frame.querySelector<HTMLElement>("[data-ouro-composer-toolbar]");
    // What the frame holds, as tall as it is drawn in the layout the move holds: a part that comes or goes mid-way changes it.
    const holding = () => content.getBoundingClientRect().height + (frame.querySelector("[data-ouro-composer-context]")?.getBoundingClientRect().height ?? 0);
    // Everything the move reads of the layout it holds, before it writes a style: each write after a read would have the
    // browser restyle the box again. A collapse reads where things rest in a layout of its own, below.
    let { top, actions: placed } = places(frame, content, body, actions);
    let held = holding();
    // Out of the flow, not hidden, so the toolbar's own transitions run on.
    const toolbarPosition = toolbarElement?.style.position;
    // Stryker disable next-line ConditionalExpression,LogicalOperator,StringLiteral: the toolbar out of the flow only changes the short height by the toolbar row, which the sampled browser tests cover but a mutant run cannot tell from the long one.
    if (toolbarElement && leaving) toolbarElement.style.position = "absolute";
    let px = frame.offsetHeight;
    // Where the body and its buttons rest once the move is over, read in the same layout as the height.
    const resting = places(frame, content, body, actions);
    let rest = resting.top;
    const restActions = resting.actions;
    const restText = textPlace(body);
    // Stryker disable next-line ConditionalExpression: showing the toolbar again is undone by the next render's own style, so a test reads the same box.
    if (toolbarElement) toolbarElement.style.position = toolbarPosition!;
    const before = height.current;
    height.current = { expanded, px, top: rest, actions: restActions, text: restText };
    if (Number.isNaN(before.px)) return;
    const reduced = matchMedia(reducedQuery).matches;
    // A move this one turns round leaves its crossfade, if it had one, at once.
    fadeRef.current?.();
    fadeRef.current = null;
    // Stryker disable next-line ConditionalExpression,LogicalOperator,StringLiteral,EqualityOperator,ArithmeticOperator: only spares the copy crossfadeText makes to find that no line needs a crossfade; empty text, or a box that keeps its width, breaks its lines alike at both sizes, which that copy finds too.
    if (text !== "" && Math.abs(before.text!.width - restText.width) >= 0.5) fadeRef.current = crossfadeText(frame, body, before.text!, restText);
    if (reduced && !expanded) return;
    const from = drawn ? drawn.shown : before.px;
    // Stryker disable next-line EqualityOperator: a change of exactly half a pixel is no change a person sees.
    if (Math.abs(px - from) < 0.5 && !toolbarElement) return;
    const ring = ringRef.current!;
    // The frame and the ring hold their animations paused for two frames, and so do the parts inside. With reduced motion
    // neither runs one, and nothing is held.
    const elements = reduced ? [] : [frame, ring];
    let full = expanded ? px : Math.max(from, px);
    let gap = Math.abs(px - from);
    // Where the content starts and ends, below the frame's top; each part's length runs from its travel to 0 as the box
    // expands, and from 0 to it as it collapses, so its translate (its shift plus that length) goes from one to the other.
    let shifts!: [number, number];
    const ride = (name: string, [start, end]: readonly [number, number]) => {
      frame.style.setProperty(`--ouro-composer-${name}shift`, `${expanded ? end : start}px`);
      // Stryker disable next-line ArithmeticOperator: an expand rests in the layout it holds, so its content ends where it is laid out (an end of 0), and its travel is its start either way.
      frame.style.setProperty(`--ouro-composer-${name}travel`, `${expanded ? start - end : end - start}px`);
    };
    // The ring takes the frame's edge as it is drawn now (its border, corners and focus ring, in any state the app's theme
    // gives them), read with the frame's clip before the writes below.
    const style = getComputedStyle(frame);
    const margin = style.marginBlockStart;
    const edge = reduced ? null : {
      border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
      borderRadius: style.borderRadius,
      shape: style.getPropertyValue("corner-shape"),
      outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
      outlineOffset: style.outlineOffset,
      clip: moveClip(frame),
    };
    if (!expanded) frame.style.minHeight = `${full}px`;
    frame.style.setProperty("--ouro-composer-gap", `${gap}px`);
    frame.style.setProperty("--ouro-composer-margin", margin);
    if (edge) {
      ring.style.setProperty("--ouro-composer-gap", `${Math.abs(px - from)}px`);
      frame.style.clipPath = edge.clip;
      frame.style.transition = "none";
      ring.style.setProperty("--ouro-composer-full", `${full}px`);
      // The content keeps its place on screen: the body starts where it was drawn and ends where it rests, both measured from
      // the clip's top edge, and so do the buttons inside it, which a collapse puts beside the text and an expand under it.
      const [was, had] = drawn ? [drawn.top, drawn.actions] : [before.top, before.actions];
      const [startInset, endInset] = expanded ? [gap, 0] : [0, gap];
      shifts = [was - top + startInset, rest - top + endInset];
      ride("", shifts);
      ride("actions-", [had - placed, 0]);
      ring.style.border = edge.border;
      ring.style.borderRadius = edge.borderRadius;
      ring.style.setProperty("corner-shape", edge.shape);
      ring.style.outline = edge.outline;
      ring.style.outlineOffset = edge.outlineOffset;
      // Only the ring draws the edge while the move runs. The frame's own border and focus ring would paint under it where
      // the clip shows them, and their soft corner pixels, drawn twice, read as a heavier edge than the box has at rest.
      frame.style.borderColor = "transparent";
      frame.style.outlineColor = "transparent";
    }
    // Stryker disable next-line StringLiteral: a paused state that is not "paused" only lets the first two frames run, which no test can sample.
    for (const element of elements) element.style.animationPlayState = "paused";
    for (const element of [frame, ring]) element.setAttribute("data-ouro-moving", expanded ? "grow" : "shrink");
    // The ring keeps its foot where the frame's foot is, whatever the page around does with the move: the one read after the
    // writes, so the browser restyles the box once, in the state it moves in. The frame's top margin, which eases with the
    // clip, moves its foot and what holds it alike.
    if (edge) ring.style.bottom = `${(frame.offsetParent as HTMLElement).getBoundingClientRect().bottom - frame.getBoundingClientRect().bottom}px`;
    // The move's own animations on an element, never one the app runs there.
    const own = (element: Element | null) => element?.getAnimations().filter((animation) => animation instanceof CSSAnimation && animation.animationName.startsWith("ouro-composer-")) ?? [];
    // The parts inside the frame are held through the animations themselves: a style the frame passes down would restyle all
    // it holds as it lets go. A part that mounts while they wait is held as it joins.
    const riding = () => [frame.querySelector("[data-ouro-composer-toolbar]"), frame.querySelector("[data-ouro-composer-context]"), content, actions].flatMap(own);
    for (const animation of riding()) animation.pause();
    let finish!: () => void;
    const playing = new Promise<void>((resolve) => (finish = resolve));
    let frames = 0;
    let ended = false;
    const end = (duringEffect = false) => {
      if (ended) return;
      ended = true;
      // Stryker disable next-line all: cancelling the pending frame only stops a callback that the ended guard already ignores.
      cancelAnimationFrame(frames);
      // A collapse's toolbar unmounts here (leaving turns false), and that has to land before the two
      // lines below it: clearing data-ouro-moving lets --ouro-composer-inset, a registered property,
      // snap back to its own initial value (0, unclipped) on this same paint, and clearing minHeight
      // lets the frame take its natural height on that same paint too. Left to its own schedule, the
      // toolbar's unmount is a React commit the browser can paint after both of those, showing the
      // frame at its full natural height with the toolbar still mounted for one frame before it goes.
      // flushSync forces that commit now, while the frame is still clipped and pinned, so the
      // toolbar is already gone by the time either property is cleared. The two callers that pass
      // duringEffect leave leaving alone: a move interrupted by another render (running?.end(true)
      // above) runs after that render already set leaving for the move that replaces it, true for a
      // collapse, so the toolbar stays while it closes, and a move cut short by the box unmounting
      // has nothing left to draw. flushSync from inside React's own lifecycle is the call React warns against.
      // Only a collapse has a toolbar leaving: an expand's end that set it anyway would queue an update React can apply
      // after the render of a collapse the app starts at once, which takes that collapse's toolbar away on its first frame.
      if (!duringEffect && !expanded) flushSync(() => setLeaving(false));
      frame.removeAttribute("data-ouro-moving");
      ring.removeAttribute("data-ouro-moving");
      frame.style.minHeight = "";
      frame.style.clipPath = "";
      frame.style.borderColor = "";
      frame.style.outlineColor = "";
      // The edge's colours return with the transition still off and are read once, so the fade only ever runs between rest and focus, never from the transparent the move left.
      frame.getBoundingClientRect();
      frame.style.transition = "";
      for (const name of ["gap", "margin", "shift", "travel", "actions-shift", "actions-travel"]) frame.style.removeProperty(`--ouro-composer-${name}`);
      fadeRef.current?.();
      // Stryker disable next-line StringLiteral: clearing the paused state or writing any other value plays the animation the same.
      for (const element of elements) element.style.animationPlayState = "";
      ring.removeAttribute("style");
      move.current = null;
      finish();
    };
    // A part that comes or goes mid-way lands at once, as it does at rest, and the move goes on from there to the box's new
    // height: a context starts its keyframes late, so it takes the frame's start; the ring takes the new height, and a
    // collapse closes the clip, and moves the content, by what the box gained less.
    const join = () => {
      // The render that takes a collapse's toolbar away, inside end, changes nothing about the move.
      if (ended) return;
      const start = frame.getAnimations().find((animation) => animation instanceof CSSAnimation)?.startTime ?? null;
      const context = frame.querySelector("[data-ouro-composer-context]");
      // A context that mounts mid-way takes the clip's start; while the clip waits, unstarted, the context waits with it, and
      // the parts' release starts it with them.
      for (const animation of own(context)) animation.startTime = start;
      // Stryker disable next-line ConditionalExpression: with reduced motion nothing rides the clip, so what follows aims nothing, and the next move measures the box afresh.
      if (reduced) return;
      const tall = holding();
      // Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: a render that changes nothing about what the frame holds aims the move at the lengths it already has.
      if (Math.abs(tall - held) < 0.5) return;
      px += tall - held;
      held = tall;
      const now = places(frame, content, body, actions);
      const moved = now.top - top;
      top = now.top;
      rest += moved;
      placed = now.actions;
      full = expanded ? px : Math.max(full, px);
      ring.style.setProperty("--ouro-composer-full", `${full}px`);
      if (!expanded) {
        shifts = [shifts[0], shifts[1] + full - px - gap];
        gap = full - px;
        frame.style.minHeight = `${full}px`;
        // The running keyframes take the new lengths in place of the ones they read from the gaps when they started.
        for (const [element, length] of [[frame, gap], [ring, gap], [context, gap], [content, shifts[1] - shifts[0]]] as const) {
          // Stryker disable next-line ArrayDeclaration: with no context there is nothing to aim, and anything in its place is no CSSAnimation, which the loop skips.
          for (const animation of element?.getAnimations() ?? []) {
            if (!(animation instanceof CSSAnimation)) continue;
            const effect = animation.effect as KeyframeEffect;
            // Stryker disable next-line StringLiteral: the inset is registered with 0 as its initial value, which a start with no value takes.
            effect.setKeyframes([{ offset: 0, easing: effect.getKeyframes()[0]!.easing, "--ouro-composer-inset": "0px" }, { offset: 1, "--ouro-composer-inset": `${length}px` }]);
          }
        }
      }
      height.current = { expanded, px, top: rest, actions: restActions, text: restText };
      Object.assign(state, { full, top, actions: placed });
    };
    const state = { end, join, full, top, actions: placed };
    move.current = state;
    // The animations wait two frames, so the commit's own work does not eat their first ones.
    frames = requestAnimationFrame(() => {
      frames = requestAnimationFrame(() => {
        for (const element of elements) element.style.animationPlayState = "";
        const parts = riding();
        for (const animation of parts) animation.play();
        void Promise.allSettled([...elements.flatMap(own), ...parts].map((animation) => animation.finished)).then(() => {
          // One more frame, so the browser reports the animations' ends before they are removed.
          frames = requestAnimationFrame(() => end());
        });
      });
    });
    frame.dispatchEvent(new CustomEvent<ComposerMove>("ouro-composer-move", { bubbles: true, detail: { from, to: px, playing } }));
  });
  // Stryker disable next-line ArrowFunction,ArrayDeclaration: the cleanup only settles a move an unmount cut short, which leaves nothing a test can read.
  useEffect(() => () => move.current?.end(true), []);
  // Changes the text as the browser's own editing does, so Undo and Redo step through them; never in a read-only box.
  const edit = (change: (textarea: HTMLTextAreaElement) => void) => {
    const textarea = textareaRef.current!;
    if (!textarea.readOnly) change(textarea);
  };
  const format = (kind: ComposerFormat) =>
    richOn ? richRef.current!.format(kind) : edit((textarea) => {
      const change = formatEdit(textarea.value, textarea.selectionStart, textarea.selectionEnd, kind);
      insertText(textarea, change.from, change.to, change.text);
      textarea.setSelectionRange(change.start, change.end);
    });
  const insert = (text: string) => richOn ? richRef.current!.insert(text) : edit((textarea) => insertText(textarea, textarea.selectionStart, textarea.selectionEnd, text));
  useImperativeHandle(editorRef, () => ({ format, insert }));
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement | HTMLDivElement>) => {
    onKeyDown?.(event as KeyboardEvent<HTMLTextAreaElement>);
    // A word an input method is still composing ends with Enter, and Escape cancels it; those keys are the input method's.
    if (event.defaultPrevented || event.keyCode === 229) return;
    // A stale isComposing (ourostack/ouro-ui#3843) is trusted only until the editor itself has reported the word committed.
    if (event.nativeEvent.isComposing && !(richOn && richComposed.current)) return;
    // Every shortcut here holds Meta or Control, so a plain key skips the platform lookup.
    const mod = event.metaKey || event.ctrlKey;
    const apple = mod && isApple();
    const keys = richOn ? richShortcuts : composerShortcuts;
    const key = mod && (formatting || richOn) ? markFormats.find((kind) => pressed(event, keys[kind], apple)) : undefined;
    if (key) {
      event.preventDefault();
      format(key);
      return;
    }
    if (mod && canExpand && pressed(event, composerShortcuts.expand, apple)) {
      event.preventDefault();
      setExpanded(!expanded);
      return;
    }
    if (event.key === "Escape" && quote && text === "") {
      // This Escape is the quote's: a dialog around the composer stays open.
      event.preventDefault();
      event.stopPropagation();
      quote.onRemove();
      return;
    }
    if (event.key === "Escape" && expanded && canExpand) {
      // This Escape is the expanded box's: a dialog around the composer stays open.
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
      return;
    }
    // An open suggestion list (Autocomplete) owns Enter, Ctrl+Enter too.
    if (event.key !== "Enter" || event.currentTarget.hasAttribute("aria-activedescendant")) return;
    const sends = modEnter ? event.metaKey || event.ctrlKey : !event.shiftKey;
    if (!sends) return;
    event.preventDefault();
    send(event);
  };

  // With a catalogue, an emoji typed (from the system's emoji panel, which inserts it whole) goes in as its token.
  useEffect(() => {
    if (!catalogue || richOn) return;
    const control = textareaRef.current!;
    const typed = (event: InputEvent) => {
      // A word an input method is composing is the input method's until it ends; a replacement without text inserts none.
      if (event.isComposing || event.data === null || (event.inputType !== "insertText" && event.inputType !== "insertReplacementText")) return;
      insertTokens(control, event, event.data, catalogue);
    };
    control.addEventListener("beforeinput", typed);
    return () => control.removeEventListener("beforeinput", typed);
  }, [catalogue, richOn]);
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    onPaste?.(event);
    if (event.defaultPrevented) return;
    // An app's pasteText turns the paste into the box's text; with a catalogue, its emoji go in as tokens either way.
    const custom = pasteText?.(event.clipboardData);
    if (custom === undefined) {
      if (catalogue) insertTokens(event.currentTarget, event, event.clipboardData.getData("text/plain"), catalogue);
      return;
    }
    event.preventDefault();
    insert(catalogue ? emojiTextToTokens(custom, catalogue) : custom);
  };

  const notes = [sendDisabledReason !== undefined && !disabled ? `${id}-reason` : undefined, description ? `${id}-description` : undefined];
  const quoteIds = quote ? [`${id}-quote`, `${id}-excerpt`] : [];
  const removeLabel = quote && (quote.removeLabel ?? `Remove quote from ${quote.author}`);
  const describedBy = [describedByProp, ...quoteIds, ...notes].filter(Boolean).join(" ") || undefined;
  const reasonDrawn = notes[0] !== undefined && !hideSendDisabledReason;
  const reasonHidden = notes[0] !== undefined && hideSendDisabledReason;

  return (
    <div
      data-ouro="composer"
      data-expanded={expanded ? "" : undefined}
      data-sending={sending ? "" : undefined}
      data-send-disabled={sendDisabledReason !== undefined ? "" : undefined}
      className={cn("relative box-border flex min-w-0 flex-col gap-2", className)}
      // Stryker disable next-line ConditionalExpression,LogicalOperator: attaching onPointerEnter only while richOn and unbound only avoids redundant setRich calls once bound or in plain mode.
      onPointerEnter={richOn && rich === undefined ? needRich : undefined}
      // A press anywhere in the composer that isn't on a control of its own (the editor, a button, the resize
      // edge, a quote's link) still means "put the caret here", as a press on the text itself does — including a
      // consumer's own padding added through `className`, since that padding sits in this same box. Neither this
      // box nor the frame it wraps is itself focusable, so its own mousedown default action would otherwise blur
      // whatever's focused and focus nothing: block that default, then focus the editor.
      onMouseDown={(event) => {
        const target = event.target as HTMLElement;
        // A press in a portaled popup (an action's menu) reaches here through React but isn't in this box: focusing
        // the editor would close the menu before its item's click.
        if (!event.currentTarget.contains(target)) return;
        // Only a control inside this box counts: a scrolling panel around the composer is a control too, and must not swallow the press.
        const control = target.closest("textarea, [data-ouro-composer-editor], button, a, [role=button], [role=menuitem], [data-ouro-control]");
        if (control && event.currentTarget.contains(control)) return;
        event.preventDefault();
        focusText();
      }}
    >
      <div ref={frameRef} data-ouro-composer-frame="" data-ouro-composer-invalid={frameInvalid} data-ouro-tooltip-boundary="" data-ouro-part="frame" className={frameClass}>
        {resizable && <ComposerEdge label={resizeLabel} read={readEdge} onResize={resizeTo} onPull={pullTo} />}
        {context && (
          <div data-ouro-composer-context="" data-slot="composer-context" data-ouro-part="context" className={contextClass}>
            {context}
          </div>
        )}
        <div ref={contentRef} data-ouro-composer-content="" data-ouro-part="content" className={contentClass}>
          {toolbar && (
            <div data-ouro-composer-toolbar="" data-ouro-part="toolbar" className={toolbarClass}>
              {toolbar}
            </div>
          )}
          <QuoteStrip key={conversation} quote={quote}>
            {(quote, initialQuote) => (
            <div className="px-2 pt-2">
              <div data-ouro-composer-quote="" className={cn(quoteBoxClass, !initialQuote && quoteFadeClass)}>
                {quote.onActivate ? (
                  <button type="button" data-ouro-control="composer" data-ouro-part="quote" onClick={quote.onActivate} className={quoteButtonClass}>
                    <QuoteBody quote={quote} id={id} />
                  </button>
                ) : (
                  <div className={quoteBodyClass}>
                    <QuoteBody quote={quote} id={id} />
                  </div>
                )}
                <Tooltip content={removeLabel}>
                  <Button data-ouro-control="composer" data-ouro-part="remove" variant="plain" tone="secondary" size="sm" disabled={disabled} onClick={removeQuote} className="px-1.5">
                    <RemoveIcon />
                    <span className="sr-only">{removeLabel}</span>
                  </Button>
                </Tooltip>
              </div>
            </div>
            )}
          </QuoteStrip>
          {/* While the box expands, the text box is a layer of its own: WebKit then moves it as it is, rather than paint its text again in every frame the content carries it and the buttons pass over it. A collapse keeps its frames without one. */}
          {/* The text's padding is the textarea's own, out to the frame's edge, so a press anywhere around the text takes the caret where it lands. At rest the padding makes the text row as tall as the actions' (the send button, lg, and its padding), so one line sits centred beside the icons; the actions stay at the bottom as the text grows. */}
          <div
            ref={bodyRef}
            data-ouro-composer-body=""
            className={cn(
              "relative flex min-w-0 flex-wrap items-end group-data-[ouro-moving=grow]/frame:motion-safe:[&>:first-child]:will-change-transform group-data-[ouro-composer-rewrap]/frame:isolate group-data-[ouro-composer-rewrap]/frame:[&>:first-child]:opacity-0 [--ouro-composer-action-h:calc(var(--spacing)*9)] [--ouro-composer-lh:1.5rem] [--ouro-composer-action-pad:max(var(--ouro-gap-min),var(--spacing))] [--ouro-composer-py:calc((var(--ouro-composer-action-h)+var(--ouro-composer-action-pad)*2-var(--ouro-composer-lh))/2)] [&_:is(textarea,[data-ouro-composer-editor],[data-ouro-composer-placeholder])]:[--ouro-text-area-py:var(--ouro-composer-py)] sm:[--ouro-composer-action-h:calc(var(--spacing)*8)] sm:pointer-fine:[--ouro-composer-lh:1.25rem]",
              (actions || showSendLabel) && "[--ouro-composer-action-h:calc(var(--spacing)*11)] sm:[--ouro-composer-action-h:calc(var(--spacing)*9)]",
              canExpand && "[--ouro-composer-action-pad:max(var(--ouro-gap-min),calc(var(--spacing)*2))]",
            )}
          >
            {richOn ? (
              <RichBox
                Editor={rich?.Editor}
                onNeedEditor={needRich}
                handleRef={richRef}
                conversation={conversation}
                catalogue={catalogue}
                highlights={highlights}
                onHighlightsChange={onHighlightsChange}
                pasteText={pasteText}
                acceptPicture={acceptPicture}
                onPicturesChange={onPicturesChange}
                label={label}
                value={text}
                onValueChange={change}
                placeholder={placeholder}
                disabled={disabled}
                readOnly={rest.readOnly}
                describedBy={describedBy}
                rows={rows}
                maxRows={maxRows}
                onKeyDown={keyDown}
                enterSends={!modEnter}
                composedRef={richComposed}
                autoFocus={rest.autoFocus === true}
                focusFrom={plainFocus}
                name={name}
                controlRef={ref as Ref<HTMLDivElement> | undefined}
                markdownOffsets={offsets === "markdown"}
                onInput={rest.onInput as FormEventHandler<HTMLDivElement> | undefined}
                onSelect={rest.onSelect as FormEventHandler<HTMLDivElement> | undefined}
                onFocus={rest.onFocus as FocusEventHandler<HTMLDivElement> | undefined}
                onBlur={rest.onBlur as FocusEventHandler<HTMLDivElement> | undefined}
                ownAttrs={ownAttrsOf(rest)}
                comboboxProps={{
                  role: rest["aria-autocomplete"] ? "combobox" : rest.role,
                  "aria-expanded": rest["aria-autocomplete"] ? !!rest["aria-controls"] : undefined,
                }}
                data-slot="composer-rich"
                className={cn("min-w-[min(12rem,100%)] flex-1 basis-48 ps-3 pe-[max(calc(var(--spacing)*2),var(--ouro-gap-min))]", expanded && "w-full flex-auto")}
              />
            ) : (
            <TextArea
              {...rest}
              style={{ maxHeight: `min(calc(${maxRows}lh + var(--ouro-text-area-frame)), ${windowCap})`, ...textScroll, ...rest.style }}
              ref={setRef}
              label={label}
              hideLabel
              name={name}
              variant="plain"
              autoGrow
              rows={rows}
              maxRows={maxRows}
              value={text}
              onValueChange={change}
              placeholder={placeholder}
              disabled={disabled}
              highlights={highlights}
              onHighlightsChange={onHighlightsChange}
              onKeyDown={keyDown}
              onPaste={paste}
              aria-describedby={describedBy}
              // Expanded, the text takes the whole width, and the buttons go on a row under it.
              className={cn("min-w-[min(12rem,100%)] flex-1 basis-48 [&_textarea]:ps-3 [&_textarea]:pe-[max(calc(var(--spacing)*2),var(--ouro-gap-min))]", expanded && "w-full flex-auto")}
            />
            )}
            <span ref={thumbRef} aria-hidden="true" hidden data-slot="composer-scroll-thumb" className={scrollThumbClass} />
            {/* A ModelPicker steps down as it narrows: with one, the actions ask the row for its smallest form only, so they share the text's row until even that can't fit, and take what the text leaves up to its whole forms, with its buttons at the end, beside the send button. */}
            <div ref={actionsRef} data-ouro-part="actions" className={actionsClass}>
              {canExpand && (
                <Tooltip
                  content={
                    <span className="inline-flex items-center gap-2">
                      {expandLabel}
                      <Kbd keys={composerShortcuts.expand} />
                    </span>
                  }
                >
                  <Button
                    data-ouro-control="composer"
                    data-ouro-part="expand"
                    // Beside the app's actions it takes Button's own size, as theirs do.
                    size={actions ? undefined : "sm"}
                    variant={expanded ? "outline" : "plain"}
                    tone={expanded ? "primary" : "secondary"}
                    aria-label={expandLabel}
                    aria-pressed={expanded}
                    aria-keyshortcuts={ariaKeyShortcuts(composerShortcuts.expand, platform)}
                    disabled={disabled}
                    // A press keeps focus, and the caret, in the text.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={toggleExpanded}
                  >
                    <ExpandIcon expanded={expanded} />
                  </Button>
                </Tooltip>
              )}
              {actions}
              {(() => {
                const askFirst = !(onStop || ready || sending) && !disabled && sendDisabledReason === undefined;
                const icon = onStop ? <StopIcon /> : sendIcon ?? <SendIcon />;
                const sendButton = (
                  <Button
                    data-ouro-control="composer"
                    data-ouro-part={onStop ? "stop" : "send"}
                    size={actions || showSendLabel ? "md" : "sm"}
                    {...(showSendLabel && !onStop ? {} : { variant: "plain" as const })}
                    aria-label={onStop ? stopLabel : sendLabel}
                    {...(onStop && stopKeys ? { "aria-keyshortcuts": stopKeys } : {})}
                    aria-describedby={notes[0]}
                    disabled={!(onStop || ready || sending || askFirst)}
                    disabledReason={askFirst ? "Write a message first" : undefined}
                    loading={onStop ? false : sending}
                    loadingLabel={sendingLabel}
                    onClick={onStop ?? send}
                  >
                    {/* One child when icon-only: Button reads a single element as square. */}
                    {showSendLabel && !onStop ? <>{icon}{sendLabel}</> : icon}
                  </Button>
                );
                // One shape in every state, so Send stays the same element as the box empties and fills: a new one under a
                // resting pointer would get a pointerenter and open its tooltip. An empty Send says why through its own
                // tooltip, so this one has no text then; a second "Send" one over it would overlap.
                return <Tooltip content={(showSendLabel && !onStop) || askFirst ? undefined : onStop ? stopLabel : sendLabel}>{sendButton}</Tooltip>;
              })()}
            </div>
          </div>
          {hasAttachments && (
            <div role="group" aria-label={attachmentsLabel} data-ouro-composer-attachments="" className="flex min-w-0 flex-wrap gap-2 px-2 pt-1 pb-2">
              {attachments}
            </div>
          )}
        </div>
      </div>
      <span ref={ringRef} aria-hidden="true" data-ouro-composer-ring="" data-slot="composer-ring" data-ouro-part="ring" className={ringClass} />
      {(reasonDrawn || description) && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground">
          {reasonDrawn && (
            <span id={notes[0]} data-ouro-composer-reason="" className="font-medium text-[color-mix(in_oklab,var(--muted-foreground)_70%,var(--foreground))]">
              {sendDisabledReason}
            </span>
          )}
          {description && (
            <span id={notes[1]} data-ouro-composer-description="">
              {description}
            </span>
          )}
        </div>
      )}
      {reasonHidden && (
        <span id={notes[0]} data-ouro-composer-reason="" className="sr-only">
          {sendDisabledReason}
        </span>
      )}
    </div>
  );
}
