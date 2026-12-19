import { createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions, type MessageListProps } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root | undefined;
let host: HTMLDivElement;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});

function Chat({ count = 40, width = 320, footHeight = 48, ...props }: Partial<MessageListProps> & { count?: number; width?: number; footHeight?: number }) {
  return (
    <MessageList label="Conversation" chrome="inline" springy={false} windowing={false} style={{ height: 420, width }} foot={footHeight ? <div style={{ height: footHeight }}>Draft</div> : undefined} {...props}>
      {Array.from({ length: count }, (_, index) => (
        <Message key={index} id={`chrome-message-${index}`} role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Ouro" : "Ana"}>
          Message {index}: a message with enough text to read.
        </Message>
      ))}
    </MessageList>
  );
}

async function render(node: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await settle(scroller);
  return {
    scroller,
    rerender: async (next: ReactNode) => {
      await act(async () => root!.render(next));
      await settle(scroller);
    },
  };
}

async function settle(scroller: HTMLElement) {
  let last = "";
  await expect.poll(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const now = `${scroller.scrollTop}|${scroller.clientHeight}|${scroller.scrollHeight}`;
    const same = now === last;
    last = now;
    return same;
  }).toBe(true);
}

function element(selector: string) {
  return host.querySelector<HTMLElement>(selector)!;
}

async function history(scroller: HTMLElement) {
  await act(async () => { scroller.scrollTop = scroller.scrollHeight / 2; });
  await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  await settle(scroller);
}

