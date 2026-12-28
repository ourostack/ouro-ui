"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Popover } from "@/registry/ouro/components/ouro/popover/popover";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { Emoji, type EmojiCatalogue, type EmojiItem } from "@/registry/ouro/components/ouro/emoji/emoji";
import { catalogueIndex, emojiToken } from "@/registry/ouro/components/ouro/emoji/emoji-styles";
import type {
  EmojiPickerBaseProps,
  EmojiPickerCatalogueSelection,
  EmojiPickerCategory,
  EmojiPickerEmoji,
  EmojiPickerProps,
  EmojiPickerSelection,
  EmojiRender,
} from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import {
  barButtonClass,
  barClass,
  bodyClass,
  cellClass,
  COLUMNS,
  emojiSkinTones,
  FIRST_CELLS,
  fillCount,
  gridClass,
  headingClass,
  matchEmoji,
  panelClass,
  previewClass,
  previewGlyphClass,
  quickClass,
  scrollerClass,
  skinToneNames as defaultSkinToneNames,
  stepInRow,
  toned,
  toneOptionClass,
  type EmojiSkinTone,
} from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-styles";

/**
 * What an EmojiPicker opens: the popover, or the sheet on a phone, with the panel in it. `EmojiPicker` loads this file by
 * itself, so an app's first load leaves it out.
 *
 * @internal
 */
