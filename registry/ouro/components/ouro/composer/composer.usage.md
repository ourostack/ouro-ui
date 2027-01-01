# Composer

Generated from the source beside it and installed with it, so the two match.

A chat message box: text that grows from one line as the person writes, a send button, and room for the rest of a composer, in one frame with one focus outline. Enter sends and Shift+Enter starts a new line, or `sendOn="mod-enter"` for Ctrl+Enter, and Enter never sends mid-word in an input method. A press anywhere around the text, out to the frame's edge, puts the caret where it lands, as in a text field.

```tsx
import { Composer } from "@/components/ouro/composer/composer";

<Composer label="Message Mia" placeholder="Write a message" onSend={(text) => send(text)} />
<Composer
  label="Reply"
  value={text}
  onValueChange={setText}
  onSend={(text) => { send(text); setText(""); }}
  highlights={[{ start: 0, end: 22, label: "Suggested by your assistant" }]}
  description="Your assistant's suggestions are underlined."
  actions={<Button variant="plain" aria-label="Attach a file" onClick={attach}><PaperclipIcon /></Button>}
  attachments={files.length > 0 && files.map((file) => <Attachment key={file.name} name={file.name} onRemove={() => remove(file)} />)}
  sendDisabledReason={offline ? "You're offline. Sending resumes when you reconnect." : undefined}
/>
<Composer
  label="Reply to Ana"
  quote={quoted && { author: quoted.author, excerpt: quoted.text, onRemove: () => setQuoted(undefined), onActivate: () => scrollTo(quoted.id) }}
  onSend={(text) => { send(text, quoted?.id); setQuoted(undefined); }}
/>
<Composer label="Reply" defaultExpanded={false} toolbar={<Toolbar label="Formatting" items={formatting} />} onSend={(text) => send(text)} />
```

- Use `TextArea` instead for a long text that is saved rather than sent, and `Message` for a message once it is sent.

The text is plain text, so emoji from an image catalogue go in as `:shortcode:` tokens: an `Autocomplete` trigger with `catalogue` inserts them as the person types `:` and a few letters, and an `EmojiPicker` with `catalogue` in `actions` gives its `selection.token` to put at the caret. `EmojiText` draws the tokens as the catalogue's images once the message is sent. Given the `catalogue` too, Composer puts an emoji typed from the system's emoji panel or pasted in as its token as well.