describe("MessageList inline chrome", () => {
  it("draws an initially owed jump at full opacity", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      flushSync(() => root!.render(<Chat initialAnchor="chrome-message-0" />));
      const jump = element("[data-ouro-message-list-jump]");
      expect(jump.inert).toBe(false);
      expect(jump.classList.contains("invisible")).toBe(false);
      expect(jump.getAnimations().filter((animation) => animation.playState === "running")).toEqual([]);
    });
  });

  it("keeps the jump, its coarse target, loading indicator and foot outside the reading viewport", async () => {
    const { scroller } = await render(<Chat hasOlder loadingOlder />);
    await history(scroller);
    const view = scroller.getBoundingClientRect();
    const rail = element("[data-ouro-message-list-jump-rail]").getBoundingClientRect();
    const jump = element("[data-ouro-message-list-jump]");
    const target = jump.querySelector<HTMLElement>("[data-ouro-touch-target]")!;
    // Draw the same 44px expander on fine-pointer browser projects too.
    target.style.display = "block";
    const targetBox = target.getBoundingClientRect();
    expect(rail.top).toBeGreaterThanOrEqual(view.bottom);
    expect(targetBox.height).toBeGreaterThanOrEqual(44);
    expect(targetBox.top).toBeGreaterThanOrEqual(rail.top);
    expect(targetBox.bottom).toBeLessThanOrEqual(rail.bottom);
    expect(element("[data-ouro-message-list-older]").getBoundingClientRect().bottom).toBeLessThanOrEqual(view.top);
    expect(element("[data-ouro-message-list-foot]").getBoundingClientRect().top).toBeGreaterThanOrEqual(rail.bottom);
    expect(element('[data-slot="message-list-foot-inline"]')).toBe(element("[data-ouro-message-list-foot]").parentElement);
    for (const message of scroller.querySelectorAll('[data-ouro="message"]')) {
      const box = message.getBoundingClientRect();
      if (box.top >= view.top && box.bottom <= view.bottom) expect(box.bottom).toBeLessThanOrEqual(targetBox.top);
    }
    expect(element("[data-ouro-message-list-content]").style.paddingBottom).toBe("");
    expect(scroller.style.scrollPaddingBottom).toBe("4px");
    expect(scroller.querySelector("[data-ouro-message-list-older-room]")).toBeNull();
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();
  });

  it("reserves the same rail at latest and in history, with no operable jump at latest", async () => {
    const { scroller } = await render(<Chat />);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    expect(element("[data-ouro-message-list-jump]").inert).toBe(true);
    const height = scroller.clientHeight;
    const scrollHeight = scroller.scrollHeight;
    await history(scroller);
    expect(scroller.clientHeight).toBe(height);
    expect(scroller.scrollHeight).toBe(scrollHeight);
    await page.getByRole("button", { name: "Jump to latest" }).click();
    await expect.poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(2);
    expect(scroller.clientHeight).toBe(height);
    expect(scroller.scrollHeight).toBe(scrollHeight);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    expect(document.activeElement).toBe(scroller.querySelectorAll('[data-ouro="message"]').item(39));
  });

  it("moves no history when an arriving message shows the jump and its removal hides it again", async () => {
    const { scroller, rerender } = await render(<Chat />);
    await act(async () => { scroller.scrollTop -= 8; });
    await settle(scroller);
    expect(element("[data-ouro-message-list-jump]").inert).toBe(true);
    const top = scroller.scrollTop;
    const height = scroller.clientHeight;
    const y = element("#chrome-message-38").getBoundingClientRect().top;
    await rerender(<Chat count={42} />);
    expect(element("[data-ouro-message-list-jump]").inert).toBe(false);
    expect(scroller.scrollTop).toBeCloseTo(top, 0);
    expect(scroller.clientHeight).toBe(height);
    expect(element("#chrome-message-38").getBoundingClientRect().top).toBeCloseTo(y, 0);
    await rerender(<Chat />);
    expect(element("[data-ouro-message-list-jump]").inert).toBe(true);
    expect(scroller.scrollTop).toBeCloseTo(top, 0);
    expect(scroller.clientHeight).toBe(height);
    expect(element("#chrome-message-38").getBoundingClientRect().top).toBeCloseTo(y, 0);
  });

  it("holds the history anchor through footer growth, label wrapping and loading changes", async () => {
    const { scroller, rerender } = await render(<Chat hasOlder />);
    await history(scroller);
    const row = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].find((item) => item.getBoundingClientRect().top >= scroller.getBoundingClientRect().top)!;
    const top = scroller.scrollTop;
    const y = row.getBoundingClientRect().top;
    await rerender(<Chat hasOlder loadingOlder footHeight={100} jumpLabel={"Aller au message le plus récent ".repeat(3)} />);
    expect(Math.abs(scroller.scrollTop - top)).toBeLessThanOrEqual(1);
    expect(Math.abs(row.getBoundingClientRect().top - y)).toBeLessThanOrEqual(1);
    expect(scroller.style.scrollPaddingBottom).toBe("4px");
    const height = scroller.clientHeight;
    await rerender(<Chat hasOlder footHeight={100} jumpLabel={"Aller au message le plus récent ".repeat(3)} />);
    expect(scroller.clientHeight).toBe(height);
    expect(row.getBoundingClientRect().top).toBeCloseTo(y, 0);
    expect(scroller.scrollTop).toBeCloseTo(top, 0);
  });

  it("wraps narrow translated labels without horizontal overflow and keeps their targets in the rail", async () => {
    const { scroller } = await render(<Chat width={180} hasOlder loadingOlder jumpLabel={"Derniermessage".repeat(12)} loadingOlderLabel={"Chargementdesmessages".repeat(8)} />);
    await act(async () => { scroller.scrollTop = 500; });
    await expect.poll(() => element("[data-ouro-message-list-jump]").inert).toBe(false);
    for (const selector of ["[data-ouro=message-list]", "[data-ouro-message-list-jump-rail]", "[data-ouro-message-list-older]"]) {
      const node = element(selector);
      expect(node.scrollWidth).toBeLessThanOrEqual(node.clientWidth);
    }
    const rail = element("[data-ouro-message-list-jump-rail]").getBoundingClientRect();
    const button = element("[data-ouro-message-list-jump]").getBoundingClientRect();
    expect(button.height).toBeGreaterThan(44);
    expect(button.top).toBeGreaterThanOrEqual(rail.top);
    expect(button.bottom).toBeLessThanOrEqual(rail.bottom);
  });

  it("follows the newest message through footer growth and centres a revealed message in the actual viewport", async () => {
    const actionsRef = createRef<MessageListActions>();
    const { scroller, rerender } = await render(<Chat actionsRef={actionsRef} />);
    await rerender(<Chat actionsRef={actionsRef} footHeight={120} />);
    expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(2);
    const newest = element("#chrome-message-39").getBoundingClientRect();
    expect(newest.bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
    await act(async () => { actionsRef.current!.reveal("chrome-message-20"); });
    await settle(scroller);
    const view = scroller.getBoundingClientRect();
    const message = element("#chrome-message-20").getBoundingClientRect();
    expect(Math.abs((message.top + message.bottom) / 2 - (view.top + view.bottom) / 2)).toBeLessThanOrEqual(2);
  });

  it("keeps the rail's area at latest with the jump hidden from everyone, and shows it operable in history", async () => {
    const { scroller } = await render(<Chat />);
    const jump = () => element("[data-ouro-message-list-jump]");
    const rail = element("[data-ouro-message-list-jump-rail]").getBoundingClientRect();
    expect(rail.height).toBeGreaterThan(0);
    expect(jump().inert).toBe(true);
    expect(jump().getAttribute("aria-hidden")).toBe("true");
    expect(jump().classList.contains("invisible")).toBe(true);
    expect(getComputedStyle(jump()).visibility).toBe("hidden");
    await history(scroller);
    expect(jump().inert).toBe(false);
    expect(jump().hasAttribute("aria-hidden")).toBe(false);
    expect(jump().classList.contains("invisible")).toBe(false);
    expect(getComputedStyle(jump()).visibility).toBe("visible");
    await expect.poll(() => getComputedStyle(jump()).opacity).toBe("1");
    expect(element("[data-ouro-message-list-jump-rail]").getBoundingClientRect().height).toBe(rail.height);
  });

  it("reserves the older-loading row invisibly while more history exists, and draws none once it ends", async () => {
    const { rerender } = await render(<Chat hasOlder />);
    const row = () => element("[data-ouro-message-list-older] span");
    expect(row().classList.contains("invisible")).toBe(true);
    expect(row().getAttribute("aria-hidden")).toBe("true");
    await rerender(<Chat hasOlder loadingOlder />);
    expect(row().classList.contains("invisible")).toBe(false);
    expect(row().hasAttribute("aria-hidden")).toBe(false);
    expect(row().textContent).toContain("Loading older messages");
    await rerender(<Chat />);
    expect(host.querySelector("[data-ouro-message-list-older]")).toBeNull();
  });

  it("rules the reading viewport's top and bottom edges inline, and draws no rule when floating", async () => {
    const { rerender } = await render(<Chat />);
    const edges = () => {
      const style = getComputedStyle(element("[data-ouro-message-list-scroller]"));
      return [style.borderTopWidth, style.borderBottomWidth, style.borderLeftWidth, style.borderRightWidth, style.borderTopStyle, style.borderBottomStyle];
    };
    expect(edges()).toEqual(["1px", "1px", "0px", "0px", "solid", "solid"]);
    await rerender(<Chat chrome="floating" />);
    expect(edges().slice(0, 4)).toEqual(["0px", "0px", "0px", "0px"]);
  });

  it("sets no inline scroll-padding when floating with no foot, so the app's own rule applies, and sets 4px inline and the foot's height otherwise", async () => {
    const sheet = document.createElement("style");
    sheet.textContent = "[data-ouro-message-list-scroller] { scroll-padding-bottom: 33px; }";
    document.head.append(sheet);
    try {
      const { scroller, rerender } = await render(<Chat chrome="floating" count={2} footHeight={0} />);
      expect(scroller.style.scrollPaddingBottom).toBe("");
      expect(getComputedStyle(scroller).scrollPaddingBottom).toBe("33px");
      await rerender(<Chat chrome="floating" count={2} footHeight={80} />);
      await expect.poll(() => scroller.style.scrollPaddingBottom).toBe("80px");
      await rerender(<Chat count={2} footHeight={0} />);
      expect(scroller.style.scrollPaddingBottom).toBe("4px");
    } finally {
      sheet.remove();
    }
  });

  it("works without a foot, including a short conversation and a later switch from floating chrome", async () => {
    const { scroller, rerender } = await render(<Chat chrome="floating" count={2} footHeight={80} />);
    await expect.poll(() => scroller.style.scrollPaddingBottom).toBe("80px");
    await rerender(<Chat count={2} footHeight={0} />);
    expect(element("[data-ouro-message-list-content]").style.paddingBottom).toBe("");
    expect(scroller.style.scrollPaddingBottom).toBe("4px");
    expect(host.querySelector("[data-ouro-message-list-foot]")).toBeNull();
    expect(scroller.scrollHeight).toBe(scroller.clientHeight);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("falls back to the unchanged floating presentation for an unknown chrome value and names the fix once", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { scroller, rerender } = await render(<Chat chrome={"overlay" as "floating"} />);
    expect(element('[data-slot="message-list-foot-overlay"]')).toBeTruthy();
    expect(host.querySelector("[data-ouro-message-list-jump-rail]")).toBeNull();
    await expect.poll(() => scroller.style.scrollPaddingBottom).toBe("48px");
    await rerender(<Chat chrome={"overlay" as "floating"} />);
    expect(warning.mock.calls.filter(([text]) => String(text).includes('chrome is "overlay"'))).toEqual([
      ['[ouro-ui] MessageList: chrome is "overlay", not "floating" or "inline"; using "floating". Fix: <MessageList chrome="floating">.'],
    ]);
  });
});
