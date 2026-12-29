import { lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Resizable, ResizableGroupFrame, ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/registry/ouro/components/ouro/resizable/resizable";
import { finishSlides } from "@/registry/ouro/components/ouro/resizable/resizable-parts";
import { cachedSavedText, notifySavedText, sameContent, subscribeSavedText } from "@/registry/ouro/components/ouro/resizable/resizable-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode, { width = 400, height = 200, dir }: { width?: number; height?: number; dir?: "rtl" } = {}) {
  const host = document.createElement("div");
  Object.assign(host.style, { width: `${width}px`, height: `${height}px`, position: "absolute", top: "0", left: "0" });
  if (dir) host.dir = dir;
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    unmount: () => act(async () => root.unmount()),
    get group() {
      return host.querySelector<HTMLElement>('[data-ouro="resizable"]')!;
    },
    get panels() {
      return [...host.querySelectorAll<HTMLElement>('[data-ouro="resizable-panel"]')];
    },
    get handles() {
      return [...host.querySelectorAll<HTMLElement>('[role="separator"]')];
    },
  };
}

const widths = (panels: HTMLElement[]) => panels.map((panel) => Math.round(panel.getBoundingClientRect().width));
const heights = (panels: HTMLElement[]) => panels.map((panel) => Math.round(panel.getBoundingClientRect().height));

/** Two panels, files and editor, 30/70 by default. */
function Editor(props: Partial<Parameters<typeof Resizable>[0]>) {
  return (
    <Resizable {...props}>
      <ResizablePanel label="Files" defaultSize={30} minSize={20} maxSize={60}>
        Files
      </ResizablePanel>
      <ResizablePanel label="Editor">Editor</ResizablePanel>
    </Resizable>
  );
}

/** Two panels: Notes, collapsible, 30% by default with a 20% minSize, beside Draft. */
function Closing(props: Partial<Parameters<typeof Resizable>[0]>) {
  return (
    <Resizable {...props}>
      <ResizablePanel label="Notes" defaultSize={30} minSize={20} collapsible>
        Notes
      </ResizablePanel>
      <ResizablePanel label="Draft">Draft</ResizablePanel>
    </Resizable>
  );
}

/** Drags a handle's center by (dx, dy) with a real mouse, once a spring back from an earlier drag has settled and the handle is back on its seat. */
async function dragHandle(handle: HTMLElement, dx: number, dy: number) {
  await expect.poll(() => handle.hasAttribute("data-ouro-settling")).toBe(false);
  const rect = handle.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  await commands.drag({ from: [x, y], to: [x + dx, y + dy], steps: 8, durationMs: 160 });
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  localStorage.clear();
});

describe("Resizable layout", () => {
  it("lays panels side by side at their default sizes with a handle between", async () => {
    const screen = await render(<Editor />);
    expect(screen.group.getAttribute("data-orientation")).toBe("horizontal");
    expect(screen.handles).toHaveLength(1);
    // 400px less the 1px handle, split 30/70.
    expect(widths(screen.panels)).toEqual([120, 279]);
    expect(heights(screen.panels)).toEqual([200, 200]);
  });

  it("makes each panel its own stacking context, so a z-indexed child stays under the handle", async () => {
    const screen = await render(<Editor />);
    const scrollers = screen.host.querySelectorAll<HTMLElement>('[data-ouro-part="panel"]');
    expect(scrollers).toHaveLength(2);
    for (const scroller of scrollers) expect(getComputedStyle(scroller).isolation).toBe("isolate");
  });

  it("hides a panel under its yieldBelow, with its handle, and gives its room to the rest", async () => {
    const tree = (
      <Resizable>
        <ResizablePanel label="Folders" defaultSize={20} yieldBelow={500}>
          Folders
        </ResizablePanel>
        <ResizablePanel label="List" defaultSize={30}>
          List
        </ResizablePanel>
        <ResizablePanel label="Message">Message</ResizablePanel>
      </Resizable>
    );
    const wide = await render(tree, { width: 600 });
    expect(wide.panels.map((panel) => panel.hasAttribute("data-yielded"))).toEqual([false, false, false]);
    expect(wide.handles).toHaveLength(2);
    const narrow = await render(tree, { width: 400 });
    await vi.waitFor(() => expect(narrow.panels.map((panel) => panel.hasAttribute("data-yielded"))).toEqual([true, false, false]), { timeout: 10_000 });
    expect(narrow.handles).toHaveLength(1);
    expect(narrow.panels[0]!.hasAttribute("inert")).toBe(true);
    // The two that are left share the whole width, 30:50, less the one handle.
    expect(widths(narrow.panels)).toEqual([0, 150, 249]);
    await narrow.unmount();
  });

  it("gives way in the first frame drawn, by the group's content length less its padding and borders, across or stacked", async () => {
    // Padding and borders an app sets on the group: its box is over each yieldBelow, its content under it.
    const edges = document.createElement("style");
    edges.textContent = '[data-ouro="resizable"] { padding: 6px 10px 4px 8px; border-style: solid; border-width: 3px 5px 2px 7px }';
    document.head.append(edges);
    try {
      const tree = (orientation: "horizontal" | "vertical", yieldBelow: number) => (
        <Resizable orientation={orientation}>
          <ResizablePanel label="Folders" defaultSize={20} yieldBelow={yieldBelow}>
            Folders
          </ResizablePanel>
          <ResizablePanel label="List">List</ResizablePanel>
        </Resizable>
      );
      // Across: 400 wide, 370 inside. Stacked: 200 tall, 185 inside.
      // Mounted and read in one task, so no frame comes between: what a person sees first.
      const mount = (node: ReactNode) => {
        const host = document.createElement("div");
        Object.assign(host.style, { width: "400px", height: "200px", position: "absolute", top: "0", left: "0" });
        document.body.append(host);
        mounted.push(host);
        const root = createRoot(host);
        roots.push(root);
        flushSync(() => root.render(node));
        return { group: host.querySelector<HTMLElement>('[data-ouro="resizable"]')!, panels: [...host.querySelectorAll<HTMLElement>('[data-ouro="resizable-panel"]')] };
      };
      for (const [orientation, yieldBelow, start] of [["horizontal", 371, "left"], ["vertical", 186, "top"]] as const) {
        const screen = mount(tree(orientation, yieldBelow));
        expect(screen.panels.map((panel) => panel.hasAttribute("data-yielded")), orientation).toEqual([true, false]);
        const group = screen.group.getBoundingClientRect();
        expect(screen.panels[1]!.getBoundingClientRect()[start], orientation).toBe(group[start] + (start === "left" ? 7 + 8 : 3 + 6));
        // At its content length exactly, it stays.
        const exact = mount(tree(orientation, yieldBelow - 1));
        expect(exact.panels.map((panel) => panel.hasAttribute("data-yielded")), orientation).toEqual([false, false]);
      }
      // Turned on its side, it reads its new axis in the first frame drawn too.
      const host = mounted.at(-1)!;
      flushSync(() => roots.at(-1)!.render(tree("horizontal", 186)));
      expect(host.querySelector('[data-ouro="resizable-panel"]')!.hasAttribute("data-yielded")).toBe(false);
      flushSync(() => roots.at(-1)!.render(tree("vertical", 186)));
      expect(host.querySelector('[data-ouro="resizable-panel"]')!.hasAttribute("data-yielded")).toBe(true);
    } finally {
      edges.remove();
    }
  });

  it("keeps a panel at its minPx whatever the saved layout or the group's width", async () => {
    const tree = (
      <Resizable>
        <ResizablePanel label="List" defaultSize={5} minSize={1} minPx={200}>
          List
        </ResizablePanel>
        <ResizablePanel label="Message">Message</ResizablePanel>
      </Resizable>
    );
    const screen = await render(tree, { width: 600 });
    await vi.waitFor(() => expect(widths(screen.panels)[0]).toBeGreaterThanOrEqual(200), { timeout: 10_000 });
    await screen.unmount();
  });

  it("holds a minPx panel to that room and no more", async () => {
    const tree = (minPx: number) => (
      <Resizable>
        <ResizablePanel label="List" defaultSize={5} minSize={1} minPx={minPx}>
          List
        </ResizablePanel>
        <ResizablePanel label="Message">Message</ResizablePanel>
      </Resizable>
    );
    const room = await render(tree(200), { width: 600 });
    await vi.waitFor(() => expect(widths(room.panels)[0]).toBeGreaterThanOrEqual(200), { timeout: 10_000 });
    expect(widths(room.panels)[0]).toBeLessThan(210);
    await room.unmount();
  });

  it("stops a drag or key at a minPx panel's room, in percent of the group's measured length", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="List" defaultSize={50} minSize={1} minPx={200}>
          List
        </ResizablePanel>
        <ResizablePanel label="Message">Message</ResizablePanel>
      </Resizable>,
      { width: 600 },
    );
    const handle = screen.handles[0]!;
    const room = Math.round((200 * 100) / screen.group.getBoundingClientRect().width);
    await vi.waitFor(() => expect(handle.getAttribute("aria-valuemin")).toBe(String(room)), { timeout: 10_000 });
    handle.focus();
    await userEvent.keyboard("{Home}");
    expect(handle.getAttribute("aria-valuenow")).toBe(String(room));
    await screen.unmount();
  });

  it("fits a default size outside a panel's minSize or maxSize into them, and a drag starts from there", async () => {
    const under = await render(
      <Resizable>
        <ResizablePanel label="Files" defaultSize={5} minSize={30}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor">Editor</ResizablePanel>
      </Resizable>,
      { width: 400 },
    );
    const handle = under.handles[0]!;
    expect(handle.getAttribute("aria-valuenow")).toBe("30");
    expect(widths(under.panels)[0]).toBe(120);
    // 40px is 10% more, from the 30% drawn: no jump to the minSize on the first move.
    await dragHandle(handle, 40, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("40");
    await under.unmount();
    const over = await render(
      <Resizable>
        <ResizablePanel label="Files" defaultSize={80} maxSize={60}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor">Editor</ResizablePanel>
      </Resizable>,
      { width: 400 },
    );
    expect(over.handles[0]!.getAttribute("aria-valuenow")).toBe("60");
    expect(widths(over.panels)[0]).toBe(239);
    await over.unmount();
    // Files' 25% comes from the panel after it, a collapsible one above its own minSize, and from none further on.
    const three = await render(
      <Resizable>
        <ResizablePanel label="Files" defaultSize={5} minSize={30}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={50} minSize={10} collapsible>
          Notes
        </ResizablePanel>
        <ResizablePanel label="Editor" defaultSize={45} minSize={10}>
          Editor
        </ResizablePanel>
      </Resizable>,
      { width: 400 },
    );
    expect(three.handles.map((handle) => handle.getAttribute("aria-valuenow"))).toEqual(["30", "25"]);
    const drawn = widths(three.panels);
    expect(Math.abs(drawn[2]! - (drawn[0]! + drawn[1]! + drawn[2]!) * 0.45)).toBeLessThanOrEqual(1);
    await three.unmount();
  });

  it("keeps the room minPx asks for in the first frame drawn, before the group is measured, across or stacked", () => {
    for (const orientation of ["horizontal", "vertical"] as const) {
      const host = document.createElement("div");
      Object.assign(host.style, { width: "400px", height: "400px", position: "absolute", top: "0", left: "0" });
      document.body.append(host);
      mounted.push(host);
      const root = createRoot(host);
      roots.push(root);
      // Mounted and read in one task, so no frame comes between: what a person sees first.
      flushSync(() =>
        root.render(
          <Resizable orientation={orientation}>
            <ResizablePanel label="List" defaultSize={5} minSize={1} minPx={200}>
              List
            </ResizablePanel>
            <ResizablePanel label="Message">Message</ResizablePanel>
          </Resizable>,
        ),
      );
      const box = host.querySelector('[data-ouro="resizable-panel"]')!.getBoundingClientRect();
      expect(orientation === "horizontal" ? box.width : box.height, orientation).toBeGreaterThanOrEqual(200);
    }
  });

  it("sizes a panel by the room minPx keeps, so its value says what is drawn and a drag follows the finger from there", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="List" defaultSize={5} minSize={1} minPx={200}>
          List
        </ResizablePanel>
        <ResizablePanel label="Message">Message</ResizablePanel>
      </Resizable>,
      { width: 400 },
    );
    const handle = screen.handles[0]!;
    // 200px of 400px is 50%, not the 5% asked for.
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("50");
    expect(widths(screen.panels)[0]).toBe(200);
    // 40px more is 10% more, from where the panel is drawn.
    await dragHandle(handle, 40, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("60");
    // The panel grew by the 40px the finger moved.
    expect(widths(screen.panels)[0]).toBe(240);
    await screen.unmount();
  });

  it("keeps a minPx panel's room in height in a vertical group", async () => {
    const screen = await render(
      <Resizable orientation="vertical">
        <ResizablePanel label="List" defaultSize={5} minSize={1} minPx={200}>
          List
        </ResizablePanel>
        <ResizablePanel label="Message">Message</ResizablePanel>
      </Resizable>,
      { width: 300, height: 600 },
    );
    await vi.waitFor(() => expect(heights(screen.panels)[0]).toBeGreaterThanOrEqual(200), { timeout: 10_000 });
    expect(widths(screen.panels)[0]).toBe(300);
    await screen.unmount();
  });

  it("keeps a hiding panel's room while it slides out when it keepsRoom, then reflows the rest once", async () => {
    const tree = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden} keepsRoom>
          Sidebar
        </ResizablePanel>
        <ResizablePanel label="Stage">Stage</ResizablePanel>
      </Resizable>
    );
    const screen = await render(tree(false), { width: 400 });
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle();
    const stage = screen.panels[1]!;
    const shownStage = Math.round(stage.getBoundingClientRect().width);
    await screen.rerender(tree(true));
    expect(Math.round(stage.getBoundingClientRect().width)).toBe(shownStage);
    expect(screen.panels[0]!.style.position).not.toBe("absolute");
    await vi.waitFor(() => expect(Math.round(stage.getBoundingClientRect().width)).toBe(400), { timeout: 10_000 });
    expect(getComputedStyle(screen.panels[0]!).display).toBe("none");
    expect(screen.handles).toHaveLength(0);
    await screen.unmount();
  });

  it("lays a keepsRoom panel out of the row at once when it hides before it was ever measured, as no slide runs to end", async () => {
    const tree = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden} keepsRoom>
          Sidebar
        </ResizablePanel>
        <ResizablePanel label="Stage">Stage</ResizablePanel>
      </Resizable>
    );
    // A box that is never measured makes the hide run no slide, whatever the timing of the observer.
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    let screen!: Awaited<ReturnType<typeof render>>;
    try {
      screen = await render(tree(false), { width: 400 });
      await screen.rerender(tree(true));
      await vi.waitFor(() => expect(Math.round(screen.panels[1]!.getBoundingClientRect().width)).toBe(400), { timeout: 10_000 });
      expect(getComputedStyle(screen.panels[0]!).display).toBe("none");
    } finally {
      vi.unstubAllGlobals();
    }
    await screen.unmount();
  });

  it("slides a hidden panel out on transforms, gives its room to the rest, and slides it back", async () => {
    const tree = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden}>
          Sidebar
        </ResizablePanel>
        <ResizablePanel label="Stage">Stage</ResizablePanel>
      </Resizable>
    );
    const screen = await render(tree(false), { width: 400 });
    // Where things sit is read after paint, so let two frames pass before each change.
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle();
    const stage = screen.panels[1]!;
    const shown = widths(screen.panels);
    await screen.rerender(tree(true));
    // The panel leaves the row at once and slides out where it was, so the stage has its final room in the first frame.
    expect(Math.round(stage.getBoundingClientRect().width)).toBe(400);
    expect(screen.panels[0]!.style.position).toBe("absolute");
    expect(screen.handles).toHaveLength(0);
    expect(screen.panels[0]!.getAnimations().length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(getComputedStyle(screen.panels[0]!).display).toBe("none"), { timeout: 10_000 });
    expect(Math.round(stage.getBoundingClientRect().width)).toBe(400);
    expect(screen.handles).toHaveLength(0);
    expect(screen.panels[0]!.hasAttribute("inert")).toBe(true);
    await settle();
    await screen.rerender(tree(false));
    expect(widths(screen.panels)).toEqual(shown);
    expect(stage.getAnimations().length).toBeGreaterThan(0);
    expect(screen.handles).toHaveLength(1);
    await screen.unmount();
  });

  it("hides a panel with no slide when the change is instant", async () => {
    const tree = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden} instant={hidden}>
          Sidebar
        </ResizablePanel>
        <ResizablePanel label="Stage">Stage</ResizablePanel>
      </Resizable>
    );
    const screen = await render(tree(false), { width: 400 });
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle();
    await screen.rerender(tree(true));
    expect(Math.round(screen.panels[1]!.getBoundingClientRect().width)).toBe(400);
    expect(screen.panels[0]!.getAnimations()).toHaveLength(0);
    expect(getComputedStyle(screen.panels[0]!).display).toBe("none");
    await screen.unmount();
  });

  it("shows a panel with no slide when the change is instant, and slides a person's toggle", async () => {
    const tree = (hidden: boolean, instant: boolean) => (
      <Resizable>
        <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden} instant={instant}>
          Sidebar
        </ResizablePanel>
        <ResizablePanel label="Stage">Stage</ResizablePanel>
      </Resizable>
    );
    const screen = await render(tree(false, false), { width: 400 });
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle();
    const shown = widths(screen.panels);
    await screen.rerender(tree(true, true));
    await settle();
    await screen.rerender(tree(false, true));
    expect(screen.panels.every((panel) => panel.getAnimations().length === 0)).toBe(true);
    expect(widths(screen.panels)).toEqual(shown);
    await settle();
    await screen.rerender(tree(true, false));
    // A person's hide slides the panel out where it is; the stage keeps its room until the panel has left.
    expect(screen.panels[0]!.getAnimations().length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(getComputedStyle(screen.panels[0]!).display).toBe("none"), { timeout: 10_000 });
    await settle();
    await screen.rerender(tree(false, false));
    expect(screen.panels[1]!.getAnimations().length).toBeGreaterThan(0);
    await screen.unmount();
  });

  it("shows with no slide when a parent clears instant in its own layout effect", async () => {
    function Parent({ hidden }: { hidden: boolean }) {
      const [instant, setInstant] = useState(true);
      useLayoutEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the test is a parent that clears instant in its own layout effect, as an app does
        setInstant(false);
      }, [hidden]);
      return (
        <Resizable>
          <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden} instant={instant}>
            Sidebar
          </ResizablePanel>
          <ResizablePanel label="Stage">Stage</ResizablePanel>
        </Resizable>
      );
    }
    const screen = await render(<Parent hidden={true} />, { width: 400 });
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle();
    await screen.rerender(<Parent hidden={false} />);
    expect(screen.panels.every((panel) => panel.getAnimations().length === 0)).toBe(true);
    await screen.unmount();
  });

  it("releases a panel at once when an instant change arrives while it slides out", async () => {
    const tree = (hidden: boolean, instant: boolean) => (
      <Resizable>
        <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden} instant={instant}>
          Sidebar
        </ResizablePanel>
        <ResizablePanel label="Stage">Stage</ResizablePanel>
      </Resizable>
    );
    const screen = await render(tree(false, false), { width: 400 });
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle();
    await screen.rerender(tree(true, false));
    expect(getComputedStyle(screen.panels[0]!).display).not.toBe("none");
    await screen.rerender(tree(true, true));
    expect(getComputedStyle(screen.panels[0]!).display).toBe("none");
    expect(screen.panels[0]!.hasAttribute("inert")).toBe(true);
    await screen.unmount();
  });

  it("yields only under its length, follows the group as it resizes, and measures height when stacked", async () => {
    const tree = (orientation: "horizontal" | "vertical") => (
      <Resizable orientation={orientation}>
        <ResizablePanel label="First" defaultSize={40} yieldBelow={500}>
          First
        </ResizablePanel>
        <ResizablePanel label="Second" defaultSize={30}>
          Second
        </ResizablePanel>
        <ResizablePanel label="Third">Third</ResizablePanel>
      </Resizable>
    );
    const state = (screen: Awaited<ReturnType<typeof render>>) => screen.panels.map((panel) => [panel.hasAttribute("data-yielded"), panel.hasAttribute("inert"), getComputedStyle(panel).display === "none"]);
    // At exactly its length the panel still shows.
    const exact = await render(tree("horizontal"), { width: 500 });
    // Let the observer report the group's length before reading.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(state(exact)).toEqual([[false, false, false], [false, false, false], [false, false, false]]);
    expect(exact.handles).toHaveLength(2);
    // The group's own length decides, not the window's: growing and shrinking the host moves the panel in and out.
    exact.host.style.width = "499px";
    await vi.waitFor(() => expect(state(exact)[0]).toEqual([true, true, true]), { timeout: 10_000 });
    expect(state(exact).slice(1)).toEqual([[false, false, false], [false, false, false]]);
    expect(exact.panels[0]!.getAttribute("data-yielded")).toBe("");
    expect(exact.handles).toHaveLength(1);
    exact.host.style.width = "700px";
    await vi.waitFor(() => expect(state(exact)[0]).toEqual([false, false, false]), { timeout: 10_000 });
    expect(exact.handles).toHaveLength(2);
    await exact.unmount();
    // Stacked, it is the group's height that counts.
    const tall = await render(tree("vertical"), { width: 900, height: 400 });
    await vi.waitFor(() => expect(tall.panels[0]!.hasAttribute("data-yielded")).toBe(true), { timeout: 10_000 });
    // Turning the group over measures the other length.
    await tall.rerender(tree("horizontal"));
    await vi.waitFor(() => expect(tall.panels[0]!.hasAttribute("data-yielded")).toBe(false), { timeout: 10_000 });
    await tall.rerender(tree("vertical"));
    await vi.waitFor(() => expect(tall.panels[0]!.hasAttribute("data-yielded")).toBe(true), { timeout: 10_000 });
    await tall.unmount();
    const taller = await render(tree("vertical"), { width: 100, height: 600 });
    expect(taller.panels[0]!.hasAttribute("data-yielded")).toBe(false);
    await taller.unmount();
  });

  it("stacks panels with orientation vertical", async () => {
    const screen = await render(<Editor orientation="vertical" />);
    expect(screen.group.getAttribute("data-orientation")).toBe("vertical");
    expect(heights(screen.panels)).toEqual([60, 139]);
    expect(screen.handles[0]!.getAttribute("aria-orientation")).toBe("horizontal");
  });

  it("starts a collapsible panel closed at a defaultSize of 0", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="Notes" defaultSize={0} collapsible>
          Notes
        </ResizablePanel>
        <ResizablePanel label="Draft">Draft</ResizablePanel>
      </Resizable>,
    );
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("0");
    expect(widths(screen.panels)).toEqual([0, 399]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("shares the space left over between panels without a defaultSize", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="A" defaultSize={50}>A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
        <ResizablePanel label="C">C</ResizablePanel>
      </Resizable>,
      { width: 402 },
    );
    expect(screen.handles).toHaveLength(2);
    expect(widths(screen.panels)).toEqual([200, 100, 100]);
  });

  it("lets app layout classes win on the group and panels", async () => {
    const screen = await render(
      <Resizable className="h-24">
        <ResizablePanel label="A" defaultSize={25} className="p-2">
          A
        </ResizablePanel>
        <ResizablePanel label="B" defaultSize={75}>
          B
        </ResizablePanel>
      </Resizable>,
    );
    // Default sizes that add up to 100 are taken as they are, without a warning.
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("25");
    expect(warn).not.toHaveBeenCalled();
    expect(screen.group.getBoundingClientRect().height).toBe(96);
    expect(getComputedStyle(screen.panels[0]!.querySelector('[data-ouro-part="panel"]')!).paddingLeft).toBe("8px");
  });

  it("sizes a panel by its share of the group, with the app's padding inside that share", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="A" defaultSize={25} className="p-4">
          A
        </ResizablePanel>
        <ResizablePanel label="B" defaultSize={75} className="p-4">
          B
        </ResizablePanel>
      </Resizable>,
    );
    // 400px less the 1px handle, split 25/75: the padding sits inside each panel's share, never on top of it.
    expect(widths(screen.panels)).toEqual([100, 299]);
  });
});

