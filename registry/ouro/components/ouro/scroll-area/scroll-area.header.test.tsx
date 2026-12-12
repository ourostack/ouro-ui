import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";
import { ScrollArea } from "@/registry/ouro/components/ouro/scroll-area/scroll-area";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "300px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  const area = host.querySelector<HTMLElement>('[data-ouro="scroll-area"]')!;
  return { host, area, viewport: area.firstElementChild as HTMLElement };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const lines = Array.from({ length: 40 }, (_, index) => `Row ${index + 1}`);
const rows = lines.map((line) => (
  <p key={line} style={{ margin: 0, height: 20, lineHeight: "20px" }}>
    {line}
  </p>
));
const header = (props: Partial<Parameters<typeof PaneHeader>[0]> = {}) => <PaneHeader flush title="Inbox" {...props} />;
const paneHeader = (host: Element) => host.querySelector<HTMLElement>('[data-ouro="pane-header"]')!;

describe("ScrollArea header", () => {
  it("holds the header at the top of the scroller, with content scrolling under it from the first frame", async () => {
    const { host, viewport } = await render(<ScrollArea className="h-40" header={header()}>{rows}</ScrollArea>);
    const part = host.querySelector<HTMLElement>('[data-ouro-part="header"]')!;
    expect(getComputedStyle(part).position).toBe("sticky");
    expect(part.getBoundingClientRect().top).toBe(viewport.getBoundingClientRect().top);
    viewport.scrollTop = 200;
    await expect.poll(() => part.getBoundingClientRect().top).toBe(viewport.getBoundingClientRect().top);
    // The content is under the header, not beside it: the scrollable height is the header plus every row.
    expect(viewport.scrollHeight).toBe(part.offsetHeight + 800);
  });

  it("turns a flush PaneHeader to glass once content scrolls under it, and back at the top", async () => {
    const { host, viewport } = await render(<ScrollArea className="h-40" header={header()}>{rows}</ScrollArea>);
    expect(paneHeader(host).hasAttribute("data-scrolled")).toBe(false);
    viewport.scrollTop = 40;
    await expect.poll(() => paneHeader(host).hasAttribute("data-scrolled")).toBe(true);
    expect(getComputedStyle(paneHeader(host)).backdropFilter).toContain("blur");
    viewport.scrollTop = 0;
    await expect.poll(() => paneHeader(host).hasAttribute("data-scrolled")).toBe(false);
  });

  it("lets an explicit scrolled on the header win", async () => {
    const { host, viewport } = await render(<ScrollArea className="h-40" header={header({ scrolled: false })}>{rows}</ScrollArea>);
    viewport.scrollTop = 40;
    await expect.poll(() => viewport.hasAttribute("data-overflow-y-start")).toBe(true);
    expect(paneHeader(host).hasAttribute("data-scrolled")).toBe(false);
  });

  it("holds floating pills the same way, over the content", async () => {
    const { host, viewport } = await render(<ScrollArea className="h-40" header={<PaneHeader floating title="Inbox" actions="New" />}>{rows}</ScrollArea>);
    const part = host.querySelector<HTMLElement>('[data-ouro-part="header"]')!;
    viewport.scrollTop = 100;
    await expect.poll(() => part.getBoundingClientRect().top).toBe(viewport.getBoundingClientRect().top);
    expect(paneHeader(host).hasAttribute("data-floating")).toBe(true);
  });

  it("scrolls focus clear of the header with scroll-padding-top, and drops it with the header", async () => {
    const { host, viewport } = await render(<ScrollArea className="h-40" header={header()}><button type="button" style={{ marginTop: 600 }}>Far</button></ScrollArea>);
    const part = host.querySelector<HTMLElement>('[data-ouro-part="header"]')!;
    await expect.poll(() => viewport.style.scrollPaddingTop).toBe(`${part.offsetHeight}px`);
    host.querySelector("button")!.focus();
    await expect.poll(() => host.querySelector("button")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(part.getBoundingClientRect().bottom);
    const root = roots[roots.length - 1]!;
    await act(async () => root.render(<ScrollArea className="h-40">{rows}</ScrollArea>));
    expect(host.querySelector('[data-ouro-part="header"]')).toBeNull();
    expect(viewport.style.scrollPaddingTop).toBe("");
  });

  it("renders no header part without a header", async () => {
    const { host } = await render(<ScrollArea className="h-40">{rows}</ScrollArea>);
    expect(host.querySelector('[data-ouro-part="header"]')).toBeNull();
  });
});

describe("ScrollArea opaque strip message", () => {
  const frames = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  const strip = (extra: object = {}) => (
    <div style={{ display: "flex", flexDirection: "column", height: 240, ...extra }}>
      <div data-test-harness="" style={{ height: 44, background: "rgb(255, 255, 255)", ...extra }}>Actions</div>
      <ScrollArea className="min-h-0 flex-1" label="List">{rows}</ScrollArea>
    </div>
  );
  const message = '[ouro-ui] ScrollArea: an opaque strip above the area cuts its content off at a hard edge. Fix: <ScrollArea header={<PaneHeader flush title="Inbox" />}>.';

  it("names the header slot when an opaque borderless strip sits above the area in a column", async () => {
    await render(strip());
    await expect.poll(() => warn.mock.calls.some(([text]: unknown[]) => text === message)).toBe(true);
  });

  it.each([
    ["a bordered strip", { borderBottom: "1px solid gray" }],
    ["a translucent strip", { background: "rgba(255, 255, 255, 0.5)" }],
    ["a blurred strip", { backdropFilter: "blur(8px)" }],
    ["a tall block", { height: 200 }],
  ])("is quiet for %s", async (_name, extra) => {
    await render(
      <div style={{ display: "flex", flexDirection: "column", height: 400 }}>
        <div data-test-harness="" style={{ height: 44, background: "rgb(255, 255, 255)", ...extra }}>Actions</div>
        <ScrollArea className="min-h-0 flex-1" label="List">{rows}</ScrollArea>
      </div>,
    );
    await frames();
    expect(warn).not.toHaveBeenCalledWith(message);
  });

  it("is quiet when the area holds its header, or sits outside a column", async () => {
    await render(
      <div style={{ display: "flex", flexDirection: "column", height: 240 }}>
        <div data-test-harness="" style={{ height: 44, background: "rgb(255, 255, 255)" }}>Actions</div>
        <ScrollArea className="min-h-0 flex-1" header={header()}>{rows}</ScrollArea>
      </div>,
    );
    await render(
      <div style={{ display: "flex", flexDirection: "row", height: 240 }}>
        <div data-test-harness="" style={{ width: 300, background: "rgb(255, 255, 255)" }}>Side</div>
        <ScrollArea className="min-h-0 flex-1" label="List">{rows}</ScrollArea>
      </div>,
    );
    await frames();
    expect(warn).not.toHaveBeenCalledWith(message);
  });
});
