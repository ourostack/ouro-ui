import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode, type ScreenPart } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import source from "./fixtures/a2ui/screen/screens.cases.json?raw";

interface CenteredCase { why: string; screen: string; width: number; text: string; direction: string; centered: string[]; fills: string[]; starts: string[]; wraps: string[] }

// Read as text: Vite's JSON plugin refuses how deep one of its trees goes.
const cases = JSON.parse(source) as { parts: Record<string, ScreenPart>; screens: Record<string, ComposedNode>; centered: CenteredCase[] };
const catalog = screenCatalog({ ...cases.parts, "App.Hand": { description: "A waving hand.", props: {} } });
const components = {
  "App.Tile": ({ node: { id, props } }: OuroScreenPartProps) => <div data-part={id} style={{ width: 120, height: 120, background: String(props.paint) }} />,
  "App.Hand": ({ node: { id } }: OuroScreenPartProps) => <span data-part={id} role="img" aria-label="A waving hand">👋</span>,
};
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const { screens } = cases;
/** core's screen, with a part of the app's own where it has a Screen.Picture. */
const drawable = (tree: ComposedNode): ComposedNode => tree.component === "Screen.Picture" ? node(tree.id, "App.Hand") : { ...tree, children: tree.children.map(drawable) };
const nodesIn = (tree: ComposedNode): ComposedNode[] => [tree, ...tree.children.flatMap(nodesIn)];

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function mount(tree: ComposedNode, onProblems: OuroScreenProps["onProblems"] = (problems) => { throw new Error(JSON.stringify(problems)); }) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const show = (next: ComposedNode) => act(async () => root.render(<OuroScreen catalog={catalog} tree={next} components={components} onEvent={() => next} onProblems={onProblems} />));
  await show(tree);
  return { host, show };
}

/** What draws a node: its words, its button, its card, or the app's own part. */
function elementOf(host: Element, tree: ComposedNode, id: string): Element {
  const { component, props, children } = nodesIn(tree).find((each) => each.id === id)!;
  if (component === "Heading" || component === "Text") return [...host.querySelectorAll(`[data-slot="ouro-screen-${component.toLowerCase()}"]`)].find((element) => element.textContent === props.text)!;
  if (component === "Screen.Button") return host.querySelector(`[data-ouro-screen-node="${id}"]`)!;
  if (component === "Card") return host.querySelector('[data-slot="card"]')!;
  if (component === "Stack") return elementOf(host, tree, children[0]!.id).parentElement!;
  return host.querySelector(`[data-part="${id}"]`)!;
}

/** Each line of an element's words, from its first letter to its last. */
function linesOf(element: Element): { left: number; right: number }[] {
  const words = document.createRange();
  words.selectNodeContents(element);
  const lines = new Map<number, { left: number; right: number }>();
  for (const { top, left, right, width } of words.getClientRects()) {
    const line = lines.get(Math.round(top));
    if (width > 0) lines.set(Math.round(top), { left: Math.min(left, line?.left ?? left), right: Math.max(right, line?.right ?? right) });
  }
  return [...lines.values()];
}

const middleOf = ({ left, right }: { left: number; right: number }) => (left + right) / 2;
const largestText = () => { document.documentElement.style.fontSize = "200%"; };

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  document.documentElement.style.removeProperty("font-size");
  document.documentElement.removeAttribute("dir");
});

describe("core's centred cases", () => {
  it.each(cases.centered)("$why", async (c) => {
    await page.viewport(c.width, 800);
    document.documentElement.dir = c.direction;
    if (c.text === "largest") largestText();
    const tree = drawable(screens[c.screen]!);
    const { host } = await mount(tree);
    const width = document.documentElement.clientWidth;
    const margin = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const find = (id: string) => elementOf(host, tree, id);
    const isWords = (element: Element) => element.matches('[data-slot="ouro-screen-heading"],[data-slot="ouro-screen-text"]');

    for (const id of c.centered) {
      const element = find(id);
      for (const box of [element.getBoundingClientRect(), ...(isWords(element) ? linesOf(element) : [])]) expect(Math.abs(middleOf(box) - width / 2), `${id} is in the middle`).toBeLessThanOrEqual(1);
    }
    for (const id of c.fills) {
      const { left, right } = find(id).getBoundingClientRect();
      expect([left, right], `${id} goes from margin to margin`).toEqual([margin, width - margin]);
    }
    for (const id of c.starts) {
      const element = find(id);
      const around = element.parentElement!.getBoundingClientRect();
      for (const line of linesOf(element)) expect(Math.abs(c.direction === "rtl" ? around.right - line.right : line.left - around.left), `${id} starts at the reading side`).toBeLessThanOrEqual(1);
    }
    for (const id of c.wraps) expect(linesOf(find(id)).length, `${id} is on two lines or more`).toBeGreaterThanOrEqual(2);

    const shown = [...c.centered, ...c.fills, ...c.starts];
    for (const id of shown) {
      const element = find(id);
      const { left, right } = element.getBoundingClientRect();
      expect(left, `${id} is whole`).toBeGreaterThanOrEqual(0);
      expect(right, `${id} is whole`).toBeLessThanOrEqual(width);
      expect(element.scrollWidth, `${id} is whole`).toBeLessThanOrEqual(Math.max(element.clientWidth, Math.ceil(right - left)));
    }
    const inOrder = nodesIn(tree).filter(({ id }) => shown.includes(id)).map(({ id }) => find(id));
    expect([...inOrder].sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).toEqual(inOrder);
  });

  it("has no picture of its own to put in the middle yet, so the cases above use the app's", async () => {
    const problems: string[] = [];
    await mount(screens["welcome, centred"]!, (found) => problems.push(...found.map(({ message }) => message)));
    expect(problems).toEqual(["Screen.Picture has no OuroScreen renderer."]);
  });
});
