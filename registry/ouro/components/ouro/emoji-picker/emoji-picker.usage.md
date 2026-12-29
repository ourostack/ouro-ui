# EmojiPicker

Generated from the source beside it and installed with it, so the two match.

An emoji picker for reactions and for putting emoji into text. It has a search field, a bar of categories, an optional row of quick reactions, a skin tone choice and a grid of the platform's own emoji, in a `Popover` that is a bottom sheet on phones. The app passes the emoji by category, with names and keywords in its own language, and the person's frequently used ones.

```tsx
import { EmojiPicker } from "@/components/ouro/emoji-picker/emoji-picker";

<EmojiPicker
  label="Add a reaction"
  trigger={<Button variant="plain" aria-label="Add a reaction"><SmileIcon /></Button>}
  categories={categories}
  frequent={frequent}
  quick={quickReactions}
  skinTone={tone}
  onSkinToneChange={setTone}
  onSelect={(selection) => react(message.id, selection.emoji)}
/>
<EmojiPicker
  label="Add a reaction"
  trigger={<Button variant="plain" aria-label="Add a reaction"><SmileIcon /></Button>}
  catalogue={catalogue}
  frequent={recentIds}
  quick={["like", "heart", "laugh"]}
  placeholder="/emoji/waiting.svg"
  onSelect={(selection) => react(message.id, selection.id)}
/>
```

- Use `ReactionBar` instead to show a message's reactions and its few quick ones, with an EmojiPicker beside it for the rest.
- Use `Command` instead for a searchable list of actions.

The search matches the start of any word in an emoji's name, keywords or shortcodes, ignoring case and accents, and announces how many it found. The grid is one Tab stop: the arrow keys move through it, Home and End go to the ends of a row (with Ctrl, of the grid), Page Down and Page Up go to the next and previous category, and Enter chooses. Every emoji is named for screen readers, and the one in focus shows large with its name under the grid. Choosing one calls `onSelect` and closes the picker; Escape closes it too.

