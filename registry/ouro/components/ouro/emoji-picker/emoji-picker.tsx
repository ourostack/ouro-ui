"use client";

import {
  cloneElement,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { ignoreHeldEnter } from "@/registry/ouro/lib/ouro/held-enter";
import { checkOpenMode, type TriggerOrOpen } from "@/registry/ouro/lib/ouro/open-mode";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { serverElement } from "@/registry/ouro/lib/ouro/server-element";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useSheetPresentation } from "@/registry/ouro/lib/ouro/use-sheet-presentation";
import type { PopoverAlign, PopoverPresentation, PopoverSide } from "@/registry/ouro/components/ouro/popover/popover";
import { useLatchedSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import type { EmojiCatalogue, EmojiItem } from "@/registry/ouro/components/ouro/emoji/emoji";
import { useLoadedEmojiPicker, useWaitDismissal } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { emojiSkinTones, type EmojiSkinTone } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-styles";

export type { EmojiSkinTone } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-styles";

/** One emoji the picker offers: the character, its name and the words that find it. */
export interface EmojiPickerEmoji {
  /** The emoji as text, drawn with the platform's own emoji font: `"👍"`. */
  emoji: string;
  /** Its name, which screen readers hear and the search matches: `"thumbs up"`. */
  name: string;
  /** More words the search matches: `["like", "yes", "approve"]`. */
  keywords?: readonly string[] | undefined;
  /**
   * It comes in skin tones. `true` puts Unicode's tone modifier after its first character
   * (right for one person or hand, such as 👍 or 🧑‍💻); for an emoji where that is not
   * right, such as two people holding hands, list its five toned forms, light to dark.
   *
  
 * @claim "list its five toned forms" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker skin tones > puts the tone into what it chooses, by Unicode's modifier or the toned forms the app listed)
   */
  skinTones?: boolean | readonly string[] | undefined;
}

/** Draws an emoji in the given skin tone: `renderEmoji`. */
export type EmojiRender = (item: EmojiPickerEmoji, skinTone: EmojiSkinTone) => ReactNode;

/** A category of emoji: its name, the icon its button shows, and its emoji in order. */
export interface EmojiPickerCategory {
  /** The category's name, shown as its heading and read for its button: `"Smileys"`. Unique within the picker. */
  label: string;
  /** What its button in the category bar shows: an icon element or image. Defaults to its first emoji, drawn by `renderEmoji` when given. */
  icon?: ReactNode;
  /** The category's emoji, in the order they show. */
  emoji: readonly EmojiPickerEmoji[];
}

/** What `onSelect` receives: the emoji chosen, in the skin tone it was chosen in. */
export interface EmojiPickerSelection {
  /** The emoji as text, in the chosen skin tone when it has tones: `"👍🏽"`. */
  emoji: string;
  /** Its name: `"thumbs up"`. */
  name: string;
  /** The skin tone it was chosen in; `"default"` for an emoji without tones. */
  skinTone: EmojiSkinTone;
  /** The entry from `categories`, `frequent` or `quick` that was chosen, as the app passed it. */
  item: EmojiPickerEmoji;
}

/** What `onSelect` receives from a picker with a `catalogue`: the emoji chosen, in the skin tone it was chosen in. */
export interface EmojiPickerCatalogueSelection {
  /** The emoji's id, or its tone's id when it was chosen in a skin tone: `"thumbs-up-tone3"`. Keep it to react with, or among the person's frequently used emoji. */
  id: string;
  /** Its name: `"Thumbs up"`. */
  name: string;
  /**
   * The text to put into a message for it, `:shortcode:` (its first shortcode, else its id, and
   * in a tone the tone's id), which `EmojiText` draws as the image: `":party:"`.
   *
  
 * @claim "which `EmojiText` draws as the image" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > chooses an emoji: onSelect gets its id, name, token, tone and catalogue item, and the token draws as its image)
   */
  token: string;
  /** The skin tone it was chosen in; `"default"` for an emoji without tones. */
  skinTone: EmojiSkinTone;
  /** The catalogue's emoji, as the app passed it. */
  item: EmojiItem;
}

/** The props an EmojiPicker takes whichever emoji it offers and however it opens. */
export interface EmojiPickerBaseProps {
  /** What the picker is for, which names it for screen readers: `"Add a reaction"`, `"Insert emoji"`. Required. */
  label: string;
  /**
   * The skin tone the emoji show in, when you keep it (in the person's settings, say). Pair it
   * with `onSkinToneChange`. Without it, the picker remembers the tone while it is mounted.
   */
  skinTone?: EmojiSkinTone | (string & { 'Use "default", "light", "medium-light", "medium", "medium-dark" or "dark"': never }) | undefined;
  /** Called with the new skin tone when the person picks one, so the app can keep it. */
  onSkinToneChange?: ((skinTone: EmojiSkinTone) => void) | undefined;
  /**
   * `auto`, the default, is a popover from 640px up and a bottom sheet below. `popover` stays
   * beside the trigger at every width; `sheet` is always a bottom sheet.
   * @default "auto"
  
 * @claim "a popover from 640px up" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker opening and closing > is a bottom sheet below 640px, filling its width, and a popover from 640px up)
  
 * @claim "beside the trigger at every width" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker opening and closing > stays a popover on a phone with presentation popover, and falls back to it for an unknown presentation)
  
 * @claim "is always a bottom sheet" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker opening and closing > is a sheet at every width with presentation sheet)
   */
  presentation?: PopoverPresentation | (string & { 'Use "auto", "popover" or "sheet"': never }) | undefined;
  /**
   * The side of the trigger the popover sits on; it flips when there is no room. @default "bottom"
   *
  
 * @claim "it flips when there is no room" https://base-ui.com/react/components/popover verify:urlOk(https://base-ui.com/react/components/popover)
   */
  side?: PopoverSide | (string & { 'Use "top", "bottom", "left" or "right"': never }) | undefined;
  /** How the popover lines up with the trigger along that side. @default "center" */
  align?: PopoverAlign | (string & { 'Use "start", "center" or "end": left is "start", right is "end"': never }) | undefined;
  /** The search field's label and placeholder. @default "Search emoji" */
  searchLabel?: string | undefined;
  /** The heading of the frequently used emoji. @default "Frequently used" */
  frequentLabel?: string | undefined;
  /** What screen readers hear for the `quick` row. @default "Quick reactions" */
  quickLabel?: string | undefined;
  /** What screen readers hear for the category bar. @default "Categories" */
  categoriesLabel?: string | undefined;
  /** The name of the skin tone button and its choices. @default "Skin tone" */
  skinToneLabel?: string | undefined;
  /**
   * The name of each skin tone, for other languages.
   * @default { default: "Default", light: "Light", "medium-light": "Medium-light", medium: "Medium", "medium-dark": "Medium-dark", dark: "Dark" }
  
 * @claim "name of each skin tone" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker labels > takes every word it shows or speaks from its props, for other languages)
   */
  skinToneNames?: Readonly<Record<EmojiSkinTone, string>> | undefined;
  /** The heading of the search results, also announced as they change; `{count}` is the number found. @default "{count} emoji" */
  resultsLabel?: string | undefined;
  /** What shows, and is announced, when nothing matches the search. @default "No emoji found" */
  noResultsLabel?: string | undefined;
  /** The label of the popover's close button, which only screen-reader and keyboard users see. @default "Close" */
  closeLabel?: string | undefined;
  /** What is announced when the picker's own code can't be fetched and it closes again. @default "The emoji couldn't load. Try again, or reload the page." */
  failedLabel?: string | undefined;
  /** Layout only, applied to the panel inside the popover: width (`w-full`). Appearance classes warn in development. */
  className?: string | undefined;

  /** Not a prop. A chosen emoji calls `onSelect`: `<EmojiPicker onSelect={(selection) => insert(selection.emoji)}>`. */
  onEmojiSelect?: { 'Use onSelect={(selection) => insert(selection.emoji)}': never };
  /** Not a prop. A chosen emoji calls `onSelect`: `<EmojiPicker onSelect={(selection) => insert(selection.emoji)}>`. */
  onEmojiClick?: { 'Use onSelect={(selection) => insert(selection.emoji)}': never };
  /** Not a prop. The emoji come by category in `categories`: `<EmojiPicker categories={[{ label, emoji }]}>`. */
  data?: { 'Use categories={[{ label: "Smileys", emoji: [{ emoji, name }] }]}': never };
  /** Not a prop. Ouro UI uses `open` with `onOpenChange`: `<EmojiPicker open={open} onOpenChange={setOpen} anchor={buttonRef}>`. */
  isOpen?: { 'Use <EmojiPicker open={open} onOpenChange={setOpen} anchor={buttonRef}>': never };
  /** Not a prop. `onOpenChange(false)` fires on close: `<EmojiPicker open={open} onOpenChange={setOpen} anchor={buttonRef}>`. */
  onClose?: { 'Use <EmojiPicker open={open} onOpenChange={setOpen} anchor={buttonRef}>': never };
}

/** An EmojiPicker of the platform's own emoji: the app passes them by category as text. */
export type EmojiPickerUnicodeProps = {
  /**
   * Every emoji the picker offers, by category, in order. The app supplies them, so it picks the set, the names and the language.
   *
  
 * @claim "Every emoji the picker offers" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker content > shows the quick row, the frequently used emoji and every category, each emoji named for screen readers)
   */
  categories: readonly EmojiPickerCategory[];
  /** The person's frequently used emoji, which the app keeps. Shown first, under `frequentLabel`, with its own button in the category bar. */
  frequent?: readonly EmojiPickerEmoji[] | undefined;
  /** A row of emoji above the categories for a single press, such as the quick reactions on a message. */
  quick?: readonly EmojiPickerEmoji[] | undefined;
  /**
   * Draws an emoji in the grid, the quick row, the preview, the category buttons (each
   * category's first emoji) and the skin tone choice (the first emoji with tones), for an app with its own emoji art:
   * return an image 1em square, so it takes the size of the text, with an empty `alt` (the button
   * already has the emoji's name). Pass a function that stays the same between renders, so moving
   * focus redraws only the emoji it leaves and reaches. Without it, the picker shows the
   * platform's own glyphs, in the skin tone in use.
   *
  
 * @claim "the category buttons (each" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > draws the platform's emoji categories' icons and skin tones with renderEmoji, kept still)
  
 * @claim "Draws an emoji in the grid, the quick row" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker content > draws each emoji with renderEmoji in the skin tone in use, keeping its name for screen readers)
   */
  renderEmoji?: EmojiRender | undefined;
  /**
   * Called with the chosen emoji when the person presses one, or presses Enter in the search
   * for its first result; the picker then closes. The event comes second, so the app can check
   * `event.isTrusted` before it acts.
   */
  onSelect: (selection: EmojiPickerSelection, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void;
  /** Not with `categories`. Remove `categories`, `frequent` and `quick` to offer an image catalogue's emoji instead. */
  catalogue?: never;
  /** Not with `categories`. A placeholder stands in for a catalogue's pictures; `renderEmoji` draws your own art. */
  placeholder?: never;
};

/**
 * An EmojiPicker of an image catalogue's emoji, the app's own set: it draws only the
 * catalogue's images, never the platform's emoji font, and takes frequently used and quick
 * emoji by id.
 *
 * @claim "it draws only the" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > draws only the catalogue's images, each named by its emoji's name, with the custom category labelled by the app)
 */
export type EmojiPickerCatalogueProps = {
  /**
   * The emoji the picker offers, as images, by category, in order: a standard set, and an
   * organization's custom emoji in a category of their own. The search matches their names,
   * shortcodes and keywords.
   *
  
 * @claim "The search matches their names" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > searches by shortcode, with or without colons, by keyword and by the emoji's text)
   */
  catalogue: EmojiCatalogue;
  /**
   * The ids of the person's frequently used or recent emoji, which the app keeps (a tone's id
   * shows its emoji). Shown first, under `frequentLabel`. An id the catalogue no longer has is
   * left out.
   *
  
 * @claim "An id the catalogue no longer has is" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > shows frequently used and quick emoji by id, leaving out ids the catalogue lacks)
   */
  frequent?: readonly string[] | undefined;
  /** The ids of a row of emoji above the categories for a single press, such as the quick reactions on a message. */
  quick?: readonly string[] | undefined;
  /**
   * Shows in each emoji's place until its picture has loaded and decoded, as `Emoji`'s
   * `placeholder`: an image's address, or an element. The picker passes it to every emoji it
   * draws: the grid, the quick row, the preview, the category buttons and the skin tones. Pass
   * a value that stays the same between renders (an address, or an element made once), so the
   * grid is not redrawn while the app renders.
   *
  
 * @claim "Shows in each emoji's place until" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > passes its placeholder to every emoji it draws, each picture keeping its emoji's name, until each picture has decoded)
  
 * @claim "The picker passes it to every" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > passes its placeholder to every emoji it draws, each picture keeping its emoji's name, until each picture has decoded)
   */
  placeholder?: string | ReactElement | undefined;
  /**
   * Called with the chosen emoji when the person presses one, or presses Enter in the search
   * for its first result; the picker then closes. The event comes second, so the app can check
   * `event.isTrusted` before it acts.
   */
  onSelect: (selection: EmojiPickerCatalogueSelection, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void;
  /** Not with `catalogue`. The emoji come from the catalogue: remove `categories`. */
  categories?: never;
  /** Not with `catalogue`. The picker draws the catalogue's images. */
  renderEmoji?: never;
};

/** How an uncontrolled EmojiPicker opens: `trigger` opens and closes it. */
export type EmojiPickerTriggerOpening = {
  /** The element that opens and closes the picker, usually an icon Button: `trigger={<Button aria-label="Add a reaction">…</Button>}`. */
  trigger: ReactElement;
  /** Not with `trigger`. Remove `trigger` to control the picker with `open`, `onOpenChange` and `anchor`. */
  open?: TriggerOrOpen;
  /** Not with `trigger`. Remove `trigger` to control the picker with `open`, `onOpenChange` and `anchor`. */
  onOpenChange?: never;
  /** Not with `trigger`. The picker sits beside its trigger. */
  anchor?: never;
};

/** How a controlled EmojiPicker opens: you own `open`, update it in `onOpenChange`, and say what it points at with `anchor`. */
export type EmojiPickerControlledOpening = {
  /** Whether the picker is open. */
  open: boolean;
  /** Called with `false` when the person dismisses the picker (Escape, an outside press, the close button) or chooses an emoji, and when the picker's own code can't be fetched. */
  onOpenChange: (open: boolean) => void;
  /** The element the picker points at, usually the button that toggles it: `anchor={buttonRef}`. */
  anchor: RefObject<HTMLElement | null>;
  /** Not with `open`. Remove `open`, `onOpenChange` and `anchor` to let a trigger open the picker. */
  trigger?: never;
};

/** An uncontrolled EmojiPicker of the platform's emoji: `trigger` opens and closes it. */
export type EmojiPickerWithTriggerProps = EmojiPickerBaseProps & EmojiPickerUnicodeProps & EmojiPickerTriggerOpening;

/** A controlled EmojiPicker of the platform's emoji: you own `open`, update it in `onOpenChange`, and say what it points at with `anchor`. */
export type EmojiPickerControlledProps = EmojiPickerBaseProps & EmojiPickerUnicodeProps & EmojiPickerControlledOpening;

/** An uncontrolled EmojiPicker of an image catalogue's emoji: `trigger` opens and closes it. */
export type EmojiPickerCatalogueWithTriggerProps = EmojiPickerBaseProps & EmojiPickerCatalogueProps & EmojiPickerTriggerOpening;

/** A controlled EmojiPicker of an image catalogue's emoji: you own `open`, update it in `onOpenChange`, and say what it points at with `anchor`. */
export type EmojiPickerCatalogueControlledProps = EmojiPickerBaseProps & EmojiPickerCatalogueProps & EmojiPickerControlledOpening;

/**
 * Props for {@link EmojiPicker}: the emoji, by `categories` or an image `catalogue`, and either
 * `trigger`, or `open` with `onOpenChange` and `anchor`.
 */
export type EmojiPickerProps = EmojiPickerWithTriggerProps | EmojiPickerControlledProps | EmojiPickerCatalogueWithTriggerProps | EmojiPickerCatalogueControlledProps;

type TriggerProps = {
  ref?: Ref<HTMLElement> | undefined;
  onClick?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
  onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
};

const categoriesFix = '<EmojiPicker label="Add a reaction" categories={[{ label: "Smileys", emoji: [{ emoji: "😀", name: "grinning face" }] }]} onSelect={react}>';
const catalogueFix = '<EmojiPicker label="Add a reaction" catalogue={{ categories: [{ id: "smileys", label: "Smileys", items }] }} onSelect={react}>';
const selectFix = "<EmojiPicker onSelect={(selection) => insert(selection.emoji)}>";
const controlFix = "<EmojiPicker open={open} onOpenChange={setOpen} anchor={buttonRef}>";

/**
 * An emoji picker for reactions and for putting emoji into text. It has a search field, a bar
 * of categories, an optional row of quick reactions, a skin tone choice and a grid of the
 * platform's own emoji, in a `Popover` that is a bottom sheet on phones. The app passes the
 * emoji by category, with names and keywords in its own language, and the person's
 * frequently used ones. With `catalogue` it offers an image catalogue's emoji instead (a
 * standard set and an organization's custom emoji), drawn only as the catalogue's images, an
 * animated one playing while it is in focus or under the mouse, and gives `onSelect` the
 * emoji's id and the `:shortcode:` token to put into text. A catalogue's images are all fetched
 * as the picker opens, the quick row and the grid's first eight rows first; while the browser asks
 * to save data, the rest of the grid's wait until they near the screen.
 *
 * The search matches the start of any word in an emoji's name, keywords or shortcodes, ignoring
 * case and accents, and announces how many it found. The grid is one Tab stop: the arrow keys move
 * through it, Home and End go to the ends of a row (with Ctrl, of the grid), Page Down and
 * Page Up go to the next and previous category, and Enter chooses. Every emoji is named for
 * screen readers, and the one in focus shows large with its name under the grid. Choosing one
 * calls `onSelect` and closes the picker; Escape closes it too.
 *
 * What opens loads by itself once the picker is on the page, so an app's first load leaves it out. Pressed before it is
 * here, the trigger shows busy and the picker opens as soon as it arrives.
 *
 * A closed picker makes nothing from its emoji, so one in each conversation's reply box costs
 * next to nothing to mount; the first to open makes what it shows from a catalogue, once for every
 * picker given that catalogue.
 * For a reaction, pass the message as `anchor`, not the button that opens the picker: the picker then stays clear of
 * the message, so the person sees what they react to, and focus still returns to the button on close.
 *
 * Use `ReactionBar` instead to show a message's reactions and its few quick ones, with an
 * EmojiPicker beside it for the rest. Use `Command` instead for a searchable list of actions.
 *
 * @claim "the picker then stays clear of" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker surfaces > stays clear of a message it is anchored to in a %s window (%s×%s) at the %s)
 * @claim "A closed picker makes nothing from its" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > reads none of its catalogue while closed, and builds what it shows once per catalogue as pickers open)
 * @claim "What opens loads by itself once" registry/ouro/components/ouro/emoji-picker/emoji-picker.load-ahead.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.load-ahead.test.tsx::EmojiPicker's panel is fetched once the picker is on the page, before any press) verify:testExists(scripts/first-graph.test.mjs::EmojiPicker's panel stays out of an app's first load)
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/emoji-picker
 *
 * @example
 * <EmojiPicker
 *   label="Add a reaction"
 *   trigger={<Button variant="plain" aria-label="Add a reaction"><SmileIcon /></Button>}
 *   categories={categories}
 *   frequent={frequent}
 *   quick={quickReactions}
 *   skinTone={tone}
 *   onSkinToneChange={setTone}
 *   onSelect={(selection) => react(message.id, selection.emoji)}
 * />
 * <EmojiPicker
 *   label="Add a reaction"
 *   trigger={<Button variant="plain" aria-label="Add a reaction"><SmileIcon /></Button>}
 *   catalogue={catalogue}
 *   frequent={recentIds}
 *   quick={["like", "heart", "laugh"]}
 *   placeholder="/emoji/waiting.svg"
 *   onSelect={(selection) => react(message.id, selection.id)}
 * />
 * @claim "while the browser asks to save data, the rest" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > fetches the grid past its first eight rows only as it nears the screen while the browser asks to save data)
 * @claim "A catalogue's images are all fetched" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > fetches every image as it opens, the quick row and the grid's first eight rows first, then the rest in order)
 * @claim "drawn only as the catalogue's images" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > draws only the catalogue's images, each named by its emoji's name, with the custom category labelled by the app)
 * @claim "an animated one playing while it is in focus" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > plays an animated emoji while it is in focus or under the mouse, and the preview with it)
 * @claim "Every emoji is named for" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker content > shows the quick row, the frequently used emoji and every category, each emoji named for screen readers)
 * @claim "the one in focus shows large" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker content > shows the name of the emoji in focus, or under the mouse, large beside its glyph)
 * @claim "announces how many it found" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker search > announces how many it found as the count changes, once each, and when nothing matches)
 * @claim "The grid is one Tab stop" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker keyboard > is one Tab stop that follows focus)
 * @claim "Page Up go to the next" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker keyboard > goes to the next and previous category with Page Down and Page Up, keeping the column)
 * @claim "Home and End go to the" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker keyboard > goes to the ends of a row with Home and End, and of the grid with Ctrl)
 * @claim "calls `onSelect` and closes the picker" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker content > chooses an emoji with a press: onSelect gets it, its name, its tone and the event, and the picker closes)
 */
export function EmojiPicker(props: EmojiPickerProps): JSX.Element {
  const {
    label,
    categories,
    catalogue,
    skinTone: skinToneProp,
    onSkinToneChange,
    presentation = "auto",
    failedLabel = "The emoji couldn't load. Try again, or reload the page.",
    className,
    trigger,
    open,
    onOpenChange,
    anchor,
    // Guard props (hint types), dropped here so they never reach the DOM.
    onEmojiSelect,
    onEmojiClick,
    data,
    isOpen,
    onClose,
  } = props as EmojiPickerBaseProps & {
    categories?: readonly EmojiPickerCategory[];
    catalogue?: EmojiCatalogue;
    trigger?: ReactElement;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    anchor?: RefObject<HTMLElement | null>;
  };

  checkOpenMode("EmojiPicker", "emoji picker", trigger !== undefined, open, onOpenChange);

  const knownTone = skinToneProp === undefined || emojiSkinTones.includes(skinToneProp as EmojiSkinTone);
  useAppearanceClassNameCheck(
    "EmojiPicker",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; EmojiPicker takes its colors from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "EmojiPicker",
    process.env.NODE_ENV !== "production"
      ? () => [
          !label && ["label is required; it names the picker for screen readers", '<EmojiPicker label="Add a reaction">'],
          !(catalogue?.categories ?? categories)?.length &&
            (catalogue ? ["catalogue has no categories; pass the emoji to offer", catalogueFix] : ["categories is empty; pass the emoji to offer", categoriesFix]),
          !knownTone && [
            `skinTone="${String(skinToneProp)}" is not a skin tone; use ${emojiSkinTones.map((tone) => `"${tone}"`).join(", ")}`,
            '<EmojiPicker skinTone="medium">',
          ],
          onEmojiSelect !== undefined && ["onEmojiSelect is not a prop", selectFix],
          onEmojiClick !== undefined && ["onEmojiClick is not a prop", selectFix],
          data !== undefined && ["data is not a prop; the emoji come by category in categories", categoriesFix],
          isOpen !== undefined && ["isOpen is not a prop", controlFix],
          onClose !== undefined && ["onClose is not a prop", controlFix],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  // The picker owns the open state even with a trigger, so choosing an emoji can close it.
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = open !== undefined;
  const isOpenNow = controlled ? open : ownOpen;
  const setOpen = controlled ? onOpenChange! : setOwnOpen;

  const [ownTone, setOwnTone] = useState<EmojiSkinTone>("default");
  const tone: EmojiSkinTone = skinToneProp === undefined ? ownTone : knownTone ? (skinToneProp as EmojiSkinTone) : "default";
  const setTone = (next: EmojiSkinTone) => {
    setOwnTone(next);
    onSkinToneChange?.(next);
  };

  const { loaded, shown } = useLoadedEmojiPicker(isOpenNow, () => {
    setOpen(false);
    announce(failedLabel);
  });
  // A presentation that is not one of Popover's is a popover there, and is no sheet here either. Until the sheet's code is
  // here, Popover draws its wide form, and keeps it while open: the panel follows the form Popover draws.
  const { asSheet, waiting } = useLatchedSheet(useSheetPresentation(presentation), shown);
  const pending = isOpenNow && (!shown || waiting);
  const triggerRef = useRef<HTMLElement>(null);
  const anchorRef = controlled ? anchor : triggerRef;
  useWaitDismissal(pending, () => setOpen(false), () => anchorRef?.current);

  // A Server Component's trigger can arrive as a lazy wrapper; resolve it before cloning.
  const triggerElement = serverElement(trigger);
  const triggerProps = (triggerElement?.props ?? {}) as TriggerProps;
  const mergedTriggerRef = useMergedRef(triggerProps.ref, triggerRef);
  const triggerNode =
    triggerElement !== undefined &&
    cloneElement(triggerElement as ReactElement<TriggerProps & { "aria-haspopup"?: string; "aria-expanded"?: boolean; "aria-busy"?: boolean }>, {
      ref: mergedTriggerRef,
      onClick: (event: MouseEvent<HTMLElement>) => {
        triggerProps.onClick?.(event);
        if (!event.defaultPrevented) setOwnOpen(!ownOpen);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        triggerProps.onKeyDown?.(event);
        ignoreHeldEnter(event);
      },
      "aria-haspopup": "dialog",
      "aria-expanded": isOpenNow,
      ...(pending && { "aria-busy": true }),
    });

  return (
    <>
      {triggerNode}
      {loaded && (
        <loaded.EmojiPickerLoaded picker={props} tone={tone} setTone={setTone} asSheet={asSheet} open={shown} setOpen={setOpen} anchor={anchorRef!} />
      )}
    </>
  );
}
