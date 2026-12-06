import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toolbar } from "@/registry/ouro/components/ouro/toolbar/toolbar";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "400px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, header: host.querySelector<HTMLElement>('[data-ouro="pane-header"]')! };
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

describe("PaneHeader", () => {
  it("is a header with the title first, the controls after it and the actions pinned to the end", async () => {
    const { header } = await render(<PaneHeader title={<b>Calendar</b>} controls={<button type="button">Today</button>} actions={<button type="button">New</button>} />);
    expect(header.tagName).toBe("HEADER");
    const [title, controls, actions] = [header.querySelector("b")!, header.querySelectorAll("button")[0]!, header.querySelectorAll("button")[1]!].map((element) => element.getBoundingClientRect());
    expect(title!.right).toBeLessThanOrEqual(controls!.left);
    expect(controls!.right).toBeLessThanOrEqual(actions!.left);
    expect(Math.round(actions!.right)).toBe(Math.round(header.getBoundingClientRect().right));
    expect(Math.abs(title!.top + title!.height / 2 - (actions!.top + actions!.height / 2))).toBeLessThan(1);
  });

  it("renders only the slots it is given, with children after the controls", async () => {
    const { header } = await render(<PaneHeader title="Plain">{" more"}</PaneHeader>);
    expect(header.textContent).toBe("Plain more");
    expect(header.querySelector('[data-slot="actions"]')).toBeNull();
  });

  it("forwards a ref, passes attributes through, and its margin is the app's", async () => {
    let element: HTMLElement | null = null;
    const { header } = await render(<PaneHeader title="Ref" className="mb-8" id="top" ref={(node) => void (element = node)} />);
    expect(element).toBe(header);
    expect(header.id).toBe("top");
    expect(getComputedStyle(header).marginBottom).toBe("32px");
  });

  it("names its root pane-header, unless the app names it", async () => {
    const { header } = await render(<PaneHeader title="Named" />);
    expect(header.getAttribute("data-slot")).toBe("pane-header");
    const { header: renamed } = await render(<PaneHeader title="Renamed" data-slot="inbox-header" />);
    expect(renamed.getAttribute("data-slot")).toBe("inbox-header");
  });

  it("keeps a long title inside the row, with the actions still in view", async () => {
    const { header } = await render(<PaneHeader title={<span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{"A very long pane title ".repeat(20)}</span>} actions={<button type="button">New</button>} />);
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  });
});

describe("PaneHeader development messages", () => {
  it.each([
    ["heading", { heading: "Calendar" }, "heading is not a prop", '<PaneHeader title="Calendar" />'],
    ["action", { action: null }, "action is not a prop", "<PaneHeader actions={<Button>New</Button>} />"],
  ])("names the fix for %s", async (_name, props, message, fix) => {
    await render(<PaneHeader {...(props as object)} />);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(`[ouro-ui] PaneHeader: ${message}. Fix: ${fix}.`);
  });

  it("warns once about an appearance class", async () => {
    await render(<PaneHeader title="T" className="bg-red-500" />);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[ouro-ui] PaneHeader: "bg-red-500"'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('remove "bg-red-500"; PaneHeader sets its own look from the theme'));
  });
});

describe("PaneHeader floating", () => {
  it("holds the title and controls in one pill and the actions in another, at the end", async () => {
    const { header } = await render(<PaneHeader floating title={<b>Calendar</b>} controls={<button type="button">Today</button>} actions={<button type="button">New</button>} />);
    const pills = header.querySelectorAll<HTMLElement>(":scope > div");
    expect(pills).toHaveLength(2);
    expect(pills[0]!.querySelector("b")).not.toBeNull();
    expect(pills[0]!.querySelector("button")!.textContent).toBe("Today");
    expect(pills[1]!.querySelector("button")!.textContent).toBe("New");
    expect(pills[0]!.getBoundingClientRect().height).toBe(44);
    expect(pills[1]!.getBoundingClientRect().right).toBeGreaterThan(pills[0]!.getBoundingClientRect().right);
  });

  it("draws a pill for the title, the controls or the children alone, and the actions pill only when there are actions", async () => {
    const only = async (node: ReactNode) => (await render(node)).header.querySelectorAll<HTMLElement>(":scope > div");
    const title = await only(<PaneHeader floating title={<b>Calendar</b>} />);
    expect([...title].map((p) => p.dataset.slot)).toEqual(["pill"]);
    const controls = await only(<PaneHeader floating controls={<button type="button">Today</button>} />);
    expect([...controls].map((p) => p.dataset.slot)).toEqual(["pill"]);
    const children = await only(<PaneHeader floating>Hello</PaneHeader>);
    expect([...children].map((p) => p.dataset.slot)).toEqual(["pill"]);
    const actions = await only(<PaneHeader floating actions={<button type="button">New</button>} />);
    expect([...actions].map((p) => p.dataset.slot)).toEqual(["actions"]);
    const none = await only(<PaneHeader floating />);
    expect(none).toHaveLength(0);
  });

  it("keeps a Toolbar in the actions inside the head as the head narrows then widens again", async () => {
    const items = ["Reply", "Reply all", "Archive", "Delete", "Forward", "Flag"].map((label) => ({ label, hideLabel: true, onClick: () => {} }));
    const { host, header } = await render(
      <PaneHeader floating title={<b style={{ display: "inline-block", width: 300 }}>Inbox</b>} actions={<Toolbar label="Message" size="sm" items={items} menu={[{ label: "Print", onClick: () => {} }]} />} />,
    );
    for (const width of [900, 360, 610]) {
      host.style.width = `${width}px`;
      const actions = header.querySelector<HTMLElement>("[data-slot=actions]")!;
      await vi.waitFor(() => {
        const edge = header.getBoundingClientRect().right;
        expect(actions.getBoundingClientRect().right).toBeLessThanOrEqual(edge + 0.5);
        expect(Math.max(...[...actions.querySelectorAll("button")].map((b) => b.getBoundingClientRect().right))).toBeLessThanOrEqual(edge + 0.5);
      }, { timeout: 10_000 });
    }
  });
});