describe("Resizable handle (window splitter)", () => {
  it.each(["horizontal", "vertical"] as const)("draws a visible resting %s hairline, including in forced colours", async (orientation) => {
    const screen = await render(<Editor orientation={orientation} />);
    const handle = screen.handles[0]!;
    const sample = document.createElement("div");
    sample.className = "bg-border dark:bg-[color-mix(in_oklab,var(--border)_37%,var(--foreground))]";
    screen.host.append(sample);
    const surface = document.createElement("div");
    surface.className = "bg-background";
    screen.host.append(surface);
    const grip = handle.querySelector<HTMLElement>("[data-ouro-resizable-grip]")!;
    const rect = handle.getBoundingClientRect();
    const painted = getComputedStyle(handle);
    // The line is the handle's content box; the padding around it is the larger grab target.
    expect(parseFloat(orientation === "horizontal" ? painted.width : painted.height)).toBe(1);
    expect(orientation === "horizontal" ? rect.width : rect.height).toBeGreaterThan(1);
    try {
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle("dark", dark);
        await expect.poll(() => getComputedStyle(handle).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
        expect(getComputedStyle(grip).borderColor).toBe(getComputedStyle(sample).backgroundColor);
        expect(getComputedStyle(grip).backgroundColor).toBe(getComputedStyle(surface).backgroundColor);
      }
      await commands.emulateMedia({ forcedColors: "active" });
      sample.style.backgroundColor = "Canvas";
      expect(getComputedStyle(handle).backgroundColor).not.toBe(getComputedStyle(sample).backgroundColor);
      expect(getComputedStyle(handle).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(grip).borderColor).toBe(getComputedStyle(handle).backgroundColor);
      expect(getComputedStyle(grip).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
    } finally {
      document.documentElement.classList.remove("dark");
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("fills the outlined grip on keyboard focus, including in forced colours", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const grip = handle.querySelector<HTMLElement>("[data-ouro-resizable-grip]")!;
    const sample = document.createElement("div");
    sample.className = "bg-ring";
    screen.host.append(sample);
    await pressTab();
    expect(document.activeElement).toBe(handle);
    await expect.poll(() => getComputedStyle(grip).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
    try {
      await commands.emulateMedia({ forcedColors: "active" });
      sample.style.backgroundColor = "CanvasText";
      expect(getComputedStyle(grip).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("fills and clears the grip on hover and drag in forced colours", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const grip = handle.querySelector<HTMLElement>("[data-ouro-resizable-grip]")!;
    const sample = document.createElement("div");
    screen.host.append(sample);
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      sample.style.backgroundColor = "CanvasText";
      await userEvent.hover(handle);
      expect(getComputedStyle(grip).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
      const rect = handle.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      await commands.drag({ from: [x, y], to: [x + 40, y], steps: 4, durationMs: 80, hold: true });
      expect(getComputedStyle(grip).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
      await commands.pointerPress({ action: "up" });
      sample.style.backgroundColor = "Canvas";
      expect(getComputedStyle(grip).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it.each(["horizontal", "vertical"] as const)("tracks a %s pointer move before React renders", async (orientation) => {
    const screen = await render(<Editor orientation={orientation} />, { width: 400, height: 400 });
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => { pointerId = event.pointerId; }, { once: true });
    await commands.drag({ from: [x, y], to: [x, y], steps: 2, durationMs: 40, hold: true });
    try {
      const before = handle.getBoundingClientRect();
      let moved = 0;
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointermove", {
          bubbles: true,
          pointerId,
          clientX: x + (orientation === "horizontal" ? 40 : 0),
          clientY: y + (orientation === "vertical" ? 40 : 0),
        }));
        const after = handle.getBoundingClientRect();
        moved = orientation === "horizontal" ? after.left - before.left : after.top - before.top;
      });
      expect(moved).toBeCloseTo(40, 0);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("stops a release spring before a keyboard resize", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    await commands.drag({ from: [x, y], to: [x + 300, y], steps: 6, durationMs: 120 });
    expect(handle.hasAttribute("data-ouro-settling")).toBe(true);
    handle.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(handle.hasAttribute("data-ouro-settling")).toBe(false);
    expect(handle.style.translate).toBe("");
  });

  it("clears the drag highlight on release and restores hover after leaving", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    expect(handle.classList.contains("pointer-fine:hover:bg-ring")).toBe(true);
    const sample = document.createElement("div");
    sample.className = "bg-border";
    screen.host.append(sample);
    const grip = handle.querySelector<HTMLElement>("[data-ouro-resizable-grip]")!;
    const resting = getComputedStyle(sample).backgroundColor;
    const gripResting = getComputedStyle(grip).backgroundColor;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    await commands.drag({ from: [x, y], to: [x + 40, y], steps: 4, durationMs: 80, hold: true });
    await expect.poll(() => getComputedStyle(handle).backgroundColor).not.toBe(resting);
    await expect.poll(() => getComputedStyle(grip).backgroundColor).not.toBe(gripResting);
    expect(handle.classList.contains("bg-ring")).toBe(true);
    await act(async () => handle.dispatchEvent(new PointerEvent("pointerout", { bubbles: true })));
    expect(handle.classList.contains("bg-ring")).toBe(true);
    await commands.pointerPress({ action: "up" });
    expect(getComputedStyle(handle).backgroundColor).toBe(resting);
    expect(getComputedStyle(grip).backgroundColor).toBe(gripResting);
    expect(handle.classList.contains("transition-none")).toBe(true);
    expect(handle.classList.contains("pointer-fine:hover:bg-ring")).toBe(false);
    await screen.rerender(<Editor handleLabel="Resize {panel}" />);
    expect(getComputedStyle(handle).backgroundColor).toBe(resting);
    await userEvent.hover(screen.panels[0]!);
    await expect.poll(() => handle.classList.contains("transition-none")).toBe(false);
    expect(handle.classList.contains("pointer-fine:hover:bg-ring")).toBe(true);
    await userEvent.hover(handle);
    expect(handle.classList.contains("pointer-fine:hover:bg-ring")).toBe(true);
    await expect.poll(() => getComputedStyle(handle).backgroundColor).not.toBe(resting);
    await expect.poll(() => getComputedStyle(grip).backgroundColor).not.toBe(gripResting);
  });

  it("catches a settling handle without moving it on press", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    await commands.drag({ from: [x, y], to: [x + 300, y], steps: 6, durationMs: 120, hold: true });
    const frames = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    try {
      await commands.pointerPress({ action: "up" });
      expect(handle.hasAttribute("data-ouro-settling")).toBe(true);
      const caught = handle.getBoundingClientRect();
      const position = caught.left + caught.width / 2;
      let pointerId = -1;
      handle.addEventListener("pointerdown", (event) => { pointerId = event.pointerId; }, { once: true });
      await commands.drag({ from: [position, y], to: [position, y], steps: 0, durationMs: 0, hold: true });
      try {
        expect(handle.hasAttribute("data-ouro-settling")).toBe(false);
        expect(handle.getBoundingClientRect().left).toBeCloseTo(caught.left, 0);
        await act(async () => {
          handle.dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true, pointerId, clientX: position, clientY: y,
          }));
        });
        expect(handle.getBoundingClientRect().left).toBeCloseTo(caught.left, 0);
      } finally {
        await commands.pointerPress({ action: "up" });
      }
    } finally {
      frames.mockRestore();
    }
  });

  it("is a focusable separator for the panel before it", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    expect(handle.tabIndex).toBe(0);
    expect(handle.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle.getAttribute("aria-label")).toBe("Resize Files");
    expect(handle.getAttribute("aria-valuenow")).toBe("30");
    expect(handle.getAttribute("aria-valuemin")).toBe("20");
    expect(handle.getAttribute("aria-valuemax")).toBe("60");
    expect(handle.getAttribute("aria-controls")).toBe(screen.panels[0]!.id);
    expect(screen.panels[0]!.id).not.toBe("");
  });

  it.each(["horizontal", "vertical"] as const)("draws the %s handle's keyboard focus at once, with no fade of its colour", async (orientation) => {
    const screen = await render(<Editor orientation={orientation} />);
    const handle = screen.handles[0]!;
    await userEvent.keyboard("{ArrowDown}");
    handle.focus({ focusVisible: true } as FocusOptions);
    expect(handle.matches(":focus-visible")).toBe(true);
    expect(handle.getAnimations()).toEqual([]);
    expect(getComputedStyle(handle).backgroundColor).toBe(getComputedStyle(handle).outlineColor);
  });

  it.each(["horizontal", "vertical"] as const)("keeps the grip clear of the focused %s handle's ring", async (orientation) => {
    const screen = await render(<Editor orientation={orientation} />);
    const handle = screen.handles[0]!;
    const grip = handle.querySelector<HTMLElement>("[data-ouro-resizable-grip]")!;
    await userEvent.keyboard("{ArrowDown}");
    handle.focus({ focusVisible: true } as FocusOptions);
    for (const size of ["6px", "12px"]) {
      screen.host.style.setProperty("--ouro-size-1_5", size);
      const style = getComputedStyle(handle);
      const line = handle.getBoundingClientRect();
      const box = grip.getBoundingClientRect();
      const offset = parseFloat(style.outlineOffset);
      expect(parseFloat(style.outlineWidth)).toBeGreaterThan(0);
      if (orientation === "horizontal") {
        expect(box.left).toBeGreaterThanOrEqual(line.left - offset);
        expect(box.right).toBeLessThanOrEqual(line.right + offset);
      } else {
        expect(box.top).toBeGreaterThanOrEqual(line.top - offset);
        expect(box.bottom).toBeLessThanOrEqual(line.bottom + offset);
      }
    }
  });

  it("names the handles with the handleLabel template", async () => {
    const screen = await render(<Editor handleLabel="Cambiar tamaño de {panel}" />);
    expect(screen.handles[0]!.getAttribute("aria-label")).toBe("Cambiar tamaño de Files");
  });

  it("reports a resize to the onLayout of the latest render", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const screen = await render(<Editor onLayout={first} />);
    await screen.rerender(<Editor onLayout={second} />);
    const handle = screen.handles[0]!;
    handle.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(second).toHaveBeenLastCalledWith([40, 60]);
    expect(first).not.toHaveBeenCalled();
  });

  it("clears a drag's leftover size property when a new size is set", async () => {
    const screen = await render(<Editor />);
    screen.group.style.setProperty("--ouro-split-0", "55");
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.group.style.getPropertyValue("--ouro-split-0")).toBe("");
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("40");
  });

  it("moves a drag through a custom property on the group, with the panels' own sizes unchanged until release", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    try {
      await commands.drag({ from: [x, y], to: [x + 80, y], steps: 4, durationMs: 80, hold: true });
      await expect.poll(() => screen.group.style.getPropertyValue("--ouro-split-0")).not.toBe("");
      const split = Number(screen.group.style.getPropertyValue("--ouro-split-0"));
      expect(split).toBeGreaterThan(40);
      expect(screen.panels[0]!.style.flexGrow).toBe("var(--ouro-split-0, 30)");
      expect(handle.getAttribute("aria-valuenow")).toBe(String(Math.round(split)));
      expect(widths(screen.panels)[0]).toBeGreaterThan(160);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
    await expect.poll(() => screen.group.style.getPropertyValue("--ouro-split-0")).toBe("");
    expect(screen.panels[0]!.style.flexGrow).not.toBe("var(--ouro-split-0, 30)");
  });

  it("collapses a panel mid-drag through the panels' own sizes, not the custom property", async () => {
    const screen = await render(<Closing />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    try {
      // 30% less 22% is 8%, under half of minSize: the panel closes while the pointer is still down.
      await commands.drag({ from: [x, y], to: [x - 88, y], steps: 4, durationMs: 80, hold: true });
      await expect.poll(() => screen.panels[0]!.hasAttribute("data-collapsed")).toBe(true);
      expect(screen.panels[0]!.style.flexGrow).toBe("var(--ouro-split-0, 0)");
      expect(screen.group.style.getPropertyValue("--ouro-split-0")).toBe("");
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("reports the closed size on the handle when a release lands between the commit that closed the panel and its passive effects", async () => {
    const screen = await render(<Closing />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => (pointerId = event.pointerId), { once: true });
    try {
      await commands.drag({ from: [x, y], to: [x - 2, y], steps: 2, durationMs: 40, hold: true });
      const observer = new MutationObserver(() => {
        if (!screen.panels[0]!.hasAttribute("data-collapsed")) return;
        observer.disconnect();
        handle.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, clientX: x - 88, clientY: y, pointerId }));
      });
      observer.observe(screen.group, { attributes: true, subtree: true });
      handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, button: 0, clientX: x - 88, clientY: y, pointerId }));
      await expect.poll(() => screen.panels[0]!.hasAttribute("data-collapsed")).toBe(true);
      observer.disconnect();
      expect(handle.getAttribute("aria-valuenow")).toBe("0");
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("opens a panel that closed mid-drag through the panels' own sizes when the same drag brings it back", async () => {
    const screen = await render(<Closing />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => (pointerId = event.pointerId), { once: true });
    try {
      await commands.drag({ from: [x, y], to: [x - 88, y], steps: 4, durationMs: 80, hold: true });
      await expect.poll(() => screen.panels[0]!.hasAttribute("data-collapsed")).toBe(true);
      // Back where it was grabbed, the panel is at 30% again, over its minSize: it opens while the pointer is still down.
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, button: 0, clientX: x, clientY: y, pointerId }));
      });
      await expect.poll(() => screen.panels[0]!.hasAttribute("data-collapsed")).toBe(false);
      expect(screen.group.style.getPropertyValue("--ouro-split-0")).toBe("");
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("leaves no custom property behind when the browser cancels a drag", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => (pointerId = event.pointerId), { once: true });
    try {
      await commands.drag({ from: [x, y], to: [x + 40, y], steps: 4, durationMs: 80, hold: true });
      await expect.poll(() => screen.group.style.getPropertyValue("--ouro-split-0")).not.toBe("");
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId }));
      });
      expect(screen.group.style.getPropertyValue("--ouro-split-0")).toBe("");
      expect(screen.panels[0]!.style.flexGrow).toBe("var(--ouro-split-0, 30)");
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("moves a drag through the panels' own sizes, not the custom property, once a panel joins the group mid-drag", async () => {
    const tree = (third: boolean) => (
      <Resizable>
        <ResizablePanel label="Files" defaultSize={30}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor" defaultSize={70}>
          Editor
        </ResizablePanel>
        {third && <ResizablePanel label="Preview">Preview</ResizablePanel>}
      </Resizable>
    );
    const screen = await render(tree(false), { width: 600 });
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => (pointerId = event.pointerId), { once: true });
    try {
      await commands.drag({ from: [x, y], to: [x + 20, y], steps: 4, durationMs: 80, hold: true });
      await expect.poll(() => screen.group.style.getPropertyValue("--ouro-split-0")).not.toBe("");
      await screen.rerender(tree(true));
      expect(screen.group.style.getPropertyValue("--ouro-split-0")).toBe("");
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, button: 0, clientX: x + 60, clientY: y, pointerId }));
      });
      expect(screen.group.style.getPropertyValue("--ouro-split-0")).toBe("");
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("resizes with the arrow keys, Home, End and Enter", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Editor onLayout={onLayout} />);
    const handle = screen.handles[0]!;
    handle.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(handle.getAttribute("aria-valuenow")).toBe("40");
    expect(onLayout).toHaveBeenLastCalledWith([40, 60]);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
    // It stops at minSize.
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    await userEvent.keyboard("{End}");
    expect(handle.getAttribute("aria-valuenow")).toBe("60");
    await userEvent.keyboard("{Home}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    // Enter on a panel already at its minimum, with nothing to restore, keeps it there.
    await userEvent.keyboard("{Enter}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    // Enter collapses the panel to its minimum and restores it.
    await userEvent.keyboard("{ArrowRight}{Enter}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    await userEvent.keyboard("{Enter}");
    expect(handle.getAttribute("aria-valuenow")).toBe("30");
    expect(widths(screen.panels)).toEqual([120, 279]);
    // Up and Down belong to a vertical group; here they do nothing.
    await userEvent.keyboard("{ArrowUp}{ArrowDown}");
    expect(handle.getAttribute("aria-valuenow")).toBe("30");
  });

  it("reports nothing for a key press that changes nothing", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Editor onLayout={onLayout} autoSaveId="editor" />);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    screen.handles[0]!.focus();
    await userEvent.keyboard("{End}{End}{End}{ArrowRight}");
    expect(onLayout.mock.calls).toEqual([[[60, 40]]]);
    expect(setItem).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{Home}{ArrowLeft}{Home}");
    expect(onLayout.mock.calls).toEqual([[[60, 40]], [[20, 80]]]);
  });

  it("uses Up and Down in a vertical group", async () => {
    const screen = await render(<Editor orientation="vertical" />);
    const handle = screen.handles[0]!;
    handle.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(handle.getAttribute("aria-valuenow")).toBe("40");
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    await userEvent.keyboard("{ArrowRight}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
  });

  it("swaps Left and Right in a right-to-left page", async () => {
    const screen = await render(<Editor />, { dir: "rtl" });
    const handle = screen.handles[0]!;
    handle.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(handle.getAttribute("aria-valuenow")).toBe("40");
    // The first panel is on the right.
    expect(screen.panels[0]!.getBoundingClientRect().left).toBeGreaterThan(screen.panels[1]!.getBoundingClientRect().left);
  });

  it("resizes when dragged with a pointer, within the panels' limits", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Editor onLayout={onLayout} />);
    const handle = screen.handles[0]!;
    await dragHandle(handle, 80, 0);
    // 80px of 400px is 20%.
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("50");
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(widths(screen.panels)[0]).toBe(200);
    expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    await dragHandle(handle, 200, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("60");
  });

  it("drags downward in a vertical group and the other way in a right-to-left one", async () => {
    const vertical = await render(<Editor orientation="vertical" />, { height: 400 });
    await dragHandle(vertical.handles[0]!, 0, 40);
    await expect.poll(() => vertical.handles[0]!.getAttribute("aria-valuenow")).toBe("40");
    await vertical.unmount();
    const rtl = await render(<Editor />, { dir: "rtl" });
    await dragHandle(rtl.handles[0]!, -40, 0);
    await expect.poll(() => rtl.handles[0]!.getAttribute("aria-valuenow")).toBe("40");
  });

  it("selects no text while a drag is in progress, without setting user-select on the group", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const words = document.createElement("p");
    words.textContent = "Some words to select";
    document.body.append(words);
    window.getSelection()!.selectAllChildren(words);
    expect(window.getSelection()!.toString()).not.toBe("");
    await commands.drag({ from: [x, y], to: [x + 20, y], steps: 4, durationMs: 80, hold: true });
    expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(true);
    expect(window.getSelection()!.toString()).toBe("");
    expect(getComputedStyle(screen.group).userSelect).not.toBe("none");
    expect(words.dispatchEvent(new Event("selectstart", { bubbles: true, cancelable: true }))).toBe(false);
    await commands.pointerPress({ action: "up" });
    await expect.poll(() => screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    expect(words.dispatchEvent(new Event("selectstart", { bubbles: true, cancelable: true }))).toBe(true);
    words.remove();
  });

  it("stretches the handle with resistance past the end of its range, and springs it back on release", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    // The editor's panel is at most 60% of 400px (240px): 150px past it is a drag the panels cannot follow.
    await commands.drag({ from: [x, y], to: [x + 300, y], steps: 6, durationMs: 120, hold: true });
    const stretched = Number.parseFloat(handle.style.translate);
    expect(stretched).toBeGreaterThan(20);
    expect(stretched).toBeLessThan(150);
    expect(handle.getAttribute("aria-valuenow")).toBe("60");
    await commands.pointerPress({ action: "up" });
    await expect.poll(() => handle.style.translate).toBe("");
    expect(handle.getAttribute("aria-valuenow")).toBe("60");
  });

  it("stretches a handle between stacked panels along the stack", async () => {
    const screen = await render(<Editor orientation="vertical" />, { height: 400 });
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    await commands.drag({ from: [x, y], to: [x, y + 400], steps: 6, durationMs: 120, hold: true });
    expect(handle.style.translate).toMatch(/^0px [1-9]\d*(\.\d+)?px$/);
    await commands.pointerPress({ action: "up" });
    await expect.poll(() => handle.style.translate).toBe("");
  });

  it("stretches the handle the way the pointer went when the layout is right to left", async () => {
    const screen = await render(<Editor />, { dir: "rtl" });
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    await commands.drag({ from: [x, y], to: [x - 300, y], steps: 6, durationMs: 120, hold: true });
    expect(Number.parseFloat(handle.style.translate)).toBeLessThan(-20);
    await commands.pointerPress({ action: "up" });
    await expect.poll(() => handle.style.translate).toBe("");
  });

  it("follows the pointer that took the handle and ignores a second one", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Editor onLayout={onLayout} />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const second = (type: string, clientX: number) => handle.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY: y, pointerId: 77 }));
    try {
      await commands.drag({ from: [x, y], to: [x + 20, y], steps: 4, durationMs: 80, hold: true });
      // 20px of 400px is 5%.
      await expect.poll(() => widths(screen.panels)[0]).toBe(140);
      // A second finger comes down 100px away, moves, and lifts: the panel stays with the first.
      await act(async () => {
        second("pointerdown", x + 120);
        second("pointermove", x + 160);
      });
      expect(widths(screen.panels)[0]).toBe(140);
      await act(async () => {
        second("pointerup", x + 160);
      });
      expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(true);
      expect(onLayout).not.toHaveBeenCalled();
      await act(async () => {
        second("pointercancel", x + 160);
      });
      expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(true);
      expect(widths(screen.panels)[0]).toBe(140);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
    await expect.poll(() => screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(handle.getAttribute("aria-valuenow")).toBe("35");
  });

  it("puts the sizes back when the browser cancels the drag, and reports no layout", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Editor onLayout={onLayout} />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => (pointerId = event.pointerId), { once: true });
    try {
      await commands.drag({ from: [x, y], to: [x + 40, y], steps: 4, durationMs: 80, hold: true });
      await expect.poll(() => widths(screen.panels)[0]).toBe(160);
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId }));
      });
      expect(widths(screen.panels)[0]).toBe(120);
      expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
    expect(onLayout).not.toHaveBeenCalled();
    expect(handle.getAttribute("aria-valuenow")).toBe("30");
  });

  it("restores both neighbors when the second handle's drag is cancelled", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="One" defaultSize={20}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30}>Two</ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>,
    );
    const handle = screen.handles[1]!;
    const before = widths(screen.panels);
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => { pointerId = event.pointerId; }, { once: true });
    await commands.drag({ from: [x, y], to: [x + 40, y], steps: 4, durationMs: 80, hold: true });
    try {
      expect(widths(screen.panels)).not.toEqual(before);
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId }));
      });
      expect(widths(screen.panels)).toEqual(before);
      expect(screen.panels[2]!.style.flexGrow).toBe("var(--ouro-split-2, 50)");
      expect(screen.group.style.getPropertyValue("--ouro-split-2")).toBe("");
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("lets go when it loses the pointer without a release, so the next press can drag", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Editor onLayout={onLayout} />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    handle.addEventListener("pointerdown", (event) => (pointerId = event.pointerId), { once: true });
    try {
      await commands.drag({ from: [x, y], to: [x + 40, y], steps: 4, durationMs: 80, hold: true });
      await expect.poll(() => widths(screen.panels)[0]).toBe(160);
      // The capture is gone with no pointerup or pointercancel, as when the handle is hidden mid-drag.
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("lostpointercapture", { bubbles: true, pointerId: pointerId + 1 }));
      });
      expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(true);
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("lostpointercapture", { bubbles: true, pointerId }));
      });
      expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
      expect(widths(screen.panels)[0]).toBe(120);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
    expect(onLayout).not.toHaveBeenCalled();
    // The handle is not left waiting for that pointer.
    await dragHandle(handle, 80, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("50");
    expect(onLayout).toHaveBeenCalledTimes(1);
  });

  it("ignores a right-button press and moves that are not a drag", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 2, pointerId: 1 }));
    handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 300, pointerId: 1 }));
    handle.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 300, pointerId: 1 }));
    expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    expect(handle.getAttribute("aria-valuenow")).toBe("30");
  });

  it("does not report a layout for a press without a move", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Editor onLayout={onLayout} />);
    await dragHandle(screen.handles[0]!, 0, 0);
    await expect.poll(() => screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    expect(onLayout).not.toHaveBeenCalled();
  });

  it("goes back to the default sizes when the number of panels changes", async () => {
    const three = (
      <Resizable>
        <ResizablePanel label="A" defaultSize={50}>A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
        <ResizablePanel label="C">C</ResizablePanel>
      </Resizable>
    );
    const screen = await render(<Editor />);
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("40");
    await screen.rerender(three);
    expect(screen.handles.map((handle) => handle.getAttribute("aria-valuenow"))).toEqual(["50", "25"]);
  });

  it("lets the keys take a collapsible panel to 0 and back, and Home to 0", async () => {
    const screen = await render(<Closing />);
    const handle = screen.handles[0]!;
    expect(handle.getAttribute("aria-valuemin")).toBe("0");
    handle.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    // A press from minSize lands at 10, half of minSize, which closes the panel.
    await userEvent.keyboard("{ArrowLeft}");
    expect(handle.getAttribute("aria-valuenow")).toBe("0");
    expect(handle.getAttribute("aria-valuemin")).toBe("0");
    expect(screen.panels[0]!.hasAttribute("data-collapsed")).toBe(true);
    expect(widths(screen.panels)).toEqual([0, 399]);
    // From 0, a press opens the panel to its minSize, not to 10.
    await userEvent.keyboard("{ArrowRight}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    expect(screen.panels[0]!.hasAttribute("data-collapsed")).toBe(false);
    // Enter closes the panel and opens it again at the size it had.
    await userEvent.keyboard("{Enter}");
    expect(handle.getAttribute("aria-valuenow")).toBe("0");
    await userEvent.keyboard("{Enter}");
    expect(handle.getAttribute("aria-valuenow")).toBe("20");
    await userEvent.keyboard("{Home}");
    expect(handle.getAttribute("aria-valuenow")).toBe("0");
  });

  it("snaps a drag that lands under a collapsible panel's minSize to 0 or to minSize, by half", async () => {
    const onLayout = vi.fn();
    const screen = await render(<Closing onLayout={onLayout} />);
    const handle = screen.handles[0]!;
    // 30% less 22% is 8%, under half of minSize: the panel closes.
    await dragHandle(handle, -88, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("0");
    expect(widths(screen.panels)[0]).toBe(0);
    expect(screen.panels[0]!.hasAttribute("data-collapsed")).toBe(true);
    // Dragged on by 12%, over half of minSize: the panel opens to minSize.
    await dragHandle(handle, 48, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("20");
    expect(onLayout.mock.calls).toEqual([
      [[0, 100]],
      [[20, 80]],
    ]);
  });

  it("keeps a panel that is not collapsible at its minSize, on either side of a handle", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    await dragHandle(handle, -300, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("20");
    expect(screen.panels[0]!.hasAttribute("data-collapsed")).toBe(false);
    expect(screen.panels[0]!.inert).toBe(false);
    const pair = await render(
      <Resizable>
        <ResizablePanel label="Draft" defaultSize={50}>
          Draft
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={50} minSize={30}>
          Notes
        </ResizablePanel>
      </Resizable>,
    );
    pair.handles[0]!.focus();
    await userEvent.keyboard("{End}");
    expect(pair.handles[0]!.getAttribute("aria-valuenow")).toBe("70");
  });

  it("lets a drag or End take the panel after a handle to 0, and reopens it at minSize", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="Draft" defaultSize={70}>
          Draft
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={30} minSize={20} collapsible>
          Notes
        </ResizablePanel>
      </Resizable>,
    );
    const handle = screen.handles[0]!;
    // A drag that leaves the panel between 0 and minSize sets it back to minSize.
    await dragHandle(handle, 60, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("80");
    handle.focus();
    await userEvent.keyboard("{End}");
    expect(handle.getAttribute("aria-valuenow")).toBe("100");
    expect(widths(screen.panels)).toEqual([399, 0]);
    expect(screen.panels[1]!.hasAttribute("data-collapsed")).toBe(true);
    // A press from 0 opens the panel to its minSize.
    await userEvent.keyboard("{ArrowLeft}");
    expect(handle.getAttribute("aria-valuenow")).toBe("80");
    expect(widths(screen.panels)).toEqual([319, 80]);
    await dragHandle(handle, 400, 0);
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe("100");
    expect(screen.panels[1]!.hasAttribute("data-collapsed")).toBe(true);
  });

  it("keeps the separator focusable and named while its panel is collapsed, and the panel inert", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="Notes" defaultSize={30} minSize={20} collapsible>
          <button type="button">Share</button>
        </ResizablePanel>
        <ResizablePanel label="Draft">Draft</ResizablePanel>
      </Resizable>,
    );
    const handle = screen.handles[0]!;
    handle.focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(handle.getAttribute("aria-valuenow")).toBe("0");
    expect(document.activeElement).toBe(handle);
    expect(handle.tabIndex).toBe(0);
    expect(handle.getAttribute("aria-label")).toBe("Resize Notes");
    expect(handle.getBoundingClientRect().height).toBeGreaterThan(0);
    const panel = screen.panels[0]!;
    expect(panel.getAttribute("data-collapsed")).toBe("");
    expect(panel.inert).toBe(true);
    expect(getComputedStyle(panel.querySelector<HTMLElement>('[data-ouro-part="panel"]')!).display).toBe("none");
    const share = panel.querySelector("button")!;
    share.focus();
    expect(document.activeElement).not.toBe(share);
  });

  it("keeps both panels within their maxSize at a collapsible panel's gap", async () => {
    const before = await render(
      <Resizable>
        <ResizablePanel label="Draft" defaultSize={80} maxSize={90}>
          Draft
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={20} minSize={20} collapsible>
          Notes
        </ResizablePanel>
      </Resizable>,
    );
    before.handles[0]!.focus();
    // 90% would close Notes at 10%, which is past Draft's maxSize: Notes stays at minSize instead.
    await userEvent.keyboard("{ArrowRight}");
    expect(before.handles[0]!.getAttribute("aria-valuenow")).toBe("80");
    // Notes cannot close while Draft is at its maxSize, so the handle stops at 80.
    expect(before.handles[0]!.getAttribute("aria-valuemax")).toBe("80");
    expect(widths(before.panels)).toEqual([319, 80]);
    const after = await render(
      <Resizable>
        <ResizablePanel label="Notes" defaultSize={20} minSize={20} collapsible>
          Notes
        </ResizablePanel>
        <ResizablePanel label="Draft" defaultSize={80} maxSize={90}>
          Draft
        </ResizablePanel>
      </Resizable>,
    );
    after.handles[0]!.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(after.handles[0]!.getAttribute("aria-valuenow")).toBe("20");
    // Draft's maxSize of 90 leaves Notes at least 20 when it is before the handle.
    expect(after.handles[0]!.getAttribute("aria-valuemin")).toBe("20");
    expect(widths(after.panels)).toEqual([80, 319]);
  });

  it("closes a collapsible panel whose pair is too small for its minSize, and leaves the panel after it its size", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="Draft" defaultSize={75}>
          Draft
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={12.5} minSize={20} collapsible>
          Notes
        </ResizablePanel>
        <ResizablePanel label="Files" defaultSize={12.5} minSize={10}>
          Files
        </ResizablePanel>
      </Resizable>,
    );
    // Notes and Files share 25%: at 20% Files would be left under its minSize, so the only size Notes can take is 0.
    screen.handles[1]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.handles[1]!.getAttribute("aria-valuenow")).toBe("0");
    expect(screen.panels[2]!.getBoundingClientRect().width).toBeGreaterThan(90);
  });

  it("never snaps a panel below its minSize, when the pair cannot hold both minSizes", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="Draft" defaultSize={75}>
          Draft
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={25} minSize={20}>
          Notes
        </ResizablePanel>
        <ResizablePanel label="Files" defaultSize={0} minSize={10} collapsible>
          Files
        </ResizablePanel>
      </Resizable>,
    );
    // Notes and Files share 25%: Notes at 15% would be under its minSize, and Files cannot open to 10% beside it. Nothing moves.
    screen.handles[1]!.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.handles[1]!.getAttribute("aria-valuenow")).toBe("25");
  });

  it("closes the panel after a handle when a press grows the panel before it onto half its minSize", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="Draft" defaultSize={80}>
          Draft
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={20} minSize={20} collapsible>
          Notes
        </ResizablePanel>
      </Resizable>,
    );
    screen.handles[0]!.focus();
    // Draft grows to 90%, which leaves Notes at 10%, half its minSize: Notes closes.
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("100");
    expect(screen.panels[1]!.hasAttribute("data-collapsed")).toBe(true);
  });

  it("reaches the true end of a panel with a decimal minSize, by End and by a drag past it", async () => {
    const onLayout = vi.fn();
    const screen = await render(
      <Resizable onLayout={onLayout}>
        <ResizablePanel label="Draft" defaultSize={50} minSize={10}>
          Draft
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={50} minSize={8.3}>
          Notes
        </ResizablePanel>
      </Resizable>,
    );
    const handle = screen.handles[0]!;
    await dragHandle(handle, 400, 0);
    await expect.poll(() => onLayout.mock.calls.length).toBe(1);
    expect(onLayout.mock.calls[0]![0][0]).toBeCloseTo(91.7);
    expect(onLayout.mock.calls[0]![0][1]).toBeCloseTo(8.3);
    handle.focus();
    await userEvent.keyboard("{Home}{End}");
    expect(onLayout.mock.calls[2]![0][0]).toBeCloseTo(91.7);
    expect(onLayout.mock.calls[2]![0][1]).toBeCloseTo(8.3);
  });

  it("changes nothing for a press that moves nothing, even from a size in a collapsible panel's gap", async () => {
    const onLayout = vi.fn();
    const screen = await render(
      <Resizable onLayout={onLayout}>
        <ResizablePanel label="Notes" defaultSize={10} minSize={20} collapsible>
          Notes
        </ResizablePanel>
        <ResizablePanel label="Draft">Draft</ResizablePanel>
      </Resizable>,
    );
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const pointer = { pointerId: -1, clientX: x, clientY: y };
    handle.addEventListener("pointerdown", (event) => Object.assign(pointer, { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY }), { once: true });
    try {
      await commands.drag({ from: [x, y], to: [x, y], steps: 2, durationMs: 40, hold: true });
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, ...pointer }));
      });
    } finally {
      await commands.pointerPress({ action: "up" });
    }
    await expect.poll(() => screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    expect(handle.getAttribute("aria-valuenow")).toBe("10");
    expect(onLayout).not.toHaveBeenCalled();
  });

  it("gives the handle a hit area wider than its line", async () => {
    const screen = await render(<Editor />);
    const handle = screen.handles[0]!;
    const rect = handle.getBoundingClientRect();
    const style = getComputedStyle(handle);
    // The line is the content box: 1px wide, and the group gives the handle no more room than that.
    const left = rect.left + parseFloat(style.paddingLeft);
    const right = rect.right - parseFloat(style.paddingRight);
    expect(right - left).toBe(1);
    expect(screen.panels[1]!.getBoundingClientRect().left - screen.panels[0]!.getBoundingClientRect().right).toBe(1);
    const cy = rect.top + rect.height / 2;
    expect(handle.contains(document.elementFromPoint(left - 3, cy))).toBe(true);
    expect(handle.contains(document.elementFromPoint(right + 3, cy))).toBe(true);
  });

  it.each(["horizontal", "vertical"] as const)(
    "draws the focused %s handle's ring inside the group, so a container that clips the group leaves it whole",
    async (orientation) => {
      const screen = await render(<Editor orientation={orientation} />);
      screen.host.style.overflow = "hidden";
      const handle = screen.handles[0]!;
      await userEvent.keyboard("{ArrowDown}");
      handle.focus({ focusVisible: true } as FocusOptions);
      expect(handle.matches(":focus-visible")).toBe(true);
      const style = getComputedStyle(handle);
      const width = parseFloat(style.outlineWidth);
      expect(style.outlineStyle).toBe("solid");
      expect(width).toBeGreaterThan(0);
      // The outline's outer edge: the border box grown by outline-offset plus outline-width.
      const reach = parseFloat(style.outlineOffset) + width;
      const rect = handle.getBoundingClientRect();
      const ring = { left: rect.left - reach, top: rect.top - reach, right: rect.right + reach, bottom: rect.bottom + reach };
      for (const box of [screen.group.getBoundingClientRect(), screen.host.getBoundingClientRect()]) {
        expect(ring.left).toBeGreaterThanOrEqual(box.left);
        expect(ring.top).toBeGreaterThanOrEqual(box.top);
        expect(ring.right).toBeLessThanOrEqual(box.right);
        expect(ring.bottom).toBeLessThanOrEqual(box.bottom);
      }
      // The ring still stands clear of the 1px line on both sides of it.
      const across = orientation === "horizontal" ? ["Left", "Right"] : ["Top", "Bottom"];
      for (const side of across) expect(parseFloat(style.getPropertyValue(`padding-${side.toLowerCase()}`))).toBeGreaterThan(width);
    },
  );
});

