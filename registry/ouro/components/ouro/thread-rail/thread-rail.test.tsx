import { useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { ThreadRail, type ThreadRailProps } from "@/registry/ouro/components/ouro/thread-rail/thread-rail";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pageCss } from "@/registry/ouro/lib/ouro/testing/page-css";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "360px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get rail() {
      return host.querySelector<HTMLElement>('[data-ouro="thread-rail"]')!;
    },
    get close() {
      return host.querySelector<HTMLButtonElement>('[data-ouro-part="close"]')!;
    },
  };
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

const noop = () => {};

/** A button that opens the rail, another control elsewhere on the page, and the rail while `open`. */
function Frame({
  open,
  onOpen = noop,
  onClose = noop,
  returnFocus,
}: {
  open: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  returnFocus?: RefObject<HTMLElement | null> | undefined;
}) {
  return (
    <>
      <button type="button" data-test-back="">
        Back
      </button>
      <button type="button" data-test-harness="" onClick={onOpen}>
        Show thread
      </button>
      <button type="button" data-test-elsewhere="">
        Elsewhere
      </button>
      {open && (
        <ThreadRail label="Thread" title="Replies" returnFocus={returnFocus} onClose={onClose}>
          <Button variant="plain">Reply</Button>
        </ThreadRail>
      )}
    </>
  );
}

/** Frame with its own open state: the rail closes when it asks to. */
function Stateful({ returnFocus }: { returnFocus?: RefObject<HTMLElement | null> | undefined }) {
  const [open, setOpen] = useState(false);
  return <Frame open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} returnFocus={returnFocus} />;
}

