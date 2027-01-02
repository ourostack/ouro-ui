import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode, type FooterPlace, type FooterRoom } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import casesText from "./fixtures/a2ui/screen/screens.cases.json?raw";

const cases = JSON.parse(casesText) as { footers: { why: string; room: FooterRoom; place: FooterPlace }[] };

const catalog = screenCatalog({ "App.Block": { description: "What the page holds.", props: {} } });
const components = { "App.Block": ({ node }: OuroScreenPartProps) => <div data-block={node.id} /> };
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const tree = (hideTitle: boolean) => node("page", "Screen.Page", { title: "Orders", layout: "edge", footer: ["order"], ...(hideTitle && { hideTitle }) }, [node("block", "App.Block"), node("order", "Screen.Button", { label: "Order" })]);

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});

describe("core's cases for a page's footer, on the real page", () => {
  it.each(cases.footers)("$why", async ({ room, place }) => {
    await page.viewport(390, room.height);
    // The keyboard covers the window's end, and what shows of the window can be moved down over the rest of it.
    const viewport = window.visualViewport!;
    let moved = 0;
    vi.spyOn(viewport, "height", "get").mockReturnValue(room.height - room.keyboard);
    vi.spyOn(viewport, "offsetTop", "get").mockImplementation(() => moved);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const bare = room.top === 59 || room.top === 0;
    const shown = tree(bare);
    await act(async () => root!.render(<OuroScreen catalog={catalog} tree={shown} components={components} onEvent={() => shown} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
    const part = (name: string) => host!.querySelector<HTMLElement>(`[data-slot="ouro-screen-page-${name}"]`)!;
    // Each part as tall as the case says, so that text and home bars measure the same on every machine.
    const bar = part(bare ? "clock" : "bar");
    const content = part("content");
    const footer = part("footer");
    for (const [element, height] of [[bar, room.top], [footer, room.footer]] as const) Object.assign(element.style, { height: `${height}px`, minHeight: "0", padding: "0", overflow: "hidden" });
    host.querySelector<HTMLElement>("[data-block]")!.style.height = `${room.content}px`;
    await expect.poll(() => footer.hasAttribute("data-scrolls")).toBe(!place.stays);
    await expect.poll(() => footer.getBoundingClientRect().top).toBe(place.from);
    // As far as core says it scrolls: the document first, and then what shows of the window.
    window.scrollTo(0, place.scrolls);
    moved = place.scrolls - window.scrollY;
    viewport.dispatchEvent(new Event("scroll"));
    const end = moved + room.height - room.keyboard;
    await expect.poll(() => footer.getBoundingClientRect().bottom).toBe(end);
    const gap = footer.getBoundingClientRect().top - content.getBoundingClientRect().bottom;
    if (place.scrolls > 0) expect(gap).toBe(0);
    else expect(gap).toBeGreaterThanOrEqual(0);
  });
});