describe("Resizable autoSaveId", () => {
  it("restores and saves the layout in localStorage", async () => {
    localStorage.setItem("ouro-resizable:editor", JSON.stringify([45, 55]));
    const screen = await render(<Editor autoSaveId="editor" />);
    await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("45");
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(JSON.parse(localStorage.getItem("ouro-resizable:editor")!)).toEqual([55, 45]);
  });

  it("follows a default size that changes while nothing is saved", async () => {
    const group = (size: number) => (
      <Resizable>
        <ResizablePanel label="Files" defaultSize={size} minSize={10}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor">Editor</ResizablePanel>
      </Resizable>
    );
    const screen = await render(group(30));
    await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("30");
    await screen.rerender(group(50));
    await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("50");
  });

  it("follows another group's saves after its own autoSaveId changes", async () => {
    const pair = (first: string) => (
      <>
        <Editor key="x" autoSaveId={first} />
        <Editor key="y" autoSaveId="b" />
      </>
    );
    const screen = await render(pair("a"));
    await screen.rerender(pair("b"));
    const handles = screen.handles;
    handles[1]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => handles[0]!.getAttribute("aria-valuenow")).toBe("40");
  });

  it("lets go of the old autoSaveId when it changes, so a group that later joins it reads storage afresh", async () => {
    const screen = await render(<Editor key="x" autoSaveId="old" />);
    await screen.rerender(<Editor key="x" autoSaveId="new" />);
    localStorage.setItem("ouro-resizable:old", JSON.stringify([45, 55]));
    await screen.rerender(
      <>
        <Editor key="x" autoSaveId="new" />
        <Editor key="y" autoSaveId="old" />
      </>,
    );
    await expect.poll(() => screen.handles[1]?.getAttribute("aria-valuenow")).toBe("45");
  });

  it("saves under the autoSaveId of the latest render", async () => {
    const screen = await render(<Editor autoSaveId="first" />);
    await screen.rerender(<Editor autoSaveId="second" />);
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(localStorage.getItem("ouro-resizable:second")).not.toBeNull();
    expect(localStorage.getItem("ouro-resizable:first")).toBeNull();
  });

  it("reads a saved layout from storage once for groups sharing an id, and keeps them in step in the same window", async () => {
    localStorage.setItem("ouro-resizable:shared", JSON.stringify([45, 55]));
    const read = vi.spyOn(Storage.prototype, "getItem");
    const screen = await render(
      <>
        <Editor autoSaveId="shared" />
        <Editor autoSaveId="shared" />
      </>,
    );
    await expect.poll(() => screen.handles.map((handle) => handle.getAttribute("aria-valuenow"))).toEqual(["45", "45"]);
    expect(read.mock.calls.filter(([key]) => key === "ouro-resizable:shared")).toHaveLength(1);
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => screen.handles.map((handle) => handle.getAttribute("aria-valuenow"))).toEqual(["55", "55"]);
    expect(read.mock.calls.filter(([key]) => key === "ouro-resizable:shared")).toHaveLength(1);
  });

  it("reads storage again when another tab saves, and when a group has no id", async () => {
    localStorage.setItem("ouro-resizable:tabs", JSON.stringify([45, 55]));
    const screen = await render(<Editor autoSaveId="tabs" />);
    await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("45");
    localStorage.setItem("ouro-resizable:tabs", JSON.stringify([35, 65]));
    await act(async () => void window.dispatchEvent(new StorageEvent("storage")));
    await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("35");
    await screen.rerender(<Editor />);
    await act(async () => void window.dispatchEvent(new StorageEvent("storage")));
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("30");
  });

  it("reads again when the page's storage is swapped for another, and still shows the defaults when reaching storage throws", async () => {
    localStorage.setItem("ouro-resizable:swap", JSON.stringify([45, 55]));
    const screen = await render(<Editor autoSaveId="swap" />);
    await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("45");
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    const other = { getItem: () => JSON.stringify([35, 65]), setItem: () => {}, removeItem: () => {} };
    try {
      Object.defineProperty(window, "localStorage", { configurable: true, value: other });
      await screen.rerender(<Editor autoSaveId="swap" />);
      await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("35");
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new Error("blocked");
        },
      });
      await screen.rerender(<Editor autoSaveId="swap" />);
      await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("30");
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
      else Reflect.deleteProperty(window, "localStorage");
    }
  });

  it("forgets a layout once its last group leaves, so a later mount reads what storage holds", async () => {
    localStorage.setItem("ouro-resizable:gone", JSON.stringify([45, 55]));
    const first = await render(<Editor autoSaveId="gone" />);
    await expect.poll(() => first.handles[0]!.getAttribute("aria-valuenow")).toBe("45");
    await first.unmount();
    localStorage.setItem("ouro-resizable:gone", JSON.stringify([35, 65]));
    const second = await render(<Editor autoSaveId="gone" />);
    await expect.poll(() => second.handles[0]!.getAttribute("aria-valuenow")).toBe("35");
  });

  it("keeps the other groups' layout when one of two sharing an id leaves", async () => {
    localStorage.setItem("ouro-resizable:pair", JSON.stringify([45, 55]));
    const screen = await render(
      <>
        <Editor key="a" autoSaveId="pair" />
        <Editor key="b" autoSaveId="pair" />
      </>,
    );
    await expect.poll(() => screen.handles.map((handle) => handle.getAttribute("aria-valuenow"))).toEqual(["45", "45"]);
    await screen.rerender(
      <>
        <Editor key="a" autoSaveId="pair" />
      </>,
    );
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => screen.handles[0]!.getAttribute("aria-valuenow")).toBe("55");
  });

  it.each([
    ["not JSON", "{"],
    ["the wrong count", "[50, 25, 25]"],
    ["not adding up to 100", "[10, 10]"],
    ["not numbers", '["a", "b"]'],
    ["not a list", "42"],
  ])("ignores a saved layout that is %s", async (_name, saved) => {
    localStorage.setItem("ouro-resizable:editor", saved);
    const screen = await render(<Editor autoSaveId="editor" />);
    await act(async () => {});
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("30");
  });

  it.each([
    ["below the first panel's minSize", [5, 95], "20", [20, 80]],
    ["above the first panel's maxSize", [90, 10], "60", [60, 40]],
  ])("fits a saved layout %s into the panels' limits", async (_name, saved, now, sizes) => {
    localStorage.setItem("ouro-resizable:editor", JSON.stringify(saved));
    const onLayout = vi.fn();
    const screen = await render(<Editor autoSaveId="editor" onLayout={onLayout} />);
    const handle = screen.handles[0]!;
    await expect.poll(() => handle.getAttribute("aria-valuenow")).toBe(now);
    expect(Number(handle.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(Number(handle.getAttribute("aria-valuemin")));
    expect(Number(handle.getAttribute("aria-valuenow"))).toBeLessThanOrEqual(Number(handle.getAttribute("aria-valuemax")));
    expect(widths(screen.panels)[0]).toBe(Math.round((399 * sizes[0]!) / 100));
  });

  it("hydrates server HTML at the default sizes, then applies the saved layout without a mismatch", async () => {
    const html = renderToString(
      <div style={{ width: 400, height: 200 }}>
        <Editor autoSaveId="editor" />
      </div>,
    );
    localStorage.setItem("ouro-resizable:editor", JSON.stringify([45, 55]));
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    expect(host.querySelector('[role="separator"]')!.getAttribute("aria-valuenow")).toBe("30");
    const error = vi.spyOn(console, "error");
    const recoverable = vi.fn();
    await act(async () => {
      roots.push(
        hydrateRoot(
          host,
          <div style={{ width: 400, height: 200 }}>
            <Editor autoSaveId="editor" />
          </div>,
          { onRecoverableError: recoverable },
        ),
      );
    });
    await expect.poll(() => host.querySelector('[role="separator"]')!.getAttribute("aria-valuenow")).toBe("45");
    expect(recoverable).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("keeps working when storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const screen = await render(<Editor autoSaveId="editor" />);
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("40");
  });

  it("follows a layout another tab saves", async () => {
    const screen = await render(<Editor autoSaveId="editor" />);
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("30");
    localStorage.setItem("ouro-resizable:editor", JSON.stringify([50, 50]));
    await act(async () => dispatchEvent(new StorageEvent("storage", { key: "ouro-resizable:editor" })));
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("50");
  });

  it("restores a collapsible panel closed from a saved 0, but not a panel that cannot close", async () => {
    localStorage.setItem("ouro-resizable:closing", JSON.stringify([0, 100]));
    const closing = await render(<Closing autoSaveId="closing" />);
    await expect.poll(() => closing.handles[0]!.getAttribute("aria-valuenow")).toBe("0");
    expect(closing.panels[0]!.hasAttribute("data-collapsed")).toBe(true);
    await closing.unmount();
    // A saved size between 0 and minSize is not a closed panel: it opens to minSize.
    localStorage.setItem("ouro-resizable:closing", JSON.stringify([5, 95]));
    const open = await render(<Closing autoSaveId="closing" />);
    await expect.poll(() => open.handles[0]!.getAttribute("aria-valuenow")).toBe("20");
    expect(open.panels[0]!.hasAttribute("data-collapsed")).toBe(false);
    // The closed panel after a handle restores too, with the panel before it keeping the rest.
    localStorage.setItem("ouro-resizable:after", JSON.stringify([100, 0]));
    const after = await render(
      <Resizable autoSaveId="after">
        <ResizablePanel label="Draft">Draft</ResizablePanel>
        <ResizablePanel label="Notes" minSize={20} collapsible>
          Notes
        </ResizablePanel>
      </Resizable>,
    );
    await expect.poll(() => after.handles[0]!.getAttribute("aria-valuenow")).toBe("100");
    expect(after.panels[1]!.hasAttribute("data-collapsed")).toBe(true);
    await after.unmount();
    localStorage.setItem("ouro-resizable:editor", JSON.stringify([0, 100]));
    const editor = await render(<Editor autoSaveId="editor" />);
    await expect.poll(() => editor.handles[0]!.getAttribute("aria-valuenow")).toBe("20");
    expect(editor.panels[0]!.hasAttribute("data-collapsed")).toBe(false);
  });

  it("starts at the default sizes when nothing is saved yet", async () => {
    const screen = await render(<Editor autoSaveId="editor" />);
    await act(async () => {});
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("30");
    expect(localStorage.getItem("ouro-resizable:editor")).toBeNull();
  });

  it("does not touch storage without autoSaveId", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const screen = await render(<Editor />);
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("Resizable parts", () => {
  it("builds the same splitter from ResizablePanelGroup and ResizableHandle", async () => {
    const screen = await render(
      <ResizablePanelGroup orientation="vertical" handleLabel="Drag {panel}">
        <ResizablePanel label="Preview" defaultSize={60}>Preview</ResizablePanel>
        <ResizableHandle />
        <ResizablePanel label="Console">Console</ResizablePanel>
        <ResizableHandle aria-label="Resize the console and the log" />
        <ResizablePanel label="Log">Log</ResizablePanel>
      </ResizablePanelGroup>,
      { height: 202 },
    );
    expect(heights(screen.panels)).toEqual([120, 40, 40]);
    expect(screen.handles.map((handle) => handle.getAttribute("aria-label"))).toEqual(["Drag Preview", "Resize the console and the log"]);
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("60");
  });

  it("tells panels from handles by their props when the element type is a lazy reference, as across a Server Component boundary", async () => {
    // A Server Component's client elements can reach the group with a lazy type.
    const LazyPanel = lazy(async () => ({ default: ResizablePanel }));
    const LazyHandle = lazy(async () => ({ default: ResizableHandle }));
    const screen = await render(
      <Suspense fallback="Loading">
        <ResizablePanelGroup>
          <LazyPanel label="Files" defaultSize={30}>
            Files
          </LazyPanel>
          <LazyHandle />
          <LazyPanel label="Editor">Editor</LazyPanel>
        </ResizablePanelGroup>
      </Suspense>,
    );
    await expect.poll(() => screen.handles.length).toBe(1);
    expect(screen.handles[0]!.getAttribute("aria-label")).toBe("Resize Files");
    expect(screen.handles[0]!.getAttribute("aria-valuenow")).toBe("30");
    expect(widths(screen.panels)).toEqual([120, 279]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("keeps an app's own panel id for aria-controls", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="A" id="sidebar">A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
      </Resizable>,
    );
    expect(screen.panels[0]!.id).toBe("sidebar");
    expect(screen.handles[0]!.getAttribute("aria-controls")).toBe("sidebar");
  });

  it.each([
    ["ResizablePanel", <ResizablePanel key="p" label="A">A</ResizablePanel>, "must be a direct child of <ResizablePanelGroup> or <Resizable>"],
    ["ResizableHandle", <ResizableHandle key="h" />, "must be a direct child of <ResizablePanelGroup>"],
  ])("throws when %s is outside a group", async (part, node, problem) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(render(node)).rejects.toThrow(`[ouro-ui] ${part}: ${problem}`);
    error.mockRestore();
  });
});

describe("Resizable development messages", () => {
  it.each([
    [
      "direction",
      <Resizable key="d" {...({ direction: "vertical" } as object)}>
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
      </Resizable>,
      "Resizable",
      "direction is not a prop",
      '<Resizable orientation="vertical">',
    ],
    [
      "orientation",
      <Resizable key="o" {...({ orientation: "row" } as object)}>
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
      </Resizable>,
      "Resizable",
      'orientation="row" is not an orientation; use "horizontal", "vertical"',
      '<Resizable orientation="horizontal">',
    ],
    [
      "orientation column",
      <ResizablePanelGroup key="c" {...({ orientation: "column" } as object)}>
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizableHandle />
        <ResizablePanel label="B">B</ResizablePanel>
      </ResizablePanelGroup>,
      "ResizablePanelGroup",
      'orientation="column" is not an orientation; use "horizontal", "vertical"',
      '<ResizablePanelGroup orientation="vertical">',
    ],
    [
      "one panel",
      <Resizable key="1">
        <ResizablePanel label="A">A</ResizablePanel>
      </Resizable>,
      "Resizable",
      "it needs at least two panels",
      '<Resizable><ResizablePanel label="Files">…</ResizablePanel><ResizablePanel label="Editor">…</ResizablePanel></Resizable>',
    ],
    [
      "a handle in Resizable",
      <Resizable key="h">
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizableHandle />
        <ResizablePanel label="B">B</ResizablePanel>
      </Resizable>,
      "Resizable",
      "Resizable adds the handles itself",
      "remove <ResizableHandle />, or use <ResizablePanelGroup> to place handles yourself",
    ],
    [
      "sizes over 100",
      <Resizable key="s">
        <ResizablePanel label="A" defaultSize={70}>A</ResizablePanel>
        <ResizablePanel label="B" defaultSize={50}>B</ResizablePanel>
      </Resizable>,
      "Resizable",
      "the defaultSize values add up to 120, not 100",
      '<ResizablePanel label="…" defaultSize={30}> and leave one panel without defaultSize to take the rest',
    ],
    [
      "a missing label",
      <Resizable key="l">
        <ResizablePanel {...({} as { label: string })}>A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
      </Resizable>,
      "ResizablePanel",
      "label is required; it names the handle that resizes the panel",
      '<ResizablePanel label="Files">',
    ],
    [
      "withHandle",
      <ResizablePanelGroup key="w">
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizableHandle {...({ withHandle: true } as object)} />
        <ResizablePanel label="B">B</ResizablePanel>
      </ResizablePanelGroup>,
      "ResizableHandle",
      "withHandle is not a prop; the handle always shows its grip",
      "<ResizableHandle />",
    ],
    [
      "a handle at the edge",
      <ResizablePanelGroup key="e">
        <ResizableHandle />
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
      </ResizablePanelGroup>,
      "ResizableHandle",
      "it must sit between two panels",
      '<ResizablePanel label="A">…</ResizablePanel><ResizableHandle /><ResizablePanel label="B">…</ResizablePanel>',
    ],
    [
      "other children",
      <ResizablePanelGroup key="c">
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizableHandle />
        <div>stray</div>
        stray text
        <ResizablePanel label="B">B</ResizablePanel>
      </ResizablePanelGroup>,
      "ResizablePanelGroup",
      "its children must be ResizablePanel and ResizableHandle elements",
      "move other content inside a <ResizablePanel>",
    ],
  ])("warns for %s with the fix", async (_name, node, component, problem, fix) => {
    await render(node);
    expect(warn).toHaveBeenCalledWith(`[ouro-ui] ${component}: ${problem}. Fix: ${fix}.`);
  });

  it("renders horizontal for an unknown orientation and skips a misplaced handle", async () => {
    const screen = await render(
      <ResizablePanelGroup {...({ orientation: "diagonal" } as object)}>
        <ResizableHandle />
        <ResizablePanel label="A">A</ResizablePanel>
        <ResizablePanel label="B">B</ResizablePanel>
      </ResizablePanelGroup>,
    );
    expect(screen.group.getAttribute("data-orientation")).toBe("horizontal");
    expect(screen.handles).toHaveLength(0);
  });

  it.each([
    ["Resizable", "bg-muted"],
    ["ResizablePanel", "bg-muted"],
  ])("checks the className on %s", async (component, className) => {
    await render(
      component === "Resizable" ? (
        <Resizable className={className}>
          <ResizablePanel label="A">A</ResizablePanel>
          <ResizablePanel label="B">B</ResizablePanel>
        </Resizable>
      ) : (
        <Resizable>
          <ResizablePanel label="A" className={className}>A</ResizablePanel>
          <ResizablePanel label="B">B</ResizablePanel>
        </Resizable>
      ),
    );
    expect(warn).toHaveBeenCalledWith(
      `[ouro-ui] ${component}: "${className}" sets appearance, and className is for layout only. Fix: remove "${className}"; style the content you put in the panels.`,
    );
  });

  it("renders to a string with sizes and the separator's values, without warnings", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const html = renderToString(<Editor autoSaveId="editor" />);
    expect(html).toContain('data-ouro="resizable"');
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-valuenow="30"');
    expect(html).toContain("flex-grow:var(--ouro-split-0, 30)");
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("Resizable context value", () => {
  it("does not re-render a handle that reads the group when the group re-renders with the same panels", async () => {
    const { Profiler, useState, memo } = await import("react");
    let handleCommits = 0;
    const Handle = memo(function Handle() {
      return (
        <Profiler id="handle" onRender={() => handleCommits++}>
          <ResizableHandle />
        </Profiler>
      );
    });
    const bump: { current: () => void } = { current: () => {} };
    const kids = [
      <ResizablePanel key="a" label="A" defaultSize={30}>
        a
      </ResizablePanel>,
      <Handle key="h" />,
      <ResizablePanel key="b" label="B">
        b
      </ResizablePanel>,
    ];
    function Host() {
      const [, set] = useState(0);
      useEffect(() => {
        bump.current = () => set((n) => n + 1);
      }, []);
      return <Resizable onLayout={() => {}}>{kids}</Resizable>;
    }
    await render(<Host />);
    const before = handleCommits;
    expect(before).toBeGreaterThan(0);
    await act(async () => bump.current());
    expect(handleCommits).toBe(before);
  });
});

describe("ResizablePanel", () => {
  it("draws its focus ring whole over content that sticks to an edge, and leaves the pointer to the content", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="Files" defaultSize={50}>
          <div style={{ position: "sticky", top: 0, zIndex: 10, height: 40, background: "var(--background)" }}>Chats</div>
          <div style={{ height: 600 }} />
        </ResizablePanel>
        <ResizablePanel label="Editor" defaultSize={50}>
          Editor
        </ResizablePanel>
      </Resizable>,
      // 401px less the 1px handle is two whole 200px panels, so the panel's right edge is on a whole pixel.
      { width: 401 },
    );
    const body = screen.panels[0]!.querySelector<HTMLElement>('[data-ouro-part="panel"]')!;
    const overlay = screen.panels[0]!.querySelector<HTMLElement>("[data-resizable-focus-ring]")!;
    await expect.poll(() => body.tabIndex).toBe(0);
    // Scrolled, the header sticks to the panel's top edge, over the ring's place.
    body.scrollTop = 200;
    const header = body.querySelector<HTMLElement>("[style*='sticky']")!;
    await expect.poll(() => header.getBoundingClientRect().top).toBe(body.getBoundingClientRect().top);
    // At rest nothing lies over the content, so a contrast check sees the text's own background.
    expect(getComputedStyle(overlay).display).toBe("none");
    body.focus();
    expect(getComputedStyle(overlay).display).toBe("block");
    await act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // The ring's colour as pixels, and the panel's pixels as the screen shows them.
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--ring");
    probe.fillRect(0, 0, 1, 1);
    const ring = [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    const image = new Image();
    image.src = `data:image/png;base64,${await page.screenshot({ save: false, element: body, animations: "disabled" })}`;
    await image.decode();
    const shot = document.createElement("canvas");
    shot.width = image.naturalWidth;
    shot.height = image.naturalHeight;
    const context = shot.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const scale = image.naturalWidth / body.getBoundingClientRect().width;
    const { width, height } = body.getBoundingClientRect();
    // One pixel in from the middle of each edge, inside the 2px ring, including where the handle's grip meets it.
    const edges = { top: [width / 2, 1], bottom: [width / 2, height - 1], start: [1, height / 2], end: [width - 1, height / 2] };
    const shown = Object.fromEntries(
      Object.entries(edges).map(([edge, [x, y]]) => {
        const pixel = [...context.getImageData(Math.floor(x! * scale), Math.floor(y! * scale), 1, 1).data.slice(0, 3)];
        return [edge, pixel.every((value, index) => Math.abs(value - ring[index]!) <= 24)];
      }),
    );
    expect(shown).toEqual({ top: true, bottom: true, start: true, end: true });
    // The ring takes no pointer: a press on the sticky header lands on the header.
    const box = header.getBoundingClientRect();
    expect(document.elementFromPoint(box.left + box.width / 2, box.top + 1)).toBe(header);
  });
});

describe("Resizable slide", () => {
  const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  // A pane sliding in from an edge runs on the column tokens. WebKit reports a custom easing as the default one, so only the
  // browser that keeps it is held to it.
  const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const column = () => parseDuration(token("--ouro-duration-column"));
  const timing = () => ({ duration: column(), fill: "forwards", ...(/Chrome/.test(navigator.userAgent) ? { easing: token("--ouro-ease-column") } : {}) });
  // The group sits 37px in and 23px down in its host, so a box measured against the host would be off.
  const tree = (hidden: boolean) => (
    <div style={{ boxSizing: "border-box", width: "100%", height: "100%", padding: "23px 0 0 37px" }}>
      <Resizable>
        <ResizablePanel label="Left" defaultSize={20}>
          Left
        </ResizablePanel>
        <ResizablePanel label="Middle" defaultSize={30} hidden={hidden}>
          Middle
        </ResizablePanel>
        <ResizablePanel label="Right">Right</ResizablePanel>
      </Resizable>
    </div>
  );
  const keyframes = (target: Element) => target.getAnimations().map((a) => (a.effect as KeyframeEffect).getKeyframes().map((frame) => String(frame.transform)));
  /** The one slide a target is running: its from and to, each a distance in px or "none". */
  const slideOf = (target: Element) => {
    const [only, ...rest] = keyframes(target);
    expect(rest).toHaveLength(0);
    return only!.map((frame) => (frame === "none" ? frame : Number(/^translateX\((-?[\d.]+)px\)$/.exec(frame)![1])));
  };
  const lefts = (panels: HTMLElement[]) => panels.map((panel) => panel.getBoundingClientRect().left);

  it("interrupts a panel slide when a remaining handle is resized with the keyboard", async () => {
    const four = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={25} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={25}>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={25}>Three</ResizablePanel>
        <ResizablePanel label="Four">Four</ResizablePanel>
      </Resizable>
    );
    const screen = await render(four(false));
    await settle();
    await screen.rerender(four(true));
    const handle = screen.handles[0]!;
    const slides = () => handle.getAnimations().filter((animation) =>
      (animation.effect as KeyframeEffect).getKeyframes().some((frame) => frame.transform !== undefined),
    );
    expect(slides().length).toBeGreaterThan(0);
    handle.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(slides()).toHaveLength(0);
    expect(handle.hasAttribute("data-ouro-settling")).toBe(false);
  });

  it("does not start a drag when both panels measure zero during a slide", async () => {
    const four = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={25} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={25}>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={25}>Three</ResizablePanel>
        <ResizablePanel label="Four">Four</ResizablePanel>
      </Resizable>
    );
    const screen = await render(four(false));
    await settle();
    await screen.rerender(four(true));
    const handle = screen.handles[0]!;
    expect(handle.getAnimations().some((animation) =>
      (animation.effect as KeyframeEffect).getKeyframes().some((frame) => frame.transform !== undefined),
    )).toBe(true);
    for (const child of screen.group.children) {
      for (const animation of child.getAnimations()) {
        animation.pause();
        animation.currentTime = 120;
      }
    }
    const frames = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    const capture = vi.spyOn(handle, "setPointerCapture");
    for (const panel of [handle.previousElementSibling!, handle.nextElementSibling!]) {
      vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect());
    }
    await act(async () => {
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7 }));
      handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 10 }));
    });
    expect(capture).not.toHaveBeenCalled();
    expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    expect(screen.panels.map((panel) => panel.style.flexGrow.replace(/^var\(--ouro-split-\d+, (.*)\)$/, "$1"))).toEqual(["25", "25", "25", "25"]);
    expect(screen.group.getAttribute("style") ?? "").not.toContain("--ouro-split-");
    expect(handle.hasAttribute("data-ouro-settling")).toBe(true);
    expect(handle.style.translate).not.toBe("");
    frames.mockRestore();
  });

  it("does not start a drag when both neighboring panels have zero size", async () => {
    const screen = await render(
      <Resizable>
        <ResizablePanel label="One" defaultSize={0} collapsible>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={0} collapsible>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={100}>Three</ResizablePanel>
      </Resizable>,
    );
    const handle = screen.handles[0]!;
    const capture = vi.spyOn(handle, "setPointerCapture");
    for (const panel of [handle.previousElementSibling!, handle.nextElementSibling!]) {
      vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1, 200));
    }
    await act(async () => {
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7 }));
      handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 10 }));
    });
    expect(capture).not.toHaveBeenCalled();
    expect(screen.group.hasAttribute("data-ouro-resizing")).toBe(false);
    expect(screen.panels.map((panel) => panel.style.flexGrow.replace(/^var\(--ouro-split-\d+, (.*)\)$/, "$1"))).toEqual(["0", "0", "100"]);
    expect(screen.group.getAttribute("style") ?? "").not.toContain("--ouro-split-");
  });

  it("restores the row after interrupting two simultaneous panel slides", async () => {
    const five = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={20} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={20} hidden={hidden}>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={20}>Three</ResizablePanel>
        <ResizablePanel label="Four" defaultSize={20}>Four</ResizablePanel>
        <ResizablePanel label="Five">Five</ResizablePanel>
      </Resizable>
    );
    const screen = await render(five(false));
    await settle();
    await screen.rerender(five(true));
    expect(screen.group.style.overflow).toBe("clip");
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.group.style.position).toBe("");
    expect(screen.group.style.overflow).toBe("");
  });

  it("keeps the row clipped until each concurrent slide finishes and restores its latest styles on the next slide", async () => {
    const five = (first: boolean, second: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={20} hidden={first}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={20} hidden={second}>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={20}>Three</ResizablePanel>
        <ResizablePanel label="Four" defaultSize={20}>Four</ResizablePanel>
        <ResizablePanel label="Five">Five</ResizablePanel>
      </Resizable>
    );
    const screen = await render(five(false, false));
    await settle();
    const panels = screen.panels;
    const original = Element.prototype.animate;
    const slides: Animation[][] = [];
    let active: Animation[] = [];
    const animate = vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, ...args) {
      const animation = original.apply(this, args);
      animation.pause();
      active.push(animation);
      if (this === panels[0] || this === panels[1]) {
        slides.push(active);
        active = [];
      }
      return animation;
    });
    await screen.rerender(five(true, true));
    expect(slides).toHaveLength(2);
    await act(async () => {
      slides[0]!.forEach((animation) => animation.finish());
      await Promise.resolve();
    });
    expect(screen.group.style.overflow).toBe("clip");
    expect(slides[1]!.some((animation) => animation.playState !== "idle")).toBe(true);
    await act(async () => {
      slides[1]!.forEach((animation) => animation.finish());
      await Promise.resolve();
    });
    expect(screen.group.style.overflow).toBe("");
    expect(getComputedStyle(panels[0]!).display).toBe("none");
    expect(getComputedStyle(panels[1]!).display).toBe("none");
    animate.mockRestore();
    screen.group.style.position = "relative";
    screen.group.style.overflow = "auto";
    await screen.rerender(five(false, true));
    await act(async () => finishSlides(screen.group));
    expect(screen.group.style.position).toBe("relative");
    expect(screen.group.style.overflow).toBe("auto");
  });

  it("cancels each animation of a slide ended by a key press once, when its effect goes too", async () => {
    const three = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={30} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30}>Two</ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>
    );
    const screen = await render(three(false));
    await settle();
    const original = Element.prototype.animate;
    const cancels: ReturnType<typeof vi.spyOn>[] = [];
    const animate = vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, ...args) {
      const animation = original.apply(this, args);
      animation.pause();
      cancels.push(vi.spyOn(animation, "cancel"));
      return animation;
    });
    await screen.rerender(three(true));
    animate.mockRestore();
    expect(cancels.length).toBeGreaterThan(0);
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    await screen.rerender(three(false));
    for (const cancel of cancels) expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("cancels each animation of a slide still running once, when its effect goes", async () => {
    const three = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={30} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30}>Two</ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>
    );
    const screen = await render(three(false));
    await settle();
    const original = Element.prototype.animate;
    const cancels: ReturnType<typeof vi.spyOn>[] = [];
    const animate = vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, ...args) {
      const animation = original.apply(this, args);
      animation.pause();
      cancels.push(vi.spyOn(animation, "cancel"));
      return animation;
    });
    await screen.rerender(three(true));
    animate.mockRestore();
    expect(cancels.length).toBeGreaterThan(0);
    await screen.rerender(three(false));
    for (const cancel of cancels) expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("leaves the finished animations of a panel that slid in alone when its slide arrives", async () => {
    const three = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={30} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30}>Two</ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>
    );
    const screen = await render(three(false));
    await settle();
    await screen.rerender(three(true));
    await expect.poll(() => screen.group.getAnimations({ subtree: true }).length).toBe(0);
    const original = Element.prototype.animate;
    const made: Animation[] = [];
    const cancels: ReturnType<typeof vi.spyOn>[] = [];
    const animate = vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, ...args) {
      const animation = original.apply(this, args);
      made.push(animation);
      cancels.push(vi.spyOn(animation, "cancel"));
      return animation;
    });
    await screen.rerender(three(false));
    animate.mockRestore();
    expect(made.length).toBeGreaterThan(0);
    await expect.poll(() => made.every((a) => a.playState === "finished")).toBe(true);
    await settle();
    for (const cancel of cancels) expect(cancel).not.toHaveBeenCalled();
  });

  it("gives the row back its own position and overflow when a running slide's panel goes", async () => {
    const three = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={30} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30}>Two</ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>
    );
    const screen = await render(three(false));
    await settle();
    const original = Element.prototype.animate;
    const animate = vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, ...args) {
      const animation = original.apply(this, args);
      animation.pause();
      return animation;
    });
    await screen.rerender(three(true));
    animate.mockRestore();
    const row = screen.group;
    expect(row.style.position).toBe("relative");
    await screen.unmount();
    expect(row.style.position).not.toBe("relative");
  });

  it("does not finish a later slide when an interrupted slide's animations settle", async () => {
    const four = (first: boolean, second: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={25} hidden={first}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={25} hidden={second}>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={25}>Three</ResizablePanel>
        <ResizablePanel label="Four">Four</ResizablePanel>
      </Resizable>
    );
    const screen = await render(four(false, false));
    await settle();
    const original = Element.prototype.animate;
    const finishOld: (() => void)[] = [];
    const cancels: ReturnType<typeof vi.spyOn>[] = [];
    const animate = vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, ...args) {
      const animation = original.apply(this, args);
      animation.pause();
      cancels.push(vi.spyOn(animation, "cancel"));
      const finished = new Promise<Animation>((resolve) => finishOld.push(() => resolve(animation)));
      Object.defineProperty(animation, "finished", { value: finished });
      return animation;
    });
    await screen.rerender(four(true, false));
    expect(finishOld.length).toBeGreaterThan(0);
    animate.mockRestore();
    screen.handles[0]!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(getComputedStyle(screen.panels[0]!).display).toBe("none");
    for (const cancel of cancels) expect(cancel).toHaveBeenCalledTimes(1);
    await screen.rerender(four(true, true));
    expect(screen.group.style.overflow).toBe("clip");
    const reads = vi.spyOn(screen.panels[1]!, "getClientRects");
    await act(async () => {
      finishOld.forEach((finish) => finish());
      await Promise.resolve();
    });
    expect(screen.group.style.overflow).toBe("clip");
    expect(screen.panels[1]!.style.position).toBe("absolute");
    expect(reads).not.toHaveBeenCalled();
    for (const cancel of cancels) expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, "rtl"] as const)("catches a handle during a panel slide without a jump in %s", async (dir) => {
    const four = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={25} hidden={hidden}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={25} minSize={25}>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={25}>Three</ResizablePanel>
        <ResizablePanel label="Four">Four</ResizablePanel>
      </Resizable>
    );
    const screen = await render(four(false), dir ? { dir } : {});
    await settle();
    await screen.rerender(four(true));
    const handle = screen.handles[0]!;
    for (const child of screen.group.children) {
      for (const animation of child.getAnimations()) {
        animation.pause();
        animation.currentTime = 120;
      }
    }
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    let downX = 0;
    handle.addEventListener("pointerdown", (event) => { pointerId = event.pointerId; downX = event.clientX; }, { once: true });
    await commands.drag({ from: [x, y], to: [x, y], steps: 0, durationMs: 0, hold: true });
    try {
      expect(handle.getAnimations().filter((animation) =>
        (animation.effect as KeyframeEffect).getKeyframes().some((frame) => frame.transform !== undefined),
      )).toHaveLength(0);
      expect(handle.getBoundingClientRect().left).toBeCloseTo(rect.left, 0);
      let moved = 0;
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointermove", {
          bubbles: true, pointerId, clientX: downX + (dir ? -10 : 10), clientY: y,
        }));
        moved = handle.getBoundingClientRect().left - rect.left;
      });

      expect(moved).toBeCloseTo(dir ? -10 : 10, 0);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it.each([undefined, "rtl"] as const)("keeps a caught handle in place when its slide is wider than its neighboring panels in %s", async (dir) => {
    const four = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={49.8} minSize={0}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={0.2} minSize={0}>Two</ResizablePanel>
        <ResizablePanel label="Three" defaultSize={0.2} minSize={0}>Three</ResizablePanel>
        <ResizablePanel label="Four" defaultSize={49.8} minSize={0} hidden={hidden}>Four</ResizablePanel>
      </Resizable>
    );
    const screen = await render(four(false), dir ? { dir } : {});
    await settle();
    await screen.rerender(four(true));
    const handle = screen.handles[1]!;
    for (const child of screen.group.children) {
      for (const animation of child.getAnimations()) {
        animation.pause();
        animation.currentTime = 120;
      }
    }
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    let pointerId = -1;
    let downX = 0;
    handle.addEventListener("pointerdown", (event) => { pointerId = event.pointerId; downX = event.clientX; }, { once: true });
    await commands.drag({ from: [x, y], to: [x, y], steps: 0, durationMs: 0, hold: true });
    try {
      await act(async () => {
        handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId, clientX: downX, clientY: y }));
      });
      expect(handle.getBoundingClientRect().left).toBeCloseTo(rect.left, 0);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });

  it("slides a panel on the duration and easing it names, a token or a time, and the others with it", async () => {
    const own = (hidden: boolean, duration: string, ease: string) => (
      <div style={{ width: "100%", height: "100%", ["--slide-ms" as string]: "260ms", ["--slide-ease" as string]: "cubic-bezier(0.2, 0, 0, 1)" }}>
        <Resizable>
          <ResizablePanel label="Left" defaultSize={20}>
            Left
          </ResizablePanel>
          <ResizablePanel label="Middle" defaultSize={30} hidden={hidden} slideDuration={duration} slideEase={ease}>
            Middle
          </ResizablePanel>
          <ResizablePanel label="Right">Right</ResizablePanel>
        </Resizable>
      </div>
    );
    const screen = await render(own(false, "var(--slide-ms)", "var(--slide-ease)"));
    await settle();
    const middle = screen.panels[1]!;
    const running = () => middle.getAnimations().filter((a) => a.playState === "running").at(-1)!;
    await screen.rerender(own(true, "var(--slide-ms)", "var(--slide-ease)"));
    expect(running().effect!.getTiming().duration).toBe(260);
    // The others reflow once at the end, so the handle beside the panel is what slides with it.
    expect(middle.nextElementSibling!.getAnimations()[0]!.effect!.getTiming().duration).toBe(260);
    if (/Chrome/.test(navigator.userAgent)) expect(running().effect!.getTiming().easing).toBe("cubic-bezier(0.2, 0, 0, 1)");
    await vi.waitFor(() => expect(getComputedStyle(middle).display).toBe("none"), { timeout: 10_000 });
    await screen.rerender(own(false, "0.3s", "ease"));
    await expect.poll(() => middle.getAnimations().filter((a) => a.playState === "running").map((a) => a.effect!.getTiming().duration)).toEqual([300]);
    await screen.rerender(own(true, "soon", "var(--missing)"));
    expect(running().effect!.getTiming()).toMatchObject({ duration: column() });
    await vi.waitFor(() => expect(getComputedStyle(middle).display).toBe("none"), { timeout: 10_000 });
    // A time with spaces round it still reads; a token with words round it is no token, so the group's own duration holds.
    await screen.rerender(own(false, " 0.3s ", "ease"));
    await expect.poll(() => middle.getAnimations().filter((a) => a.playState === "running").map((a) => a.effect!.getTiming().duration)).toEqual([300]);
    await vi.waitFor(() => expect(middle.getAnimations().every((a) => a.playState === "finished")).toBe(true), { timeout: 10_000 });
    for (const written of ["x var(--slide-ms)", "var(--slide-ms) x", "9ms x", "x 9ms"]) {
      await screen.rerender(own(true, written, "ease"));
      expect(running().effect!.getTiming().duration).toBe(column());
      await vi.waitFor(() => expect(getComputedStyle(middle).display).toBe("none"), { timeout: 10_000 });
      await screen.rerender(own(false, "0.3s", "ease"));
      await vi.waitFor(() => expect(middle.getAnimations().every((a) => a.playState === "finished")).toBe(true), { timeout: 10_000 });
      middle.getAnimations().forEach((a) => a.cancel());
    }
  });

  it("slides on the theme's column tokens unless the panel names its own, and on their values where the theme leaves them out", async () => {
    const themed = (hidden: boolean, tokens: Record<string, string>) => (
      <div style={{ width: "100%", height: "100%", ...tokens }}>
        <Resizable>
          <ResizablePanel label="Left" defaultSize={20}>
            Left
          </ResizablePanel>
          <ResizablePanel label="Middle" defaultSize={30} hidden={hidden}>
            Middle
          </ResizablePanel>
          <ResizablePanel label="Right">Right</ResizablePanel>
        </Resizable>
      </div>
    );
    const chrome = /Chrome/.test(navigator.userAgent);
    for (const [tokens, duration, easing] of [
      [{ "--ouro-duration-column": "260ms", "--ouro-ease-column": "cubic-bezier(0.2, 0, 0, 1)" }, 260, "cubic-bezier(0.2, 0, 0, 1)"],
      [{ "--ouro-duration-column": "initial", "--ouro-ease-column": "initial" }, 200, "cubic-bezier(0.25, 1, 0.5, 1)"],
    ] as const) {
      const screen = await render(themed(false, tokens));
      await settle();
      const [, middle] = screen.panels as [HTMLElement, HTMLElement, HTMLElement];
      await screen.rerender(themed(true, tokens));
      const slide = middle.getAnimations()[0]!.effect!.getTiming();
      expect(slide.duration).toBe(duration);
      if (chrome) expect(slide.easing).toBe(easing);
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    }
  });

  it("slides the hidden panel out from where it was, with the rest following it", async () => {
    const screen = await render(tree(false));
    await settle();
    const [left, middle, right] = screen.panels as [HTMLElement, HTMLElement, HTMLElement];
    const row = screen.group;
    row.style.position = "static";
    const rowBox = row.getBoundingClientRect();
    const was = middle.getBoundingClientRect();
    const before = lefts([left, right]);
    await screen.rerender(tree(true));
    // The row clips while the panel slides out pinned where it was; the others are laid out at once, at their final places.
    expect(row.style.position).toBe("relative");
    expect(row.style.overflow).toBe("clip");
    expect(middle.style.position).toBe("absolute");
    expect(middle.style.zIndex).toBe("1");
    expect(lefts([left])).toEqual([before[0]]);
    expect(right.offsetLeft).toBeLessThan(before[1]! - rowBox.left);
    // The panel goes from where it is to past the row's start; the one before it stays put.
    const [none, away] = slideOf(middle);
    expect(none).toBe("none");
    expect(away).toBeCloseTo(-(was.left - rowBox.left + was.width), 2);
    const animation = middle.getAnimations()[0]!;
    expect(animation.effect!.getTiming()).toMatchObject(timing());
    expect(keyframes(left)).toEqual([]);
    // The one after it is laid out at its final place already, and follows the panel from where it was.
    expect(keyframes(right)).not.toEqual([]);
    await vi.waitFor(() => expect(getComputedStyle(middle).display).toBe("none"), { timeout: 10_000 });
    // Back as it was, with the motion gone.
    expect(row.style.position).toBe("static");
    expect(row.style.overflow).toBe("");
    expect(middle.style.position).toBe("");
    expect(middle.getAnimations()).toHaveLength(0);
    expect(right.getAnimations()).toHaveLength(0);
    expect(lefts([right])[0]).toBeLessThan(before[1]!);
    // Back in, the panel comes from past the start to its place, and the one after it from where it was.
    await settle();
    const hiddenRight = right.getBoundingClientRect().left;
    await screen.rerender(tree(false));
    const [from, to] = slideOf(middle);
    expect(from).toBeCloseTo(-(was.left - rowBox.left + was.width), 2);
    expect(to).toBe("none");
    expect(middle.getAnimations()[0]!.effect!.getTiming()).toMatchObject(timing());
    const [back, there] = slideOf(right);
    expect(Math.abs((back as number) - (hiddenRight - (rowBox.left + right.offsetLeft - row.offsetLeft)))).toBeLessThan(1);
    expect(there).toBe("none");
    expect(keyframes(left)).toEqual([]);
    expect(row.style.overflow).toBe("");
    expect(row.style.position).toBe("static");
    await screen.unmount();
  });

  // 60 starts the panel before the row's middle with its centre past it: the centre, not the start edge, picks the way.
  it.each([25, 60])("slides a hidden panel in the row's second half out toward the row's end, and back from there, at %i percent of the row", async (size) => {
    const side = (hidden: boolean) => (
      <div style={{ width: "100%", height: "100%" }}>
        <Resizable>
          <ResizablePanel label="Main">Main</ResizablePanel>
          <ResizablePanel label="Side" defaultSize={size} hidden={hidden}>
            Side
          </ResizablePanel>
        </Resizable>
      </div>
    );
    const screen = await render(side(false));
    await settle();
    const [, aside] = screen.panels as [HTMLElement, HTMLElement];
    const row = screen.group;
    const rowBox = row.getBoundingClientRect();
    const was = aside.getBoundingClientRect();
    await screen.rerender(side(true));
    const [none, away] = slideOf(aside);
    expect(none).toBe("none");
    expect(away).toBeCloseTo(row.clientWidth - (was.left - rowBox.left), 2);
    expect(away as number).toBeGreaterThan(0);
    await vi.waitFor(() => expect(getComputedStyle(aside).display).toBe("none"), { timeout: 10_000 });
    await settle();
    await screen.rerender(side(false));
    const [from, to] = slideOf(aside);
    expect(from).toBeCloseTo(row.clientWidth - (was.left - rowBox.left), 2);
    expect(to).toBe("none");
    await screen.unmount();
  });

  it("slides the others back in from where the hide left them, even before a frame has passed since it", async () => {
    const screen = await render(tree(false));
    await settle();
    const middle = screen.panels[1] as HTMLElement;
    const right = screen.panels[2] as HTMLElement;
    await screen.rerender(tree(true));
    // Keep the post-hide snapshot until after the return begins.
    const frames = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    try {
      await vi.waitFor(() => expect(getComputedStyle(middle).display).toBe("none"), { timeout: 10_000 });
      await screen.rerender(tree(false));
      const [from, to] = slideOf(middle);
      expect(from).toBeLessThan(0);
      expect(to).toBe("none");
      const [back, there] = slideOf(right);
      expect(Math.abs(back as number)).toBeGreaterThan(1);
      expect(there).toBe("none");
    } finally {
      frames.mockRestore();
    }
    await screen.unmount();
  });

  it("keeps a positioned row where it is while the panel leaves", async () => {
    const screen = await render(tree(false));
    await settle();
    screen.group.style.position = "sticky";
    await screen.rerender(tree(true));
    expect(screen.group.style.position).toBe("sticky");
    expect(screen.group.style.overflow).toBe("clip");
    await screen.unmount();
  });

  it("restores the row and stops the motion when the group goes mid-slide", async () => {
    const screen = await render(tree(false));
    await settle();
    const row = screen.group;
    row.style.overflow = "auto";
    await screen.rerender(tree(true));
    const animations = [...screen.panels, ...screen.handles].flatMap((part) => part.getAnimations());
    expect(animations.length).toBeGreaterThan(1);
    expect(row.style.overflow).toBe("clip");
    await screen.unmount();
    expect(row.style.overflow).toBe("auto");
    expect(row.style.position).toBe("");
    expect(animations.map((a) => a.playState)).toEqual(animations.map(() => "idle"));
  });

  it("shows a panel brought back mid-slide where it belongs, without a second slide", async () => {
    const screen = await render(tree(false));
    await settle();
    await screen.rerender(tree(true));
    const middle = screen.panels[1]!;
    expect(middle.getAnimations().length).toBeGreaterThan(0);
    await screen.rerender(tree(false));
    expect(screen.panels.flatMap((panel) => panel.getAnimations())).toHaveLength(0);
    expect(screen.group.style.overflow).toBe("");
    expect(middle.style.position).toBe("");
    expect(screen.handles).toHaveLength(2);
    await screen.unmount();
  });

  describe("with a slideTravel", () => {
    const settling = (hidden: boolean, travel: string | undefined = "24px", onHidden?: () => void, duration = "2s") => (
      <div style={{ boxSizing: "border-box", width: "100%", height: "100%", ["--travel" as string]: "30px" }}>
        <Resizable>
          <ResizablePanel label="Left" defaultSize={20}>
            Left
          </ResizablePanel>
          <ResizablePanel label="Middle" defaultSize={30} hidden={hidden} slideTravel={travel} slideDuration={duration} onHidden={onHidden}>
            Middle
          </ResizablePanel>
          <ResizablePanel label="Right">Right</ResizablePanel>
        </Resizable>
      </div>
    );
    // Hidden for good: shown first so the panel has a place, then hidden and let run to its end.
    const hideFirst = async (screen: Awaited<ReturnType<typeof render>>, travel = "24px") => {
      await settle();
      await screen.rerender(settling(true, travel));
      const animations = screen.group.getAnimations({ subtree: true });
      animations.forEach((animation) => animation.finish());
      expect(animations.every((animation) => animation.playState === "finished")).toBe(true);
      await expect.poll(() => getComputedStyle(screen.panels[1]!).display).toBe("none");
      await settle();
      return animations.length;
    };
    const frames = (target: Element) => (target.getAnimations()[0]!.effect as KeyframeEffect).getKeyframes();

    it("fades a hiding panel out where it is, with its handle and the one before it staying put", async () => {
      const screen = await render(settling(false));
      await settle();
      const [left, middle] = screen.panels as [HTMLElement, HTMLElement];
      await screen.rerender(settling(true));
      expect(middle.getAnimations()).toHaveLength(1);
      expect(frames(middle).map((frame) => [frame.transform, frame.opacity])).toEqual([[undefined, "1"], ["none", "0"]]);
      expect(middle.style.position).toBe("absolute");
      expect(screen.handles.flatMap((handle) => handle.getAnimations())).toHaveLength(0);
      expect(left.getAnimations()).toHaveLength(0);
      await screen.unmount();
    });

    it("settles a showing panel in from the travel, drawn there from the first frame, and leaves it untouched when it has arrived", async () => {
      const screen = await render(settling(false));
      await hideFirst(screen);
      const middle = screen.panels[1]!;
      await screen.rerender(settling(false));
      // Drawn where it comes in from before the motion's first frame.
      expect(middle.style.transform).toBe("translateX(-24px)");
      expect(middle.style.opacity).toBe("0");
      expect(frames(middle).map((frame) => [frame.transform, frame.opacity])).toEqual([["translateX(-24px)", "0"], ["none", "1"]]);
      expect(screen.handles.flatMap((handle) => handle.getAnimations())).toHaveLength(0);
      screen.group.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
      await expect.poll(() => middle.style.transform + middle.style.opacity).toBe("");
      expect(middle.getAnimations()).toHaveLength(0);
      await screen.unmount();
    });

    it("reads the travel from a token, and a travel that does not read keeps the panel's slide past the row's edge", async () => {
      const screen = await render(settling(false, "var(--travel)"));
      await hideFirst(screen, "var(--travel)");
      await screen.rerender(settling(false, "var(--travel)"));
      expect(frames(screen.panels[1]!)[0]!.transform).toBe("translateX(-30px)");
      await screen.unmount();
      const plain = await render(settling(false, "far"));
      await hideFirst(plain, "far");
      await plain.rerender(settling(false, "far"));
      expect(frames(plain.panels[1]!)[0]!.opacity).toBeUndefined();
      expect(String(frames(plain.panels[1]!)[0]!.transform)).not.toBe("translateX(-24px)");
      await plain.unmount();
    });

    it("draws a hiding panel, and a panel shown without a travel, from their own style", async () => {
      const screen = await render(settling(false));
      await settle();
      await screen.rerender(settling(true));
      expect(screen.panels[1]!.style.opacity).toBe("");
      expect(screen.panels[1]!.style.transform).toBe("");
      await screen.unmount();
      const plain = await render(settling(false, ""));
      await hideFirst(plain, "");
      await plain.rerender(settling(false, ""));
      expect(plain.panels[1]!.getAnimations().length).toBeGreaterThan(0);
      expect(plain.panels[1]!.style.transform).toBe("");
      expect(plain.panels[1]!.style.opacity).toBe("");
      await plain.unmount();
    });

    it("reads a travel written as a bare number", async () => {
      const bare = await render(settling(false, "18"));
      await hideFirst(bare, "18");
      await bare.rerender(settling(false, "18"));
      expect(frames(bare.panels[1]!)[0]!.transform).toBe("translateX(-18px)");
      await bare.unmount();
    });

    it("keeps the panel's own slide for a travel with other text around it", async () => {
      for (const travel of ["x18px", "18pxx", "18em"]) {
        const screen = await render(settling(false, travel));
        expect(await hideFirst(screen, travel)).toBeGreaterThan(1);
        await screen.rerender(settling(false, travel));
        expect(frames(screen.panels[1]!)[0]!.opacity).toBeUndefined();
        await screen.unmount();
      }
    });

    it("tells the app the callback it has now, not the one the panel was hidden with", async () => {
      const first = vi.fn();
      const second = vi.fn();
      const screen = await render(settling(false, "24px", first, "200ms"));
      await settle();
      await screen.rerender(settling(true, "24px", first, "200ms"));
      await screen.rerender(settling(true, "24px", second, "200ms"));
      await vi.waitFor(() => expect(second).toHaveBeenCalledTimes(1), { timeout: 10_000 });
      expect(first).not.toHaveBeenCalled();
      await screen.unmount();
    });

    it("goes back from where the panel is drawn when hidden or shown again mid-move", async () => {
      const screen = await render(settling(false, "24px", undefined, "10s"));
      await hideFirst(screen);
      const middle = screen.panels[1]!;
      await screen.rerender(settling(false, "24px", undefined, "10s"));
      // Wait for the Web Animation to leave pending/t=0 rather than assuming two rAFs advance it on a loaded runner.
      await expect.poll(() => Number(getComputedStyle(middle).opacity)).toBeGreaterThan(0);
      const drawn = getComputedStyle(middle);
      const opacity = Number(drawn.opacity);
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThan(1);
      const transform = drawn.transform;
      await screen.rerender(settling(true, "24px", undefined, "10s"));
      const out = frames(middle);
      expect(Number(out[0]!.opacity)).toBeCloseTo(opacity, 1);
      const x = (value: unknown) => new DOMMatrixReadOnly(String(value)).m41;
      expect(x(out[0]!.transform)).toBeCloseTo(x(transform), 0);
      expect(out[1]!.transform).toBe(out[0]!.transform);
      expect(out[1]!.opacity).toBe("0");
      await expect.poll(() => Number(getComputedStyle(middle).opacity)).toBeLessThan(opacity);
      const fading = Number(getComputedStyle(middle).opacity);
      await screen.rerender(settling(false, "24px", undefined, "10s"));
      const back = frames(middle);
      expect(Number(back[0]!.opacity)).toBeCloseTo(fading, 1);
      expect([back[1]!.transform, back[1]!.opacity]).toEqual(["none", "1"]);
      await screen.unmount();
    });

    it("tells the app once the panel is out of view, and not before its motion out has ended", async () => {
      const hidden = vi.fn();
      const screen = await render(settling(false, "24px", hidden, "200ms"));
      await settle();
      await screen.rerender(settling(true, "24px", hidden, "200ms"));
      expect(hidden).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(hidden).toHaveBeenCalledTimes(1), { timeout: 10_000 });
      await screen.rerender(settling(true, "24px", hidden, "200ms"));
      expect(hidden).toHaveBeenCalledTimes(1);
      await screen.rerender(settling(false, "24px", hidden, "200ms"));
      expect(hidden).toHaveBeenCalledTimes(1);
      await screen.unmount();
    });

    it("tells the app at once when the panel starts hidden, and under reduced motion once it has faded", async () => {
      const first = vi.fn();
      const shown = await render(settling(true, "24px", first));
      expect(first).toHaveBeenCalledTimes(1);
      await shown.unmount();
      vi.spyOn(window, "matchMedia").mockImplementation((media: string) => ({ matches: media === "(prefers-reduced-motion: reduce)", media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList);
      const second = vi.fn();
      const screen = await render(settling(false, "24px", second, "200ms"));
      await settle();
      await screen.rerender(settling(true, "24px", second, "200ms"));
      expect(second).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(second).toHaveBeenCalledTimes(1), { timeout: 10_000 });
      await screen.unmount();
    });
  });

  it("fades, and slides nothing, under reduced motion: the others reflow once, after the panel has faded out", async () => {
    const query = vi.fn((media: string) => ({ matches: media === "(prefers-reduced-motion: reduce)", media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList);
    vi.spyOn(window, "matchMedia").mockImplementation(query);
    const screen = await render(tree(false));
    // Shown from the start, nothing fades in.
    expect(screen.panels.flatMap((panel) => panel.getAnimations())).toHaveLength(0);
    await settle();
    await screen.rerender(tree(true));
    expect(query).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    const fades = screen.panels[1]!.getAnimations();
    expect(fades).toHaveLength(1);
    expect((fades[0]!.effect as KeyframeEffect).getKeyframes().map((k) => k.opacity)).toEqual(["1", "0"]);
    expect((fades[0]!.effect as KeyframeEffect).getKeyframes().some((k) => "transform" in k)).toBe(false);
    expect(screen.group.style.overflow).toBe("");
    // It fades pinned where it was, out of the row's flow, so the others already have its room.
    expect(screen.panels[1]!.style.position).toBe("absolute");
    expect(screen.group.style.position).toBe("relative");
    await expect.poll(() => getComputedStyle(screen.panels[1]!).display).toBe("none");
    expect(screen.group.style.position).not.toBe("relative");
    await screen.rerender(tree(false));
    const back = screen.panels[1]!.getAnimations();
    expect(back).toHaveLength(1);
    expect((back[0]!.effect as KeyframeEffect).getKeyframes().map((k) => k.opacity)).toEqual(["0", "1"]);
    // Hidden again while it fades in, the fade in stops and the fade out is the only one.
    await screen.rerender(tree(true));
    const again = screen.panels[1]!.getAnimations();
    expect(again).toHaveLength(1);
    expect((again[0]!.effect as KeyframeEffect).getKeyframes().map((k) => k.opacity)).toEqual(["1", "0"]);
    expect(back[0]!.playState).toBe("idle");
    const root = getComputedStyle(document.documentElement);
    expect(back[0]!.effect!.getTiming().easing).toBe(root.getPropertyValue("--ouro-ease-out").trim());
    const fast = root.getPropertyValue("--ouro-duration-fast").trim();
    expect(back[0]!.effect!.getTiming().duration).toBe(fast.endsWith("ms") ? parseFloat(fast) : parseFloat(fast) * 1000);
    expect(back[0]!.effect!.getTiming().duration).not.toBe(240);
    await screen.unmount();
    expect(fades[0]!.playState).toBe("idle");
  });

  it("reads the panel's style once for the whole fade, not once for each of its tokens", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((media: string) => ({ matches: media === "(prefers-reduced-motion: reduce)", media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList);
    const screen = await render(tree(false));
    await settle();
    const target = screen.panels[1]!;
    const read = vi.spyOn(window, "getComputedStyle");
    await screen.rerender(tree(true));
    expect(read.mock.calls.filter(([element]) => element === target)).toHaveLength(1);
  });

  it("lets a keepsRoom panel fade out in its room under reduced motion, then reflows the rest, and takes an instant hide at once", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (media: string) => ({ matches: media === "(prefers-reduced-motion: reduce)", media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
    );
    const keeping = (hidden: boolean, instant = false) => (
      <Resizable>
        <ResizablePanel label="Sidebar" defaultSize={25} hidden={hidden} instant={instant} keepsRoom>
          Sidebar
        </ResizablePanel>
        <ResizablePanel label="Stage">Stage</ResizablePanel>
      </Resizable>
    );
    const screen = await render(keeping(false), { width: 400 });
    await settle();
    const stage = screen.panels[1]!;
    const shownStage = Math.round(stage.getBoundingClientRect().width);
    await screen.rerender(keeping(true));
    expect(Math.round(stage.getBoundingClientRect().width)).toBe(shownStage);
    await expect.poll(() => Math.round(stage.getBoundingClientRect().width)).toBe(400);
    await settle();
    await screen.rerender(keeping(false));
    await settle();
    await screen.rerender(keeping(true, true));
    expect(Math.round(stage.getBoundingClientRect().width)).toBe(400);
    await screen.unmount();
  });

  it("leaves a row that is already positioned as it is while a panel fades out under reduced motion", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (media: string) => ({ matches: media === "(prefers-reduced-motion: reduce)", media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
    );
    const screen = await render(tree(false));
    await settle();
    screen.group.style.position = "sticky";
    await screen.rerender(tree(true));
    expect(screen.panels[1]!.getAnimations()).toHaveLength(1);
    expect(screen.group.style.position).toBe("sticky");
    await expect.poll(() => getComputedStyle(screen.panels[1]!).display).toBe("none");
    expect(screen.group.style.position).toBe("sticky");
    await screen.unmount();
  });

  it("brings in a panel that shows as another one hides, from the row's end to the place the other leaves", async () => {
    const swap = (second: boolean) => (
      <div style={{ boxSizing: "border-box", width: "100%", height: "100%", padding: "0 0 0 37px" }}>
        <Resizable>
          <ResizablePanel label="List" defaultSize={40} hidden={second}>
            List
          </ResizablePanel>
          <ResizablePanel label="Stage" hidden={!second}>
            Stage
          </ResizablePanel>
        </Resizable>
      </div>
    );
    const screen = await render(swap(false));
    await settle();
    const [list, stage] = screen.panels as [HTMLElement, HTMLElement];
    const rowBox = screen.group.getBoundingClientRect();
    await screen.rerender(swap(true));
    const [from, to] = slideOf(stage);
    expect(from).toBeCloseTo(screen.group.clientWidth, 2);
    // It ends where the row puts it when the list has gone, which the list no longer holds room for.
    expect(to).toBeCloseTo(-stage.offsetLeft, 0);
    expect(list.getAnimations()).toHaveLength(1);
    await vi.waitFor(() => expect(stage.getAnimations()).toHaveLength(0), { timeout: 10_000 });
    expect(stage.getBoundingClientRect().left).toBeCloseTo(rowBox.left, 0);
    await screen.unmount();
  });

  it("brings in a panel to the place the other leaves when that place is not the row's start", async () => {
    const swap = (second: boolean) => (
      <div style={{ boxSizing: "border-box", width: "100%", height: "100%", padding: "0 0 0 37px" }}>
        <Resizable>
          <ResizablePanel label="Nav" defaultSize={12}>
            Nav
          </ResizablePanel>
          <ResizablePanel label="List" defaultSize={10} hidden={second}>
            List
          </ResizablePanel>
          <ResizablePanel label="Stage" hidden={!second}>
            Stage
          </ResizablePanel>
          <ResizablePanel label="Side" defaultSize={40}>
            Side
          </ResizablePanel>
        </Resizable>
      </div>
    );
    const screen = await render(swap(false));
    await settle();
    const [, list, stage] = screen.panels as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    const leaves = list.getBoundingClientRect().left;
    const rowLeft = screen.group.getBoundingClientRect().left;
    expect(leaves - rowLeft).toBeGreaterThan(20);
    await screen.rerender(swap(true));
    const [, to] = slideOf(stage);
    expect(to).toBeCloseTo(leaves - rowLeft - stage.offsetLeft, 0);
    await vi.waitFor(() => expect(stage.getAnimations()).toHaveLength(0), { timeout: 10_000 });
    await screen.unmount();
  });

  it("hides at once a panel that was not measured, was yielded, or started hidden", async () => {
    // Hidden before the group has reported anything: an observer that never reports makes that so on every run, where a real one
    // reports on its own schedule and a panel it had measured by then would slide out instead.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const early = await render(tree(false));
    await early.rerender(tree(true));
    expect(getComputedStyle(early.panels[1]!).display).toBe("none");
    expect(early.panels.flatMap((panel) => panel.getAnimations())).toHaveLength(0);
    await early.unmount();
    vi.unstubAllGlobals();
    // Out of the row for want of room, so its box is not read.
    const yielded = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="First" defaultSize={40} yieldBelow={500} hidden={hidden}>
          First
        </ResizablePanel>
        <ResizablePanel label="Second">Second</ResizablePanel>
      </Resizable>
    );
    const narrow = await render(yielded(false), { width: 600 });
    await settle();
    narrow.host.style.width = "400px";
    await vi.waitFor(() => expect(getComputedStyle(narrow.panels[0]!).display).toBe("none"), { timeout: 10_000 });
    narrow.host.style.width = "380px";
    await settle();
    await narrow.rerender(yielded(true));
    // It leaves from where it last sat in view, never from the empty box of a panel that was out of the row.
    expect(getComputedStyle(narrow.panels[0]!).display).toBe("none");
    expect(narrow.panels[0]!.getAnimations()).toHaveLength(0);
    await narrow.unmount();
    // Started hidden, then shown: there is no place to slide from, then there is.
    const late = await render(tree(true));
    await settle();
    await late.rerender(tree(false));
    expect(late.panels.flatMap((panel) => panel.getAnimations())).toHaveLength(0);
    await settle();
    await late.rerender(tree(true));
    expect(late.panels[1]!.getAnimations().length).toBeGreaterThan(0);
    await late.unmount();
  });

  it("measures the panel again when the group is resized, and lets go of the group when it hides", async () => {
    const tree2 = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="First" defaultSize={50} hidden={hidden}>
          First
        </ResizablePanel>
        <ResizablePanel label="Second">Second</ResizablePanel>
      </Resizable>
    );
    const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
    const screen = await render(tree2(false), { width: 400 });
    await settle();
    screen.host.style.width = "600px";
    await settle();
    const wide = screen.panels[0]!.getBoundingClientRect().width;
    const calls = disconnect.mock.calls.length;
    await screen.rerender(tree2(true));
    expect(slideOf(screen.panels[0]!)[1]).toBeCloseTo(-wide, 0);
    // The observer that read where the shown panel sits is let go of when it hides.
    expect(disconnect.mock.calls.length).toBeGreaterThan(calls);
    await screen.unmount();
  });

  it("slides the others from where they were when the preference changes from reduced between a hide and the return", async () => {
    let reducedMotion = true;
    vi.spyOn(window, "matchMedia").mockImplementation((media: string) => ({ matches: reducedMotion && media === "(prefers-reduced-motion: reduce)", media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList);
    const view = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="Side" defaultSize={30} hidden={hidden}>
          Side
        </ResizablePanel>
        <ResizablePanel label="Main" defaultSize={70}>
          Main
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 400 });
    await settle();
    await screen.rerender(view(true));
    await vi.waitFor(() => expect(getComputedStyle(screen.panels[0]!).display).toBe("none"), { timeout: 10_000 });
    await settle();
    reducedMotion = false;
    await screen.rerender(view(false));
    const slides = screen.panels[1]!.getAnimations().filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform !== undefined));
    expect(slides).toHaveLength(1);
    const from = String((slides[0]!.effect as KeyframeEffect).getKeyframes()[0]!.transform);
    expect(Number(/^translateX\((-?[\d.]+)px\)$/.exec(from)![1])).toBeLessThan(-50);
    await screen.unmount();
  });

  it("brings in a child the app had not drawn from the row's end, not from a place it never had", async () => {
    const view = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="Side" defaultSize={30} hidden={hidden}>
          Side
        </ResizablePanel>
        <div data-test-harness data-testid="extra" style={{ display: hidden ? "block" : "none", width: 40 }}>
          Extra
        </div>
        <ResizablePanel label="Main" defaultSize={70}>
          Main
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 400 });
    await settle();
    await screen.rerender(view(true));
    const extra = document.querySelector<HTMLElement>("[data-testid=extra]")!;
    const [animation] = extra.getAnimations();
    expect(String((animation!.effect as KeyframeEffect).getKeyframes()[0]!.transform)).toBe(`translateX(${screen.group.clientWidth}px)`);
    await screen.unmount();
  });

  it("leaves a panel still sliding out to its own slide when another one hides", async () => {
    const view = (first: boolean, second: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={20} hidden={first}>
          One
        </ResizablePanel>
        <ResizablePanel label="Two" defaultSize={20} hidden={second}>
          Two
        </ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false, false), { width: 400 });
    await settle();
    const one = screen.panels[0]!;
    await screen.rerender(view(true, false));
    await screen.rerender(view(true, true));
    const slides = one.getAnimations().filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform !== undefined));
    expect(slides.map((a) => (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform)))).toEqual([["none", expect.stringMatching(/^translateX\(-/)]]);
    await screen.unmount();
  });

  it("gives a panel that comes back with another one its own slide only", async () => {
    const pair = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={25} hidden={hidden}>
          One
        </ResizablePanel>
        <ResizablePanel label="Two" defaultSize={25} hidden={hidden}>
          Two
        </ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>
    );
    const screen = await render(pair(false));
    await settle();
    // No frame runs from the hide to the return, as when the two come back before the frame after their slides end: what
    // each slide's end recorded is all the return has, and the other panel was still drawn sliding away then.
    const frame = window.requestAnimationFrame;
    const held: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => held.push(callback);
    try {
      await screen.rerender(pair(true));
      await vi.waitFor(() => expect(screen.panels.slice(0, 2).map((panel) => getComputedStyle(panel).display)).toEqual(["none", "none"]), { timeout: 10_000 });
      await screen.rerender(pair(false));
      expect(screen.panels[0]!.getAnimations()).toHaveLength(1);
      expect(screen.panels[1]!.getAnimations()).toHaveLength(1);
    } finally {
      window.requestAnimationFrame = frame;
    }
    await screen.unmount();
  });

  it("measures a returning panel where it rests, not where its own slide has drawn it", async () => {
    const view = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="List" defaultSize={30} minSize={20} hidden={hidden}>
          List
        </ResizablePanel>
        <ResizablePanel label="Chat" defaultSize={70}>
          Chat
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 860 });
    await settle();
    const list = screen.panels[0]!;
    const width = 0.3 * 843;
    await screen.rerender(view(true));
    await vi.waitFor(() => expect(getComputedStyle(list).display).toBe("none"), { timeout: 10_000 });
    screen.host.style.width = "843px";
    await settle();
    await screen.rerender(view(false));
    const slides = () => list.getAnimations().filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform !== undefined));
    expect(slides()).toHaveLength(1);
    // Held at its first frame, the list is drawn a full slide away while the group observes it.
    slides()[0]!.pause();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await screen.rerender(view(true));
    const out = slides().map((a) => (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform)));
    expect(out.at(-1)![0]).toBe("none");
    expect(Number(/^translateX\((-?[\d.]+)px\)$/.exec(out.at(-1)![1]!)![1])).toBeCloseTo(-width, -1);
    await screen.unmount();
  });

  it("slides the others from where they rest, whatever a slide of their own has drawn them", async () => {
    const view = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="List" defaultSize={30} minSize={20} hidden={hidden}>
          List
        </ResizablePanel>
        <ResizablePanel label="Chat" defaultSize={70}>
          Chat
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 860 });
    await settle();
    const [list, chat] = screen.panels as [HTMLElement, HTMLElement];
    const rested = chat.getBoundingClientRect().left;
    chat.style.transform = "translateX(30px)";
    await screen.rerender(view(true));
    const moves = chat.getAnimations().map((a) => (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform)));
    expect(moves).toHaveLength(1);
    const distance = Number(/^translateX\((-?[\d.]+)px\)$/.exec(moves[0]![0]!)![1]);
    // Laid out beside nothing, the chat fills the group from its left edge.
    expect(distance).toBeCloseTo(rested - screen.group.getBoundingClientRect().left, 0);
    expect(list.style.transform).toBe("");
    await screen.unmount();
  });

  it("brings in a panel that was not drawn before from where it rests, whatever transform it carries", async () => {
    const view = (first: boolean) => (
      <Resizable>
        <ResizablePanel label="One" defaultSize={30} minSize={20} hidden={!first}>
          One
        </ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30} minSize={20} hidden={first}>
          Two
        </ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(true), { width: 860 });
    await settle();
    const two = screen.panels[1]!;
    two.style.transform = "translateX(30px)";
    await screen.rerender(view(false));
    const froms = two.getAnimations().map((a) => (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform)));
    const arrival = froms.find((frames) => frames[0] === `translateX(${screen.group.clientWidth}px)`);
    expect(arrival).toBeDefined();
    const to = Number(/^translateX\((-?[\d.]+)px\)$/.exec(arrival![1]!)![1]);
    // Two lands where the hidden One left, the group's own left edge, so nothing of its own 30px is in the distance.
    expect(to).toBeCloseTo(0, 0);
    await screen.unmount();
  });

  it("measures a sibling's rest place through a stylesheet translation, and ignores a transition or origin with no transform", async () => {
    const style = document.createElement("style");
    style.textContent = '[data-ouro-test-shift="sheet"] { transform: translateX(30px); } [data-ouro-test-shift="none"] { transition: transform 1s; transform-origin: 10px 0; }';
    document.head.append(style);
    const view = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="List" defaultSize={30} minSize={20} hidden={hidden}>
          List
        </ResizablePanel>
        <ResizablePanel label="Chat" defaultSize={70}>
          Chat
        </ResizablePanel>
      </Resizable>
    );
    try {
      for (const [shift, drawn] of [["sheet", 30], ["none", 0]] as const) {
        const screen = await render(view(false), { width: 860 });
        await settle();
        screen.panels[1]!.setAttribute("data-ouro-test-shift", shift);
        const rested = screen.panels[1]!.getBoundingClientRect().left - drawn;
        await screen.rerender(view(true));
        const [move] = screen.panels[1]!.getAnimations().map((a) => String((a.effect as KeyframeEffect).getKeyframes()[0]!.transform));
        expect(Number(/^translateX\((-?[\d.]+)px\)$/.exec(move!)![1]), shift).toBeCloseTo(rested - screen.group.getBoundingClientRect().left, 0);
        await screen.unmount();
      }
    } finally {
      style.remove();
    }
  });

  it("keeps a panel that returns once, after the group narrowed while it was hidden, hit-testable and on screen through its slide", async () => {
    const view = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="List" defaultSize={30} minSize={20} hidden={hidden}>
          <button type="button" data-test-harness style={{ display: "block", width: "100%", height: 40 }}>
            Row
          </button>
        </ResizablePanel>
        <ResizablePanel label="Chat">Chat</ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 860 });
    await settle();
    await screen.rerender(view(true));
    await vi.waitFor(() => expect(getComputedStyle(screen.panels[0]!).display).toBe("none"), { timeout: 10_000 });
    screen.host.style.width = "843px";
    await settle();
    await screen.rerender(view(false));
    const row = screen.panels[0]!.querySelector("button")!;
    const animations = screen.group.getAnimations({ subtree: true });
    expect(animations.length).toBeGreaterThan(0);
    const duration = Math.max(...animations.map((a) => Number(a.effect!.getComputedTiming().endTime)));
    for (const a of animations) a.pause();
    const group = screen.group.getBoundingClientRect();
    for (const at of [0.25, 0.5, 0.95, 1]) {
      for (const a of animations) a.currentTime = duration * at;
      const box = row.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      expect(hit === row || row.contains(hit), `hit-testable at ${at * 100}%`).toBe(true);
      expect(box.right > group.left && box.left < group.right, `on screen at ${at * 100}%`).toBe(true);
    }
    expect(Math.abs(row.getBoundingClientRect().left - screen.panels[0]!.getBoundingClientRect().left)).toBeLessThan(1);
    await screen.unmount();
  });

  it.each([843, 860])("swaps two panels in one render with the group at %ipx after being 860px, with one slide on the returning one", async (width) => {
    const view = (inB: boolean) => (
      <Resizable holdFirst autoSaveId="swap-after-narrowing">
        <ResizablePanel label="List" defaultSize={40} minSize={20} maxSize={100} minPx={288} hidden={inB}>
          <button type="button" data-test-harness style={{ display: "block", width: "100%", height: 40 }}>
            Row
          </button>
        </ResizablePanel>
        <ResizablePanel label="Chat" hidden={!inB}>
          Chat
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 860 });
    await settle();
    await screen.rerender(view(true));
    await vi.waitFor(() => expect(getComputedStyle(screen.panels[0]!).display).toBe("none"), { timeout: 10_000 });
    screen.host.style.width = `${width}px`;
    await settle();
    await screen.rerender(view(false));
    const [list, chat] = screen.panels as [HTMLElement, HTMLElement];
    const row = list.querySelector("button")!;
    const transforms = (target: Element) => target.getAnimations().filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform !== undefined));
    // The returning list has the one slide of its own: another panel's slide must not also move it.
    expect(transforms(list)).toHaveLength(1);
    const animations = [...list.getAnimations(), ...chat.getAnimations()];
    for (const a of animations) a.pause();
    await Promise.all(animations.map((a) => a.ready));
    const group = screen.group.getBoundingClientRect();
    for (const at of [0.25, 0.5, 0.95, 1]) {
      for (const a of animations) a.currentTime = Number(a.effect!.getComputedTiming().endTime) * at;
      const box = row.getBoundingClientRect();
      const left = Math.max(box.left, group.left);
      const right = Math.min(box.right, group.right, innerWidth);
      expect(right - left, `on screen at ${at * 100}%`).toBeGreaterThan(1);
      const hit = document.elementFromPoint((left + right) / 2, box.top + box.height / 2);
      expect(hit === row || row.contains(hit), `hit-testable at ${at * 100}%`).toBe(true);
    }
    await screen.unmount();
  });

  it("gives a returning panel that comes second in the row its own slide only, though the departing one before it ran first", async () => {
    const view = (inB: boolean) => (
      <Resizable holdFirst autoSaveId="swap-reversed-order">
        <ResizablePanel label="Chat" hidden={!inB}>
          Chat
        </ResizablePanel>
        <ResizablePanel label="List" defaultSize={40} minSize={20} maxSize={100} minPx={288} hidden={inB}>
          <button type="button" data-test-harness style={{ display: "block", width: "100%", height: 40 }}>
            Row
          </button>
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 860 });
    await settle();
    await screen.rerender(view(true));
    await vi.waitFor(() => expect(getComputedStyle(screen.panels[1]!).display).toBe("none"), { timeout: 10_000 });
    await screen.rerender(view(false));
    const [chat, list] = screen.panels as [HTMLElement, HTMLElement];
    const row = list.querySelector("button")!;
    const transforms = list.getAnimations().filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform !== undefined));
    expect(transforms).toHaveLength(1);
    const animations = [...list.getAnimations(), ...chat.getAnimations()];
    for (const a of animations) a.pause();
    await Promise.all(animations.map((a) => a.ready));
    const group = screen.group.getBoundingClientRect();
    for (const at of [0.25, 0.5, 0.95, 1]) {
      for (const a of animations) a.currentTime = Number(a.effect!.getComputedTiming().endTime) * at;
      const box = row.getBoundingClientRect();
      const left = Math.max(box.left, group.left);
      const right = Math.min(box.right, group.right, innerWidth);
      expect(right - left, `on screen at ${at * 100}%`).toBeGreaterThan(1);
      const hit = document.elementFromPoint((left + right) / 2, box.top + box.height / 2);
      expect(hit === row || row.contains(hit), `hit-testable at ${at * 100}%`).toBe(true);
    }
    await screen.unmount();
  });

  it("slides a panel whose own return has ended when another hides, while a slide of a third keeps the row active", async () => {
    const view = (showA: boolean, showB: boolean, showC: boolean) => (
      <Resizable>
        <ResizablePanel label="Left" defaultSize={20} hidden={!showB} slideDuration="60s">
          Left
        </ResizablePanel>
        <ResizablePanel label="Mid" defaultSize={20} hidden={!showA} slideDuration="50ms">
          Mid
        </ResizablePanel>
        <ResizablePanel label="Right" hidden={!showC} slideDuration="60s">
          Right
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(true, true, true), { width: 400 });
    await settle();
    const [left, mid] = screen.panels as [HTMLElement, HTMLElement];
    const transforms = (target: Element) => target.getAnimations().filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform !== undefined));
    await screen.rerender(view(false, true, true));
    await vi.waitFor(() => expect(getComputedStyle(mid).display).toBe("none"), { timeout: 10_000 });
    await screen.rerender(view(true, true, false));
    const back = transforms(mid);
    expect(back).toHaveLength(1);
    await back[0]!.finished;
    // The slide forgets its panel a microtask after its animations finish.
    await settle();
    await screen.rerender(view(true, false, false));
    expect(left.style.position).toBe("absolute");
    expect(transforms(mid).filter((a) => a.playState !== "finished")).toHaveLength(1);
    await screen.unmount();
  });

  it("leaves an animation an app put on a returning panel alone, while that panel's own slide replaces a sibling's", async () => {
    const view = (inB: boolean) => (
      <Resizable>
        <ResizablePanel label="List" defaultSize={40} minSize={20} hidden={inB}>
          List
        </ResizablePanel>
        <ResizablePanel label="Chat" hidden={!inB}>
          Chat
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 860 });
    await settle();
    await screen.rerender(view(true));
    await vi.waitFor(() => expect(getComputedStyle(screen.panels[0]!).display).toBe("none"), { timeout: 10_000 });
    const list = screen.panels[0]!;
    const own = list.animate([{ transform: "scale(1)" }, { transform: "scale(1.01)" }], { duration: 60_000 });
    await screen.rerender(view(false));
    expect(own.playState).not.toBe("idle");
    expect(list.getAnimations()).toContain(own);
    own.cancel();
    await screen.unmount();
  });

  it("places a leaving panel from the group's own top, when the group sits below the page's top", async () => {
    const view = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="List" defaultSize={30} minSize={20} hidden={hidden}>
          List
        </ResizablePanel>
        <ResizablePanel label="Chat">Chat</ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false), { width: 860 });
    screen.host.style.paddingTop = "40px";
    await settle();
    await screen.rerender(view(true));
    expect(screen.panels[0]!.style.top).toBe("0px");
    await screen.unmount();
  });

  it("reads no sibling layout on settled re-renders, reading once when hidden changes (#5187)", async () => {
    const view = (hidden: boolean, text: string) => (
      <Resizable>
        <ResizablePanel label="Left" defaultSize={20}>
          Left
        </ResizablePanel>
        <ResizablePanel label="Middle" defaultSize={30} hidden={hidden}>
          {text}
        </ResizablePanel>
        <ResizablePanel label="Right">Right</ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(false, "one"));
    await settle();

    const rects = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    try {
      await screen.rerender(view(false, "two"));
      await screen.rerender(view(false, "three"));
      await settle();
      // Neither unrelated re-render nor the frames after it force layout from useSlide.
      expect(rects).not.toHaveBeenCalled();
    } finally {
      rects.mockRestore();
    }

    // Even with no post-render frame between layout and hiding, the render read captures the pre-hide places.
    const frames = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    try {
      const right = screen.panels[2]!;
      await screen.rerender(view(true, "three"));
      const [dx, to] = slideOf(right);
      expect(Math.abs(dx as number)).toBeGreaterThan(1);
      expect(to).toBe("none");
    } finally {
      frames.mockRestore();
    }
    await screen.unmount();
  });

  it("keeps pre-slide sibling positions when a hiding panel with slideTravel reverses mid-slide (#5187)", async () => {
    const settling = (hidden: boolean) => (
      <Resizable>
        <ResizablePanel label="Left" defaultSize={20}>
          Left
        </ResizablePanel>
        <ResizablePanel label="Middle" defaultSize={30} hidden={hidden} slideTravel="24px" slideDuration="2s">
          Middle
        </ResizablePanel>
        <ResizablePanel label="Right">Right</ResizablePanel>
      </Resizable>
    );
    const screen = await render(settling(false));
    await settle();
    const right = screen.panels[2]!;
    await screen.rerender(settling(true));
    const rightAnim = right.getAnimations()[0]!;
    expect(rightAnim).toBeDefined();
    // Advance the sibling's slide halfway so its live getBoundingClientRect().left differs from its pre-slide place.
    rightAnim.currentTime = 1000;
    await screen.rerender(settling(false));
    expect(right.getAnimations()).toHaveLength(0);
    await screen.unmount();
  });
});

