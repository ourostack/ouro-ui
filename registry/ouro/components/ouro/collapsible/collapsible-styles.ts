export {
  foldClass,
  foldRootClass,
  foldToggleClass,
  iconClass,
  itemClass,
  listClass,
  ownLook,
  rootClass,
  showMoreHint,
  showMoreRootClass,
  textClass,
  triggerClass,
};

// Class strings and dev-message helpers for Collapsible and ShowMore, apart from the
// components so their files export only components (React Fast Refresh). Class strings are
// literal so the app's Tailwind finds them when it compiles.

/**
 * The `Fix:` for an appearance class: the component draws its own look.
 *
 * @internal
 */
function ownLook(component: string): (token: string) => string {
  return (token) => `remove "${token}"; ${component} sets its own look`;
}

/**
 * The `Fix:` for an appearance class on ShowMore: text styles belong on a parent, so the
 * items inherit them; anything else is ShowMore's own look.
 *
 * @internal
 */
function showMoreHint(token: string): string {
  if (/^(text|font)-/.test(token)) return `<div className="${token}"><ShowMore /></div>`;
  return ownLook("ShowMore")(token);
}

/** @internal */
const rootClass = "box-border grid min-w-0 justify-items-start text-foreground";

/**
 * The title button: 44px tall on a coarse pointer, 36px from `sm` with a fine one.
 *
 * @internal
 * @claim "The title button: 44px tall on" registry/ouro/components/ouro/collapsible/collapsible.test.tsx verify:testExists(registry/ouro/components/ouro/collapsible/collapsible.test.tsx::Collapsible > gives the title a 44px row on a coarse pointer, or 36px otherwise)
 */
const triggerClass =
  "group/trigger press relative m-0 box-border inline-flex min-w-0 max-w-full cursor-pointer items-center gap-2 " +
  "min-h-ouro-11 sm:pointer-fine:min-h-9 px-0 py-2 rounded-ouro-md border-0 bg-transparent text-start forced-colors:underline " +
  "font-[inherit] text-base font-medium text-foreground sm:pointer-fine:text-sm " +
  "select-none touch-manipulation [-webkit-tap-highlight-color:transparent] " +
  "underline-offset-4 not-data-disabled:pointer-fine:hover:underline not-data-disabled:active:opacity-70 " +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid " +
  "data-disabled:cursor-not-allowed data-disabled:opacity-50";

/**
 * The chevron after the title: it turns over while open.
 *
 * @internal
 */
const iconClass =
  "size-ouro-4 shrink-0 text-muted-foreground transition-[rotate] duration-(--ouro-duration-base) ease-(--ouro-ease-out) " +
  "group-data-panel-open/trigger:rotate-180 motion-reduce:transition-none";

/** @internal */
const showMoreRootClass = "box-border grid min-w-0 justify-items-start gap-2";

/**
 * The list: no bullets or indent, so the items are the app's own rows.
 *
 * @internal
 * @claim "The list: no bullets or indent" registry/ouro/components/ouro/collapsible/collapsible-styles.ts verify:fileLine(registry/ouro/components/ouro/collapsible/collapsible-styles.ts, /const\slistClass\s=\s"m-0\sbox-border\sgrid\sw-full\slist-none\sgap-0\sp-0"/)
 */
const listClass = "m-0 box-border grid w-full list-none gap-0 p-0";

/**
 * A row. It takes focus from the script only, when it is the first one revealed and holds
 * nothing focusable, and shows the focus outline then.
 *
 * @internal
 */
const itemClass = "m-0 rounded-ouro-sm p-0 outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid";

/**
 * Content folded to `--ouro-show-more-height`: once measured as too tall, it is cut at that height
 * on a hard edge, and a paragraph marked `data-ouro-fold-clamp` ends on its `--ouro-fold-lines` lines with an ellipsis.
 *
 * @internal
 */
const foldClass = "relative w-full min-w-0 data-folded:[&_[data-ouro-fold-clamp]]:line-clamp-(--ouro-fold-lines)";

/**
 * The height fold's root: its toggle sits 4px below the fold.
 *
 * @internal
 * @claim "its toggle sits 4px below the" registry/ouro/components/ouro/collapsible/show-more.test.tsx verify:testExists(registry/ouro/components/ouro/collapsible/show-more.test.tsx::ShowMore with maxHeight > puts its toggle one line tall, 4px below the fold and flush with the content's start edge)
 */
const foldRootClass = "box-border grid min-w-0 justify-items-start gap-1";

/**
 * The height fold's toggle: one line of text, flush with the content's start edge, underlined while a mouse hovers it.
 * Its hit area reaches past the text, 6px above and below its line and 8px past either end, and on a coarse pointer
 * `TouchTarget` makes it 44px.
 *
 * @internal
 * @claim "Its hit area reaches past the text" registry/ouro/components/ouro/collapsible/show-more.test.tsx verify:testExists(registry/ouro/components/ouro/collapsible/show-more.test.tsx::ShowMore with maxHeight > takes a press 6px above and below its line, and 8px past either end)
 * @claim "Its hit area reaches past the text" registry/ouro/components/ouro/collapsible/collapsible.touch.test.tsx verify:testExists(registry/ouro/components/ouro/collapsible/collapsible.touch.test.tsx::gives the height fold's one-line Show more a 44px hit area on a coarse pointer, with 16px text)
 */
const foldToggleClass =
  "press relative m-0 box-border inline-flex max-w-full cursor-pointer items-center p-0 border-0 bg-transparent text-start " +
  "font-[inherit] text-base font-medium text-primary sm:pointer-fine:text-sm " +
  "select-none touch-manipulation [-webkit-tap-highlight-color:transparent] " +
  "underline-offset-4 pointer-fine:hover:underline forced-colors:underline active:opacity-70 motion-safe:active:scale-(--ouro-press-scale) " +
  "rounded-ouro-sm outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid " +
  "before:absolute before:-inset-x-2 before:-inset-y-1.5";

/**
 * Text clamped to `--ouro-show-more-lines` lines while collapsed.
 *
 * @internal
 */
const textClass = "m-0 w-full";