describe("ThreadRail", () => {
  it("keeps the replies surface clear of a bordered composer", async () => {
    const { rail } = await render(
      <div style={{ height: 520 }}>
        <ThreadRail label="Thread" autoFocus={false} onClose={noop}>
          <MessageList label="Replies" className="min-h-0 flex-1"><div>Reply</div></MessageList>
          <div data-test-composer="" className="border-t border-border p-2"><Composer label="Reply in thread" onSend={noop} /></div>
        </ThreadRail>
      </div>,
    );
    const list = rail.querySelector<HTMLElement>('[data-ouro="message-list"]')!;
    const composer = rail.querySelector<HTMLElement>("[data-test-composer]")!;
    const step = document.createElement("span");
    step.style.cssText = "position:absolute;visibility:hidden;width:calc(var(--spacing, 0.25rem) * 0.5)";
    rail.append(step);
    const minimum = step.getBoundingClientRect().width;
    step.remove();
    expect(composer.getBoundingClientRect().top - list.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(minimum - 0.1);
  });

  it.each(["ltr", "rtl"])("keeps the rail's surface continuous along the conversation edge in %s", async (direction) => {
    const root = document.documentElement;
    const previous = root.dir;
    root.dir = direction;
    try {
      const { rail } = await render(
        <ThreadRail label="Thread" autoFocus={false} onClose={noop}>
          <div data-test-scroller="" style={{ height: 200, background: "var(--ouro-scroller-surface)" }} />
        </ThreadRail>,
      );
      const scroller = rail.querySelector<HTMLElement>("[data-test-scroller]")!;
      const railBox = rail.getBoundingClientRect();
      const scrollerBox = scroller.getBoundingClientRect();
      const inset = direction === "rtl" ? railBox.right - scrollerBox.right : scrollerBox.left - railBox.left;
      const trailing = direction === "rtl" ? scrollerBox.left - railBox.left : railBox.right - scrollerBox.right;
      expect(inset).toBeGreaterThanOrEqual(20);
      expect(trailing).toBeGreaterThanOrEqual(12);
      expect(railBox.bottom - scrollerBox.bottom).toBeGreaterThanOrEqual(12);
    } finally {
      root.dir = previous;
    }
  });

  it.each(["light", "dark"])("keeps its header on the rail surface and steps the scroller in %s", async (scheme) => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.toggle("dark", scheme === "dark");
    try {
      const { rail } = await render(<ThreadRail label="Thread" autoFocus={false} onClose={noop} />);
      const header = rail.querySelector<HTMLElement>("[data-ouro-thread-rail-header]")!;
      const scroller = document.createElement("div");
      scroller.style.backgroundColor = "var(--ouro-scroller-surface)";
      rail.append(scroller);
      const railFill = getComputedStyle(rail).backgroundColor;
      expect(getComputedStyle(header).backgroundColor).toBe(railFill);
      expect(getComputedStyle(scroller).backgroundColor).not.toBe(railFill);
      scroller.remove();
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("keeps a visible edge in forced colors without drawing one otherwise", async () => {
    const { rail } = await render(<ThreadRail label="Thread" autoFocus={false} onClose={noop} />);
    expect(getComputedStyle(rail).borderInlineStartWidth).toBe("0px");
    try {
      await commands.emulateMedia({ forcedColors: "active" });
      await expect.poll(() => getComputedStyle(rail).borderInlineStartWidth).not.toBe("0px");
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("keeps its fixed sizes at a compact --spacing", async () => {
    const { host, close } = await render(<ThreadRail label="Thread" onClose={noop} />);
    const icon = () => getComputedStyle(close.querySelector<SVGElement>("svg")!);
    expect([icon().width, icon().height]).toEqual(["16px", "16px"]);
    host.style.setProperty("--spacing", "0.2rem");
    expect([icon().width, icon().height]).toEqual(["16px", "16px"]);
  });
  it("is a complementary landmark named by its title", async () => {
    await render(
      <ThreadRail label="Thread" title="Ana's replies" onClose={noop}>
        <p>Replies</p>
      </ThreadRail>,
    );
    await expect.element(page.getByRole("complementary", { name: "Ana's replies" })).toBeVisible();
  });

  it("is named by its label when it has no title, and its heading shows the label", async () => {
    const { rail } = await render(<ThreadRail label="Thread" onClose={noop} />);
    await expect.element(page.getByRole("complementary", { name: "Thread" })).toBeVisible();
    expect(rail.querySelector("h2")?.textContent).toBe("Thread");
    expect(rail.tabIndex).toBe(-1);
  });

  it("shows the detail and meta under the heading, and leaves out what is not given", async () => {
    const { rail } = await render(<ThreadRail label="Thread" title="Replies" detail="Design reviews" meta="2 replies" onClose={noop} />);
    const header = rail.querySelector<HTMLElement>("[data-ouro-thread-rail-header]")!;
    expect(header.textContent).toContain("Design reviews");
    expect(header.textContent).toContain("2 replies");
    const bare = await render(<ThreadRail label="Thread" onClose={noop} />);
    expect(bare.rail.querySelectorAll("p")).toHaveLength(0);
  });

  it("names the close button Close thread, with its shortcut, and shows the name on keyboard focus", async () => {
    const { close } = await render(<ThreadRail label="Thread" onClose={noop} />);
    expect(close.getAttribute("aria-label")).toBe("Close thread");
    expect(close.getAttribute("aria-keyshortcuts")).toBe("Escape");
    await pressTab();
    expect(document.activeElement).toBe(close);
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toContain("Close thread");
    expect(document.querySelector('[data-ouro="tooltip"] kbd')?.textContent).toContain("Esc");
  });

  it("names the close button by closeLabel, and draws a cross in it", async () => {
    const { close } = await render(<ThreadRail label="Thread" closeLabel="Hide replies" onClose={noop} />);
    expect(close.getAttribute("aria-label")).toBe("Hide replies");
    expect(close.querySelector("svg")).not.toBeNull();
  });

  it("calls onClose when the close button is pressed", async () => {
    const onClose = vi.fn();
    const { close } = await render(<ThreadRail label="Thread" onClose={onClose} />);
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("ThreadRail Escape", () => {
  it("leaves Escape during composition to the input method, including on the close button", async () => {
    const onClose = vi.fn();
    const { rail, close } = await render(<ThreadRail label="Thread" onClose={onClose} />);
    for (const target of [rail, close]) {
      const event = new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true });
      await act(async () => target.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(false);
    }
    expect(onClose).not.toHaveBeenCalled();
  });

  it("calls onClose on Escape with focus in the rail, and ignores other keys", async () => {
    const onClose = vi.fn();
    await render(
      <ThreadRail label="Thread" onClose={onClose}>
        <button type="button">Reply</button>
      </ThreadRail>,
    );
    await userEvent.keyboard("a");
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on the first Escape from the close button, even with its tooltip showing", async () => {
    const onClose = vi.fn();
    const { close } = await render(<ThreadRail label="Thread" onClose={onClose} />);
    await pressTab();
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')).not.toBeNull();
    expect(document.activeElement).toBe(close);
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    const prevented = vi.fn();
    close.addEventListener("keydown", (event) => prevented(event.defaultPrevented));
    await userEvent.keyboard("{Escape}");
    document.removeEventListener("keydown", outer);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    expect(prevented).not.toHaveBeenCalled();
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    close.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
  });

  it("leaves other keys and already-handled Escape on the close button alone", async () => {
    const onClose = vi.fn();
    const { close } = await render(<ThreadRail label="Thread" onClose={onClose} />);
    close.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(onClose).not.toHaveBeenCalled();
    document.addEventListener("keydown", (event) => event.preventDefault(), { capture: true, once: true });
    close.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ["an input", <input key="x" aria-label="Reply" />],
    ["a textarea", <textarea key="x" aria-label="Draft" />],
    [
      "a select",
      <select key="x" aria-label="Pick">
        <option>One</option>
      </select>,
    ],
    ["editable text", <div key="x" contentEditable suppressContentEditableWarning aria-label="Editable" />],
  ])("does not close on Escape typed into %s inside the rail", async (_name, field) => {
    const onClose = vi.fn();
    const { rail } = await render(<ThreadRail label="Thread" onClose={onClose}>{field}</ThreadRail>);
    rail.querySelector<HTMLElement>("input, textarea, select, [contenteditable]")!.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(["menu", "listbox", "dialog"])("does not close on Escape inside a %s in the rail", async (role) => {
    const onClose = vi.fn();
    const { rail } = await render(
      <ThreadRail label="Thread" onClose={onClose}>
        <div role={role} aria-label="Options">
          <button type="button">Item</button>
        </div>
      </ThreadRail>,
    );
    rail.querySelector<HTMLElement>("button:not([data-ouro-part])")!.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(["true", "plaintext-only"])("leaves Escape in a descendant of a %s editor to the editor", async (editable) => {
    const onClose = vi.fn();
    const { rail } = await render(
      <ThreadRail label="Thread" onClose={onClose}>
        <div contentEditable={editable === "true" ? true : "plaintext-only"} suppressContentEditableWarning>
          <span tabIndex={0} data-editor-text="">Draft reply</span>
        </div>
      </ThreadRail>,
    );
    rail.querySelector<HTMLElement>("[data-editor-text]")!.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes from noneditable content inside an editor unless the content handles Escape", async () => {
    const onClose = vi.fn();
    const { rail } = await render(
      <ThreadRail label="Thread" onClose={onClose}>
        <div contentEditable suppressContentEditableWarning>
          <span contentEditable={false} tabIndex={0} data-editor-attachment="">Attached sketch</span>
        </div>
      </ThreadRail>,
    );
    rail.querySelector<HTMLElement>("[data-editor-attachment]")!.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close on Escape from a menu drawn in a portal outside the rail", async () => {
    const onClose = vi.fn();
    const { rail } = await render(
      <ThreadRail label="Thread" onClose={onClose}>
        <p>Replies</p>
        {createPortal(
          <div role="menu" aria-label="Actions">
            <button type="button">Copy</button>
          </div>,
          document.body,
        )}
      </ThreadRail>,
    );
    expect(rail.contains(document.querySelector('[role="menu"]'))).toBe(false);
    document.querySelector<HTMLElement>('[role="menu"] button')!.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape from a control drawn in a portal, which is not a popup", async () => {
    const onClose = vi.fn();
    await render(
      <ThreadRail label="Thread" onClose={onClose}>
        {createPortal(<button type="button">Copy</button>, document.body)}
      </ThreadRail>,
    );
    document.querySelector<HTMLElement>("body > button")!.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape when the rail sits inside a dialog", async () => {
    const onClose = vi.fn();
    const { rail } = await render(
      <div role="dialog" aria-label="Page">
        <ThreadRail label="Thread" onClose={onClose} />
      </div>,
    );
    rail.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("prevents the default action of the Escape it handles", async () => {
    const onClose = vi.fn();
    const { rail } = await render(<ThreadRail label="Thread" onClose={onClose} />);
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    rail.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close on Escape that a control inside the rail already handled", async () => {
    const onClose = vi.fn();
    const { rail } = await render(
      <ThreadRail label="Thread" onClose={onClose}>
        <button type="button" onKeyDown={(event) => event.key === "Escape" && event.preventDefault()}>
          Cancel
        </button>
      </ThreadRail>,
    );
    rail.querySelector<HTMLElement>("button:not([data-ouro-part])")!.focus();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves Escape on another component's close button to that component", async () => {
    const onClose = vi.fn();
    const inner = vi.fn();
    const { rail } = await render(
      <ThreadRail label="Thread" onClose={onClose}>
        <div data-ouro="lightbox">
          <button type="button" data-ouro-part="close" onKeyDown={inner}>
            Close picture
          </button>
        </div>
      </ThreadRail>,
    );
    rail.querySelector<HTMLElement>('[data-ouro="lightbox"] button')!.focus();
    await userEvent.keyboard("{Escape}");
    expect(inner).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("ThreadRail focus", () => {
  it("takes focus on mount, on the rail itself or on initialFocus", async () => {
    const { rail } = await render(<ThreadRail label="Thread" onClose={noop} />);
    expect(document.activeElement).toBe(rail);
    const reply: RefObject<HTMLInputElement | null> = { current: null };
    const { rail: withInitial } = await render(
      <ThreadRail label="Thread" initialFocus={reply} onClose={noop}>
        <input aria-label="Reply" ref={(element) => void (reply.current = element)} />
      </ThreadRail>,
    );
    expect(document.activeElement).toBe(withInitial.querySelector("input"));
  });

  it("leaves focus where it is with autoFocus false", async () => {
    const { host, rerender } = await render(<button type="button" data-test-harness="">Show thread</button>);
    host.querySelector<HTMLElement>("[data-test-harness]")!.focus();
    await rerender(
      <>
        <button type="button" data-test-harness="">
          Show thread
        </button>
        <ThreadRail label="Thread" autoFocus={false} onClose={noop} />
      </>,
    );
    expect(document.activeElement).toBe(host.querySelector("[data-test-harness]"));
  });

  it("returns focus to the control that opened it when it closes", async () => {
    const { host } = await render(<Stateful />);
    host.querySelector<HTMLButtonElement>("[data-test-harness]")!.focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement?.closest('[data-ouro="thread-rail"]')).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(host.querySelector('[data-ouro="thread-rail"]')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector("[data-test-harness]"));
  });

  it("returns focus to returnFocus when it is given", async () => {
    const back: RefObject<HTMLElement | null> = { current: null };
    const { host } = await render(<Stateful returnFocus={back} />);
    back.current = host.querySelector<HTMLElement>("[data-test-back]");
    host.querySelector<HTMLButtonElement>("[data-test-harness]")!.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(back.current);
  });

  it("leaves focus where it went when focus moved out of the rail first", async () => {
    const { host, rerender } = await render(<Frame open={false} />);
    host.querySelector<HTMLElement>("[data-test-harness]")!.focus();
    await rerender(<Frame open />);
    host.querySelector<HTMLElement>("[data-test-elsewhere]")!.focus();
    await rerender(<Frame open={false} />);
    expect(document.activeElement).toBe(host.querySelector("[data-test-elsewhere]"));
  });

  it("does not move focus when the page held it, outside the rail, as the rail closes", async () => {
    const { host, rerender } = await render(<Frame open={false} />);
    host.querySelector<HTMLElement>("[data-test-harness]")!.focus();
    await rerender(<Frame open />);
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    await rerender(<Frame open={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("hands focus to a control nearby when nothing returns it", async () => {
    const { host, rerender } = await render(
      <>
        <button type="button">Before</button>
        <ThreadRail label="Thread" autoFocus={false} onClose={noop}>
          <button type="button">Reply</button>
        </ThreadRail>
      </>,
    );
    host.querySelector<HTMLElement>('[data-ouro="thread-rail"] button')!.focus();
    await rerender(<button type="button">Before</button>);
    await expect.poll(() => document.activeElement?.textContent).toBe("Before");
  });
});

describe("ThreadRail dev messages", () => {
  it("warns, quoting the class, when className sets appearance", async () => {
    await render(<ThreadRail label="Thread" className="bg-red-500" onClose={noop} />);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toBe(
      '[ouro-ui] ThreadRail: "bg-red-500" sets appearance, and className is for layout only. Fix: remove "bg-red-500"; the theme sets ThreadRail\'s colors.',
    );
  });

  it("warns about open, onOpenChange and a missing label, each with its fix", async () => {
    const guessed = { open: true, onOpenChange: noop, label: undefined, onClose: noop } as unknown as ThreadRailProps;
    await render(<ThreadRail {...guessed} />);
    const messages = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(messages).toEqual([
      '[ouro-ui] ThreadRail: label is missing, so screen readers cannot name the rail. Fix: <ThreadRail label="Thread" onClose={close}>.',
      '[ouro-ui] ThreadRail: open is not a prop; the rail shows while it is rendered. Fix: {thread && <ThreadRail label="Thread" onClose={close}>}.',
      "[ouro-ui] ThreadRail: onOpenChange is not a prop. Fix: <ThreadRail onClose={() => setOpen(false)}>.",
    ]);
  });
});

/**
 * A list that scrolls, inside a column as a MessageList's is: `id` tells one list from another, `replies` adds rows
 * to it, `below` puts a 1px spacer above it and `beside` a second list next to it that scrolls sideways.
 */
function Scrolling({ id = "a", replies = 0, below = false, beside = false }: { id?: string; replies?: number; below?: boolean; beside?: boolean }) {
  return (
    <div style={{ display: "flex", minHeight: 0, flex: 1, flexDirection: "column" }}>
      {below && <div style={{ height: 1, flexShrink: 0 }} />}
      <div style={{ display: "flex", minHeight: 0, flex: 1 }}>
        <div key={id} data-test-scroller={id} style={{ minHeight: 0, flex: 1, overflowY: "auto" }}>
          <div style={{ height: 2000 }} />
          {Array.from({ length: replies }, (_, index) => (
            <p key={index}>Reply {index + 1}</p>
          ))}
        </div>
        {beside && (
          <div data-test-sideways="" style={{ minHeight: 0, flex: 1, overflowX: "auto" }}>
            <div style={{ width: 2000, height: 20 }} />
          </div>
        )}
      </div>
    </div>
  );
}

/** The rail at a fixed height, so its list scrolls. */
function Tall({ children }: { children: ReactNode }) {
  return (
    <div style={{ height: 400 }}>
      <ThreadRail label="Thread" autoFocus={false} onClose={noop}>
        {children}
      </ThreadRail>
    </div>
  );
}

/** Scrolls `element` to `top` and waits for the scroll event that follows. */
async function scrollList(element: HTMLElement, top: number) {
  const heard = new Promise((resolve) => element.addEventListener("scroll", resolve, { once: true }));
  element.scrollTop = top;
  await act(async () => void (await heard));
}

/** Resolves once the header's own transitions, and its hairline's, have finished. */
async function settled(header: HTMLElement) {
  await expect.poll(() => header.getAnimations({ subtree: true }).filter((animation) => animation instanceof CSSTransition).length).toBe(0);
}

/** The theme's colour as the page computes it for a border. */
function borderColor(variable: string): string {
  const probe = document.createElement("div");
  probe.style.border = `1px solid var(${variable})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).borderBottomColor;
  probe.remove();
  return value;
}

describe("ThreadRail scrolled", () => {
  it("turns its header to glass while the list under it is scrolled, and back at its top", async () => {
    const { rail } = await render(<Tall><Scrolling /></Tall>);
    const header = rail.querySelector<HTMLElement>("[data-ouro-thread-rail-header]")!;
    const scroller = rail.querySelector<HTMLElement>("[data-test-scroller]")!;
    const railFill = getComputedStyle(rail).backgroundColor;
    const style = getComputedStyle(header);
    const hairline = getComputedStyle(header, "::after");
    const height = header.getBoundingClientRect().height;
    expect(header.hasAttribute("data-scrolled")).toBe(false);
    expect(hairline.borderBottomColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.backdropFilter).toBe("none");
    const fast = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast")) / 1000;
    expect(style.transitionProperty.split(", ")).toContain("background-color");
    expect(new Set(style.transitionDuration.split(", ").map(parseFloat))).toEqual(new Set([fast]));
    expect([hairline.transitionProperty, parseFloat(hairline.transitionDuration)]).toEqual(["border-color", fast]);
    await scrollList(scroller, 120);
    expect(header.getAttribute("data-scrolled")).toBe("");
    await settled(header);
    expect(style.backgroundColor).not.toBe(railFill);
    expect(style.backdropFilter).toContain("blur");
    expect(hairline.borderBottomColor).toBe(borderColor("--ouro-glass-edge"));
    expect(header.getBoundingClientRect().height).toBe(height);
    await scrollList(scroller, 0);
    expect(header.hasAttribute("data-scrolled")).toBe(false);
    await settled(header);
    expect(style.backgroundColor).toBe(railFill);
  });

  it("leaves its header flush when a scroller even a pixel below it scrolls", async () => {
    const { rail } = await render(<Tall><Scrolling below /></Tall>);
    await scrollList(rail.querySelector<HTMLElement>("[data-test-scroller]")!, 120);
    expect(rail.querySelector("[data-ouro-thread-rail-header]")!.hasAttribute("data-scrolled")).toBe(false);
  });

  it("keeps its header glass while a list beside the scrolled one scrolls sideways", async () => {
    const { rail } = await render(<Tall><Scrolling beside /></Tall>);
    const header = rail.querySelector<HTMLElement>("[data-ouro-thread-rail-header]")!;
    await scrollList(rail.querySelector<HTMLElement>("[data-test-scroller]")!, 120);
    const sideways = rail.querySelector<HTMLElement>("[data-test-sideways]")!;
    const heard = new Promise((resolve) => sideways.addEventListener("scroll", resolve, { once: true }));
    sideways.scrollLeft = 200;
    await act(async () => void (await heard));
    expect(header.getAttribute("data-scrolled")).toBe("");
  });

  it("puts its header back on the rail when the scrolled list is swapped or removed, and keeps it glass as replies arrive", async () => {
    const { rail, rerender } = await render(<Tall><Scrolling id="a" /></Tall>);
    const header = rail.querySelector<HTMLElement>("[data-ouro-thread-rail-header]")!;
    await rerender(<Tall><Scrolling id="a" replies={1} /></Tall>);
    expect(header.hasAttribute("data-scrolled")).toBe(false);
    await scrollList(rail.querySelector<HTMLElement>("[data-test-scroller]")!, 120);
    expect(header.getAttribute("data-scrolled")).toBe("");
    await rerender(<Tall><Scrolling id="a" replies={2} /></Tall>);
    expect(header.getAttribute("data-scrolled")).toBe("");
    await rerender(<Tall><Scrolling id="b" /></Tall>);
    await expect.poll(() => header.hasAttribute("data-scrolled")).toBe(false);
    await scrollList(rail.querySelector<HTMLElement>("[data-test-scroller]")!, 120);
    expect(header.getAttribute("data-scrolled")).toBe("");
    await rerender(<Tall><p>No replies yet</p></Tall>);
    await expect.poll(() => header.hasAttribute("data-scrolled")).toBe(false);
  });

  it("changes only its header's colours with reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      const { rail } = await render(<Tall><Scrolling /></Tall>);
      const header = rail.querySelector<HTMLElement>("[data-ouro-thread-rail-header]")!;
      expect(getComputedStyle(header).transitionProperty).toBe("background-color");
      expect(getComputedStyle(header, "::after").transitionProperty).toBe("border-color");
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("makes its scrolled header solid with reduced transparency or more contrast", async () => {
    const { rail } = await render(<Tall><Scrolling /></Tall>);
    const header = rail.querySelector<HTMLElement>("[data-ouro-thread-rail-header]")!;
    await scrollList(rail.querySelector<HTMLElement>("[data-test-scroller]")!, 120);
    await settled(header);
    const style = getComputedStyle(header);
    const solidFill = getComputedStyle(rail).backgroundColor;
    expect(style.backgroundColor).not.toBe(solidFill);
    // Test browsers cannot ask for reduced transparency, so the page's own rules for it apply to every page here.
    const reduced = document.createElement("style");
    reduced.textContent = pageCss().replace(/@media ?\(prefers-reduced-transparency: ?reduce\)/g, "@media all");
    expect(reduced.textContent).not.toBe(pageCss());
    document.head.append(reduced);
    mounted.push(reduced);
    await expect.poll(() => style.backgroundColor).toBe(solidFill);
    expect(style.backdropFilter).toBe("none");
    reduced.remove();
    await commands.emulateMedia({ contrast: "more" });
    try {
      await expect.poll(() => style.backgroundColor).toBe(solidFill);
      await expect.poll(() => getComputedStyle(header, "::after").borderBottomColor).toBe(style.color);
      expect(style.backdropFilter).toBe("none");
    } finally {
      await commands.emulateMedia({ contrast: "no-preference" });
    }
  });
});
