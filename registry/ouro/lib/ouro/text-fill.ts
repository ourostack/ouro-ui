export { fillWidenedText };

// The running text a dialog caps at 65ch, without labels and legends: a wider label is a wider click target.
const running = "p,h1,h2,h3,h4,h5,h6,li,dt,dd,blockquote,figcaption,[data-ouro=text],[data-ouro-text]";
const mark = "data-ouro-fill";

/** The width inside the padding of the element that lays `text` out. */
function room(text: HTMLElement): { inner: number; row: boolean } {
  let parent = text.parentElement!;
  let style = getComputedStyle(parent);
  // Neither an unboxed parent nor an inline one has a width of its own.
  while (style.display === "contents" || style.display === "inline") {
    parent = parent.parentElement!;
    style = getComputedStyle(parent);
  }
  return {
    inner: parent.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd),
    row: style.display.includes("flex") && style.flexDirection.startsWith("row"),
  };
}

/** Whether only the cap, or nothing, stops `text` from spanning the element that lays it out. */
function spans(text: HTMLElement): boolean {
  const { inner, row } = room(text);
  const style = getComputedStyle(text);
  if (row || text.offsetWidth === 0 || parseFloat(style.marginInlineStart) !== 0 || parseFloat(style.marginInlineEnd) !== 0) return false;
  // offsetWidth and clientWidth are whole pixels.
  return text.offsetWidth >= Math.min(inner, parseFloat(style.maxWidth)) - 1;
}

/**
 * Marks the running text in a dialog that should fill it with `data-ouro-fill`. The dialog caps text at 65ch so a long
 * line does not widen it, and CSS cannot lift that cap once a table has: a `min-width: 100%` does, but it would push a
 * row's other items out and beat a width the app set. So only text that would span its container anyway is marked, by
 * its layout and not its class names. Text left unmarked keeps the cap.
 *
 * @internal
 */
function fillWidenedText(popup: HTMLElement): () => void {
  const fill = (roots: Iterable<Element>) => {
    const texts = new Set<HTMLElement>();
    for (const root of roots) {
      if (root.matches(running)) texts.add(root as HTMLElement);
      for (const text of root.querySelectorAll<HTMLElement>(running)) texts.add(text);
    }
    // With the dialog's own cap off, a max-width is the app's. Reading it lays nothing out, so no scroll position moves.
    for (const text of texts) text.setAttribute(mark, "measuring");
    const uncapped = [...texts].filter((text) => getComputedStyle(text).maxWidth === "none");
    for (const text of texts) text.removeAttribute(mark);
    for (const text of uncapped.filter(spans)) text.setAttribute(mark, "");
  };
  const fillAll = () => fill([popup]);
  fillAll();
  const observer = new MutationObserver((records) => fill(new Set(records.map((record) => record.target as Element))));
  observer.observe(popup, { subtree: true, childList: true, attributeFilter: ["class", "hidden", "open"] });
  // A breakpoint can turn a stack into a row.
  window.addEventListener("resize", fillAll);
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", fillAll);
  };
}