Props (* is required):
- align: "start" | "center" | "end" = "center". How the popover lines up with the trigger along that side.
- categoriesLabel: string = "Categories". What screen readers hear for the category bar.
- className: string. Layout only, applied to the panel inside the popover: width (`w-full`). Appearance classes warn in development.
- closeLabel: string = "Close". The label of the popover's close button, which only screen-reader and keyboard users see.
- failedLabel: string = "The emoji couldn't load. Try again, or reload the page.". What is announced when the picker's own code can't be fetched and it closes again.
- frequentLabel: string = "Frequently used". The heading of the frequently used emoji.
- label*: string. What the picker is for, which names it for screen readers: `"Add a reaction"`, `"Insert emoji"`. Required.
- noResultsLabel: string = "No emoji found". What shows, and is announced, when nothing matches the search.
- onSkinToneChange: ((skinTone: EmojiSkinTone) => void). Called with the new skin tone when the person picks one, so the app can keep it.
- presentation: "popover" | "auto" | "sheet" = "auto". `auto`, the default, is a popover from 640px up and a bottom sheet below. `popover` stays beside the trigger at every width; `sheet` is always a bottom sheet.
- quickLabel: string = "Quick reactions". What screen readers hear for the `quick` row.
- resultsLabel: string = "{count} emoji". The heading of the search results, also announced as they change; `{count}` is the number found.
- searchLabel: string = "Search emoji". The search field's label and placeholder.
- side: "top" | "bottom" | "left" | "right" = "bottom". The side of the trigger the popover sits on; it flips when there is no room.
- skinTone: "default" | "light" | "medium-light" | "medium" | "medium-dark" | "dark". The skin tone the emoji show in, when you keep it (in the person's settings, say). Pair it with `onSkinToneChange`. Without it, the picker remembers the tone while it is mounted.
- skinToneLabel: string = "Skin tone". The name of the skin tone button and its choices.
- skinToneNames: Readonly<Record<EmojiSkinTone, string>> = { default: "Default", light: "Light", "medium-light": "Medium-light", medium: "Medium", "medium-dark": "Medium-dark", dark: "Dark" }. The name of each skin tone, for other languages.

And the props of exactly one of these; mixing them is a type error.

Catalogue controlled. A controlled EmojiPicker of an image catalogue's emoji: you own `open`, update it in `onOpenChange`, and say what it points at with `anchor`.
- anchor*: RefObject<HTMLElement | null>. The element the picker points at, usually the button that toggles it: `anchor={buttonRef}`.
- catalogue*: EmojiCatalogue. The emoji the picker offers, as images, by category, in order: a standard set, and an organization's custom emoji in a category of their own. The search matches their names, shortcodes and keywords.
- frequent: readonly string[]. The ids of the person's frequently used or recent emoji, which the app keeps (a tone's id shows its emoji). Shown first, under `frequentLabel`. An id the catalogue no longer has is left out.
- onOpenChange*: (open: boolean) => void. Called with `false` when the person dismisses the picker (Escape, an outside press, the close button) or chooses an emoji, and when the picker's own code can't be fetched.
- onSelect*: (selection: EmojiPickerCatalogueSelection, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void. Called with the chosen emoji when the person presses one, or presses Enter in the search for its first result; the picker then closes. The event comes second, so the app can check `event.isTrusted` before it acts.
- open*: boolean. Whether the picker is open.
- placeholder: string | ReactElement. Shows in each emoji's place until its picture has loaded and decoded, as `Emoji`'s `placeholder`: an image's address, or an element.
- quick: readonly string[]. The ids of a row of emoji above the categories for a single press, such as the quick reactions on a message.

Catalogue with trigger. An uncontrolled EmojiPicker of an image catalogue's emoji: `trigger` opens and closes it.
- catalogue*: EmojiCatalogue. The emoji the picker offers, as images, by category, in order: a standard set, and an organization's custom emoji in a category of their own. The search matches their names, shortcodes and keywords.
- frequent: readonly string[]. The ids of the person's frequently used or recent emoji, which the app keeps (a tone's id shows its emoji). Shown first, under `frequentLabel`. An id the catalogue no longer has is left out.
- onSelect*: (selection: EmojiPickerCatalogueSelection, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void. Called with the chosen emoji when the person presses one, or presses Enter in the search for its first result; the picker then closes. The event comes second, so the app can check `event.isTrusted` before it acts.
- placeholder: string | ReactElement. Shows in each emoji's place until its picture has loaded and decoded, as `Emoji`'s `placeholder`: an image's address, or an element.
- quick: readonly string[]. The ids of a row of emoji above the categories for a single press, such as the quick reactions on a message.
- trigger*: ReactElement. The element that opens and closes the picker, usually an icon Button: `trigger={<Button aria-label="Add a reaction">…</Button>}`.

Controlled. A controlled EmojiPicker of the platform's emoji: you own `open`, update it in `onOpenChange`, and say what it points at with `anchor`.
- anchor*: RefObject<HTMLElement | null>. The element the picker points at, usually the button that toggles it: `anchor={buttonRef}`.
- categories*: readonly EmojiPickerCategory[]. Every emoji the picker offers, by category, in order. The app supplies them, so it picks the set, the names and the language.
- frequent: readonly EmojiPickerEmoji[]. The person's frequently used emoji, which the app keeps. Shown first, under `frequentLabel`, with its own button in the category bar.
- onOpenChange*: (open: boolean) => void. Called with `false` when the person dismisses the picker (Escape, an outside press, the close button) or chooses an emoji, and when the picker's own code can't be fetched.
- onSelect*: (selection: EmojiPickerSelection, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void. Called with the chosen emoji when the person presses one, or presses Enter in the search for its first result; the picker then closes. The event comes second, so the app can check `event.isTrusted` before it acts.
- open*: boolean. Whether the picker is open.
- quick: readonly EmojiPickerEmoji[]. A row of emoji above the categories for a single press, such as the quick reactions on a message.
- renderEmoji: EmojiRender. Draws an emoji in the grid, the quick row, the preview, the category buttons (each category's first emoji) and the skin tone choice (the first emoji with tones), for an app with its own emoji art: return an image 1em square, so it takes the size of the text, with an empty `alt` (the button already has the emoji's name).

With trigger. An uncontrolled EmojiPicker of the platform's emoji: `trigger` opens and closes it.
- categories*: readonly EmojiPickerCategory[]. Every emoji the picker offers, by category, in order. The app supplies them, so it picks the set, the names and the language.
- frequent: readonly EmojiPickerEmoji[]. The person's frequently used emoji, which the app keeps. Shown first, under `frequentLabel`, with its own button in the category bar.
- onSelect*: (selection: EmojiPickerSelection, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void. Called with the chosen emoji when the person presses one, or presses Enter in the search for its first result; the picker then closes. The event comes second, so the app can check `event.isTrusted` before it acts.
- quick: readonly EmojiPickerEmoji[]. A row of emoji above the categories for a single press, such as the quick reactions on a message.
- renderEmoji: EmojiRender. Draws an emoji in the grid, the quick row, the preview, the category buttons (each category's first emoji) and the skin tone choice (the first emoji with tones), for an app with its own emoji art: return an image 1em square, so it takes the size of the text, with an empty `alt` (the button already has the emoji's name).
- trigger*: ReactElement. The element that opens and closes the picker, usually an icon Button: `trigger={<Button aria-label="Add a reaction">…</Button>}`.

```ts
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
interface EmojiPickerCatalogueSelection {
  /** The emoji's id, or its tone's id when it was chosen in a skin tone: `"thumbs-up-tone3"`. Keep it to react with, or among the person's frequently used emoji. */
  id: string;
  /** Its name: `"Thumbs up"`. */
  name: string;
  /** The text to put into a message for it, `:shortcode:` (its first shortcode, else its id, and in a tone the tone's id), which `EmojiText` draws as the image: `":party:"`. */
  token: string;
  /** The skin tone it was chosen in; `"default"` for an emoji without tones. */
  skinTone: EmojiSkinTone;
  /** The catalogue's emoji, as the app passed it. */
  item: EmojiItem;
}
interface EmojiPickerCategory {
  /** The category's name, shown as its heading and read for its button: `"Smileys"`. Unique within the picker. */
  label: string;
  /** What its button in the category bar shows: an icon element or image. Defaults to its first emoji, drawn by `renderEmoji` when given. */
  icon?: ReactNode;
  /** The category's emoji, in the order they show. */
  emoji: readonly EmojiPickerEmoji[];
}
interface EmojiPickerEmoji {
  /** The emoji as text, drawn with the platform's own emoji font: `"👍"`. */
  emoji: string;
  /** Its name, which screen readers hear and the search matches: `"thumbs up"`. */
  name: string;
  /** More words the search matches: `["like", "yes", "approve"]`. */
  keywords?: readonly string[] | undefined;
  /** It comes in skin tones. */
  skinTones?: boolean | readonly string[] | undefined;
}
interface EmojiPickerSelection {
  /** The emoji as text, in the chosen skin tone when it has tones: `"👍🏽"`. */
  emoji: string;
  /** Its name: `"thumbs up"`. */
  name: string;
  /** The skin tone it was chosen in; `"default"` for an emoji without tones. */
  skinTone: EmojiSkinTone;
  /** The entry from `categories`, `frequent` or `quick` that was chosen, as the app passed it. */
  item: EmojiPickerEmoji;
}
type EmojiRender = (item: EmojiPickerEmoji, skinTone: EmojiSkinTone) => ReactNode;
type EmojiSkinTone = "default" | "light" | "medium-light" | "medium" | "medium-dark" | "dark";
```