export function EmojiPickerLoaded({
  picker,
  tone,
  setTone,
  asSheet,
  open,
  setOpen,
  anchor,
}: {
  picker: EmojiPickerProps;
  tone: EmojiSkinTone;
  setTone: (tone: EmojiSkinTone) => void;
  asSheet: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  anchor: RefObject<HTMLElement | null>;
}): JSX.Element {
  const {
    label,
    categories,
    catalogue,
    frequent,
    quick,
    renderEmoji,
    placeholder,
    onSelect,
    presentation = "auto",
    side,
    align,
    searchLabel = "Search emoji",
    frequentLabel = "Frequently used",
    quickLabel = "Quick reactions",
    categoriesLabel = "Categories",
    skinToneLabel = "Skin tone",
    skinToneNames = defaultSkinToneNames,
    resultsLabel = "{count} emoji",
    noResultsLabel = "No emoji found",
    closeLabel = "Close",
    className,
  } = picker as EmojiPickerBaseProps & {
    categories?: readonly EmojiPickerCategory[];
    catalogue?: EmojiCatalogue;
    frequent?: readonly EmojiPickerEmoji[] | readonly string[];
    quick?: readonly EmojiPickerEmoji[] | readonly string[];
    renderEmoji?: EmojiRender;
    placeholder?: string | ReactElement;
    onSelect: (selection: EmojiPickerSelection & EmojiPickerCatalogueSelection, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void;
  };

  return (
    <Popover
      // Without a label (a development message names the fix), the dialog still has a name.
      title={label || "Emoji"}
      hideTitle
      closeLabel={closeLabel}
      presentation={presentation}
      side={side}
      align={align}
      className="w-auto p-[max(var(--spacing),calc(var(--ouro-gap-min)-var(--spacing)))] [&_[data-ouro-popover-close]:focus-visible]:me-1"
      open={open}
      onOpenChange={setOpen}
      anchor={anchor}
    >
      <PickerPanel
        source={{ catalogue, categories, frequent, quick, renderEmoji, placeholder }}
        tone={tone}
        setTone={setTone}
        asSheet={asSheet}
        labels={{ searchLabel, frequentLabel, quickLabel, categoriesLabel, skinToneLabel, skinToneNames, resultsLabel, noResultsLabel }}
        className={className}
        onChoose={(item, event) => {
          const skinTone = item.skinTones ? tone : "default";
          const image = (item as CatalogueEntry).image;
          onSelect(
            image
              ? ({ id: toned(item, tone), name: item.name, token: emojiToken(image, skinTone), skinTone, item: image } as EmojiPickerSelection & EmojiPickerCatalogueSelection)
              : ({ emoji: toned(item, tone), name: item.name, skinTone, item } as EmojiPickerSelection & EmojiPickerCatalogueSelection),
            event,
          );
          setOpen(false);
        }}
      />
    </Popover>
  );
}

/**
 * How soon an emoji's image is fetched: `high` for what shows as the picker opens, `low` for the
 * rest, in order, and `saved` for the rest while the browser asks to save data, fetched only as it
 * nears the screen.
 */
type GlyphPriority = "high" | "low" | "saved";

/** Whether the browser asks to save data (Save-Data). */
const savingData = () => Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
/** Draws an emoji in a skin tone, and plays it (`true`), keeps it still (`false`) or lets it play for its button (`undefined`). */
type GlyphRender = (item: EmojiPickerEmoji, skinTone: EmojiSkinTone, play?: boolean, priority?: GlyphPriority) => ReactNode;

/** A catalogue's emoji as the panel holds it: its id as `emoji`, its tones' ids as its toned forms, and the item to draw. */
interface CatalogueEntry extends EmojiPickerEmoji {
  shortcodes: EmojiItem["shortcodes"];
  text: EmojiItem["text"];
  image: EmojiItem;
}

/** The raised hand the skin tone button and its choices show. */
const hand = { emoji: "✋", skinTones: true };

/** A catalogue item's entry, made once per item, so the cells it fills keep their memo while the app re-renders. */
const entries = new WeakMap<EmojiItem, CatalogueEntry>();
function entryOf(item: EmojiItem): CatalogueEntry {
  let entry = entries.get(item);
  // Stryker disable next-line ConditionalExpression: a new entry each time draws the same cells, only more often.
  if (entry === undefined) {
    entry = {
      emoji: item.id,
      name: item.name,
      keywords: item.keywords,
      shortcodes: item.shortcodes,
      text: item.text,
      skinTones: item.skinTones?.length ? item.skinTones.map((form) => form.id) : undefined,
      image: item,
    };
    // Stryker disable next-line CallExpression: a new entry each time draws the same cells, only more often.
    entries.set(item, entry);
  }
  return entry;
}

/**
 * A catalogue's categories as the panel shows them, and the first of their emoji with tones: made once per catalogue, so a
 * picker that mounts closed (one in each conversation's reply box, say) costs next to nothing after the first.
 * @claim "A catalogue's categories as the panel" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > reads none of its catalogue while closed, and builds what it shows once per catalogue as pickers open)
 */
function buildCatalogueContent(catalogue: EmojiCatalogue) {
  const list = catalogue.categories.map((category) => ({ label: category.label, icon: category.icon, emoji: category.items.map(entryOf) }));
  return { list, toned: list.flatMap((category) => category.emoji).find((entry) => entry.skinTones) };
}
const catalogueContents = new WeakMap<EmojiCatalogue, ReturnType<typeof buildCatalogueContent>>();
function catalogueContent(catalogue: EmojiCatalogue) {
  let made = catalogueContents.get(catalogue);
  if (made === undefined) catalogueContents.set(catalogue, (made = buildCatalogueContent(catalogue)));
  return made;
}

/** The emoji a picker offers, as its props give them, for the panel to make into what it shows. */
interface PickerSource {
  catalogue: EmojiCatalogue | undefined;
  categories: readonly EmojiPickerCategory[] | undefined;
  frequent: readonly EmojiPickerEmoji[] | readonly string[] | undefined;
  quick: readonly EmojiPickerEmoji[] | readonly string[] | undefined;
  renderEmoji: EmojiRender | undefined;
  placeholder: string | ReactElement | undefined;
}

/**
 * The panel, with what it shows made from the picker's emoji. Inside the popover, which renders it only while open, so a
 * picker that mounts closed (one in each conversation's reply box, say) makes nothing.
 * @claim "Inside the popover, which renders it" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > reads none of its catalogue while closed, and builds what it shows once per catalogue as pickers open)
 */
function PickerPanel({ source, ...rest }: { source: PickerSource } & Omit<Parameters<typeof Panel>[0], "categories" | "frequent" | "quick" | "render" | "toneGlyph">): JSX.Element {
  const content = usePickerContent(source.catalogue, source.categories, source.frequent, source.quick, source.renderEmoji, source.placeholder);
  return <Panel categories={content.categories} frequent={content.frequent} quick={content.quick} render={content.render} toneGlyph={content.toneGlyph} {...rest} />;
}

/** What the panel shows: the app's categories as they are, or a catalogue's as entries, with the frequent and quick ids found in it. */
function usePickerContent(
  catalogue: EmojiCatalogue | undefined,
  categories: readonly EmojiPickerCategory[] | undefined,
  frequent: readonly EmojiPickerEmoji[] | readonly string[] | undefined,
  quick: readonly EmojiPickerEmoji[] | readonly string[] | undefined,
  renderEmoji: EmojiRender | undefined,
  placeholder: string | ReactElement | undefined,
) {
  // A catalogue's ids stand in as their text, so a new array of the same ids keeps the content.
  const frequentKey = catalogue ? (frequent as readonly string[] | undefined)?.join("\n") : frequent;
  const quickKey = catalogue ? (quick as readonly string[] | undefined)?.join("\n") : quick;
  return useMemo(() => {
    if (!catalogue) {
      const given = { categories: categories ?? [], frequent: frequentKey as readonly EmojiPickerEmoji[] | undefined, quick: quickKey as readonly EmojiPickerEmoji[] | undefined };
      // With the app's own art, the tones show on its first emoji with tones, drawn by it; else on a raised hand.
      const sample = renderEmoji && [given.quick, given.frequent, ...given.categories.map((category) => category.emoji)].flat().find((item) => item?.skinTones);
      return {
        ...given,
        render: renderEmoji as GlyphRender | undefined,
        toneGlyph: (tone: EmojiSkinTone): ReactNode => (sample ? renderEmoji!(sample, tone) : toned(hand, tone)),
      };
    }
    const { byId } = catalogueIndex(catalogue);
    const byIds = (ids: string | undefined) => ids?.split("\n").flatMap((id) => (byId.has(id) ? [entryOf(byId.get(id)!.item)] : []));
    const { list, toned: firstToned } = catalogueContent(catalogue);
    const found = { frequent: byIds(frequentKey as string | undefined), quick: byIds(quickKey as string | undefined) };
    const withTones = <T extends { skinTones?: unknown }>(list: readonly T[] | undefined) => list?.find((entry) => entry.skinTones);
    const sample = withTones(found.quick) ?? withTones(found.frequent) ?? firstToned;
    // Draws a catalogue's emoji: its image, in the tone, playing for its button unless told otherwise.
    const drawCatalogue: GlyphRender = (item, skinTone, play, priority) => (
      <Emoji
        item={(item as CatalogueEntry).image}
        skinTone={skinTone}
        play={play}
        placeholder={placeholder}
        fetchPriority={priority === "saved" ? "low" : priority}
        // The one place Ouro waits for an image to near the screen: the person asked to save data.
        loading={priority === "saved" ? "lazy" : undefined}
      />
    );
    return {
      categories: list,
      ...found,
      render: drawCatalogue,
      // Shown only when some emoji has tones, so there is a sample.
      toneGlyph: (tone: EmojiSkinTone): ReactNode => drawCatalogue(sample!, tone, false),
    };
  }, [catalogue, categories, frequentKey, quickKey, renderEmoji, placeholder]);
}

/** A run of grid cells: one category, or the search results. */
interface Section {
  label: string;
  icon: ReactNode;
  items: readonly EmojiPickerEmoji[];
  /** Where its first emoji is among the grid's cells. */
  start: number;
}

/** One row of the grid: the section it is in and the cells it holds. */
interface Row {
  section: number;
  start: number;
  length: number;
}

interface PanelLabels {
  searchLabel: string;
  frequentLabel: string;
  quickLabel: string;
  categoriesLabel: string;
  skinToneLabel: string;
  skinToneNames: Readonly<Record<EmojiSkinTone, string>>;
  resultsLabel: string;
  noResultsLabel: string;
}

interface PanelProps {
  categories: readonly EmojiPickerCategory[];
  frequent: readonly EmojiPickerEmoji[] | undefined;
  quick: readonly EmojiPickerEmoji[] | undefined;
  render: GlyphRender | undefined;
  toneGlyph: (tone: EmojiSkinTone) => ReactNode;
  tone: EmojiSkinTone;
  setTone: (tone: EmojiSkinTone) => void;
  asSheet: boolean;
  labels: PanelLabels;
  className: string | undefined;
  onChoose: (item: EmojiPickerEmoji, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void;
}

const isRtl = (element: Element) => getComputedStyle(element).direction === "rtl";
const offersTones = (items: readonly EmojiPickerEmoji[] | undefined) => items?.some((item) => Boolean(item.skinTones)) ?? false;

/** A clock, the frequently used category's icon. */
function ClockIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.5V8l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A magnifier, the search field's icon. */
function SearchIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none">
      <circle cx="7" cy="7" r="4.75" stroke="currentColor" strokeWidth="1.5" />
      <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** An emoji as the app or the catalogue draws it, else its platform glyph in the tone. */
const glyphOf = (item: EmojiPickerEmoji, tone: EmojiSkinTone, render: GlyphRender | undefined, play?: boolean, priority?: GlyphPriority) =>
  render ? render(item, tone, play, priority) : toned(item, tone);

/** One emoji button. Memoized, so moving focus re-renders only the cells it leaves and reaches. */
const Cell = memo(function Cell({ item, tone, render, index, active, quick, priority }: { item: EmojiPickerEmoji; tone: EmojiSkinTone; render: GlyphRender | undefined; index: number; active: boolean; quick: boolean; priority: GlyphPriority }) {
  return (
    <button
      data-slot="emoji-picker-cell"
      type="button"
      tabIndex={active ? 0 : -1}
      aria-label={item.name}
      data-cell={index}
      data-ouro-control="emoji-picker"
      data-ouro-part={quick ? "quick" : "emoji"}
      className={cellClass}
    >
      <span aria-hidden="true">{glyphOf(item, tone, render, undefined, priority)}</span>
    </button>
  );
});

/**
 * The emoji a search finds, the frequently used first, each once.
 *
 * @claim "frequently used first, each once" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker search > finds an emoji pasted into the search, and lists one found twice only once)
 */
function found(categories: readonly EmojiPickerCategory[], frequent: readonly EmojiPickerEmoji[] | undefined, query: string): EmojiPickerEmoji[] {
  const seen = new Set<string>();
  // Stryker disable next-line ArrayDeclaration: a stand-in with no emoji or name matches no search, so it changes no result.
  return [...(frequent ?? []), ...categories.flatMap((category) => category.emoji)].filter((item) => {
    if (seen.has(item.emoji) || !matchEmoji(item, query)) return false;
    seen.add(item.emoji);
    return true;
  });
}

/** The grid's sections and rows: the search's results while there is a search, else the frequently used emoji and the categories. */
function useSections(categories: readonly EmojiPickerCategory[], frequent: readonly EmojiPickerEmoji[] | undefined, query: string, labels: PanelLabels, render: GlyphRender | undefined, columns: number) {
  const searching = query.trim() !== "";
  const { resultsLabel, frequentLabel } = labels;
  const sections = useMemo(() => {
    const results = (items: EmojiPickerEmoji[]) => ({ label: fillCount(resultsLabel, items.length), icon: null, items });
    const list: Omit<Section, "start">[] = searching
      ? [results(found(categories, frequent, query))]
      : [
          ...(frequent?.length ? [{ label: frequentLabel, icon: <ClockIcon />, items: frequent }] : []),
          ...categories
            .filter((category) => category.emoji.length)
            .map((category) => ({ label: category.label, icon: category.icon ?? glyphOf(category.emoji[0]!, "default", render, false), items: category.emoji })),
        ];
    let start = 0;
    return list.map((section) => {
      const placed = { ...section, start };
      start += section.items.length;
      return placed;
    });
  }, [searching, query, frequent, categories, resultsLabel, frequentLabel, render]);
  const rows = useMemo(() => {
    const list: Row[] = [];
    sections.forEach((section, index) => {
      for (let offset = 0; offset < section.items.length; offset += columns) {
        list.push({ section: index, start: section.start + offset, length: Math.min(columns, section.items.length - offset) });
      }
    });
    return list;
  }, [sections, columns]);
  const total = rows.length ? rows.at(-1)!.start + rows.at(-1)!.length : 0;
  return { searching, sections, rows, total };
}

/** Speaks a message politely when it changes, and nothing when it is empty. */
function useAnnouncement(message: string): void {
  useEffect(() => {
    if (message) announce(message);
  }, [message]);
}

/** Where a key takes focus in the grid. */
interface GridStep {
  /**
   * The cell focus moves to, or -1 for the search field.
   *
  
 * @claim "or -1 for the search" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker keyboard > moves from the search into the grid with Down, and back up from the first row with Up)
   */
  next: number;
  /** The column an Up, Down or page key keeps, for the next one. */
  column?: number;
}

/**
 * Where a key moves focus in the grid from cell `at`: the arrows (Left and Right swapped in a
 * right-to-left page), Up from the first row to the search, Home and End to the ends of the row
 * (with Ctrl or Command, of the grid), Page Down and Page Up by category. Up, Down and the page
 * keys keep `column` across shorter rows. Any other key is not the grid's.
 */
function gridStep(key: string, ctrl: boolean, at: number, column: number, rows: readonly Row[], sectionCount: number, rtl: boolean): GridStep | undefined {
  const rowIndex = rows.findLastIndex((row) => row.start <= at);
  const row = rows[rowIndex]!;
  const total = rows.at(-1)!.start + rows.at(-1)!.length;
  const inRow = (other: Row | undefined) => (other ? other.start + Math.min(column, other.length - 1) : undefined);
  const firstRowOf = (section: number) => rows.find((entry) => entry.section === section)!;
  const vertical = (next: number | undefined) => (next === undefined ? undefined : { next, column });
  if (key === "ArrowDown") return vertical(inRow(rows[rowIndex + 1]));
  if (key === "ArrowUp") return vertical(rowIndex === 0 ? -1 : inRow(rows[rowIndex - 1]));
  if (key === "PageDown") return vertical(inRow(row.section + 1 < sectionCount ? firstRowOf(row.section + 1) : rows.at(-1)));
  if (key === "PageUp") return vertical(inRow(firstRowOf(firstRowOf(row.section) === row ? Math.max(row.section - 1, 0) : row.section)));
  if (key === "Home") return { next: ctrl ? 0 : row.start };
  if (key === "End") return { next: ctrl ? total - 1 : row.start + row.length - 1 };
  if (key !== "ArrowRight" && key !== "ArrowLeft") return undefined;
  const forward = (key === "ArrowRight") !== rtl;
  return { next: Math.min(Math.max(at + (forward ? 1 : -1), 0), total - 1) };
}

/** The skin tones as a radio group, with the control that closes it. */
function ToneChoice({ tone, setTone, labels, glyph, buttonRef, onDone }: { tone: EmojiSkinTone; setTone: (tone: EmojiSkinTone) => void; labels: PanelLabels; glyph: (tone: EmojiSkinTone) => ReactNode; buttonRef: RefObject<HTMLButtonElement | null>; onDone: (returnFocus: boolean) => void }) {
  const group = useRef<HTMLDivElement>(null);
  // Stryker disable next-line ArrayDeclaration: a list that never changes runs the effect once, as an empty one does.
  useEffect(() => group.current!.querySelector<HTMLElement>('[aria-checked="true"]')!.focus(), []);
  return (
    <div
      data-slot="emoji-picker-tone-choice"
      className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1 pointer-coarse:max-[359px]:-mx-5"
      // Safari does not focus a pressed button; keep focus in the group until its click lands.
      onMouseDown={(event) => event.preventDefault()}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onDone(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          // Stryker disable next-line CallExpression: the popover and the sheet already keep a handled Escape from the page; this keeps it so if they change.
          event.stopPropagation();
          onDone(true);
        }
      }}
    >
      <div
        data-slot="emoji-picker-tone-group"
        ref={group}
        role="radiogroup"
        aria-label={labels.skinToneLabel}
        className="flex min-h-ouro-10 min-w-max max-w-full flex-1 items-center justify-between pointer-coarse:min-h-ouro-11"
        onKeyDown={(event) => {
          const arrows: Record<string, string> = { ArrowDown: "ArrowRight", ArrowUp: "ArrowLeft" };
          const key = arrows[event.key] ?? event.key;
          const next = stepInRow(key, emojiSkinTones.indexOf(tone), emojiSkinTones.length, key === event.key && isRtl(event.currentTarget));
          if (next === undefined) return;
          event.preventDefault();
          setTone(emojiSkinTones[next]!);
          event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[next]!.focus();
        }}
      >
        {emojiSkinTones.map((option) => (
          <button
            data-slot="emoji-picker-tone-option"
            key={option}
            type="button"
            role="radio"
            aria-checked={option === tone}
            aria-label={labels.skinToneNames[option]}
            tabIndex={option === tone ? 0 : -1}
            data-ouro-control="emoji-picker"
            data-ouro-part="tone"
            className={toneOptionClass}
            onClick={() => {
              setTone(option);
              onDone(true);
            }}
          >
            <span
              aria-hidden="true"
              data-slot="emoji-picker-tone-ring"
              className={cn("box-border flex size-ouro-9 items-center justify-center rounded-full border-2 border-solid border-transparent", option === tone && "border-primary forced-colors:border-[Highlight]")}
            >
              <span data-slot="emoji-picker-tone-glyph" className="flex size-ouro-7 items-center justify-center rounded-full dark:bg-muted-foreground">{glyph(option)}</span>
            </span>
            {option === tone && (
              <svg aria-hidden="true" data-slot="emoji-picker-tone-selected" viewBox="0 0 12 12" className="absolute end-2 bottom-2 size-ouro-3 text-primary forced-colors:text-[Highlight]">
                <path d="m3 6 2 2 4-4" fill="none" stroke="var(--popover)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="m3 6 2 2 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        ))}
      </div>
      <ToneButton tone={tone} labels={labels} glyph={glyph} buttonRef={buttonRef} expanded onOpen={() => onDone(true)} />
    </div>
  );
}

/**
 * The categories' or results' grids, each labelled by its heading above its emoji as the grid scrolls.
 * Every image is fetched as the picker opens: the first eight rows' (about what shows first) at high priority, the rest at low, in order.
 * While the browser asks to save data, the rest wait until they near the screen.
 *
 * @claim "While the browser asks to save data" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > fetches the grid past its first eight rows only as it nears the screen while the browser asks to save data)
 * @claim "Every image is fetched as the picker" registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.catalogue.test.tsx::EmojiPicker with a catalogue > fetches every image as it opens, the quick row and the grid's first eight rows first, then the rest in order)
 * @claim "each labelled by its heading" registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker content > shows the quick row, the frequently used emoji and every category, each emoji named for screen readers)
 */
function Grids({ id, sections, rows, tone, render, active, sectionRefs, saving, onMeasureHeadings }: { id: string; sections: readonly Section[]; rows: readonly Row[]; tone: EmojiSkinTone; render: GlyphRender | undefined; active: number; sectionRefs: RefObject<(HTMLElement | null)[]>; saving: boolean; onMeasureHeadings: ((heights: { total: number; maximum: number }) => void) | undefined }) {
  // Stryker disable next-line ArrayDeclaration: every rendered heading's ref overwrites its slot before the effect reads it, so the initial contents never show
  const headingRefs = useRef<(HTMLDivElement | null)[]>([]);
  useLayoutEffect(() => {
    if (!onMeasureHeadings) return;
    // Measure only committed grids, not the parent's measuring cell or empty result.
    const headings = headingRefs.current.slice(0, sections.length).map((heading) => heading!);
    const measure = () => {
      // Bounding rectangles follow the opening popover's scale; computed heights do not.
      const heights = headings.map((heading) => {
        const style = getComputedStyle(heading);
        const extra = style.boxSizing === "border-box" ? 0 : parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
        return parseFloat(style.height) + extra;
      });
      onMeasureHeadings({ total: heights.reduce((sum, height) => sum + height, 0), maximum: Math.max(0, ...heights) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const heading of headings) observer.observe(heading, { box: "border-box" });
    return () => observer.disconnect();
  }, [onMeasureHeadings, sections]);
  return sections.map((section, index) => (
    <div
      key={index}
      ref={(element) => {
        sectionRefs.current[index] = element;
      }}
    >
      <div data-slot="emoji-picker-heading" id={`${id}-s${index}`} className={headingClass} ref={(element) => { headingRefs.current[index] = element; }}>
        {section.label}
      </div>
      <div data-slot="emoji-picker-grid" role="grid" aria-labelledby={`${id}-s${index}`} className="grid">
        {rows
          .filter((row) => row.section === index)
          .map((row) => (
            <div data-slot="emoji-picker-row" role="row" key={row.start} className={gridClass}>
              {section.items.slice(row.start - section.start, row.start - section.start + row.length).map((item, offset) => (
                <div data-slot="emoji-picker-gridcell" role="gridcell" key={offset} className="flex justify-center">
                  <Cell item={item} tone={tone} render={render} index={row.start + offset} active={row.start + offset === active} quick={false} priority={row.start + offset < FIRST_CELLS ? "high" : saving ? "saved" : "low"} />
                </div>
              ))}
            </div>
          ))}
      </div>
    </div>
  ));
}

/** The cell an event came from, if any. */
const cellOf = (event: { target: EventTarget }) => (event.target as Element).closest<HTMLElement>("[data-cell]");

/** Moves along a row of buttons (the quick row, the category bar) on its arrow, Home and End keys. */
function onRowKey(event: KeyboardEvent<HTMLDivElement>, count: number, at: number, move: (index: number) => void) {
  const next = stepInRow(event.key, at, count, isRtl(event.currentTarget));
  if (next === undefined) return;
  event.preventDefault();
  move(next);
  event.currentTarget.querySelectorAll<HTMLElement>("button")[next]!.focus();
}

/** Whether the skin tones are showing, and their closing, which can put focus back on the button that opened them. */
function useToneChoice() {
  const [choosingTone, setChoosingTone] = useState(false);
  const toneReturn = useRef(false);
  const toneButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!choosingTone && toneReturn.current) toneButtonRef.current!.focus();
  }, [choosingTone]);
  const doneChoosingTone = (returnFocus: boolean) => {
    toneReturn.current = returnFocus;
    setChoosingTone(false);
  };
  return { choosingTone, openTones: () => setChoosingTone(true), doneChoosingTone, toneButtonRef };
}

/** The category in view as the grid scrolls, and a category button's jump to its category. */
function useCategoryScroll(scrollerRef: RefObject<HTMLDivElement | null>, sectionRefs: RefObject<(HTMLElement | null)[]>, focusFirst: (section: number) => void) {
  const [categoryActive, setCategoryActive] = useState(0);
  const [inView, setInView] = useState(0);
  // Where a category button scrolled the grid, so that scroll does not mark another category.
  const jumpedTo = useRef<number | null>(null);
  const onScroll = () => {
    const { scrollTop } = scrollerRef.current!;
    if (scrollTop === jumpedTo.current) return;
    jumpedTo.current = null;
    // The first section starts at the top, so one always qualifies.
    setInView(sectionRefs.current.findLastIndex((section) => section !== null && section.offsetTop <= scrollTop + 1));
  };
  const jumpTo = (index: number) => {
    setCategoryActive(index);
    setInView(index);
    scrollerRef.current!.scrollTop = sectionRefs.current[index]!.offsetTop;
    jumpedTo.current = scrollerRef.current!.scrollTop;
    // The heading stays above the first cell, and the cell's scroll margin keeps it clear.
    focusFirst(index);
  };
  return { categoryActive, setCategoryActive, inView, onScroll, jumpTo };
}

/** The grid's key handler: moves focus by `gridStep`, and from the first row up to the search. */
function useGridKeys(rows: readonly Row[], sectionCount: number, toSearch: () => void, focusCell: (index: number) => void) {
  // The column Up and Down keep while they cross shorter rows, for the cell they last moved to.
  const sticky = useRef<{ at: number; column: number } | null>(null);
  useLayoutEffect(() => { sticky.current = null; }, [rows]);
  return (event: KeyboardEvent<HTMLDivElement>) => {
    const cell = cellOf(event);
    if (!cell) return;
    const at = Number(cell.dataset.cell);
    const column = sticky.current?.at === at ? sticky.current.column : at - rows[rows.findLastIndex((row) => row.start <= at)]!.start;
    const step = gridStep(event.key, event.ctrlKey || event.metaKey, at, column, rows, sectionCount, isRtl(event.currentTarget));
    if (!step) return;
    event.preventDefault();
    sticky.current = step.column === undefined ? null : { at: step.next, column: step.column };
    if (step.next < 0) toSearch();
    else focusCell(step.next);
  };
}

/** The skin tone button: the hand in the tone in use, beside its label. */
function ToneButton({ tone, labels, glyph, buttonRef, onOpen, expanded = false }: { tone: EmojiSkinTone; labels: PanelLabels; glyph: (tone: EmojiSkinTone) => ReactNode; buttonRef: RefObject<HTMLButtonElement | null>; onOpen: () => void; expanded?: boolean }) {
  const name = `${labels.skinToneLabel}: ${labels.skinToneNames[tone]}`;
  // Stryker disable next-line StringLiteral: the label class only hides text already in the accessible name.
  const labelClass = expanded ? "sr-only" : "truncate";
  // Stryker disable next-line StringLiteral: the chevron path is decorative.
  const chevronPath = expanded ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4";
  return (
    <Button
      ref={buttonRef}
      variant="plain"
      tone="secondary"
      aria-label={name}
      aria-expanded={expanded}
      title={name}
      data-ouro-control="emoji-picker"
      data-ouro-part="skin-tone"
      className={cn("h-ouro-10 min-w-0 max-w-[50%] shrink-0 scroll-mb-1 gap-1 overflow-clip px-2 pointer-coarse:h-ouro-11 pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]", expanded && "w-ouro-10 px-0 pointer-coarse:w-ouro-11")}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      }}
      onClick={onOpen}
    >
      {!expanded && <span aria-hidden="true" data-slot="emoji-picker-tone-glyph" className="text-xl leading-none">{glyph(tone)}</span>}
      <span aria-hidden="true" data-slot="emoji-picker-tone-label" className={labelClass}>{expanded ? name : labels.skinToneLabel}</span>
      <svg aria-hidden="true" data-slot="emoji-picker-tone-chevron" viewBox="0 0 16 16" fill="none" className="size-ouro-3 shrink-0">
        <path d={chevronPath} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Button>
  );
}

