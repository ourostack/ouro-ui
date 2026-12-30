import { flushSync } from "react-dom";
import { Profiler, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { NavigationRail, type NavigationRailEntry, type NavigationRailProps } from "@/registry/ouro/components/ouro/navigation-rail/navigation-rail";
import { OuroProvider, type OuroLinkComponent } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { isTransparent } from "@/registry/ouro/lib/ouro/testing/color";
import { expectMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { watchLayoutReads } from "@/registry/ouro/lib/ouro/testing/layout-reads";

const roots: Root[] = [];
let mounted: Element[] = [];

/** A router link that never leaves the test page. */
const StayLink: OuroLinkComponent = ({ onClick, ...props }: ComponentProps<OuroLinkComponent>) => (
  <a
    data-router=""
    {...props}
    onClick={(event) => {
      event.preventDefault();
      onClick?.(event);
    }}
  />
);

/** Lets the resize observer report what the first commit laid out, a frame later, and the fit it sets commit. */
const settle = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Renders `node` in a host `height` px tall, as an app's full-height row would hold the rail. */
async function render(node: ReactNode, height = 600) {
  const host = document.createElement("div");
  host.style.height = `${height}px`;
  host.style.display = "flex";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  const wrap = (next: ReactNode) => <OuroProvider linkComponent={StayLink}>{next}</OuroProvider>;
  await act(async () => root.render(wrap(node)));
  await settle();
  return {
    host,
    root,
    rerender: (next: ReactNode) => act(async () => root.render(wrap(next))),
    /** Renders `next` and commits it at once, layout effects included, so no frame (and no resize observer) runs before the caller reads the page. */
    renderNow: (next: ReactNode) => flushSync(() => root.render(wrap(next))),
    get nav() {
      return host.querySelector<HTMLElement>('[data-ouro="navigation-rail"]')!;
    },
    /** Every item on the rail, shown or moved under More. */
    get items() {
      return [...host.querySelectorAll<HTMLElement>('[data-ouro-part="link"], [data-ouro-part="button"]')];
    },
    get shown() {
      return [...host.querySelectorAll<HTMLElement>('[data-ouro-part="link"], [data-ouro-part="button"], [data-ouro-part="more"]')].filter((item) => item.getClientRects().length > 0);
    },
    get more() {
      return host.querySelector<HTMLElement>('[data-ouro-part="more"]');
    },
    get separators() {
      return [...host.querySelectorAll<HTMLElement>('[data-ouro-navigation-rail-entry="separator"]')];
    },
  };
}

const icon = (path: string) => (
  <svg data-icon={path} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M4 4h16v16H4z" />
  </svg>
);

const items: NavigationRailEntry[] = [
  { label: "Activity", href: "/activity", icon: icon("activity"), count: 5 },
  { label: "Chat", href: "/chat", icon: icon("chat"), currentIcon: icon("chat-filled"), paths: ["/people"] },
  { label: "Calendar", href: "/calendar", icon: icon("calendar") },
  { type: "separator" },
  { label: "Files", href: "/files", icon: icon("files") },
  { label: "Notes", href: "/notes", icon: icon("notes") },
];

const labelOf = (item: HTMLElement) => (item.dataset.ouroPart === "more" ? "More" : item.querySelector("[data-ouro-navigation-rail-label]")!.firstChild!.textContent);
const currentLabels = (list: HTMLElement[]) => list.filter((item) => item.getAttribute("aria-current") === "page").map(labelOf);
const token = (name: string) => parseDuration(getComputedStyle(document.documentElement).getPropertyValue(name));

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await page.viewport(1024, 768);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  document.documentElement.removeAttribute("dir");
  await commands.emulateMedia({ reducedMotion: "no-preference", forcedColors: "none" });
});