Props (* is required):
- acceptPicture: ((file: File) => boolean | string | Promise<boolean | string>). Decides what becomes of a picture pasted or dropped into a `format="rich"` box: `false` refuses it, a string is the address to show and write instead (an upload's URL), and `true`, or leaving the prop out, takes it as a `blob:` address.
- actions: ReactNode. Buttons before the send button: emoji, attach a file, show formatting. Ouro `Button`s with `variant="plain"` and an `aria-label`.
- attachments: ReactNode. Files waiting to go with the message, shown in a row inside the box under the text: `Attachment` items with `onRemove`. Pass it only when there are some; with it, the message can be sent without text.
- attachmentsLabel: string = "Attachments". A name for the attachments row, for screen readers.
- catalogue: EmojiCatalogue. An image emoji catalogue.
- className: string. Layout only: margins, width, grid placement (`mt-2`). Appearance classes warn in development.
- context: ReactNode. A quiet line inside the box, above the text and the `toolbar`: what to know before writing, such as the status messages of the people it goes to. It is part of the box, so a person's drag taller and an expand take it with them.
- conversation: string. Which conversation this box writes to, such as its id.
- defaultExpanded: boolean. Whether it starts expanded, for an uncontrolled composer that the expand button opens; `false` to start small.
- defaultHeight: number | null. The text's starting height in px, for a composer that keeps it itself.
- defaultValue: string. The starting text, for an uncontrolled composer, which clears itself after a send.
- description: ReactNode. A quiet line under the box, read as the text's description: what the marks mean, a character count. In a composer that expands, leave out the send keys: the line already names them.
- disabled: boolean. Disables the whole composer: the box and the send button.
- editorRef: Ref<ComposerEditor>. A handle that formats the text and inserts into it, for a formatting bar, an emoji button or a link dialog.
- expanded: boolean. The bigger box for a long message, as a chat app's format button opens: taller (`expandedRows`, growing to `expandedMaxRows`), with the `toolbar`, and Enter starts a new line while Ctrl+Enter (Command+Enter on a Mac) or the send button sends, whatever `sendOn` says.
- expandedMaxRows: number = 20. Lines the expanded box grows to before it scrolls, or fewer where 40% of the window's height holds fewer (see `rows`).
- expandedRows: number = 6. Lines the expanded box starts with.
- expandLabel: string = "Expand". The expand button's name, which its tooltip shows too.
- format: "plain" | "rich". `"rich"` makes the text box a rich-text editor: bold, italic, underline, strikethrough and code, as the keys ⌘B, ⌘I, ⌘U, ⌘⇧X and ⌘⇧E, and as light Markdown typed (`**bold**`, `_italic_`, `++underline++`, `~~strike~~`, a backtick for code).
- formatting: boolean. Teams' formatting keys in the box: ⌘B bold, ⌘I italic, ⌘U underline, ⌘⌥X strikethrough and ⌘⇧C code (Ctrl for ⌘, Alt for ⌥, off Apple platforms), each as a `ComposerFormat`.
- height: number | null. The text's height in px, for a composer whose app keeps it; pair it with `onHeightChange`. `null` is the `rows` height. It lands on the nearest whole line.
- hideSendDisabledReason: boolean. Keeps the `sendDisabledReason` line from being drawn under the box. Sending stays off, the reason is still the box's description for screen readers, and Enter still says it.
- highlights: readonly TextAreaHighlight[]. Ranges of the text to mark in place, as TextArea's `highlights`: words an assistant suggested, spelling notes. In `format="rich"` the ranges are indexes into the Markdown `value`, which the box marks over the formatted text.
- label*: string. What the message box is for, read as its name: "Message Mia", "Reply in thread". Required: the box shows `placeholder`, which is not a label.
- maxRows: number = 10. Lines it grows to before it scrolls, or fewer where 40% of the window's height holds fewer (see `rows`).
- name: string. The form field name the text submits under.
- newLineLabel: string = "New line". What the new-line keys do, in the line under a composer that expands, after the send keys and `sendLabel`.
- offsets: "text" | "markdown". What the rich editor's element (`ref`) answers `value`, `selectionStart`, `selectionEnd`, `setSelectionRange` and `setRangeText` over.
- onExpandedChange: ((expanded: boolean) => void). Called when the person expands or collapses it: the expand button, or Escape. With it, or with `defaultExpanded`, the expand button shows first among the actions.
- onHeightChange: ((height: number | null) => void). Called when the person lets go of the edge, or presses a key on it, with the height the text holds in px, or `null` at the `rows` height.
- onHighlightsChange: ((highlights: TextAreaHighlight[]) => void). Called with the highlights moved to fit the text after the person edits it, as TextArea's; in rich mode the ranges stay Markdown indexes.
- onPicturesChange: ((pictures: ComposerPicture[]) => void). Told the pictures in the text, with the file that was pasted or dropped, whenever they change. The Markdown writes a picture as `![alt](src)`.
- onSend*: (text: string, event: ComposerSendEvent) => void. Called with the text when the person sends: Enter in the box (see `sendOn`) or the send button. The event says which, and `event.isTrusted` that a person did it.
- onStop: (() => void). An answer is streaming: the button becomes Stop, enabled, and a press calls this. Enter still sends the next message.
- onValueChange: ((value: string) => void). Called with the new text when it changes.
- pasteText: ((data: DataTransfer) => string | undefined). Turns a paste into the box's text, such as formatted text into Markdown: return the text, or `undefined` for the browser's own paste.
- placeholder: string. An example of what to write, shown on the first line while the box is empty.
- quote: ComposerQuote. The message this one replies to, shown inside the box above the text until it is sent or removed: a bar, the author, a line of what they wrote and a remove button. Screen readers hear it as part of the text's description.
- ref: Ref<HTMLTextAreaElement>. The `<textarea>`.
- resizable: boolean. Puts an edge along the box's top that the person drags, or reaches with the keyboard, to make the text taller: ArrowUp and ArrowDown move it by a line, Home takes it to the `rows` height and End to its ceiling.
- resizeLabel: string = "Resize the message box". The resize edge's name, read aloud. Use it with `resizable`.
- rows: number = 1. Lines the box starts with. How tall it gets from there: - It grows a line at a time as the words wrap, and shrinks the same way as they are deleted or a send clears them.
- sendDisabledReason: string. Sending is off, and why: "Sending is off while you review the draft". The person can still write; the send button is disabled, the reason shows under the box and is read with it, and pressing Enter says it again.
- sendIcon: ReactNode = a paper plane. The send button's icon, for a box whose button doesn't send a new message (an edit's Save takes a check mark).
- sending: boolean. The message is on its way: the send button shows a spinner, and nothing more sends until it is done.
- sendingLabel: string = "Sending". What screen readers hear when `sending` turns on.
- sendLabel: string = "Send". The send button's name, which its tooltip shows too.
- sendOn: "enter" | "mod-enter" = "enter". Which key sends. `enter`: Enter sends and Shift+Enter starts a new line, as chat apps do. `mod-enter`: Ctrl+Enter (Command+Enter on a Mac) sends and Enter starts a new line, for long messages.
- sendWhileSending: boolean = false. While `sending`, Return still calls `onSend`, for an app that queues the next message behind the one on its way; the button keeps its spinner.
- showSendLabel: boolean = false. Draw `sendLabel` beside the send icon, on a solid button, for a message that is weighty to send, such as an email. The tooltip goes, since the label is on show.
- stopKeys: string. The `aria-keyshortcuts` value of the Stop button, for a key the caller binds to the same stop.
- stopLabel: string = "Stop". The Stop button's name, which its tooltip shows too.
- tallest: ((frame: HTMLElement) => number) = the larger of `maxRows`' height and a share of the window. How tall the frame may be made, in px, read as a drag or a key starts. Use it with `resizable` where the room around the box is the app's, such as a reply box that must leave a message showing above it.
- toolbar: ReactNode. Tools shown above the text, inside the box: a formatting bar. In a composer that expands, it shows only while expanded; otherwise pass it only while it should show.
- value: string. The text, for a controlled composer; pair it with `onValueChange`, and clear it yourself once the message is sent.

It also takes the element's own attributes and handlers, such as `id`, `aria-*`, `value`, `defaultValue` and `onChange`.

```ts
interface ComposerEditor {
  /** Applies a format to the selection, or takes it away when the selection has it already. */
  format: (format: ComposerFormat) => void;
  /** Puts text in place of the selection, or at the caret: an emoji, a link. Use `{ format: "markdown" }` for formatted rich text; a plain composer inserts it literally. */
  insert: (text: string, options?: { format?: "text" | "markdown" }) => void;
}
type ComposerFormat = "bold" | "italic" | "underline" | "strike" | "code" | "bullets" | "numbers" | "quote" | "codeBlock" | "link";
interface ComposerPicture {
  /** Names the picture while it is in the box; it does not reach the Markdown. */
  id: string;
  /** The address the picture draws from and the Markdown writes, without the Markdown's size hint (`#ouro=1200x800`). */
  src: string;
  /** What a screen reader says of the picture; empty reads as "picture". */
  alt: string;
  /** The file the person pasted or dropped, for an app that uploads it. Absent for a picture read in from Markdown. */
  file?: File | undefined;
}
interface ComposerQuote {
  /** Who wrote the quoted message: "Ana Lind", or "You". */
  author: string;
  /** What they wrote, or its start. One line shows, cut with an ellipsis. */
  excerpt: string;
  /** What the quote shows in place of `author`, when plain text cannot draw it: a name with its emoji as pictures (`<EmojiText text={name} catalogue={catalogue} />`). */
  authorContent?: ReactNode;
  /** What the quote shows in place of `excerpt`, when plain text cannot draw it: the line with its emoji as pictures (`<EmojiText text={line} catalogue={catalogue} />`), on one line, cut with an ellipsis. */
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
type ComposerSendEvent = KeyboardEvent<HTMLTextAreaElement | HTMLDivElement> | MouseEvent<HTMLButtonElement>;
interface EmojiCatalogue {
  /** Names this set of emoji, for an app that makes a new catalogue object, emoji and all, each time it draws: catalogues with the same id share one index of their emoji, so change it when the emoji change (`"contoso-2026-11"`), an emoji edited in place included. */
  id?: string | undefined;
  /** The categories, in the order they show. An emoji in more than one counts once, by its id. */
  categories: readonly EmojiCatalogueCategory[];
}
interface EmojiCatalogueCategory {
  /** Identifies the category, unique in the catalogue: `"people"`, `"custom"`. */
  id: string;
  /** Its name, shown as its heading and read for its button: `"People"`, or the organization's name for its custom emoji. */
  label: string;
  /** What its button in a picker's category bar shows: an icon element. Defaults to its first emoji's image. */
  icon?: ReactNode;
  /** Its emoji, in the order they show. */
  items: readonly EmojiItem[];
}
interface EmojiFilmstrip {
  /** The filmstrip image's address. */
  src: string;
  /** Frames a second. */
  fps: number;
}
interface EmojiItem {
  /** Identifies the emoji, unique in the catalogue: `"party"`. Reactions, recents and `:id:` tokens use it. */
  id: string;
  /** Its name, which is the image's `alt`, what screen readers hear and what the search matches first: `"Party popper"`. */
  name: string;
  /** The still image's address. It shows whenever the emoji is not playing, and always with reduced motion. */
  src: string;
  /** Sizes of the still image for sharper screens, as `<img srcset>`: `"party-2x.png 2x"`. */
  srcSet?: string | undefined;
  /** An animated image (GIF, animated WebP or PNG), which plays while the pointer is on the emoji or on the button around it, or that button has focus. With reduced motion it never plays. */
  animatedSrc?: string | undefined;
  /** The animation as a filmstrip, square frames stacked top to bottom in one image, for an emoji without `animatedSrc`: while the emoji plays, it steps through the frames at `fps`; otherwise, and always with reduced motion, `src` shows. */
  filmstrip?: EmojiFilmstrip | undefined;
  /** The still image's width in pixels, given to the `<img>` so the page keeps its shape while it loads. It shows at the text's size. */
  width?: number | undefined;
  /** The still image's height in pixels, as `width`. */
  height?: number | undefined;
  /** Short names typed between colons, without them: `["party", "tada"]`. The first makes the emoji's token, `:party:`. */
  shortcodes?: readonly string[] | undefined;
  /** More words the search matches: `["celebrate", "hooray"]`. */
  keywords?: readonly string[] | undefined;
  /** The emoji as plain text, such as its Unicode character (`"🎉"`), for places an image cannot go (a copied message, a notification). `EmojiText` finds it in messages and draws the image; Ouro never draws it as text. */
  text?: string | undefined;
  /** It is the organization's or app's own emoji rather than one of the standard set. Ouro draws it the same; apps can label or treat it apart. */
  custom?: boolean | undefined;
  /** The emoji in Unicode's five skin tones, light to dark; leave it out for an emoji without tones. */
  skinTones?: readonly EmojiItemTone[] | undefined;
}
interface EmojiItemTone {
  /** Identifies the emoji in this tone, unique in the catalogue: `"thumbs-up-tone3"`. Reactions and tokens use it. */
  id: string;
  /** The still image's address. */
  src: string;
  /** Sizes of the still image for sharper screens, as `<img srcset>`: `"wave-2x.png 2x"`. */
  srcSet?: string | undefined;
  /** An animated image (GIF, animated WebP or PNG), shown while the emoji plays; the still one shows otherwise. */
  animatedSrc?: string | undefined;
  /** The animation as a filmstrip of square frames, played while the emoji plays, for a tone without `animatedSrc`. */
  filmstrip?: EmojiFilmstrip | undefined;
  /** The emoji in this tone as text (`"👍🏽"`), which `EmojiText` finds in messages; Ouro never draws it as text. */
  text?: string | undefined;
}
interface TextAreaHighlight {
  /** Where the mark starts: the index of its first character in the text. */
  start: number;
  /** Where it ends: the index just after its last character. */
  end: number;
  /** What the mark means, which screen readers hear with the words it marks: "Suggested by your assistant", "Possible spelling mistake". Required, so no mark is shown only to sighted people. */
  label: string;
  /** The mark's colour, a theme tone. `destructive` and `warning` draw a wavy underline, as spelling and grammar checkers do; the others a dotted underline on a faint tint. @default "primary" */
  tone?: "primary" | "secondary" | "destructive" | "success" | "warning" | undefined;
  /** Your own id for the mark. An edit inside a mark splits it, and both pieces keep its id. */
  id?: string | undefined;
}
```