describe("Resizable holdFirst", () => {
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
  // A ResizeObserver attached after render() delivers after Resizable's own observer has recorded the initial length.
  const observed = (element: Element) =>
    act(
      () =>
        new Promise<void>((resolve) => {
          const observer = new ResizeObserver(() => {
            observer.disconnect();
            resolve();
          });
          observer.observe(element);
        }),
    );

  it("keeps the first panel's width when the group narrows, and the second takes the change", async () => {
    const screen = await render(<Editor holdFirst />, { width: 900 });
    await observed(screen.group);
    const [first, second] = widths(screen.panels) as [number, number];
    screen.host.style.width = "600px";
    await expect.poll(() => widths(screen.panels)).toEqual([first, second - 300]);
    await screen.unmount();
  });

  it("never paints the first panel at another width while the group resizes", async () => {
    const screen = await render(<Editor holdFirst />, { width: 900 });
    await observed(screen.group);
    const first = widths(screen.panels)[0]!;
    const seen: number[] = [];
    new ResizeObserver((entries) => {
      // Read at delivery: the group's own observer, made first, has already run, so a stale share is what a frame would paint.
      for (const entry of entries) seen.push(entry.target.getBoundingClientRect().width);
    }).observe(screen.panels[0]!);
    screen.host.style.width = "700px";
    await expect.poll(() => seen.length).toBeGreaterThan(0);
    const afterNarrow = seen.length;
    screen.host.style.width = "900px";
    await expect.poll(() => seen.length).toBeGreaterThan(afterNarrow);
    expect(seen.every((width) => Math.abs(width - first) < 1)).toBe(true);
    await screen.unmount();
  });

  it("still yields the first panel under its yieldBelow when the group narrows while holding it", async () => {
    const screen = await render(
      <Resizable holdFirst>
        <ResizablePanel label="Files" defaultSize={30} minSize={20} maxSize={60} yieldBelow={500}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor">Editor</ResizablePanel>
      </Resizable>,
      { width: 900 },
    );
    await observed(screen.group);
    expect(screen.panels[0]!.hasAttribute("data-yielded")).toBe(false);
    screen.host.style.width = "400px";
    await expect.poll(() => screen.panels[0]!.hasAttribute("data-yielded")).toBe(true);
    await screen.unmount();
  });

  it("keeps the first panel's width across a narrowing past its maxSize and back", async () => {
    const screen = await render(<Editor holdFirst />, { width: 900 });
    await settle();
    const first = widths(screen.panels)[0]!;
    screen.host.style.width = "400px";
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(240, -1);
    screen.host.style.width = "900px";
    await settle();
    expect(widths(screen.panels)[0]).toBe(first);
    await screen.unmount();
  });

  it("keeps the held pixel anchor when maxSize shrinks below the prior anchor size and clamps same-frame resizes to the new maxSize", async () => {
    const view = (maxSize: number) => (
      <Resizable holdFirst>
        <ResizablePanel label="Files" defaultSize={30} minSize={15} maxSize={maxSize}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor">Editor</ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(100), { width: 900 });
    await settle();
    const first = widths(screen.panels)[0]!;
    // Narrow to 300px while maxSize=100: panel stays 270px (90%), recording anchor { size: 90, px: 270 }.
    screen.host.style.width = "300px";
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(first, -1);
    // Shrink maxSize to 60 and resize right after the commit: useLayoutEffect syncs held.current.panels before ResizeObserver fires.
    await screen.rerender(view(60));
    screen.host.style.width = "320px";
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(320 * 0.6, -1);
    // Widening back to 900px restores the original 270px anchor rather than re-anchoring to 60% of 300px.
    screen.host.style.width = "900px";
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(first, 0);
    // Narrow past maxSize=60 again, then raise maxSize to 80 before widening back: anchor must still match Math.min(60, 80).
    screen.host.style.width = "400px";
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(240, -1);
    await screen.rerender(view(80));
    screen.host.style.width = "900px";
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(first, 0);
    await screen.unmount();
  });

  it("re-anchors a size the user commits back to the new maxSize, which a passive clamp to it does not", async () => {
    const view = (maxSize: number) => (
      <Resizable holdFirst>
        <ResizablePanel label="Files" defaultSize={30} minSize={15} maxSize={maxSize}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor">Editor</ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(100), { width: 900 });
    await settle();
    screen.host.style.width = "300px";
    await settle();
    // Anchor { size: 90, px: 270 }; maxSize 60 only clamps it, so widening would still restore 270px.
    await screen.rerender(view(60));
    await settle();
    screen.handles[0]!.focus();
    await userEvent.keyboard("{Home}");
    await userEvent.keyboard("{End}");
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(300 * 0.6, -1);
    // The user's 60% is a new anchor: 180px, not the 270px of the clamped one.
    screen.host.style.width = "900px";
    await settle();
    expect(widths(screen.panels)[0]).toBeCloseTo(180, -1);
    await screen.unmount();
  });

  it("re-anchors a first panel that the second panel's minSize narrowed, instead of restoring the width it had before", async () => {
    const view = (minSize: number) => (
      <Resizable holdFirst>
        <ResizablePanel label="Files" defaultSize={30} minSize={15} maxSize={100}>
          Files
        </ResizablePanel>
        <ResizablePanel label="Editor" minSize={minSize}>
          Editor
        </ResizablePanel>
      </Resizable>
    );
    const screen = await render(view(5), { width: 900 });
    await observed(screen.group);
    screen.host.style.width = "300px";
    // The held 270px is the anchor, recorded as the group narrows.
    await expect.poll(() => Math.abs(widths(screen.panels)[0]! - 270)).toBeLessThanOrEqual(1);
    // The Editor's minSize of 50 then leaves the first panel 50%, a size its own limits did not set.
    await screen.rerender(view(50));
    await expect.poll(() => Math.abs(widths(screen.panels)[0]! - 150)).toBeLessThanOrEqual(1);
    screen.host.style.width = "900px";
    await expect.poll(() => Math.abs(widths(screen.panels)[0]! - 150)).toBeLessThanOrEqual(1);
    await screen.unmount();
  });

  it("scales the panels with the group when there are three", async () => {
    const screen = await render(
      <Resizable holdFirst>
        <ResizablePanel label="One" defaultSize={30}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30}>Two</ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>,
      { width: 900 },
    );
    await observed(screen.group);
    screen.host.style.width = "600px";
    await expect.poll(() => Math.abs(widths(screen.panels)[0]! - 180)).toBeLessThanOrEqual(5);
    await screen.unmount();
  });

  it("scales a dragged three-panel group with its length", async () => {
    const screen = await render(
      <Resizable holdFirst>
        <ResizablePanel label="One" defaultSize={30}>One</ResizablePanel>
        <ResizablePanel label="Two" defaultSize={30}>Two</ResizablePanel>
        <ResizablePanel label="Three">Three</ResizablePanel>
      </Resizable>,
      { width: 900 },
    );
    await observed(screen.group);
    const before = widths(screen.panels)[0]!;
    await dragHandle(screen.handles[0]!, 60, 0);
    await expect.poll(() => widths(screen.panels)[0]!).toBeGreaterThan(before + 30);
    const dragged = widths(screen.panels)[0]!;
    screen.host.style.width = "600px";
    await expect.poll(() => Math.abs(widths(screen.panels)[0]! - (dragged * 600) / 900)).toBeLessThanOrEqual(0.5);
    await screen.unmount();
  });

  it("holds the width a person dragged the first panel to, not the one it had before", async () => {
    const screen = await render(<Editor holdFirst />, { width: 900 });
    await observed(screen.group);
    const [first, second] = widths(screen.panels) as [number, number];
    screen.host.style.width = "800px";
    await expect.poll(() => widths(screen.panels)).toEqual([first, second - 100]);
    await dragHandle(screen.handles[0]!, 50, 0);
    await expect.poll(() => widths(screen.panels)[0]!).toBeGreaterThan(first + 30);
    const dragged = widths(screen.panels)[0]!;
    screen.host.style.width = "700px";
    await expect.poll(() => Math.abs(widths(screen.panels)[0]! - dragged)).toBeLessThanOrEqual(0.5);
    await screen.unmount();
  });

  it("takes focus with no ring from a pointer press when nothing in the page had it, and leaves focus elsewhere where it was", async () => {
    const screen = await render(
      <>
        <button type="button">Before</button>
        <Editor />
      </>,
      { width: 900 },
    );
    const handle = screen.handles[0]!;
    await userEvent.click(handle);
    expect(document.activeElement).toBe(handle);
    expect(handle.matches(":focus-visible")).toBe(false);
    handle.blur();
    const before = screen.host.querySelector("button")!;
    before.focus();
    await userEvent.click(handle);
    expect(document.activeElement).toBe(before);
    await screen.unmount();
  });

  it("leaves no focus on the handle after a pointer release", async () => {
    const screen = await render(<Editor />, { width: 900 });
    screen.handles[0]!.focus();
    await dragHandle(screen.handles[0]!, 40, 0);
    await expect.poll(() => document.activeElement === screen.handles[0]).toBe(false);
    await screen.unmount();
  });
});

describe("sameContent", () => {
  it.each([
    ["the same value", 1, 1, true],
    ["lists of equal numbers", [1, 2], [1, 2], true],
    ["lists of different lengths", [1], [1, 2], false],
    ["a list and a number", [1], 1, false],
    ["lists with different numbers", [1, 2], [1, 3], false],
    ["lists of objects with equal fields", [{ a: 1 }], [{ a: 1 }], true],
    ["objects with a different field value", [{ a: 1 }], [{ a: 2 }], false],
    ["objects with a different number of fields", [{ a: 1 }], [{ a: 1, b: 2 }], false],
    ["objects with different field names", [{ a: 1 }], [{ b: 1 }], false],
    ["an object and null", [{ a: 1 }], [null], false],
    ["null and an object", [null], [{ a: 1 }], false],
    ["an object and a number", [{ a: 1 }], [1], false],
    ["a number and an object", [1], [{ a: 1 }], false],
    ["a number and a list", 1, [1], false],
    ["a text and a list of the same length", "a", ["a"], false],
    ["a list and a text of the same length", ["a"], "a", false],
    ["a number and an empty object", [1], [{}], false],
    ["an empty object and a number", [{}], [1], false],
  ])("compares %s", (_name, a, b, same) => {
    expect(sameContent(a, b)).toBe(same);
  });
});

describe("saved layout subscriptions", () => {
  it("tells only the listeners of the id that saved, and stops once they leave", () => {
    const a = vi.fn();
    const a2 = vi.fn();
    const b = vi.fn();
    const stopA = subscribeSavedText("sub-a", a);
    const stopA2 = subscribeSavedText("sub-a", a2);
    const stopB = subscribeSavedText("sub-b", b);
    notifySavedText("sub-a", "x");
    expect([a.mock.calls.length, a2.mock.calls.length, b.mock.calls.length]).toEqual([1, 1, 0]);
    stopA();
    notifySavedText("sub-a", "y");
    expect([a.mock.calls.length, a2.mock.calls.length]).toEqual([1, 2]);
    expect(cachedSavedText("sub-a")).toBe("y");
    stopA2();
    notifySavedText("sub-a", "z");
    expect([a.mock.calls.length, a2.mock.calls.length]).toEqual([1, 2]);
    stopB();
  });

  it("keeps a saved text while a listener remains and lets it go with the last one", () => {
    const stopOne = subscribeSavedText("sub-keep", vi.fn());
    const stopTwo = subscribeSavedText("sub-keep", vi.fn());
    notifySavedText("sub-keep", "kept");
    stopOne();
    localStorage.removeItem("sub-keep");
    expect(cachedSavedText("sub-keep")).toBe("kept");
    stopTwo();
    expect(cachedSavedText("sub-keep")).toBeNull();
    const stop = subscribeSavedText("sub-keep", vi.fn());
    stop();
    expect(cachedSavedText("sub-keep")).toBeNull();
  });

  it("drops a cached text and calls back when another tab saves, and only while subscribed", () => {
    const listener = vi.fn();
    const stop = subscribeSavedText("sub-tab", listener);
    notifySavedText("sub-tab", "cached");
    listener.mockClear();
    dispatchEvent(new StorageEvent("storage"));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(cachedSavedText("sub-tab")).toBeNull();
    stop();
    dispatchEvent(new StorageEvent("storage"));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("reads again when the storage object is swapped, and keeps nothing when storage is unavailable", () => {
    notifySavedText("sub-swap", "old");
    const swapped = { getItem: () => "fresh" } as unknown as Storage;
    vi.stubGlobal("localStorage", swapped);
    expect(cachedSavedText("sub-swap")).toBe("fresh");
    vi.unstubAllGlobals();
    const blocked = vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(cachedSavedText("sub-blocked")).toBeNull();
    blocked.mockRestore();
  });

  it("watches nothing without an id, and never hears another id's save", () => {
    const listener = vi.fn();
    const stop = subscribeSavedText(undefined, listener);
    notifySavedText("sub-other", "x");
    dispatchEvent(new StorageEvent("storage"));
    expect(listener).not.toHaveBeenCalled();
    expect(cachedSavedText(undefined)).toBeNull();
    stop();
  });
});

describe("Resizable panel renders", () => {
  type Fiber = { type?: unknown; flags: number; child?: Fiber | null; sibling?: Fiber | null };
  /** The panels' fibers as the last commit left them. */
  const fibersOf = (host: Element, type: unknown): Fiber[] => {
    const key = Object.keys(host).find((name) => name.startsWith("__reactContainer$"))!;
    const root = (host as unknown as Record<string, { stateNode: { current: Fiber } }>)[key]!.stateNode.current;
    const found: Fiber[] = [];
    const walk = (fiber: Fiber | null | undefined) => {
      for (let at = fiber; at; at = at.sibling) {
        if (at.type === type) found.push(at);
        walk(at.child);
      }
    };
    walk(root);
    return found;
  };
  const panelFibers = (host: Element) => fibersOf(host, ResizablePanel);
  // React sets PerformedWork on a fiber whose component ran in the commit, and clears it on one that bailed out.
  const rendered = (host: Element) => panelFibers(host).filter((fiber) => (fiber.flags & 1) !== 0).length;

  it("leaves the panels alone when only what the handles read of the group changes", async () => {
    // The same elements each time, so a panel renders again only when its context says so.
    const files = <ResizablePanel label="Files" defaultSize={30}>Files</ResizablePanel>;
    const editor = <ResizablePanel label="Editor">Editor</ResizablePanel>;
    const tree = (handleLabel: string) => (
      <Resizable handleLabel={handleLabel}>
        {files}
        {editor}
      </Resizable>
    );
    const screen = await render(tree("Resize panels"));
    expect(panelFibers(screen.host)).toHaveLength(2);
    // Each panel measures its box when its row is first reported and renders once with it. Our observer joins after theirs, so it is
    // told in the same pass. React commits those renders when its scheduler gets to them, which on a busy runner is more than a frame
    // later (#6321), so a render of our own takes them with it, and the commit under test is the only one left.
    await new Promise<void>((resolve) => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(screen.group);
    });
    await screen.rerender(tree("Resize the panels"));
    await screen.rerender(tree("Resize the sidebar"));
    expect(screen.handles[0]!.getAttribute("aria-label")).toBe("Resize the sidebar");
    expect(rendered(screen.host)).toBe(0);
    await screen.unmount();
  });

  it("renders the group again for a length change only when a panel has a minPx", async () => {
    const frameRendered = async (minPx: number | undefined) => {
      const screen = await render(
        <Resizable>
          <ResizablePanel label="Files" defaultSize={30} minPx={minPx}>Files</ResizablePanel>
          <ResizablePanel label="Editor">Editor</ResizablePanel>
        </Resizable>,
      );
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      screen.host.style.width = "300px";
      await vi.waitFor(() => expect(Math.round(screen.panels[1]!.getBoundingClientRect().width)).toBe(209), { timeout: 10_000 });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const frames = fibersOf(screen.host, ResizableGroupFrame);
      await screen.unmount();
      return frames.some((fiber) => (fiber.flags & 1) !== 0);
    };
    expect(await frameRendered(undefined)).toBe(false);
    expect(await frameRendered(50)).toBe(true);
  });
});