describe("NavigationRail", () => {
  it("lets labels flow without balancing their lines", async () => {
    const { nav } = await render(<NavigationRail label="Main" items={items} />);
    for (const label of nav.querySelectorAll<HTMLElement>("[data-ouro-navigation-rail-label]")) {
      expect(getComputedStyle(label).textWrap).not.toContain("balance");
    }
  });

  it("is a labelled navigation with a list of links, each named by its label, with the icons hidden", async () => {
    const { nav, items: links } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
    expect(nav.tagName).toBe("NAV");
    await expect.element(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    for (const name of ["Chat", "Calendar", "Files", "Notes"]) await expect.element(page.getByRole("link", { name, exact: true })).toBeVisible();
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/activity", "/chat", "/calendar", "/files", "/notes"]);
    for (const link of links) expect(link.querySelector("svg")!.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(nav.querySelectorAll("ul > li")).toHaveLength(6);
  });

  it("puts the header above the items and the footer below them, at the foot of the height it fills", async () => {
    const { nav, items: links } = await render(
      <NavigationRail
        label="Main"
        items={items}
        header={<span data-test-harness="">Mark</span>}
        footer={
          <button type="button" data-test-harness="">
            Settings
          </button>
        }
      />,
    );
    const header = page.getByText("Mark").element().getBoundingClientRect();
    const footer = page.getByRole("button", { name: "Settings" }).element().getBoundingClientRect();
    expect(header.bottom).toBeLessThanOrEqual(links[0]!.getBoundingClientRect().top);
    expect(footer.top).toBeGreaterThanOrEqual(links.at(-1)!.getBoundingClientRect().bottom);
    expect(nav.getBoundingClientRect().height).toBe(600);
    expect(Math.round(nav.getBoundingClientRect().bottom - footer.bottom)).toBe(8);
  });

  it("fills its container's height and draws no surface of its own", async () => {
    const { nav } = await render(<NavigationRail label="Main" items={items} />, 480);
    expect(nav.getBoundingClientRect().height).toBe(480);
    expect(isTransparent(getComputedStyle(nav).backgroundColor)).toBe(true);
    expect(parseFloat(getComputedStyle(nav).borderInlineEndWidth)).toBe(0);
  });

  it.each([
    ["/activity", "Activity"],
    ["/chat/12", "Chat"],
    ["/people", "Chat"],
    ["/files/a/b", "Files"],
    ["/elsewhere", null],
    [undefined, null],
  ])("marks the item that owns %s", async (path, expected) => {
    const { items: links } = await render(<NavigationRail label="Main" items={items} currentPath={path} />);
    expect(currentLabels(links)).toEqual(expected ? [expected] : []);
    // shadcn/tailwind.css, which shadcn init imports, redefines data-selected: as [data-selected="true"].
    for (const link of links) expect(link.getAttribute("data-selected")).toBe(labelOf(link) === expected ? "true" : null);
  });

  it("lets an item's current flag win over the path", async () => {
    const flagged = items.map((entry) => (entry.type !== "separator" && entry.label === "Notes" ? { ...entry, current: true } : entry));
    const { items: links } = await render(<NavigationRail label="Main" items={flagged} currentPath="/chat" />);
    expect(currentLabels(links)).toEqual(["Notes"]);
  });

  it("draws the current item's currentIcon, and its icon when it has none", async () => {
    const { items: links, rerender } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
    expect(links.map((link) => link.querySelector("svg")!.dataset.icon)).toEqual(["activity", "chat-filled", "calendar", "files", "notes"]);
    await rerender(<NavigationRail label="Main" items={items} currentPath="/calendar" />);
    expect(links.map((link) => link.querySelector("svg")!.dataset.icon)).toEqual(["activity", "chat", "calendar", "files", "notes"]);
  });

  it("shows the current item's bar on the rail's start edge, its label in the foreground colour and its icon in the primary colour", async () => {
    const probe = document.createElement("span");
    probe.style.color = "var(--foreground)";
    probe.style.backgroundColor = "var(--primary)";
    document.body.append(probe);
    mounted.push(probe);
    for (const dir of ["ltr", "rtl"] as const) {
      document.documentElement.dir = dir;
      const { nav, items: links } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
      const bar = links[1]!.querySelector<HTMLElement>('[data-ouro-part="indicator"]')!;
      await expect.poll(() => getComputedStyle(bar).opacity).toBe("1");
      const edge = nav.getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      if (dir === "ltr") expect(box.left).toBe(edge.left);
      else expect(box.right).toBe(edge.right);
      expect(box.width).toBe(3);
      expect(getComputedStyle(bar).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
      expect(getComputedStyle(links[1]!).color).toBe(getComputedStyle(probe).color);
      expect(getComputedStyle(links[1]!.querySelector("[aria-hidden] > svg")!.parentElement!).color).toBe(getComputedStyle(probe).backgroundColor);
      // The other items' bars are hidden.
      expect(getComputedStyle(links[0]!.querySelector('[data-ouro-part="indicator"]')!).opacity).toBe("0");
      await act(async () => roots.pop()!.unmount());
    }
  });

  it("renders an item with onClick and no href as a button, current by its flag, and calls onClick", async () => {
    const onClick = vi.fn();
    const views: NavigationRailEntry[] = [
      { label: "Chat", icon: icon("chat"), onClick, current: true },
      { label: "Calendar", icon: icon("calendar"), onClick },
    ];
    const { items: buttons } = await render(<NavigationRail label="Main" items={views} currentPath="/calendar" />);
    expect(buttons.map((button) => button.tagName)).toEqual(["BUTTON", "BUTTON"]);
    expect(buttons.map((button) => button.getAttribute("type"))).toEqual(["button", "button"]);
    expect(currentLabels(buttons)).toEqual(["Chat"]);
    await userEvent.click(page.getByRole("button", { name: "Calendar" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("calls a link's onClick when it is followed, and goes through the provider's link component", async () => {
    const onClick = vi.fn();
    const { items: links } = await render(<NavigationRail label="Main" items={[{ label: "Chat", href: "/chat", icon: icon("chat"), onClick }]} />);
    expect(links[0]!.hasAttribute("data-router")).toBe(true);
    await userEvent.click(page.getByRole("link", { name: "Chat" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("forwards a ref to the nav and takes layout classes", async () => {
    let element: HTMLElement | null = null;
    const { nav } = await render(<NavigationRail label="Main" items={items} className="w-20" ref={(node) => void (element = node)} />);
    expect(element).toBe(nav);
    expect(nav.getBoundingClientRect().width).toBe(80);
  });

  it("is 68px wide with labels and 56px with hideLabels, with items at least 44px tall", async () => {
    const rail = await render(<NavigationRail label="Main" items={items} />);
    expect(rail.nav.getBoundingClientRect().width).toBe(68);
    for (const link of rail.items) expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(56);
    await rail.rerender(<NavigationRail label="Main" items={items} hideLabels />);
    expect(rail.nav.getBoundingClientRect().width).toBe(56);
    for (const link of rail.items) expect(link.getBoundingClientRect().height).toBe(44);
  });

  it.each([false, true])("keeps hovered items clear of the rail's surface with hideLabels=%s", async (hideLabels) => {
    const rail = await render(<NavigationRail label="Main" items={items} hideLabels={hideLabels} />);
    const item = rail.shown[0]!;
    const surface = item.querySelector<HTMLElement>("[data-ouro-navigation-rail-hover]")!;
    expect(getComputedStyle(surface).opacity).toBe("0");
    await userEvent.hover(item);
    expect(getComputedStyle(surface).opacity).toBe("1");
    const probe = document.createElement("div");
    probe.style.width = "var(--ouro-gap-min)";
    rail.host.append(probe);
    const gap = probe.getBoundingClientRect().width;
    const outer = rail.nav.getBoundingClientRect();
    const box = surface.getBoundingClientRect();
    expect(isTransparent(getComputedStyle(surface).backgroundColor)).toBe(false);
    expect(box.left - outer.left).toBeGreaterThanOrEqual(gap);
    expect(outer.right - box.right).toBeGreaterThanOrEqual(gap);
  });

  it("keeps the rail's own edge under forced colours, with an item drawing none of its own, and the current item's bar in the highlight colour", async () => {
    const { nav, items: links } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
    expect(parseFloat(getComputedStyle(nav).borderTopWidth)).toBe(0);
    expect(parseFloat(getComputedStyle(links[0]!).borderTopWidth)).toBe(0);
    await commands.emulateMedia({ forcedColors: "active" });
    await expect.poll(() => parseFloat(getComputedStyle(nav).borderTopWidth)).toBeGreaterThan(0);
    expect(getComputedStyle(nav).borderTopStyle).toBe("solid");
    expect(parseFloat(getComputedStyle(links[0]!).borderTopWidth)).toBe(0);
    const bar = links[1]!.querySelector<HTMLElement>('[data-ouro-part="indicator"]')!;
    const highlight = document.createElement("span");
    highlight.style.backgroundColor = "Highlight";
    document.body.append(highlight);
    mounted.push(highlight);
    expect(getComputedStyle(bar).backgroundColor).toBe(getComputedStyle(highlight).backgroundColor);
    expect(getComputedStyle(bar).opacity).toBe("1");
  });
});

describe("NavigationRail separators", () => {
  it("draws a rule between groups that screen readers skip", async () => {
    const { separators, items: links } = await render(<NavigationRail label="Main" items={items} />);
    expect(separators).toHaveLength(1);
    expect(separators[0]!.getAttribute("aria-hidden")).toBe("true");
    const rule = separators[0]!.getBoundingClientRect();
    expect(rule.top).toBeGreaterThanOrEqual(links[2]!.getBoundingClientRect().bottom);
    expect(rule.bottom).toBeLessThanOrEqual(links[3]!.getBoundingClientRect().top);
    expect(separators[0]!.firstElementChild!.getBoundingClientRect().height).toBe(1);
  });

  it("hides a separator with no item before it or after it, and all but the first of a run", async () => {
    const entries: NavigationRailEntry[] = [
      { type: "separator" },
      { label: "Chat", href: "/chat", icon: icon("chat") },
      { type: "separator" },
      { type: "separator" },
      { label: "Files", href: "/files", icon: icon("files") },
      { type: "separator" },
    ];
    const { separators, items: links } = await render(<NavigationRail label="Main" items={entries} />);
    expect(separators.map((separator) => separator.getClientRects().length > 0)).toEqual([false, true, false, false]);
    // With no current item, the tab stop is the first item, not the separator before it.
    expect(links.map((link) => link.tabIndex)).toEqual([0, -1]);
  });
});

describe("NavigationRail counts", () => {
  it.each([false, true])("keeps item and More counts clear of their focus rings with hideLabels=%s", async (hideLabels) => {
    const counted: NavigationRailEntry[] = [
      { label: "Activity", href: "/activity", icon: icon("activity"), count: 5 },
      { label: "Chat", href: "/chat", icon: icon("chat"), count: 128 },
      { label: "Calendar", href: "/calendar", icon: icon("calendar"), count: 1 },
      { label: "Files", href: "/files", icon: icon("files"), count: 1 },
      { label: "Notes", href: "/notes", icon: icon("notes"), count: 1 },
      { label: "Tasks", href: "/tasks", icon: icon("tasks"), count: 1 },
    ];
    const rail = await render(<NavigationRail label="Main" items={counted} hideLabels={hideLabels} />, 200);
    const modality = document.documentElement.getAttribute("data-ouro-modality");
    const seen = document.documentElement.getAttribute("data-ouro-input-seen");
    try {
      await pressTab();
      expect(rail.nav.contains(document.activeElement)).toBe(true);
      for (const dir of ["ltr", "rtl"]) {
        rail.host.setAttribute("dir", dir);
        // A new direction measures the rail again, and that commit may move the roving stop, so let it finish before focusing.
        await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        for (const item of [...rail.shown.filter((link) => link.querySelector("[data-ouro-navigation-rail-count]"))]) {
          await act(async () => item.focus());
          const badge = item.querySelector<HTMLElement>("[data-ouro-navigation-rail-count]")!.getBoundingClientRect();
          const box = item.getBoundingClientRect();
          const style = getComputedStyle(item);
          const inset = -parseFloat(style.outlineOffset);
          expect(document.activeElement).toBe(item);
          expect(style.outlineStyle).not.toBe("none");
          expect(badge.top).toBeGreaterThanOrEqual(box.top + inset);
          expect(badge.bottom).toBeLessThanOrEqual(box.bottom - inset);
          expect(badge.left).toBeGreaterThanOrEqual(box.left + inset);
          expect(badge.right).toBeLessThanOrEqual(box.right - inset);
        }
      }
      expect(rail.more).not.toBeNull();
    } finally {
      if (modality === null) document.documentElement.removeAttribute("data-ouro-modality");
      else document.documentElement.setAttribute("data-ouro-modality", modality);
      if (seen === null) document.documentElement.removeAttribute("data-ouro-input-seen");
      else document.documentElement.setAttribute("data-ouro-input-seen", seen);
    }
  });

  it("shows a count on the icon, capped at 99+, and speaks the whole number after the label", async () => {
    const counted: NavigationRailEntry[] = [
      { label: "Activity", href: "/activity", icon: icon("activity"), count: 5 },
      { label: "Chat", href: "/chat", icon: icon("chat"), count: 128 },
      { label: "Calendar", href: "/calendar", icon: icon("calendar"), count: 0 },
      { label: "Files", href: "/files", icon: icon("files"), count: 2.5 },
      { label: "Notes", href: "/notes", icon: icon("notes"), count: -3 },
      { label: "Tasks", href: "/tasks", icon: icon("tasks"), count: 99 },
    ];
    const { items: links } = await render(<NavigationRail label="Main" items={counted} />);
    expect(links.map((link) => link.querySelector("[data-ouro-navigation-rail-count]")?.getAttribute("data-count") ?? null)).toEqual(["5", "99+", null, "2", null, "99"]);
    await expect.element(page.getByRole("link", { name: "Activity, 5 new" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "Chat, 128 new" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "Calendar", exact: true })).toBeVisible();
    expect(links[0]!.querySelector("[data-ouro-navigation-rail-count]")!.textContent).toBe("");
    const badge = links[0]!.querySelector<HTMLElement>("[data-ouro-navigation-rail-count]")!;
    expect(badge.closest('[aria-hidden="true"]')).not.toBeNull();
    // On the icon's top end corner.
    const glyph = links[0]!.querySelector("svg")!.getBoundingClientRect();
    expect(badge.getBoundingClientRect().left).toBeGreaterThan(glyph.left + glyph.width / 2);
    expect(badge.getBoundingClientRect().top).toBeLessThan(glyph.top);
  });

  it("names an item with a count by its words, the label first and the count after, so the name starts with what it shows", async () => {
    for (const hideLabels of [false, true]) {
      const { items: links, more } = await render(<NavigationRail label="Main" items={many} hideLabels={hideLabels} />, 16 + 4 * 56 + 3 * 4);
      // No aria-label to differ from the words it shows: the label, then the spoken count, are its content.
      expect([...links, more!].filter((item) => item.hasAttribute("aria-label"))).toEqual([]);
      await expect.element(page.getByRole("link", { name: "Activity, 3 new", exact: true })).toBeInTheDocument();
      await expect.element(page.getByRole("link", { name: "Chat", exact: true })).toBeInTheDocument();
      await expect.element(page.getByRole("button", { name: "More, 5 new", exact: true })).toBeInTheDocument();
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    }
  });

  it("speaks the count with countLabel", async () => {
    await render(<NavigationRail label="Main" items={items} countLabel="{count} unread" />);
    await expect.element(page.getByRole("link", { name: "Activity, 5 unread" })).toBeVisible();
  });
});

describe("NavigationRail keyboard", () => {
  it("is one tab stop, on the current item, and Up, Down, Home and End move along it, wrapping", async () => {
    const { host } = await render(
      <>
        <button type="button" data-test-harness="">
          Before
        </button>
        <NavigationRail label="Main" items={items} currentPath="/calendar" />
        <button type="button" data-test-harness="">
          After
        </button>
      </>,
    );
    const at = () => (document.activeElement as HTMLElement).querySelector("[data-ouro-navigation-rail-label]")?.firstChild!.textContent ?? document.activeElement!.textContent;
    host.querySelector<HTMLButtonElement>("button")!.focus();
    await pressTab();
    expect(at()).toBe("Calendar");
    // The arrows move focus, and the page does not scroll with them.
    const arrow = new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(arrow);
    expect(arrow.defaultPrevented).toBe(true);
    expect(at()).toBe("Chat");
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{ArrowDown}");
    expect(at()).toBe("Files");
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(at()).toBe("Chat");
    await userEvent.keyboard("{End}");
    expect(at()).toBe("Notes");
    await userEvent.keyboard("{ArrowDown}");
    expect(at()).toBe("Activity");
    await userEvent.keyboard("{ArrowUp}");
    expect(at()).toBe("Notes");
    await userEvent.keyboard("{Home}");
    expect(at()).toBe("Activity");
    await pressTab();
    expect(document.activeElement!.textContent).toBe("After");
    // Back in, the stop is the item focused last.
    await pressTab({ shift: true });
    expect(at()).toBe("Activity");
    expect(host.querySelectorAll('[data-ouro-navigation-rail-stop][tabindex="0"]')).toHaveLength(1);
  });

  it("puts the tab stop on the first item when none is current", async () => {
    const { items: links } = await render(<NavigationRail label="Main" items={items} />);
    expect(links.map((link) => link.tabIndex)).toEqual([0, -1, -1, -1, -1]);
  });

  it("moves the tab stop to the current item when the item focused last goes", async () => {
    const { items: links, rerender } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
    links[4]!.focus();
    await rerender(<NavigationRail label="Main" items={items.slice(0, 5)} currentPath="/chat" />);
    expect(links.slice(0, 4).map((link) => link.tabIndex)).toEqual([-1, 0, -1, -1]);
  });

  it.each(["altKey", "ctrlKey", "metaKey", "shiftKey"] as const)("leaves the arrows to the page with %s held", async (modifier) => {
    // Elsewhere than a Mac, where ⌘ and ⌥ with an arrow are its missing Home, End and Page keys.
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "Windows" } as never);
    const { items: links } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
    links[1]!.focus();
    const event = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true, [modifier]: true });
    links[1]!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(links[1]);
  });

  it("reads ⌘↑ and ⌘↓ as Home and End on a Mac", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "macOS" } as never);
    const { shown } = await render(<NavigationRail label="Main" items={items} />);
    shown[1]!.focus();
    await userEvent.keyboard("{Meta>}{ArrowDown}{/Meta}");
    expect(document.activeElement).toBe(shown.at(-1));
    await userEvent.keyboard("{Meta>}{ArrowUp}{/Meta}");
    expect(document.activeElement).toBe(shown[0]);
  });

  it("leaves other keys, and keys from outside its items, alone", async () => {
    const { items: links, nav } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
    links[1]!.focus();
    const letter = new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true });
    links[1]!.dispatchEvent(letter);
    expect(letter.defaultPrevented).toBe(false);
    const stray = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    nav.querySelector("li")!.dispatchEvent(stray);
    expect(stray.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(links[1]);
  });
});

/** Seven one-line items, 56px each with 4px between them. */
const many: NavigationRailEntry[] = [
  { label: "Activity", href: "/activity", icon: icon("activity"), count: 3 },
  { label: "Chat", href: "/chat", icon: icon("chat") },
  { label: "Calendar", href: "/calendar", icon: icon("calendar") },
  { type: "separator" },
  { label: "Files", href: "/files", icon: icon("files"), count: 4 },
  { label: "Notes", href: "/notes", icon: icon("notes") },
  { type: "separator" },
  { label: "Tasks", onClick: () => {}, icon: icon("tasks"), count: 1 },
  { type: "separator" },
  { label: "Help", href: "/help", icon: icon("help") },
];

describe("NavigationRail overflow", () => {
  it("moves the items that do not fit into More, from the last, and lists them in its menu with their counts", async () => {
    const onClick = vi.fn();
    const entries = many.map((entry) => (entry.type !== "separator" && entry.label === "Tasks" ? { ...entry, onClick } : entry));
    // 16px of padding, then room for four 56px rows and three 4px gaps.
    const { shown, more } = await render(<NavigationRail label="Main" items={entries} />, 16 + 4 * 56 + 3 * 4);
    expect(shown.map(labelOf)).toEqual(["Activity", "Chat", "Calendar", "More"]);
    // One tab stop, on the first item while none is current.
    expect(shown.map((item) => item.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(more!.getBoundingClientRect().bottom).toBeLessThanOrEqual(more!.closest("ul")!.getBoundingClientRect().bottom);
    // The menu's count is the sum of the moved items'.
    expect(more!.querySelector("[data-ouro-navigation-rail-count]")!.getAttribute("data-count")).toBe("5");
    await userEvent.click(page.getByRole("button", { name: "More, 5 new" }));
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();
    const entriesShown = [...menu.element().querySelectorAll('[role="menuitem"], [role="separator"]')].map((node) => (node.getAttribute("role") === "separator" ? "—" : node.textContent));
    expect(entriesShown).toEqual(["Files4, 4 new", "Notes", "—", "Tasks1, 1 new", "—", "Help"]);
    await expect.element(menu.getByRole("menuitem", { name: /^Files\b.*4 new$/ })).toHaveAttribute("href", "/files");
    await userEvent.click(menu.getByRole("menuitem", { name: /^Tasks\b/ }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("keeps the current item on the rail when it would move", async () => {
    // Room for three rows, the separator before Help, More and the gaps between them.
    const { shown, separators } = await render(<NavigationRail label="Main" items={many} currentPath="/help" />, 16 + 4 * 56 + 9 + 4 * 4);
    expect(shown.map(labelOf)).toEqual(["Activity", "Chat", "Help", "More"]);
    expect(currentLabels(shown)).toEqual(["Help"]);
    expect(separators.map((separator) => separator.getClientRects().length > 0)).toEqual([true, false, false]);
  });

  it("keeps only the current item and More when nothing else fits", async () => {
    const { shown, separators } = await render(<NavigationRail label="Main" items={many} currentPath="/notes" />, 16 + 2 * 56 + 4);
    expect(shown.map(labelOf)).toEqual(["Notes", "More"]);
    expect(separators.every((separator) => separator.getClientRects().length === 0)).toBe(true);
  });

  it("marks only the current item's bar selected, never More's, the bar its motion map animates", async () => {
    const { host } = await render(<NavigationRail label="Main" items={many} currentPath="/notes" />, 16 + 2 * 56 + 4);
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).not.toBeNull();
    const bars = [...host.querySelectorAll<HTMLElement>('[data-ouro-part="indicator"]')];
    const marked = bars.filter((bar) => bar.hasAttribute("data-selected"));
    expect(marked).toHaveLength(1);
    expect(marked[0]!.getAttribute("data-selected")).toBe("true");
    expect(marked[0]!.closest('[data-ouro-part="link"], [data-ouro-part="button"]')!.getAttribute("aria-current")).toBe("page");
    expect(host.querySelector('[data-ouro-part="more"] [data-ouro-part="indicator"]')!.hasAttribute("data-selected")).toBe(false);
  });

  it("keeps More's button and items while its menu is open and the rail grows, then closes it with focus on a rail item", async () => {
    const { host, more } = await render(<NavigationRail label="Main" items={many} />, 200);
    const trigger = more!;
    await userEvent.click(trigger);
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();
    const itemCount = menu.element().querySelectorAll('[role="menuitem"]').length;
    host.style.height = "1000px";
    // Wait for the resize to be measured: the open menu keeps its items and its button.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(trigger.isConnected).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(menu.element().querySelectorAll('[role="menuitem"]').length).toBe(itemCount);
    await userEvent.keyboard("{Escape}");
    // Closed, the rail takes the fit the rail has grown to, and focus is on one of its items, never the page.
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement!.getAttribute("data-ouro-navigation-rail-stop")).toBe("0");
  });

  it("hands focus from a closed More to the current item when the rail has grown", async () => {
    const { host, more } = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, 200);
    await userEvent.click(more!);
    await expect.element(page.getByRole("menu")).toBeVisible();
    host.style.height = "1000px";
    await new Promise((resolve) => setTimeout(resolve, 300));
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(document.activeElement!.getAttribute("data-ouro-navigation-rail-stop")).toBe("1");
  });

  it("hands focus that fell to the page while a held menu was open to the current item when the rail has grown", async () => {
    const { host, more } = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, 200);
    await userEvent.click(more!);
    await expect.element(page.getByRole("menu")).toBeVisible();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    host.style.height = "1000px";
    await new Promise((resolve) => setTimeout(resolve, 300));
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(document.activeElement!.getAttribute("data-ouro-navigation-rail-stop")).toBe("1");
  });

  it("leaves focus on an outside control when a held menu closes and the rail has grown", async () => {
    const { host, more } = await render(<><button type="button" data-testid="outside">Outside</button><NavigationRail label="Main" items={many} currentPath="/chat" /></>, 200);
    await userEvent.click(more!);
    await expect.element(page.getByRole("menu")).toBeVisible();
    host.style.height = "1000px";
    await new Promise((resolve) => setTimeout(resolve, 300));
    const outside = document.querySelector<HTMLElement>('[data-testid="outside"]')!;
    outside.focus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(document.activeElement).toBe(outside);
  });

  it("hands focus on a More no menu holds open to the current item when the rail grows", async () => {
    const { host, more } = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, 200);
    more!.focus();
    expect(document.activeElement).toBe(more);
    host.style.height = "1000px";
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(document.activeElement!.getAttribute("data-ouro-navigation-rail-stop")).toBe("1");
  });

  it("leaves focus on the page when the rail grows with no menu held open", async () => {
    const { host } = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, 200);
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    host.style.height = "1000px";
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus on a visible rail item, or on a control outside the rail, when the rail grows", async () => {
    const { host, nav } = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, 200);
    const item = nav.querySelector<HTMLElement>('[data-ouro-navigation-rail-stop="0"]')!;
    item.focus();
    host.style.height = "1000px";
    await expect.poll(() => host.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(document.activeElement).toBe(item);
    const outside = document.createElement("button");
    host.after(outside);
    outside.focus();
    host.style.height = "200px";
    await new Promise((resolve) => setTimeout(resolve, 300));
    host.style.height = "1000px";
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("brings items back from More as the rail grows, and moves them again as it shrinks", async () => {
    const { host, nav } = await render(<NavigationRail label="Main" items={many} />, 200);
    const labels = () => [...nav.querySelectorAll<HTMLElement>("[data-ouro-navigation-rail-stop]")].filter((item) => item.getClientRects().length > 0).map(labelOf);
    expect(labels()).toEqual(["Activity", "Chat", "More"]);
    host.style.height = "1000px";
    await expect.poll(labels).toEqual(["Activity", "Chat", "Calendar", "Files", "Notes", "Tasks", "Help"]);
    expect(nav.querySelector('[data-ouro-part="more"]')).toBeNull();
    host.style.height = "260px";
    await expect.poll(labels).toEqual(["Activity", "Chat", "Calendar", "More"]);
  });

  it("moves along the rail with the arrows from More, and opens its menu with Enter", async () => {
    const { more, items: links } = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, 16 + 4 * 56 + 3 * 4);
    links[1]!.focus();
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(more);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(links[0]);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(more);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(links[2]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(more!.tabIndex).toBe(0);
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menu")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.activeElement).toBe(more);
  });

  it.each(["Enter", " "])("opens More's menu with a fresh press of %j, and not with the rest of a press that chose an item", async (key) => {
    const { more } = await render(<NavigationRail label="Main" items={many} />, 200);
    await act(async () => more!.focus());
    // What reaches More when an item closed the menu as the key went down: the key's repeats, then its release.
    const sends = (type: "keydown" | "keyup", repeat = false) => more!.dispatchEvent(new KeyboardEvent(type, { key, repeat, bubbles: true, cancelable: true }));
    expect(sends("keydown", true)).toBe(false);
    expect(sends("keyup")).toBe(key === "Enter");
    await userEvent.keyboard(`{${key}}`);
    await expect.element(page.getByRole("menu")).toBeVisible();
  });

  it("measures nothing while the app hides it, and fits its items once shown", async () => {
    const { host, nav } = await render(<NavigationRail label="Main" items={many} />, 200);
    const more = nav.querySelector('[data-ouro-part="more"]');
    const moved = () => [...nav.querySelectorAll("li.hidden")].map((entry) => entry.getAttribute("data-ouro-navigation-rail-entry"));
    const before = moved();
    nav.style.display = "none";
    host.style.height = "1000px";
    // The resize observer reports the hidden list a frame later; nothing moves while it is hidden.
    await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(nav.querySelector('[data-ouro-part="more"]')).toBe(more);
    expect(moved()).toEqual(before);
    nav.style.display = "";
    await expect.poll(() => nav.querySelector('[data-ouro-part="more"]')).toBeNull();
  });

  it("fits items that fill the rail exactly, and moves the last one with More when a pixel is missing", async () => {
    const entries: NavigationRailEntry[] = [
      { label: "Activity", href: "/activity", icon: icon("activity") },
      { label: "Chat", href: "/chat", icon: icon("chat") },
      { type: "separator" },
      { label: "Files", href: "/files", icon: icon("files") },
    ];
    // Three 56px rows, the 9px separator and three 4px gaps, under 16px of padding.
    const exact = await render(<NavigationRail label="Main" items={entries} />, 16 + 3 * 56 + 9 + 3 * 4);
    expect(exact.shown.map(labelOf)).toEqual(["Activity", "Chat", "Files"]);
    expect(exact.separators[0]!.getClientRects().length).toBe(1);
    const short = await render(<NavigationRail label="Main" items={entries} />, 16 + 3 * 56 + 9 + 3 * 4 - 1);
    expect(short.shown.map(labelOf)).toEqual(["Activity", "Chat", "More"]);
    expect(short.separators[0]!.getClientRects().length).toBe(0);
  });

  it("counts More's own height in what fits", async () => {
    const four = ["Activity", "Chat", "Calendar", "Files"].map((label) => ({ label, href: `/${label.toLowerCase()}`, icon: icon(label) }));
    // Two rows and More, with 4px to spare: a third row needs 60px.
    const { shown } = await render(<NavigationRail label="Main" items={four} />, 16 + 3 * 56 + 3 * 4);
    expect(shown.map(labelOf)).toEqual(["Activity", "Chat", "More"]);
  });

  it("keeps the current item on the rail when even it does not fit", async () => {
    const four = ["Activity", "Chat", "Calendar"].map((label) => ({ label, href: `/${label.toLowerCase()}`, icon: icon(label) }));
    const { shown } = await render(<NavigationRail label="Main" items={four} currentPath="/activity" />, 16 + 30);
    expect(shown.map(labelOf)).toEqual(["Activity", "More"]);
  });

  it("puts the tab stop back on the current item when the item focused last moves under More, and on More while it is there", async () => {
    const { host, nav, items: links } = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, 1000);
    await act(async () => links[4]!.focus());
    expect(links[4]!.tabIndex).toBe(0);
    host.style.height = "260px";
    await expect.poll(() => links[4]!.getClientRects().length).toBe(0);
    expect(links[1]!.tabIndex).toBe(0);
    const more = nav.querySelector<HTMLElement>('[data-ouro-part="more"]')!;
    await act(async () => more.focus());
    expect(more.tabIndex).toBe(0);
    expect(links[1]!.tabIndex).toBe(-1);
    host.style.height = "1000px";
    await expect.poll(() => nav.querySelector('[data-ouro-part="more"]')).toBeNull();
    expect(links[1]!.tabIndex).toBe(0);
  });

  it("renders nothing to fit with no items", async () => {
    const { nav } = await render(<NavigationRail label="Main" items={[]} />);
    expect(nav.querySelectorAll("li")).toHaveLength(0);
  });
});

describe("NavigationRail fit", () => {
  /** A monospaced font made with fontTools: every character is half an em wide, so no font the machine has changes a label's width. */
  const monoFontUrl = "data:font/ttf;base64,AAEAAAAKAIAAAwAgT1MvMkUARA4AAAEoAAAAYGNtYXAAjgHtAAABkAAAAPJnbHlmYNzXGwAAAowAAAAaaGVhZC9CrdwAAACsAAAANmhoZWEFFgFgAAAA5AAAACRobXR4AfQAMgAAAYgAAAAIbG9jYQAAAA0AAAKEAAAACG1heHAABQAGAAABCAAAACBuYW1l7kyEYgAAAqgAAABvcG9zdAADAAAAAAMYAAAAIAABAAAAAQAAD3/3DF8PPPUAAwPoAAAAAOccNSAAAAAA5xw1IAAyAAABwgK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAH0ADIAMgHCAAEAAAAAAAAAAAAAAAAAAAABAAEAAAADAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwH0AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAfgMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAAB9AAAAAAAMgAAAAIAAAADAAAAFAADAAEAAAAUAAQA3gAAAAQABAABAAAAfv//AAAAIP//AAAAAQAEAAAAAQACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAIAAgACAAAAAAAAAAAADQABADIAAAHCArwAAwAAMyERITIBkP5wArwAAAAAAAAEADYAAQAAAAAAAQAMAAAAAQAAAAAAAgAHAAwAAwABBAkAAQAYABMAAwABBAkAAgAOACtPdXJvUmFpbE1vbm9SZWd1bGFyAE8AdQByAG8AUgBhAGkAbABNAG8AbgBvAFIAZQBnAHUAbABhAHIAAAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
  const monoFace = async (family: string, sizeAdjust: string) => {
    // A blob: URL, which browsers fetch as a font file; a data: URL or buffer may skip the loading event the rail measures on.
    const url = URL.createObjectURL(await (await fetch(monoFontUrl)).blob());
    return { face: new FontFace(family, `url(${url})`, { sizeAdjust } as FontFaceDescriptors), url };
  };

  /** Room for three rows and More, as in the overflow tests. */
  const tight = 16 + 4 * 56 + 3 * 4;
  const withCount = (count: number) => many.map((entry) => (entry.type !== "separator" && entry.label === "Activity" ? { ...entry, count } : entry));
  const renamed = (from: string, to: string) => many.map((entry) => (entry.type !== "separator" && entry.label === from ? { ...entry, label: to } : entry));

  it("lays nothing out when it renders again with only a new count, or with the same items", async () => {
    const rail = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, tight);
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Calendar", "More"]);
    // The resize observer reports the items moved under More a frame later, and measures then, where layout is free.
    const frames = () => act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await frames();
    for (let count = 1; count <= 10; count++) {
      const reads = watchLayoutReads();
      // Commits at once and stops: the commit is what reads nothing. A resize report of the new count's width comes
      // later, after layout, and on a loaded host lands inside an awaited render, where it measures by design.
      rail.renderNow(<NavigationRail label="Main" items={withCount(count)} currentPath="/chat" />);
      reads.stop();
      await frames();
      expect(reads.names()).toEqual([]);
      expect(rail.items[0]!.querySelector("[data-ouro-navigation-rail-count]")!.getAttribute("data-count")).toBe(String(count));
    }
    // A parent that renders again with a new array of the same items, then with a new icon.
    const same = watchLayoutReads();
    rail.renderNow(<NavigationRail label="Main" items={withCount(10).map((entry) => ({ ...entry }))} currentPath="/chat" />);
    same.stop();
    await frames();
    expect(same.names()).toEqual([]);
    const newIcon = watchLayoutReads();
    rail.renderNow(<NavigationRail label="Main" items={withCount(10).map((entry) => (entry.type !== "separator" && entry.label === "Chat" ? { ...entry, icon: icon("chat-new") } : entry))} currentPath="/chat" />);
    newIcon.stop();
    await frames();
    expect(newIcon.names()).toEqual([]);
    expect(rail.items[1]!.querySelector("[data-icon]")!.getAttribute("data-icon")).toBe("chat-new");
  });

  it("lays nothing out when the current item changes, and keeps it shown, at a narrow width too", async () => {
    for (const height of [tight, 16 + 2 * 56 + 4]) {
      const rail = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, height);
      await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      for (const [path, label] of [["/help", "Help"], ["/files", "Files"], ["/chat", "Chat"], ["/notes", "Notes"]] as const) {
        const sizes = () => rail.items.map((item) => `${item.offsetWidth}x${item.offsetHeight}`).join();
        const before = sizes();
        const reads = watchLayoutReads();
        await rail.rerender(<NavigationRail label="Main" items={many} currentPath={path} />);
        reads.stop();
        // The observer measures again only when the current style gives an item another size, as a face with a wider bold does.
        if (sizes() === before) expect(reads.names()).toEqual([]);
        expect(rail.shown.map(labelOf), `${height} ${path}`).toContain(label);
        const list = rail.nav.querySelector("ul")!;
        expect(list.scrollHeight).toBeLessThanOrEqual(list.clientHeight + 1);
        await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
    }
  });

  it("lays nothing out and renders once in its first commit, and paints its fit in its first frame", async () => {
    for (const [height, fits] of [
      [600, true],
      [tight, false],
    ] as const) {
      const rail = await render(null, height);
      let renders = 0;
      const reads = watchLayoutReads();
      rail.renderNow(
        <Profiler id="rail" onRender={() => void renders++}>
          <NavigationRail label="Main" items={many} currentPath="/chat" />
        </Profiler>,
      );
      reads.stop();
      expect(reads.names()).toEqual([]);
      expect(renders).toBe(1);
      expect(rail.more).toBeNull();
      // A resize observer made after the rail's runs after it in the same frame, before paint: what it sees is what the first frame paints.
      const painted = await new Promise<(string | null)[]>((done) => {
        const after = new ResizeObserver(() => {
          after.disconnect();
          done(rail.shown.map(labelOf));
        });
        after.observe(rail.nav.querySelector("ul")!);
      });
      expect(painted).toEqual(fits ? ["Activity", "Chat", "Calendar", "Files", "Notes", "Tasks", "Help"] : ["Activity", "Chat", "Calendar", "More"]);
      await settle();
      if (fits) {
        expect(renders).toBe(1);
        expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Calendar", "Files", "Notes", "Tasks", "Help"]);
      } else {
        expect(renders).toBeGreaterThan(1);
        expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Calendar", "More"]);
      }
    }
  });

  it("fits its overflow right after its first commit, before any resize observer report", async () => {
    let report = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(target: Element) {
          report = () => this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    try {
      const rail = await render(null, tight);
      const reads = watchLayoutReads();
      rail.renderNow(<NavigationRail label="Main" items={many} currentPath="/chat" />);
      reads.stop();
      expect(reads.names()).toEqual([]);
      expect(rail.more).toBeNull();
      await Promise.resolve();
      expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Calendar", "More"]);
      report();
      expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Calendar", "More"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves nothing to measure when it unmounts before its first fit", async () => {
    const host = document.createElement("div");
    host.style.cssText = `height:${tight}px;display:flex;`;
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() => root.render(<NavigationRail label="Main" items={many} currentPath="/chat" />));
    flushSync(() => root.unmount());
    await Promise.resolve();
    expect(host.querySelector('[data-ouro="navigation-rail"]')).toBeNull();
  });

  it("fits again before paint when a label changes", async () => {
    const rail = await render(<NavigationRail label="Main" items={many} />, tight);
    // A label on two lines makes its row 68px tall, so Calendar no longer fits. No frame has passed, so no resize observer has run.
    rail.renderNow(<NavigationRail label="Main" items={renamed("Chat", "Customer support escalations")} />);
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Customer support escalations", "More"]);
  });

  it("fits again before paint when the current item changes, the labels hide, More is renamed or the rail widens", async () => {
    const rail = await render(<NavigationRail label="Main" items={many} currentPath="/chat" />, tight);
    rail.renderNow(<NavigationRail label="Main" items={many} currentPath="/help" />);
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Help", "More"]);
    // 44px rows: Chat fits too.
    rail.renderNow(<NavigationRail label="Main" items={many} currentPath="/help" hideLabels />);
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Help", "More"]);
    rail.renderNow(<NavigationRail label="Main" items={many} currentPath="/help" moreLabel="Everything else" />);
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Help", "More"]);
    const long = renamed("Chat", "Customer support escalations");
    rail.renderNow(<NavigationRail label="Main" items={long} />);
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Customer support escalations", "More"]);
    // Wide enough for the label on one line.
    rail.renderNow(<NavigationRail label="Main" items={long} className="w-80" />);
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Customer support escalations", "Calendar", "More"]);
  });

  it("brings back a hidden item whose label fits one line once the rail widens, though no shown item changes height", async () => {
    const entries = ["Activity", "Chat", "Notes for the team", "Calendar", "Files"].map((label) => ({ label, href: `/${label}`, icon: icon(label) }));
    const rail = await render(
      <div style={{ display: "flex", width: 68 }}>
        <NavigationRail label="Main" items={entries} className="w-full" />
      </div>,
      tight,
    );
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "More"]);
    rail.nav.parentElement!.style.width = "320px";
    await expect.poll(() => rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Notes for the team", "More"]);
  });

  it("measures its labels again when a font loads, so a word the new face makes too wide is set smaller, never cut", async () => {
    // A face 60% wider than the page's, from fonts every system has, loaded only once the rail is drawn in its fallback.
    const face = new FontFace("OuroRailWide", 'local("DejaVu Sans"), local("Helvetica"), local("Arial"), local("Liberation Sans")', { sizeAdjust: "160%" } as FontFaceDescriptors);
    const rail = await render(
      <div lang="zxx" style={{ display: "flex", fontFamily: "OuroRailWide, sans-serif" }}>
        <NavigationRail label="Main" items={[{ label: "Calendar", href: "/calendar", icon: icon("calendar") }]} />
      </div>,
    );
    // A label cut short is drawn again inside a tooltip, so it is found afresh each time.
    const label = () => rail.nav.querySelector<HTMLElement>("[data-ouro-navigation-rail-label]")!;
    expect(label().hasAttribute("data-ouro-navigation-rail-squeezed")).toBe(false);
    // The resize observer's first report comes a frame later; let it pass, so only the font can start a measure.
    await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    document.fonts.add(face);
    try {
      await act(async () => {
        await face.load();
        await document.fonts.ready;
      });
      await expect.poll(() => label().hasAttribute("data-ouro-navigation-rail-squeezed")).toBe(true);
      // Nothing runs past the label's edge, where it would be cut off mid-letter.
      expect(label().scrollWidth).toBeLessThanOrEqual(label().clientWidth);
    } finally {
      document.fonts.delete(face);
    }
  });


  it("brings back a hidden item when a font loads in which its label fits one line, though nothing it observes changes size", async () => {
    // The page's text is the wide face until the narrow one loads. At 11px the hidden two-line label is 99px wide in the wide face and 50px in the narrow one, which fits the 56px column.
    const wide = await monoFace("OuroRailWide", "100%");
    const narrow = await monoFace("OuroRailNarrow", "50%");
    const entries = ["Activity", "Chat", "Notes for the team", "Calendar", "Files"].map((label) => ({ label, href: `/${label}`, icon: icon(label) }));
    document.fonts.add(wide.face);
    try {
      await act(async () => {
        await wide.face.load();
      });
      const rail = await render(
        <div lang="zxx" style={{ display: "flex", fontFamily: "OuroRailNarrow, OuroRailWide" }}>
          <NavigationRail label="Main" items={entries} />
        </div>,
        tight,
      );
      expect(rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "More"]);
      await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      document.fonts.add(narrow.face);
      await expect.poll(() => rail.shown.map(labelOf)).toEqual(["Activity", "Chat", "Notes for the team", "More"]);
    } finally {
      document.fonts.delete(narrow.face);
      document.fonts.delete(wide.face);
      URL.revokeObjectURL(narrow.url);
      URL.revokeObjectURL(wide.url);
    }
  });

  it("keeps its rail when a font loads in a browser whose canvas draws nothing", async () => {
    const rail = await render(<NavigationRail label="Main" items={items} />);
    await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    try {
      await act(async () => {
        document.fonts.dispatchEvent(new Event("loading"));
        await document.fonts.ready;
      });
      expect(rail.nav.querySelector("ul")).not.toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("does not measure again for a font that starts loading and changes no label's width, so an open menu's items stay", async () => {
    const rail = await render(<NavigationRail label="Main" items={items} />);
    const list = rail.nav.querySelector("ul")!;
    await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const report = () => act(async () => {
      document.fonts.dispatchEvent(new Event("loading"));
      await document.fonts.ready;
    });
    const spy = vi.spyOn(HTMLElement.prototype, "getClientRects");
    try {
      await report();
      await report();
      for (const count of [0, 10]) {
        rail.renderNow(<NavigationRail label="Main" items={items.map((entry) => (entry.type !== "separator" && entry.label === "Activity" ? { ...entry, count } : entry))} />);
        await report();
      }
      expect(spy.mock.contexts.filter((element) => element === list)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  it("measures nothing once it is gone, for a font that finishes loading or a size the observer sees", async () => {
    // A face fetched from an address that has none, so the fonts are still loading when the rail goes.
    const face = new FontFace("OuroRailGone", "url(/__ouro-no-such-font.woff2)");
    const rail = await render(<NavigationRail label="Main" items={items} />);
    const rejected: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent | ErrorEvent) => rejected.push("reason" in event ? event.reason : event.error);
    addEventListener("unhandledrejection", onRejection);
    addEventListener("error", onRejection);
    const started = new Promise((done) => document.fonts.addEventListener("loading", done, { once: true }));
    document.fonts.add(face);
    try {
      const loading = face.load().catch(() => "failed");
      await started;
      await act(async () => rail.root.unmount());
      roots.splice(roots.indexOf(rail.root), 1);
      expect(await loading).toBe("failed");
      await document.fonts.ready;
      // A frame or two, for a resize observer left behind to report the removed list.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      expect(rail.host.querySelector("nav")).toBeNull();
      expect(rejected).toEqual([]);
    } finally {
      removeEventListener("unhandledrejection", onRejection);
      removeEventListener("error", onRejection);
      document.fonts.delete(face);
    }
  });


  it("fits again when its width or the text size changes", async () => {
    // Two labels on two lines in a 68px rail, the second moved under More at 68px tall.
    const long = renamed("Chat", "Customer support escalations").map((entry) => (entry.type !== "separator" && entry.label === "Calendar" ? { ...entry, label: "Notes for the team" } : entry));
    const rail = await render(
      <div style={{ display: "flex", width: 68 }}>
        <NavigationRail label="Main" items={long} className="w-full" />
      </div>,
      tight,
    );
    const box = rail.nav.parentElement!;
    expect(rail.shown.map(labelOf)).toEqual(["Activity", "Customer support escalations", "More"]);
    // Wider, each label fits one line: only the shown one tells the rail so, and the hidden one comes back too.
    box.style.width = "320px";
    await expect.poll(() => rail.shown.map(labelOf)).toEqual(["Activity", "Customer support escalations", "Notes for the team", "More"]);
    // 20px text makes each row 70px tall.
    document.documentElement.style.fontSize = "20px";
    try {
      await expect.poll(() => rail.shown.map(labelOf)).toEqual(["Activity", "Customer support escalations", "More"]);
    } finally {
      document.documentElement.style.fontSize = "";
    }
    await expect.poll(() => rail.shown.map(labelOf)).toEqual(["Activity", "Customer support escalations", "Notes for the team", "More"]);
  });

});

describe("NavigationRail labels", () => {
  it("wraps a long label to two lines between words, and gives a label that still does not fit an ellipsis and a tooltip", async () => {
    const long: NavigationRailEntry[] = [
      { label: "Bots and workflows", href: "/bots", icon: icon("bots") },
      { label: "Customer support escalations", href: "/support", icon: icon("support") },
      { label: "Chat", href: "/chat", icon: icon("chat") },
      { label: "Notes for the team and you", href: "/notes", icon: icon("notes") },
    ];
    const { items: links } = await render(<NavigationRail label="Main" items={long} />);
    const lines = (link: HTMLElement) => Math.round(link.querySelector<HTMLElement>("[data-ouro-navigation-rail-label]")!.getBoundingClientRect().height / 14);
    expect(links.map(lines)).toEqual([2, 2, 1, 2]);
    const text = links[0]!.querySelector<HTMLElement>("[data-ouro-navigation-rail-label]")!;
    expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
    await userEvent.hover(page.getByRole("link", { name: "Customer support escalations" }));
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Customer support escalations");
    // Short words, three lines' worth.
    await userEvent.hover(page.getByRole("link", { name: "Notes for the team and you" }));
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Notes for the team and you");
    await userEvent.hover(page.getByRole("link", { name: "Bots and workflows" }));
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')).toBeNull();
  });

  it("gives a label cut by its height alone a tooltip, with every line as narrow as the rail", async () => {
    // Fonts differ in whether line-clamp's ellipsis overflows the width too, so the width reads as fitting here.
    const width = vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) {
      return this.clientWidth;
    });
    await render(<NavigationRail label="Main" items={[{ label: "Notes for the team and you", href: "/notes", icon: icon("notes") }]} />);
    await userEvent.hover(page.getByRole("link", { name: "Notes for the team and you" }));
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Notes for the team and you");
    width.mockRestore();
  });

  it("gives a word too wide for the rail a tooltip", async () => {
    await render(
      <div lang="zxx" style={{ display: "flex" }}>
        <NavigationRail label="Main" items={[{ label: "Supercalifragilistic", href: "/word", icon: icon("word") }]} />
      </div>,
    );
    await userEvent.hover(page.getByRole("link", { name: "Supercalifragilistic" }));
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Supercalifragilistic");
  });

  it("sets a word too wide for the rail a size smaller, whole and centred when it fits there, and never clips it mid-letter", async () => {
    // Words a little wider than the label at its own size; which ones depends on the font, so the test measures.
    const words = ["Customers", "Workspaces", "Developers", "Approvals", "Assistants", "Downloads", "Favourites", "Documents"];
    // A face loads on first use; have it before the rail sizes its words, as the first test in a fresh page would otherwise size them in the fallback.
    await document.fonts.load('10px "Ouro Text"').catch(() => []);
    const { items: links } = await render(
      <div lang="zxx" style={{ display: "flex" }}>
        <NavigationRail label="Main" items={[...words, "Supercalifragilistic", "Supercalifragilistic and more"].map((word) => ({ label: word, href: `/${word}`, icon: icon(word) }))} />
      </div>,
      900,
    );
    const labels = links.map((link) => link.querySelector<HTMLElement>("[data-ouro-navigation-rail-label]")!);
    await document.fonts.ready;
    const room = labels[0]!.clientWidth;
    const widthAt = (word: string, size: string, weight: string) => {
      const context = document.createElement("canvas").getContext("2d")!;
      context.font = `${weight} ${size} ${getComputedStyle(labels[0]!).fontFamily}`;
      return context.measureText(word).width;
    };
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    // The label's size, 11px, and the step below it, 10px.
    const [natural, small] = [0.6875 * rem, 0.625 * rem];
    const squeezed = words.filter((word) => widthAt(word, `${natural}px`, "500") > room && widthAt(word, `${small}px`, "500") < room - 1);
    expect(squeezed.length).toBeGreaterThan(0);
    for (const [index, label] of labels.entries()) {
      const word = label.textContent;
      // Nothing runs past the label's edge, where it would be cut off mid-letter; a word too wide even a size smaller breaks within itself, and the label's pixel of side padding holds the last line's side bearing.
      expect(label.scrollWidth, `"${word}" at ${getComputedStyle(label).fontSize}, ${label.getBoundingClientRect().width}px of ${label.clientWidth}px in ${getComputedStyle(label).fontFamily}`).toBeLessThanOrEqual(label.clientWidth + (word.startsWith("Supercalifragilistic") ? 1 : 0));
      const size = parseFloat(getComputedStyle(label).fontSize);
      if (squeezed.includes(word)) {
        expect(size).toBe(small);
        expect(Math.round(label.getBoundingClientRect().height / 14)).toBe(1);
        const box = label.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect();
        expect(Math.abs(text.left - box.left - (box.right - text.right))).toBeLessThanOrEqual(1);
        await userEvent.hover(links[index]!);
        await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')).toBeNull();
      } else if (word.startsWith("Supercalifragilistic")) {
        // Too wide even then: it breaks within the word, ends in an ellipsis past two lines, and shows whole in a tooltip.
        expect(size).toBe(small);
        await userEvent.hover(links[index]!);
        await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe(word);
      } else if (widthAt(word, `${natural}px`, "500") < room - 1) {
        expect(size).toBe(natural);
      }
    }
  });

  it("with hideLabels, keeps each label as the item's name and shows it in a tooltip toward the page", async () => {
    for (const dir of ["ltr", "rtl"] as const) {
      document.documentElement.dir = dir;
      const { items: links } = await render(<NavigationRail label="Main" items={many} hideLabels />, 16 + 3 * 44 + 2 * 4);
      expect(links[0]!.querySelector<HTMLElement>("[data-ouro-navigation-rail-label]")!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
      // A hidden label is never measured as too wide, so none is set smaller.
      expect(document.querySelector("[data-ouro-navigation-rail-squeezed]")).toBeNull();
      await userEvent.hover(page.getByRole("link", { name: "Chat" }));
      await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Chat");
      expect(document.querySelector('[data-ouro="tooltip"]')!.getAttribute("data-side")).toBe(dir === "ltr" ? "right" : "left");
      await userEvent.hover(page.getByRole("button", { name: "More, 5 new" }));
      await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("More");
      await userEvent.unhover(page.getByRole("button", { name: "More, 5 new" }));
      await act(async () => roots.pop()!.unmount());
    }
  });
});

describe("NavigationRail motion", () => {
  it("grows the new current link's bar and changes its colour at once, and with reduced motion only fades the bar", async () => {
    const { root, items: links } = await render(<NavigationRail label="Main" items={items} currentPath="/chat" />);
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const next = reduced ? "/files" : "/calendar";
      const link = links[reduced ? 3 : 2]!;
      const bar = link.querySelector<HTMLElement>('[data-ouro-part="indicator"]')!;
      // The browser starts a transition only from a style it has already computed.
      void getComputedStyle(link).color;
      void getComputedStyle(bar).scale;
      flushSync(() =>
        root.render(
          <OuroProvider linkComponent={StayLink}>
            <NavigationRail label="Main" items={items} currentPath={next} />
          </OuroProvider>,
        ),
      );
      // The current item's colour is there on the frame it becomes current: nothing eases it.
      expect(link.getAnimations()).toHaveLength(0);
      expect(getComputedStyle(link).transitionProperty.split(", ")).not.toContain("color");
      await Promise.all([
        expectMotion(bar, {
          stem: "navigation-rail",
          state: "data-selected",
          properties: reduced ? { opacity: token("--ouro-duration-fast") } : { opacity: token("--ouro-duration-base"), scale: token("--ouro-duration-base") },
          reduced,
        }),
      ]);
    }
  });

  it("changes a button item's colour at once and grows its bar when it becomes current, and with reduced motion only fades the bar", async () => {
    const views = (current: string): NavigationRailEntry[] => ["Chat", "Calendar", "Files"].map((label) => ({ label, icon: icon(label), onClick: () => {}, current: label === current }));
    const { root, items: buttons } = await render(<NavigationRail label="Main" items={views("Chat")} />);
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const button = buttons[reduced ? 2 : 1]!;
      const bar = button.querySelector<HTMLElement>('[data-ouro-part="indicator"]')!;
      void getComputedStyle(button).color;
      void getComputedStyle(bar).scale;
      flushSync(() =>
        root.render(
          <OuroProvider linkComponent={StayLink}>
            <NavigationRail label="Main" items={views(reduced ? "Files" : "Calendar")} />
          </OuroProvider>,
        ),
      );
      // The current item's colour is there on the frame it becomes current: nothing eases it.
      expect(button.getAnimations()).toHaveLength(0);
      expect(getComputedStyle(button).transitionProperty.split(", ")).not.toContain("color");
      await Promise.all([
        expectMotion(bar, {
          stem: "navigation-rail",
          state: "data-selected",
          properties: reduced ? { opacity: token("--ouro-duration-fast") } : { opacity: token("--ouro-duration-base"), scale: token("--ouro-duration-base") },
          reduced,
        }),
      ]);
    }
  });
});

describe("NavigationRail development messages", () => {
  const example = '<NavigationRail label="Main" items={[{ label: "Chat", href: "/chat", icon: <ChatIcon /> }]} />';
  const chat = { label: "Chat", href: "/chat", icon: icon("chat") };
  it.each([
    ["label", { label: "" }, "label is required; it names the navigation for screen readers", '<NavigationRail label="Main">'],
    ["links", { links: items }, "links is not a prop", example],
    ["pathname", { pathname: "/" }, "pathname is not a prop", "<NavigationRail currentPath={pathname}>"],
    ["value", { value: "chat" }, "value is not a prop; the current item follows the page's path", "<NavigationRail currentPath={pathname}>, or current: true on the item"],
    ["selectedId", { selectedId: "chat" }, "selectedId is not a prop", '{ label: "Chat", onClick: () => setView("chat"), current: view === "chat" }'],
    ["onSelect", { onSelect: () => {} }, "onSelect is not a prop; each item has its own onClick", '{ label: "Chat", onClick: () => setView("chat") }'],
    ["collapsed", { collapsed: true }, "collapsed is not a prop", "<NavigationRail hideLabels>"],
    ["children", { children: "Chat" }, "children are not rendered", example],
    ["countLabel", { countLabel: "new" }, 'countLabel "new" has no {count}, so screen readers never hear the number', 'countLabel="{count} new"'],
    ["badge", { items: [{ ...chat, badge: 3 }] }, 'badge is not an item prop ("Chat")', '{ label: "Chat", count: 3 }'],
    ["activeIcon", { items: [{ ...chat, activeIcon: icon("x") }] }, 'activeIcon and selectedIcon are not item props ("Chat")', '{ label: "Chat", icon: <ChatIcon />, currentIcon: <ChatFilledIcon /> }'],
    ["selectedIcon", { items: [{ type: "separator" }, { ...chat, selectedIcon: icon("x") }] }, 'activeIcon and selectedIcon are not item props ("Chat")', '{ label: "Chat", icon: <ChatIcon />, currentIcon: <ChatFilledIcon /> }'],
  ])("names the fix for %s", async (_name, extra, problem, fix) => {
    const props = { label: "Main", items, ...extra } as unknown as NavigationRailProps;
    const { nav } = await render(<NavigationRail {...props} />);
    expect(warn).toHaveBeenCalledWith(`[ouro-ui] NavigationRail: ${problem}. Fix: ${fix}.`);
    expect(warn).toHaveBeenCalledTimes(1);
    for (const attribute of ["links", "pathname", "value", "selectedid", "collapsed", "badge"]) expect(nav.querySelector(`[${attribute}]`) ?? (nav.hasAttribute(attribute) ? nav : null)).toBeNull();
    expect(nav.textContent).not.toContain("ChatChat");
  });

  it.each([
    ["bg-red-500", 'remove "bg-red-500"; NavigationRail sets its own look from the theme'],
    ["max-sm:hidden", ""],
  ])("checks the className %s", async (className, fix) => {
    await render(<NavigationRail label="Main" items={items} className={className} />);
    if (fix) {
      expect(warn).toHaveBeenCalledWith(`[ouro-ui] NavigationRail: "${className}" sets appearance, and className is for layout only. Fix: ${fix}.`);
    } else {
      expect(warn).not.toHaveBeenCalled();
    }
  });

  it("renders every item and the current one to a string without messages", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const html = renderToString(<NavigationRail label="Main" items={many} currentPath="/chat/12" className="bg-red-500" />);
    expect(html).toContain('data-ouro="navigation-rail"');
    expect(html).toMatch(/aria-current="page"[^>]*>.*Chat/);
    for (const label of ["Activity", "Help", "Tasks"]) expect(html).toContain(`>${label}<`);
    expect(html).not.toContain('data-ouro-part="more"');
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
