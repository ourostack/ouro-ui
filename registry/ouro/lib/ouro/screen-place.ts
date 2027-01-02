import type { ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";

/** A row, and where it stood in the window. */
interface Row { id: string; box: DOMRect }

const pageOf = (tree: ComposedNode | undefined) => tree?.component === "Screen.Page" ? tree : undefined;

/** What draws nothing itself, as an app part's slot, stands where the first thing in it does. */
function boxOf(element: Element): DOMRect {
  let drawn = element;
  while (!drawn.getClientRects().length && drawn.firstElementChild) drawn = drawn.firstElementChild;
  return drawn.getBoundingClientRect();
}

/** The page's rows from the top down. The column's elements stand in the tree's order, so they pair up by index; a nested column counts as its rows. */
function rowsIn(node: ComposedNode, column: Element): [string, Element][] {
  return node.children.flatMap((child, index): [string, Element][] => {
    const element = column.children[index]!;
    return child.component === "Stack" && child.props.direction !== "horizontal" ? rowsIn(child, element) : [[child.id, element]];
  });
}

const columnIn = (screen: Element) => screen.querySelector("[data-ouro-screen-column]")!;

/** Where the rows a person can see stand, before the screen changes; null at the very top, where new rows are to show. @internal */
export function readPlace(screen: Element, before: ComposedNode | undefined, after: ComposedNode | undefined): Row[] | null {
  const page = pageOf(before);
  if (!page || pageOf(after)?.id !== page.id || window.scrollY <= 0) return null;
  const under = screen.querySelector('[data-slot="ouro-screen-page-bar"]')!.getBoundingClientRect().bottom;
  return rowsIn(page, columnIn(screen))
    .map(([id, element]) => ({ id, box: boxOf(element) }))
    .filter(({ box }) => box.bottom > under && box.top < window.innerHeight);
}

/** Puts the first of those rows that is still there back where it stood. @internal */
export function keepPlace(screen: Element, tree: ComposedNode, place: Row[]): void {
  const rows = new Map(rowsIn(tree, columnIn(screen)));
  for (const { id, box: { top } } of place) {
    const box = rows.has(id) && boxOf(rows.get(id)!);
    // A part can be there and draw nothing, and then it stands nowhere.
    if (box && box.height > 0) return window.scrollBy({ top: box.top - top, behavior: "instant" });
  }
}

/** How a page is drawn as another takes its place. */
interface Stand { scroll: number; opacity: string; left: number; width: number }

/** Where each page in `pages`, by its id, stands just before they change. The document scrolls the `current` one. @internal */
export function readPages(pages: Map<string, HTMLElement>, current: string): Map<string, Stand> {
  return new Map([...pages].map(([id, page]) => {
    const { left, width } = page.getBoundingClientRect();
    return [id, { scroll: id === current ? window.scrollY : page.scrollTop, opacity: getComputedStyle(page).opacity, left, width }];
  }));
}

const fadeStyles = ["opacity", "transition", "left", "width"];

/** Leaves every page but the `current` one where it stood, and those behind it as clear as they were. `pages` is from the back to the front. @internal */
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

/** Takes focus, and with it a screen reader, to the page's title. @internal */
export function focusTitle(page: HTMLElement): void {
  const title = page.querySelector<HTMLElement>('[data-slot="ouro-screen-page-title"]')!;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}
