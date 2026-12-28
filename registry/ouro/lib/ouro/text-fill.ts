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

/** Whether only the cap stops `text` from spanning the element that lays it out. */
function spans(text: HTMLElement): boolean {
  const style = getComputedStyle(text);
  // The fixed sizes have no cap, so there is nothing to lift and nothing to measure.
  if (style.maxWidth === "none") return false;
  // Text placed over a picture is sized by its insets.
  if (style.position === "absolute" || style.position === "fixed") return false;
  // The width as set, because the cap hides one wider than itself. A browser without computedStyleMap cannot say.
  if ("computedStyleMap" in text && !/^(auto|100%)$/.test(String(text.computedStyleMap().get("width")))) return false;
  const { inner, row } = room(text);
  if (row || text.offsetWidth === 0 || parseFloat(style.marginInlineStart) !== 0 || parseFloat(style.marginInlineEnd) !== 0) return false;
  // offsetWidth and clientWidth are whole pixels.
  return text.offsetWidth >= Math.min(inner, parseFloat(style.maxWidth)) - 1;
}

/**
 * Marks the running text in a dialog that should fill it with `data-ouro-fill`. The dialog caps text at 65ch so a long
 * line does not widen it, and CSS cannot lift that cap only once a table has: a `min-width: 100%` does, but it would push
 * a row's other items out and beat a width the app set. So only text that would span its container anyway is marked, by
 * its layout and not its class names. Text left unmarked keeps the cap.
 *
 * @internal
 */
function fillWidenedText(popup: HTMLElement): () => void {
  // What has changed since it was last measured. A hidden dialog lays nothing out, so its changes wait until it opens.
  const changed = new Set<Element>([popup]);
  const fill = () => {
    if (popup.hidden || changed.size === 0) return;
    const texts = new Set<HTMLElement>();
    for (const root of changed) {
      if (root.matches(running)) texts.add(root as HTMLElement);
      for (const text of root.querySelectorAll<HTMLElement>(running)) texts.add(text);
    }
    changed.clear();
    // With the dialog's own cap off, a max-width is the app's. Reading it lays nothing out, so no scroll position moves.
    for (const text of texts) text.setAttribute(mark, "measuring");
    const own = new Set([...texts].filter((text) => getComputedStyle(text).maxWidth !== "none"));
    for (const text of texts) text.removeAttribute(mark);
    const filled = [...texts].filter((text) => !own.has(text) && spans(text));
    for (const text of filled) text.setAttribute(mark, "");
  };
  const fillAll = () => {
    changed.add(popup);
    fill();
  };
  fill();
  const observer = new MutationObserver((records) => {
    for (const { target, attributeName } of records) {
      // The popup's own attributes are its state and the position it is held at; only its class can change the cap.
      if (attributeName === mark || (target === popup && attributeName !== null && attributeName !== "class")) continue;
      const element = target instanceof Element ? target : target.parentElement;
      // Text that changed and then left the page has no parent.
      if (element) changed.add(element);
    }
    fill();
  });
  observer.observe(popup, { subtree: true, childList: true, characterData: true, attributes: true });
  // A wider dialog can turn a stack into a row anywhere in it. Filling changes the popup's height, so it waits a frame,
  // or the browser reports a ResizeObserver loop.
  let width = popup.offsetWidth;
  let frame = 0;
  const size = new ResizeObserver(() => {
    if (popup.hidden || popup.offsetWidth === width) return;
    width = popup.offsetWidth;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fillAll);
  });
  size.observe(popup);
  // A breakpoint can turn a stack into a row in a dialog that keeps its width.
  window.addEventListener("resize", fillAll);
  return () => {
    observer.disconnect();
    size.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", fillAll);
  };
}
