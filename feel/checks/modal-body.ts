// Ouro Feel's check for an empty or fallback modal body. It reads one open Dialog, ConfirmDialog, Sheet, EditSheet or
// Popover in the page, as a person sees it, and says what is wrong with its body. It takes no engine's help, so it runs the
// same in Chromium and WebKit; test/feel-modal-body.test.tsx runs it over every story.

/** The components whose open popup this check reads, by their `data-ouro` marker (an EditSheet is a Sheet). */
export const modalSelector = '[data-ouro="dialog"], [data-ouro="sheet"], [data-ouro="popover"]';

const controlSelector = 'button, a[href], input, textarea, select, [role="button"], [role="checkbox"], [role="switch"], [role="tab"], [role="menuitem"], [role="option"], [contenteditable="true"], img, video, canvas, [role="img"]';
const chromeSelector = '[data-slot$="-title"], [data-slot$="-close"], [data-slot$="-handle"]';
const placeholderSelector = '[data-ouro="skeleton"], [data-ouro="spinner"], [aria-busy="true"], [role="progressbar"], [role="alert"], [role="status"]';
const placeholderWords = /^\s*(loading\W{0,3}|please wait\W{0,3}|something went wrong\W?|an error occurred\W?|error\W?|failed to load\W?|could not load\W?|unavailable\W?|n\/a|undefined|null|\[object object\])\s*$/i;

function shown(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && element.checkVisibility({ visibilityProperty: true });
}

/** The element a person reads as the popup's body: its content part, else the popup itself. */
export function bodyOf(popup: HTMLElement): HTMLElement {
  return popup.querySelector<HTMLElement>('[data-ouro-part="content"]') ?? popup;
}

function bodyText(body: HTMLElement): string {
  const chrome = [...body.querySelectorAll(chromeSelector)];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent === null || chrome.some((part) => part.contains(parent)) || !shown(parent)) continue;
    text += ` ${node.textContent ?? ""}`;
  }
  return text.replace(/\s+/g, " ").trim();
}

function bodyControls(body: HTMLElement): Element[] {
  return [...body.querySelectorAll(controlSelector)].filter((control) => shown(control) && control.closest(chromeSelector) === null);
}

/**
 * What is wrong with one open modal's body, each as a sentence that names the fix; empty when it has rendered content and shows
 * no placeholder. `declared` is a story's own statement that its body is a placeholder on purpose
 * (`parameters.conformance.placeholderBody`); an empty body still fails.
 */
export function modalBodyProblems(popup: HTMLElement, declared?: string): string[] {
  const body = bodyOf(popup);
  const text = bodyText(body);
  const controls = bodyControls(body);
  const problems: string[] = [];
  const box = body.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) problems.push("its body has no size: give it content, or do not open it");
  else if (text === "" && controls.length === 0) problems.push("its body is empty: it shows no text and no control. Render the content before opening, or show a state that says why there is none");
  if (declared !== undefined) return problems;
  if (text !== "" && placeholderWords.test(text)) problems.push(`its whole body is the placeholder "${text}": open it onto its content, or declare the state in parameters.conformance.placeholderBody`);
  const placeholder = [...body.querySelectorAll(placeholderSelector)].find(shown);
  if (placeholder !== undefined) {
    const kind = placeholder.getAttribute("data-ouro") ?? placeholder.getAttribute("role") ?? "aria-busy";
    problems.push(`its body shows a ${kind} placeholder: open it onto its content, or declare the state in parameters.conformance.placeholderBody`);
  }
  return problems;
}
