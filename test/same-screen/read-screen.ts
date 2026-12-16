import type { Box, ScreenNode } from "../fixtures/same-screen/ouro-same-screen.mts";

/** The part of axe-core the reading uses: its role and name computation, which its published types leave out. */
export interface ScreenAxe {
  setup(node: Document): unknown;
  teardown(): void;
  utils: { getNodeFromTree(element: Element): unknown };
  commons: {
    aria: { getRole(element: Element): string | null; arialabelledbyText(node: unknown): string; arialabelText(node: unknown): string };
    text: { accessibleText(element: Element): string };
  };
}

// Web's ARIA roles as core's screen roles (SCREEN_ROLES): a list and a region read as a group of what they hold.
const ROLES: Readonly<Record<string, ScreenNode["role"]>> = {
  button: "button",
  link: "button",
  heading: "heading",
  group: "group",
  list: "group",
  region: "group",
  listitem: "listitem",
  textbox: "textbox",
  searchbox: "textbox",
  img: "image",
  progressbar: "progressbar",
  status: "status",
  checkbox: "checkbox",
  switch: "checkbox",
};

// Roles whose name is their text, so the text inside them is read as part of them, not as nodes of its own.
const NAMED_BY_TEXT = new Set(["button", "heading", "textbox", "image", "progressbar", "checkbox"]);
// Roles ARIA names from their author only (aria-labelledby or aria-label), never from what they hold, as a browser's
// accessibility tree does; axe-core's accessibleText would fall back to their text.
const NAMED_BY_AUTHOR = new Set(["group", "listitem", "status"]);

const round = (n: number) => Math.round(n * 100) / 100;

function boxOf(rect: DOMRect, origin: DOMRect): Box {
  return { x: round(rect.left - origin.left), y: round(rect.top - origin.top), width: round(rect.width), height: round(rect.height) };
}

function statesOf(element: Element): string[] {
  const attr = (name: string) => element.getAttribute(name);
  const states: string[] = [];
  if (attr("aria-busy") === "true") states.push("busy");
  if (attr("aria-checked") === "true" || (element instanceof HTMLInputElement && element.checked)) states.push("checked");
  if (attr("aria-disabled") === "true" || element.matches(":disabled")) states.push("disabled");
  if (attr("aria-expanded") === "true") states.push("expanded");
  if (element === document.activeElement) states.push("focused");
  if (attr("aria-invalid") === "true") states.push("invalid");
  if (attr("aria-selected") === "true") states.push("selected");
  return states;
}

function valueOf(element: Element, role: string): string | undefined {
  if (role === "textbox" && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return element.value || undefined;
  if (role === "progressbar") return element.getAttribute("aria-valuetext") ?? element.getAttribute("aria-valuenow") ?? undefined;
  return undefined;
}

/**
 * Reads the screen inside `root` as core's same-screen rule does (standard/hx/same-screen.md): each node in reading order,
 * containers before what they hold, with its role, its accessible name (axe-core's), the states that hold, its value, its
 * place in the tab order and its box from the root's top-left corner. Text outside a node named by its text is a text node.
 */
export function readScreen(root: Element, axe: ScreenAxe): ScreenNode[] {
  const origin = root.getBoundingClientRect();
  const nodes: ScreenNode[] = [];
  let stop = 0;
  axe.setup(document);
  try {
    const walk = (parent: Element, insideNamed: boolean) => {
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.textContent?.replace(/\s+/g, " ").trim();
          if (!text || insideNamed) continue;
          const range = document.createRange();
          range.selectNodeContents(child);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) nodes.push({ role: "text", name: text, box: boxOf(rect, origin) });
          continue;
        }
        if (!(child instanceof Element) || child.closest('[aria-hidden="true"], [inert], [hidden]')) continue;
        const rect = child.getBoundingClientRect();
        const style = getComputedStyle(child);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const role = ROLES[axe.commons.aria.getRole(child) ?? ""];
        if (role && rect.width > 0 && rect.height > 0) {
          const virtual = axe.utils.getNodeFromTree(child);
          const name = NAMED_BY_AUTHOR.has(role) ? axe.commons.aria.arialabelledbyText(virtual) || axe.commons.aria.arialabelText(virtual) : axe.commons.text.accessibleText(child);
          const node: ScreenNode = { role, name: name.replace(/\s+/g, " ").trim(), box: boxOf(rect, origin) };
          const states = statesOf(child);
          if (states.length) node.states = states;
          const value = valueOf(child, role);
          if (value !== undefined) node.value = value;
          if ((child as HTMLElement).tabIndex >= 0 && !child.matches(":disabled")) node.focus = ++stop;
          nodes.push(node);
        }
        walk(child, insideNamed || (role !== undefined && NAMED_BY_TEXT.has(role)));
      }
    };
    walk(root, false);
  } finally {
    axe.teardown();
  }
  return nodes;
}
