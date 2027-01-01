export { readerLine, readerLineRect, readerRow, restoreReaderRow };

type RowPlace = { id: string; inset: number };

function textNodes(element: HTMLElement): Text[] {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/** @internal The rectangle of a character in continuously flowing text, across inline elements. */
function readerLineRect(element: HTMLElement, character: number): DOMRect | undefined {
  for (const node of textNodes(element)) {
    if (character < node.length) {
      const range = element.ownerDocument.createRange();
      range.setStart(node, character);
      range.setEnd(node, character + 1);
      return range.getClientRects()[0];
    }
    character -= node.length;
  }
  return undefined;
}

/** @internal The first character on the top visible line; no line when the text is outside the viewport. */
function readerLine(element: HTMLElement, viewport: HTMLElement): number | undefined {
  const top = viewport.getBoundingClientRect().top + viewport.clientTop;
  const bottom = top + viewport.clientHeight;
  let low = 0;
  let high = textNodes(element).reduce((length, node) => length + node.length, 0);
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const rect = readerLineRect(element, middle);
    if (!rect || rect.bottom <= top) low = middle + 1;
    else high = middle;
  }
  const rect = readerLineRect(element, low);
  return rect && rect.top < bottom ? low : undefined;
}

/** @internal A stable row identity and its distance from the viewport's top. */
function readerRow(rows: HTMLElement, viewport: HTMLElement): RowPlace | undefined {
  const top = viewport.getBoundingClientRect().top + viewport.clientTop;
  if (rows.getBoundingClientRect().top > top) return undefined;
  const bottom = top + viewport.clientHeight;
  for (const row of rows.querySelectorAll<HTMLElement>("[data-reader-row]")) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom > top && rect.top < bottom) {
      return { id: row.dataset.readerRow!, inset: rect.top - top };
    }
  }
  return undefined;
}

/** @internal Restore a row without losing a pending place when the row is not mounted yet. */
function restoreReaderRow(rows: HTMLElement, viewport: HTMLElement, place: RowPlace): void {
  const row = [...rows.querySelectorAll<HTMLElement>("[data-reader-row]")].find((item) => item.dataset.readerRow === place.id);
  if (row) viewport.scrollTo({ top: viewport.scrollTop + row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientTop - place.inset, behavior: "instant" });
}