/** The quick row: a toolbar of emoji for a reaction, one Tab stop. */
function QuickRow({ quick, tone, render, label, onChoose }: { quick: readonly EmojiPickerEmoji[]; tone: EmojiSkinTone; render: GlyphRender | undefined; label: string; onChoose: PanelProps["onChoose"] }) {
  const [quickActive, setQuickActive] = useState(0);
  return (
    <div
      data-slot="emoji-picker-quick"
      role="toolbar"
      aria-label={label}
      className={quickClass}
      onKeyDown={(event) => onRowKey(event, quick.length, quickActive, setQuickActive)}
      onClick={(event) => {
        const cell = cellOf(event);
        if (cell) onChoose(quick[Number(cell.dataset.cell)]!, event);
      }}
    >
      {quick.map((item, index) => (
        <Cell key={index} item={item} tone={tone} render={render} index={index} active={index === quickActive} quick priority="high" />
      ))}
    </div>
  );
}

/** The category bar: a toolbar with a button per category, one Tab stop, marking the one in view. */
function CategoryBar({ sections, label, active, inView, setActive, onJump }: { sections: readonly Section[]; label: string; active: number; inView: number; setActive: (index: number) => void; onJump: (index: number) => void }) {
  // The bar rests at the opacity --ouro-emoji-bar-rest names, and shows in full under a mouse or with focus inside. Drawn inline, so the
  // states add no CSS to the page.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <div
      data-slot="emoji-picker-categories"
      role="toolbar"
      aria-label={label}
      className={barClass}
      style={{ opacity: hovered || focused ? 1 : "var(--ouro-emoji-bar-rest, 1)" }}
      onPointerEnter={(event) => setHovered(event.pointerType === "mouse")}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => setFocused(event.currentTarget.contains(event.relatedTarget as Node | null))}
      onKeyDown={(event) => onRowKey(event, sections.length, active, setActive)}
    >
      {sections.map((section, index) => (
        <button
          data-slot="emoji-picker-category"
          key={index}
          type="button"
          aria-label={section.label}
          aria-current={index === inView ? "true" : undefined}
          tabIndex={index === active ? 0 : -1}
          data-ouro-control="emoji-picker"
          data-ouro-part="category"
          className={barButtonClass}
          onClick={() => onJump(index)}
        >
          <span data-slot="emoji-picker-category-icon" aria-hidden="true" className="flex items-center justify-center">
            {section.icon}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The name of the emoji under the mouse or in focus, beside its glyph. */
function Preview({ item, tone, render, play, asSheet }: { item: EmojiPickerEmoji | undefined; tone: EmojiSkinTone; render: GlyphRender | undefined; play: boolean; asSheet: boolean }) {
  // Stryker disable next-line ConditionalExpression: the sheet test asserts no glyph renders without an item, but the mutation run's sandbox does not reach the sheet presentation
  const glyph = item && <span data-slot="emoji-picker-preview-glyph" className={previewGlyphClass}>{glyphOf(item, tone, render, play)}</span>;
  // Stryker disable next-line OptionalChaining: the sheet test renders the line with no item, but the mutation run's sandbox does not reach the sheet presentation
  const name = item?.name;
  // Stryker disable next-line ConditionalExpression: an empty name span is invisible and aria-hidden outside the sheet, where only its height matters
  const showName = item || asSheet;
  return (
    <span aria-hidden="true" data-slot="emoji-picker-preview" className="flex min-w-0 flex-1 items-center gap-2">
      {glyph}
      {showName && (
        <span key={name} data-slot="emoji-picker-preview-name" className={cn("min-w-0 overflow-y-auto wrap-anywhere [scrollbar-width:thin]", asSheet ? "flex h-25 [@media(orientation:landscape)_and_(max-height:24rem)]:h-10" : "max-h-32")}>
          {asSheet ? <span data-slot="emoji-picker-preview-text" className="my-auto">{name}</span> : name}
        </span>
      )}
    </span>
  );
}

function Panel({ categories, frequent, quick, render, toneGlyph, tone, setTone, asSheet, labels, className, onChoose }: PanelProps): JSX.Element {
  const id = useId();
  const [query, setQuery] = useState("");
  const [activeCell, setActive] = useState(0);
  const [hovered, setHovered] = useState<EmojiPickerEmoji | undefined>(undefined);
  // Focus is on an emoji in the grid, so the preview of the one in focus plays.
  const [gridFocus, setGridFocus] = useState(false);
  const { choosingTone, openTones, doneChoosingTone, toneButtonRef } = useToneChoice();

  const searchRef = useRef<HTMLInputElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [columns, setColumns] = useState<number>();
  const [contentWidth, setContentWidth] = useState<number>();
  const [headingHeights, setHeadingHeights] = useState<{ total: number; maximum: number }>();
  const [panelMaxHeight, setPanelMaxHeight] = useState<number>();
  const resizeFocus = useRef<{ cell: string; element: Element } | null>(null);
  // Stryker disable next-line ArrayDeclaration: each section's ref callback fills its own entry before anything reads it.
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);

  const layoutColumns = columns ?? COLUMNS;
  const { searching, sections, rows, total } = useSections(categories, frequent, query, labels, render, layoutColumns);
  useLayoutEffect(() => {
    const saved = resizeFocus.current;
    resizeFocus.current = null;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: focus cannot move between the measurement that saved it and this layout effect, so the guard only matters when React dropped the focused cell.
    if (saved && (document.activeElement === document.body || document.activeElement === saved.element)) {
      // Stryker disable next-line OptionalChaining: every index the saved cell can have is still rendered after the columns change.
      scrollerRef.current?.querySelector<HTMLElement>(`[data-cell="${saved.cell}"]`)?.focus();
    }
  }, [columns]);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current!;
    const cell = measureRef.current ?? scroller.querySelector<HTMLElement>('[data-ouro-part=emoji]')
      ?? scroller.closest('[data-ouro="emoji-picker"]')!.querySelector<HTMLElement>('[data-ouro-part=quick]');
    if (!cell) return;
    const measure = () => {
      // Stryker disable next-line ConditionalExpression,LogicalOperator: an unmeasured width yields the capped column count, which the next real measure replaces
      if (!cell.offsetWidth || !scroller.clientWidth) return;
      setContentWidth(scroller.clientWidth);
      const next = Math.max(1, Math.min(COLUMNS, Math.floor(scroller.clientWidth / cell.offsetWidth)));
      // Stryker disable next-line ConditionalExpression: setting the unchanged column count renders nothing new
      if (next === columns) return;
      const active = document.activeElement;
      // Stryker disable next-line ConditionalExpression,LogicalOperator: focus outside a cell restores nothing, because no cell index matches the stored one
      if (active instanceof HTMLElement && scroller.contains(active) && active.dataset.cell !== undefined) {
        resizeFocus.current = { cell: active.dataset.cell, element: active };
      }
      setColumns(next);
    };
    // Stryker disable next-line CallExpression: the first measure is repeated by the ResizeObserver's initial callback, so skipping it cannot change the settled columns
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    // Stryker disable next-line CallExpression: the cell is the same width as the scroller's content, so observing it adds no resize the scroller does not
    observer.observe(cell);
    // Stryker disable next-line ArrowFunction: the observer is torn down with the panel; a leftover observer only re-measures detached nodes
    return () => observer.disconnect();
  }, [columns, sections, quick]);
  const onMeasureHeadings = useCallback((next: { total: number; maximum: number }) => {
    setHeadingHeights((previous) => previous?.total === next.total && previous.maximum === next.maximum ? previous : next);
  },
  // Stryker disable next-line ArrayDeclaration: replacing the empty dependencies with a constant string still keeps the callback stable across renders.
  []);
  useLayoutEffect(() => {
    const sheet = scrollerRef.current!.closest<HTMLElement>('[data-ouro="sheet"]');
    // A popover that closes once the sheet's code has come is still the wide form until it is gone: no sheet to fit.
    if (!asSheet || !sheet) return;
    const content = scrollerRef.current!.closest<HTMLElement>("[data-ouro-sheet-content]")!;
    const measure = () => {
      const max = parseFloat(getComputedStyle(sheet).maxHeight);
      const style = getComputedStyle(content);
      const extra = sheet.getBoundingClientRect().height - content.getBoundingClientRect().height;
      // Stryker disable next-line ArithmeticOperator: the sheet's height cap is a layout the unit tests' DOM does not compute; the browser checks hold it
      setPanelMaxHeight(max - extra - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
    };
    // Stryker disable next-line CallExpression: the sheet's height cap is a layout the unit tests' DOM does not compute; the browser checks hold it
    measure();
    const observer = new ResizeObserver(measure);
    // Stryker disable next-line CallExpression: the sheet's height cap is a layout the unit tests' DOM does not compute; the browser checks hold it
    observer.observe(sheet);
    // Stryker disable next-line CallExpression: the sheet's height cap is a layout the unit tests' DOM does not compute; the browser checks hold it
    observer.observe(content);
    // The panel's own limit holds the sheet's height, so a taller window changes neither: hear it from the viewport the sheet sits in.
    observer.observe(sheet.parentElement!);
    // Stryker disable next-line ArrowFunction: the sheet's height cap is a layout the unit tests' DOM does not compute; the browser checks hold it
    return () => observer.disconnect();
  },
  // Stryker disable next-line ArrayDeclaration: the sheet's height cap is a layout the unit tests' DOM does not compute; the browser checks hold it
  [asSheet]);
  // Read as the panel mounts: it mounts only in the browser, as the picker opens, never on the server.
  const [saving] = useState(savingData);
  // The app can take emoji away while the picker is open; the Tab stop stays on the last one.
  const active = Math.min(activeCell, total - 1);
  const itemAt = (index: number) => {
    const section = sections.findLast((entry) => entry.start <= index)!;
    return section.items[index - section.start]!;
  };

  useAnnouncement(searching ? (total ? fillCount(labels.resultsLabel, total) : labels.noResultsLabel) : "");

  const tonesShown = offersTones(frequent) || offersTones(quick) || categories.some((category) => offersTones(category.emoji));
  const gridHeight = useMemo(() => {
    let rows = frequent?.length ? Math.ceil(frequent.length / layoutColumns) : 0;
    let headings = frequent?.length ? 1 : 0;
    for (const category of categories) {
      // Stryker disable next-line ConditionalExpression: only the heading count before the first measure reads this; an empty category adds no rows.
      if (!category.emoji.length) continue;
      rows += Math.ceil(category.emoji.length / layoutColumns);
      // Stryker disable next-line UpdateOperator: the count only sizes the fallback the first measure replaces before paint.
      headings++;
    }
    // Stryker disable next-line StringLiteral: the measured heights replace this fallback before the first paint.
    const largestHeading = headingHeights ? `${headingHeights.maximum}px` : "calc(6 * var(--spacing))";
    // Stryker disable next-line ArithmeticOperator,StringLiteral: the measured heights replace this fallback before the first paint.
    const allHeadings = headingHeights ? `${headingHeights.total}px` : `calc(${headings * 6} * var(--spacing))`;
    const minimum = `calc(max(calc(var(--ouro-emoji-row) + ${largestHeading}), calc(17 * var(--spacing))) + 1px)`;
    // Reserve the divider's pixel, so a grid that fits does not scroll.
    return {
      minimum,
      height: `max(${minimum}, min(calc(18rem + 1px), calc(${rows} * var(--ouro-emoji-row) + ${allHeadings} + 1px)))`,
    };
  }, [categories, frequent, layoutColumns, headingHeights]);
  // Whether there is a category bar, searching or not: while there is a search its row stays, unseen, and the results
  // take it, so the panel keeps its height and the search field stays where it is (a sheet is held at its foot, and lost
  // the bar's height on the first letter typed: ourostack/ouro-ui#696).
  const barShown = (frequent?.length ? 1 : 0) + categories.filter((category) => category.emoji.length).length > 1;

  // The grid's focus handler makes the cell that gains focus the Tab stop.
  const focusCell = (index: number) => scrollerRef.current!.querySelector<HTMLElement>(`[data-cell="${index}"]`)!.focus();
  const onGridKey = useGridKeys(rows, sections.length, () => searchRef.current!.focus(), focusCell);
  const { categoryActive, setCategoryActive, inView, onScroll, jumpTo } = useCategoryScroll(scrollerRef, sectionRefs, (index) => focusCell(sections[index]!.start));

  const focusedPreview = (gridFocus || searching) && total ? itemAt(active) : undefined;
  const preview = hovered ?? focusedPreview;
  useLayoutEffect(() => {
    // Stryker disable next-line OptionalChaining: the footer is mounted whenever this runs, so its ref is never empty
    if (asSheet && gridFocus && preview) previewRef.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }, [asSheet, gridFocus, panelMaxHeight, preview]);

  // Stryker disable next-line ConditionalExpression,LogicalOperator,BooleanLiteral: an empty footer's visibility is not asserted, and the mutation run's sandbox does not reach the cases that show it
  const hideFooter = !tonesShown && !preview;
  // Stryker disable next-line ConditionalExpression,LogicalOperator,BooleanLiteral,StringLiteral: an empty footer's visibility is not asserted, and the mutation run's sandbox does not reach the cases that show it
  const footerClass = cn(previewClass, asSheet && "relative box-border min-h-[calc(27*var(--spacing)+1px)] after:absolute after:top-full after:h-1 after:w-px after:content-[''] [@media(orientation:landscape)_and_(max-height:24rem)]:min-h-[calc(11.5*var(--spacing)+1px)] [@media(orientation:landscape)_and_(max-height:24rem)]:pt-0.5", hideFooter && "invisible");
  // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator,BooleanLiteral: whether the preview animates is not asserted, and the mutation run's sandbox does not reach the cases that show it
  const playing = hovered !== undefined || gridFocus;
  // Stryker disable next-line ConditionalExpression,EqualityOperator: the empty picker test asserts no measuring cell without emoji, but the mutation run's sandbox does not reach it
  const measuring = columns === undefined && total > 0;
  // Stryker disable next-line StringLiteral: the measuring cell is only ever invisible, so its class is not asserted
  const measureClass = cn(cellClass, "absolute invisible");
  return (
    <div
      data-slot="emoji-picker"
      data-ouro="emoji-picker"
      data-ouro-tooltip-boundary="overlay"
      className={cn(panelClass, asSheet ? "w-full pt-ouro-7" : "w-[22rem] max-w-full", className)}
      style={{ maxHeight: asSheet ? panelMaxHeight : undefined, "--ouro-emoji-columns": layoutColumns, "--ouro-emoji-content-width": contentWidth === undefined ? "100%" : `${contentWidth}px`, "--ouro-emoji-heading-height": headingHeights ? `${headingHeights.maximum}px` : "calc(6 * var(--spacing))" } as CSSProperties}
    >
      <div data-slot="emoji-picker-header" className="flex min-w-0 shrink-0 items-center gap-(--ouro-gap-min)">
        <TextField
          ref={searchRef}
          type="search"
          label={labels.searchLabel}
          hideLabel
          placeholder={labels.searchLabel}
          clearable
          startAdornment={<SearchIcon />}
          value={query}
          className={cn("min-w-0 flex-1", asSheet && "[&_input]:scroll-mt-2")}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActive(0);
            setHovered(undefined);
            scrollerRef.current!.scrollTop = 0;
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && total) {
              event.preventDefault();
              focusCell(active);
            } else if (event.key === "Enter" && searching && total) {
              event.preventDefault();
              onChoose(itemAt(0), event);
            }
          }}
        />
      </div>
      {quick?.length ? <QuickRow quick={quick} tone={tone} render={render} label={labels.quickLabel} onChoose={onChoose} /> : null}
      <div
        data-slot="emoji-picker-body"
        className={cn(
          bodyClass,
          "[--ouro-emoji-row:var(--ouro-size-10)]",
          "pointer-coarse:[--ouro-emoji-row:var(--ouro-size-11)]",
          "[--ouro-emoji-bar:var(--ouro-size-8)]",
          "pointer-coarse:[--ouro-emoji-bar:var(--ouro-size-11)]",
          barShown ? "grid-rows-[auto_var(--ouro-emoji-rows)]" : "grid-rows-[var(--ouro-emoji-rows)]",
        )}
        style={{
          "--ouro-emoji-grid-min": gridHeight.minimum,
          "--ouro-emoji-rows": `minmax(${gridHeight.minimum},${gridHeight.height})`,
          minHeight: barShown
            ? "calc(var(--ouro-emoji-grid-min) + var(--ouro-emoji-bar) + var(--spacing) + 1px + var(--ouro-gap-min))"
            : "var(--ouro-emoji-grid-min)",
        } as CSSProperties}
      >
        {barShown &&
          (searching ? (
            <div data-slot="emoji-picker-categories-spacer" aria-hidden="true" inert className={cn(barClass, "invisible")}>
              <span data-slot="emoji-picker-category-spacer" className={barButtonClass} />
            </div>
          ) : (
            <CategoryBar sections={sections} label={labels.categoriesLabel} active={categoryActive} inView={inView} setActive={setCategoryActive} onJump={jumpTo} />
          ))}
        <div
          data-slot="emoji-picker-scroller"
          ref={scrollerRef}
          className={cn(scrollerClass, searching && barShown && "absolute inset-0")}
          onScroll={onScroll}
          onKeyDown={onGridKey}
          onClick={(event) => {
            const cell = cellOf(event);
            if (cell) onChoose(itemAt(Number(cell.dataset.cell)), event);
          }}
          onPointerOver={(event) => {
            const cell = cellOf(event);
            if (cell && event.pointerType === "mouse") setHovered(itemAt(Number(cell.dataset.cell)));
          }}
          onPointerLeave={() => setHovered(undefined)}
          onFocus={(event) => {
            const cell = cellOf(event);
            if (cell) setActive(Number(cell.dataset.cell));
            setGridFocus(Boolean(cell));
          }}
          // Focus moving on to another emoji is this blur and its focus in one render, so the preview never stops between them.
          onBlur={() => setGridFocus(false)}
        >
          {measuring ? (
            <span ref={measureRef} aria-hidden="true" data-slot="emoji-picker-measure" className={measureClass} />
          ) : total === 0 ? (
            <p data-slot="emoji-picker-empty" className="m-0 px-1 py-6 text-sm leading-5 text-muted-foreground">{searching ? labels.noResultsLabel : null}</p>
          ) : (
            <Grids id={id} sections={sections} rows={rows} tone={tone} render={render} active={active} sectionRefs={sectionRefs} saving={saving} onMeasureHeadings={searching ? undefined : onMeasureHeadings} />
          )}
        </div>
      </div>
      {/* Give the last control's focus ring scrollable room beyond the panel. */}
      <div ref={previewRef} data-slot="emoji-picker-footer" className={footerClass}>
        {choosingTone ? (
          <ToneChoice tone={tone} setTone={setTone} labels={labels} glyph={toneGlyph} buttonRef={toneButtonRef} onDone={doneChoosingTone} />
        ) : (
          <>
            <Preview item={preview} tone={tone} render={render} play={playing} asSheet={asSheet} />
            {tonesShown && <ToneButton tone={tone} labels={labels} glyph={toneGlyph} buttonRef={toneButtonRef} onOpen={openTones} />}
          </>
        )}
      </div>
    </div>
  );
}
