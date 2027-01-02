import type { ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";

/** A row, and where it stood in the window. */
interface Row { id: string; box: DOMRect }

const pageOf = (tree: ComposedNode | undefined) => tree?.component === "Screen.Page" ? tree : undefined;

/** What a page holds in its footer, in the order its `footer` names them, and what it holds besides. @internal */
export function pageParts({ props, children }: ComposedNode): { footer: ComposedNode[]; rest: ComposedNode[] } {
  const named = (props.footer ?? []) as string[];
  return {
    footer: named.map((id) => children.find((child) => child.id === id)!),
    rest: children.filter(({ id }) => !named.includes(id)),
  };
}

/** What draws nothing itself, as an app part's slot, stands where the first thing in it does. */
function boxOf(element: Element): DOMRect {
  let drawn = element;
  while (!drawn.getClientRects().length && drawn.firstElementChild) drawn = drawn.firstElementChild;
  return drawn.getBoundingClientRect();
}

/** The page's rows from the top down. The column's elements stand in the tree's order, so they pair up by index; a nested column counts as its rows. */
function rowsIn(children: readonly ComposedNode[], column: Element): [string, Element][] {
  return children.flatMap((child, index): [string, Element][] => {
    const element = column.children[index]!;
    return child.component === "Screen.Centered" || (child.component === "Stack" && child.props.direction !== "horizontal") ? rowsIn(child.children, element) : [[child.id, element]];
  });
}

const columnIn = (screen: Element) => screen.querySelector("[data-ouro-screen-column]")!;

/** Where the rows a person can see stand, before the screen changes; null at the very top, where new rows are to show. @internal */
export function readPlace(screen: Element, before: ComposedNode | undefined, after: ComposedNode | undefined): Row[] | null {
  const page = pageOf(before);
  if (!page || pageOf(after)?.id !== page.id || window.scrollY <= 0) return null;
  const under = screen.querySelector('[data-slot="ouro-screen-page-top"]')!.getBoundingClientRect().bottom;
  return rowsIn(pageParts(page).rest, columnIn(screen))
    .map(([id, element]) => ({ id, box: boxOf(element) }))
    .filter(({ box }) => box.bottom > under && box.top < window.innerHeight);
}

/** Puts the first of those rows that is still there back where it stood. @internal */
export function keepPlace(screen: Element, tree: ComposedNode, place: Row[]): void {
  const rows = new Map(rowsIn(pageParts(tree).rest, columnIn(screen)));
  for (const { id, box: { top } } of place) {
    const box = rows.has(id) && boxOf(rows.get(id)!);
    // A part can be there and draw nothing, and then it stands nowhere.
    if (box && box.height > 0) return window.scrollBy({ top: box.top - top, behavior: "instant" });
  }
}

/** How a page is drawn as another takes its place. */
interface Stand { scroll: number; opacity: string; left: number; width: number }

/** Where the pages, by id, stand just before they change. The document scrolls the `current` one. @internal */
export function readPages(pages: Map<string, HTMLElement>, current: string): Map<string, Stand> {
  return new Map([...pages].map(([id, page]) => {
    const { left, width } = page.getBoundingClientRect();
    return [id, { scroll: id === current ? window.scrollY : page.scrollTop, opacity: getComputedStyle(page).opacity, left, width }];
  }));
}

const fadeStyles = ["opacity", "transition", "left", "width"];

/** Leaves the pages that go where they stood, and those behind the `current` one as clear as they were. `pages` is from the back to the front. @internal */
export function keepPages(pages: Map<string, HTMLElement>, current: string, stands: Map<string, Stand>): void {
  let behind = true;
  for (const [id, page] of pages) {
    for (const name of fadeStyles) page.style.removeProperty(name);
    if (id === current) {
      behind = false;
      continue;
    }
    const { scroll, opacity, left, width } = stands.get(id)!;
    Object.assign(page.style, { left: `${left}px`, width: `${width}px` });
    if (behind) Object.assign(page.style, { opacity, transition: "none" });
    page.scrollTop = scroll;
  }
}

/** On what {@link focusStart} gave focus to. @internal */
export const startAttribute = "data-ouro-screen-start";

/** Takes focus, and with it a screen reader, to the page's top heading: its title, or one of its own. A page with neither takes it itself. @internal */
export function focusStart(page: HTMLElement): void {
  const start = page.querySelector<HTMLElement>("h1") ?? page.querySelector<HTMLElement>("main")!;
  start.toggleAttribute(startAttribute, true);
  start.tabIndex = -1;
  start.style.outline = "none";
  start.focus({ preventScroll: true });
}
