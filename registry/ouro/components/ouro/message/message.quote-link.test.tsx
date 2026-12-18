import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { OuroProvider, type OuroLinkComponent } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

let root: Root | undefined;
let host: HTMLDivElement | undefined;

async function render(node: ReactNode) {
  host = document.createElement("div");
  host.style.width = "600px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
  return host;
}

function minimumSpacing(host: HTMLElement) {
  const probe = document.createElement("span");
  probe.style.cssText = "display:inline-block;width:calc(var(--spacing, 0.25rem) * 0.5)";
  host.append(probe);
  const minimum = probe.getBoundingClientRect().width;
  probe.remove();
  return minimum;
}

function paintedRight(text: string, font: string) {
  const scale = 8;
  const origin = 10;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width + origin * 2) * scale;
  canvas.height = 40 * scale;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.font = font;
  context.fillText(text, origin, 30);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let right = -1;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = right + 1; x < canvas.width; x++) {
      if (pixels[(y * canvas.width + x) * 4 + 3]! > 0) right = x;
    }
  }
  if (right < 0) throw new Error("The context label painted no pixels");
  return (right + 1) / scale - origin;
}

async function focusByKeyboard(element: HTMLElement) {
  const start = document.createElement("button");
  start.dataset["testHarness"] = "";
  host!.before(start);
  start.focus();
  try {
    for (let count = 0; document.activeElement !== element; count++) {
      if (count === 10) throw new Error("Could not reach the quote control by keyboard");
      await pressTab();
    }
  } finally {
    start.remove();
  }
}

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
});

describe("Message quote link", () => {
  it("uses onOpen for linked and button quotes, ahead of the legacy onActivate callback", async () => {
    const onOpen = vi.fn();
    const onActivate = vi.fn();
    await render(
      <>
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "Linked note", href: "#original-note", onOpen, onActivate }} />
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "Button note", onOpen }} />
      </>,
    );
    await userEvent.click(page.getByRole("link", { name: "Reply to Fern Moss: Linked note" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(location.hash).not.toBe("#original-note");
    await userEvent.click(page.getByRole("button", { name: "Reply to Fern Moss: Button note" }));
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("opens the whole quote in place on click and Enter, with its author, custom day and control markers", async () => {
    const onActivate = vi.fn();
    const host = await render(
      <Message role="user" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "The lanterns arrive at noon.", at: "2026-11-27T09:30:00Z", atText: "Today", href: "#quoted-lanterns", onOpen: onActivate }}>
        I will clear a shelf.
      </Message>,
    );
    const link = page.getByRole("link", { name: "Reply to Fern Moss, Today: The lanterns arrive at noon.", exact: true }).element() as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("#quoted-lanterns");
    expect(link.dataset.ouroControl).toBe("message");
    expect(link.dataset.ouroPart).toBe("quote-link");
    expect(link.hasAttribute("data-ouro-message-quote")).toBe(true);
    const time = link.querySelector("[data-ouro-message-quote-day] time")!;
    expect(time.textContent).toBe("Today");
    expect(time.getAttribute("datetime")).toBe("2026-11-27T09:30:00.000Z");
    expect(getComputedStyle(link).textDecorationLine).toBe("none");
    expect(getComputedStyle(link).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(link.querySelector("[data-ouro-message-quote-bar]")).not.toBeNull();
    expect(getComputedStyle(link.querySelector("[data-ouro-message-quote-author]")!).color).toBe(getComputedStyle(host.querySelector("[data-ouro-message-content]")!).color);
    await userEvent.click(link);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(location.hash).not.toBe("#quoted-lanterns");
    link.focus();
    await userEvent.keyboard("{Enter}");
    expect(onActivate).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(link);
    expect(location.hash).not.toBe("#quoted-lanterns");
    expect(getComputedStyle(link).outlineWidth).toBe("2px");
    expect(getComputedStyle(link).outlineColor).toBe(getComputedStyle(host.querySelector("[data-ouro-message-content]")!).color);
  });

  it("leaves modifier and middle clicks to the browser and intercepts only an ordinary click", async () => {
    const onActivate = vi.fn();
    await render(<Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "The lanterns arrive at noon.", href: "#quote-navigation", onOpen: onActivate }} />);
    const link = page.getByRole("link").element();
    const prevented: boolean[] = [];
    const watch = (event: Event) => {
      prevented.push(event.defaultPrevented);
      event.preventDefault();
    };
    window.addEventListener("click", watch);
    window.addEventListener("auxclick", watch);
    try {
      for (const init of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, {}]) {
        await act(async () => link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init })));
      }
      await act(async () => link.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true })));
    } finally {
      window.removeEventListener("click", watch);
      window.removeEventListener("auxclick", watch);
    }
    expect(prevented).toEqual([false, false, false, false, false, true, false]);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate.mock.calls[0]).toEqual([]);
    const prevent = (event: Event) => event.preventDefault();
    window.addEventListener("click", prevent, true);
    try {
      await act(async () => link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    } finally {
      window.removeEventListener("click", prevent, true);
    }
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("keeps a linked thread context outside the linked quote and preserves a custom accessible label", async () => {
    const onActivate = vi.fn();
    const onThread = vi.fn();
    const host = await render(
      <Message variant="chat" role="assistant" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        href: "#quote-context",
        onActivate,
        label: "Quoted delivery note",
        context: <>Replied in thread: <Link href="#lantern-delivery" inline tone="secondary" onClick={(event) => { event.preventDefault(); onThread(); }}>Lantern delivery</Link></>,
      }} />,
    );
    const quote = page.getByRole("link", { name: "Quoted delivery note: The lanterns arrive at noon.", exact: true }).element();
    const context = host.querySelector("[data-ouro-message-quote-context]")!;
    expect(quote.contains(context)).toBe(false);
    expect(context.contains(quote)).toBe(false);
    expect(context.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(quote.querySelector("a, button")).toBeNull();
    await userEvent.click(page.getByRole("link", { name: "Lantern delivery", exact: true }));
    expect(onThread).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it.each(["link", "button", "filled button"] as const)("keeps a default message's thread %s legible on its bubble", async (kind) => {
    const dark = document.documentElement.classList.contains("dark");
    try {
      for (const scheme of ["light", "dark"] as const) {
        document.documentElement.classList.toggle("dark", scheme === "dark");
        const host = await render(
          <Message role="user" name="Robin Vale" quote={{
            author: "Fern Moss",
            excerpt: "The lanterns arrive at noon.",
            onOpen: () => {},
            context: <>Replied in thread: {kind === "link"
              ? <Link href="#delivery" inline>Delivery</Link>
              : <Button size="inline" variant={kind === "button" ? "plain" : "solid"}>Delivery</Button>}</>,
          }} />,
        );
        const bubble = host.querySelector<HTMLElement>("[data-ouro-message-content]")!;
        const control = host.querySelector<HTMLElement>("[data-ouro-message-quote-context] a, [data-ouro-message-quote-context] button")!;
        const ink = getComputedStyle(control).color;
        if (kind === "filled button") {
          expect(ink, scheme).toBe(getComputedStyle(bubble).backgroundColor);
          expect(getComputedStyle(control).backgroundColor, scheme).toBe(getComputedStyle(bubble).color);
        } else {
          expect(ink, scheme).toBe(getComputedStyle(bubble).color);
        }
        const quote = host.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
        await userEvent.hover(quote);
        expect(getComputedStyle(quote).backgroundColor, scheme).not.toBe(getComputedStyle(bubble).color);
        await act(async () => root?.unmount());
        root = undefined;
        host.remove();
      }
    } finally {
      document.documentElement.classList.toggle("dark", dark);
    }
  });

  it("opens and returns from the thread and the quoted message independently", async () => {
    function Journey() {
      const [place, setPlace] = useState<"message" | "thread" | "quote">("message");
      if (place !== "message") {
        return <><p>{place === "thread" ? "Thread destination" : "Quoted message destination"}</p><Button onClick={() => setPlace("message")}>Back</Button></>;
      }
      return (
        <Message variant="chat" role="assistant" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          href: "#quoted-message",
          onOpen: () => setPlace("quote"),
          context: <>Replied in thread: <Link href="#thread" inline onClick={(event) => { event.preventDefault(); setPlace("thread"); }}>Lantern delivery</Link></>,
        }} />
      );
    }
    await render(<Journey />);
    await userEvent.click(page.getByRole("link", { name: "Lantern delivery" }));
    expect(page.getByText("Thread destination").element()).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Back" }));
    await userEvent.click(page.getByRole("link", { name: "Reply to Fern Moss: The lanterns arrive at noon." }));
    expect(page.getByText("Quoted message destination").element()).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Back" }));
    expect(page.getByRole("link", { name: "Lantern delivery" }).element()).toBeVisible();
  });

  it("shows a navigation affordance only on interactive quotes", async () => {
    const host = await render(
      <>
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "Linked", href: "#quoted" }} />
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "Action", onOpen: () => {} }} />
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "Static" }} />
      </>,
    );
    const quotes = [...host.querySelectorAll<HTMLElement>("[data-ouro-message-quote]")];
    for (const quote of quotes.slice(0, 2)) {
      const affordance = quote.querySelector<HTMLElement>("[data-ouro-message-quote-affordance]")!;
      expect(affordance).not.toBeNull();
      expect(affordance.getAttribute("aria-hidden")).toBe("true");
      expect(affordance.getBoundingClientRect().width).toBeGreaterThan(0);
    }
    expect(quotes[2]!.querySelector("[data-ouro-message-quote-affordance]")).toBeNull();
  });

  it("centers the quote navigation cue on the whole quote", async () => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        href: "#quoted",
      }} />,
    );
    host.style.width = "220px";
    const quote = host.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    const cue = quote.querySelector<HTMLElement>("[data-ouro-message-quote-affordance]")!.getBoundingClientRect();
    const box = quote.getBoundingClientRect();
    expect(Math.abs((cue.top + cue.bottom) / 2 - (box.top + box.bottom) / 2)).toBeLessThanOrEqual(1);
  });

  it("keeps the quote navigation cue visible in forced colours", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      const host = await render(
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          href: "#quoted",
        }} />,
      );
      const quote = host.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
      const cue = quote.querySelector<SVGElement>("[data-ouro-message-quote-affordance]")!;
      expect(getComputedStyle(cue).stroke).toBe(getComputedStyle(quote).color);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it.each(["link", "button"] as const)("keeps a focused quote %s's leading rule inside its focus outline", async (kind) => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        ...(kind === "link" ? { href: "#quoted" } : { onOpen: () => {} }),
      }} />,
    );
    const quote = host.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    const bar = quote.querySelector<HTMLElement>("[data-ouro-message-quote-bar]")!;
    await focusByKeyboard(quote);
    const css = getComputedStyle(quote);
    const box = quote.getBoundingClientRect();
    const rule = bar.getBoundingClientRect();
    const offset = parseFloat(css.outlineOffset);
    const radius = Math.min(parseFloat(css.borderTopLeftRadius), box.width / 2, box.height / 2);
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.roundRect(box.left - offset, box.top - offset, box.width + 2 * offset, box.height + 2 * offset, Math.max(0, radius + offset));
    expect(parseFloat(css.outlineWidth)).toBeGreaterThan(0);
    expect(canvas.isPointInPath(rule.left + rule.width / 2, rule.top + 0.5)).toBe(true);
    expect(canvas.isPointInPath(rule.left + rule.width / 2, rule.bottom - 0.5)).toBe(true);
    expect(rule.left - (box.left - offset)).toBeGreaterThanOrEqual(minimumSpacing(host) * 2);
  });

  it("keeps the quote's focus outline clear of its leading rule in a spacious theme", async () => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        href: "#quoted",
      }} />,
    );
    host.style.setProperty("--spacing", "8px");
    const quote = host.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    const bar = quote.querySelector<HTMLElement>("[data-ouro-message-quote-bar]")!;
    await focusByKeyboard(quote);
    const offset = parseFloat(getComputedStyle(quote).outlineOffset);
    expect(bar.getBoundingClientRect().left - (quote.getBoundingClientRect().left - offset)).toBeGreaterThanOrEqual(minimumSpacing(host) * 2);
  });

  it("leaves navigation unprevented when href has no callback", async () => {
    await render(<Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "The lanterns arrive at noon.", href: "#quote-native" }} />);
    const link = page.getByRole("link").element();
    let prevented: boolean | undefined;
    const watch = (event: Event) => {
      prevented = event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener("click", watch);
    try {
      await act(async () => link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    } finally {
      window.removeEventListener("click", watch);
    }
    expect(prevented).toBe(false);
  });

  it("keeps the thread context link's underline inside its clipped line", async () => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        href: "#quote-underline",
        context: <>Replied in thread: <Link href="#delivery" inline>Lantern delivery</Link></>,
      }} />,
    );
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const link = context.querySelector("a")!;
    const css = getComputedStyle(link);
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.font = css.font;
    const descent = canvas.measureText(link.textContent!).fontBoundingBoxDescent;
    const underlineBottom = link.getBoundingClientRect().bottom - descent + parseFloat(css.textUnderlineOffset) + parseFloat(css.textDecorationThickness);
    expect(css.textDecorationLine).toBe("underline");
    expect(underlineBottom).toBeLessThanOrEqual(context.getBoundingClientRect().bottom);
  });

  it("keeps the thread link's forced-colours focus ring clear of the context's clip", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      const host = await render(
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          context: <>Replied in thread: <Link href="#delivery" inline>Lantern delivery</Link></>,
        }} />,
      );
      const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
      const link = context.querySelector("a")!;
      await focusByKeyboard(link);
      const style = getComputedStyle(link);
      const contextStyle = getComputedStyle(context);
      const grow = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const box = link.getBoundingClientRect();
      const clip = context.getBoundingClientRect();
      expect(document.activeElement).toBe(link);
      expect(parseFloat(style.outlineWidth)).toBeGreaterThan(0);
      expect(grow).toBeGreaterThanOrEqual(0);
      if (contextStyle.overflowX !== "visible") {
        expect(box.left - grow).toBeGreaterThanOrEqual(clip.left);
        expect(box.right + grow).toBeLessThanOrEqual(clip.right);
      }
      if (contextStyle.overflowY !== "visible") {
        expect(box.top - grow).toBeGreaterThanOrEqual(clip.top);
        expect(box.bottom + grow).toBeLessThanOrEqual(clip.bottom);
      }
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("truncates a long thread link without shortening its accessible name", async () => {
    const title = "Lantern delivery plans for FridaySupercalifragilisticexpialidocious";
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        context: <>Replied in thread: <Link href="#delivery" inline>{title}</Link></>,
      }} />,
    );
    host.style.width = "180px";
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const link = page.getByRole("link", { name: title, exact: true }).element() as HTMLAnchorElement;
    expect(context.contains(link)).toBe(true);
    expect(getComputedStyle(link).textOverflow).toBe("ellipsis");
    expect(getComputedStyle(link).whiteSpace).toBe("nowrap");
    expect(link.scrollWidth).toBeGreaterThan(link.clientWidth);
  });

  it("keeps a long thread link inside its context without a box-sizing reset", async () => {
    const style = document.createElement("style");
    style.textContent = "@layer base { a { box-sizing: content-box; } }";
    document.head.append(style);
    try {
      const host = await render(
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          context: <>Replied in thread: <Link href="#delivery" inline>Lantern delivery plans for Friday morning</Link></>,
        }} />,
      );
      host.style.width = "180px";
      const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
      const link = context.querySelector<HTMLElement>("a")!;
      expect(getComputedStyle(link).boxSizing).toBe("border-box");
      await focusByKeyboard(link);
      const reach = parseFloat(getComputedStyle(link).outlineWidth) + parseFloat(getComputedStyle(link).outlineOffset);
      expect(link.getBoundingClientRect().right + reach).toBeLessThanOrEqual(context.getBoundingClientRect().right);
    } finally {
      style.remove();
    }
  });

  it("truncates a long thread action without shortening its accessible name", async () => {
    const title = "Lantern delivery plans for FridaySupercalifragilisticexpialidocious";
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        context: <>Replied in thread: <Button size="inline" variant="plain">{title}</Button></>,
      }} />,
    );
    host.style.width = "180px";
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const button = page.getByRole("button", { name: title, exact: true }).element() as HTMLButtonElement;
    const label = button.querySelector<HTMLElement>("[data-ouro-label]")!;
    const bounds = context.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(bounds.left);
    expect(box.right).toBeLessThanOrEqual(bounds.right);
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    expect(getComputedStyle(label).textOverflow).toBe("ellipsis");
    expect(getComputedStyle(label).whiteSpace).toBe("nowrap");
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  });

  it("marks a plain thread action as interactive without changing buttons outside the quote", async () => {
    const host = await render(
      <>
        <Button size="inline" variant="plain">Reference action</Button>
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          context: <>Replied in thread: <Button size="inline" variant="plain">Delivery</Button></>,
        }} />
      </>,
    );
    const button = host.querySelector<HTMLElement>("[data-ouro-message-quote-context] [data-ouro=button]")!;
    const reference = host.querySelector<HTMLElement>("[data-ouro=button]")!;
    expect(getComputedStyle(button).textDecorationLine).toContain("underline");
    expect(getComputedStyle(reference).textDecorationLine).not.toContain("underline");
    expect(button.tagName).toBe("BUTTON");
  });

  it("aligns a short thread link with its context label", async () => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        context: <>Replied in thread: <Link href="#delivery" inline>Delivery</Link></>,
      }} />,
    );
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const label = document.createRange();
    label.selectNodeContents(context.firstChild!);
    const text = document.createRange();
    text.selectNodeContents(context.querySelector("a")!);
    expect(Math.abs(label.getBoundingClientRect().top - text.getClientRects()[0]!.top)).toBeLessThanOrEqual(1);
  });

  it("leaves native thread-context controls' own layout alone", async () => {
    const host = await render(
      <>
        <a href="#reference">Reference</a><button type="button">Reference</button>
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          context: <><a href="#thread">Thread</a><button type="button">Open</button></>,
        }} />
      </>,
    );
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const properties = ["display", "verticalAlign", "marginLeft", "marginRight", "paddingLeft", "paddingRight", "outlineOffset"] as const;
    for (const tag of ["a", "button"]) {
      const reference = getComputedStyle(host.querySelector<HTMLElement>(tag)!);
      const control = getComputedStyle(context.querySelector<HTMLElement>(tag)!);
      for (const property of properties) expect(control[property]).toBe(reference[property]);
    }
  });

  it.each(["Delivery", "Lantern delivery plans for Friday morning"])("aligns thread links and actions for %s", async (title) => {
    const context = (control: ReactNode) => <>Replied in thread: {control}</>;
    const host = await render(
      <>
        <Message variant="chat" role="user" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "The lanterns arrive at noon.", context: context(<Link href="#delivery" inline>{title}</Link>) }} />
        <Message variant="chat" role="user" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "The lanterns arrive at noon.", context: context(<Button size="inline" variant="plain">{title}</Button>) }} />
      </>,
    );
    for (let width = 180; width <= 300; width++) {
      host.style.width = `${width}px`;
      const positions = [...host.querySelectorAll<HTMLElement>("[data-ouro-message-quote-context]")].map((element) => {
        const control = element.querySelector<HTMLElement>("a, button")!;
        const text = document.createTreeWalker(control, NodeFilter.SHOW_TEXT).nextNode()!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const box = range.getClientRects()[0]!;
        const parent = element.getBoundingClientRect();
        return { x: box.left - parent.left, y: box.top - parent.top };
      });
      expect(Math.abs(positions[0]!.x - positions[1]!.x), `${width}px`).toBeLessThanOrEqual(1);
      expect(Math.abs(positions[0]!.y - positions[1]!.y), `${width}px`).toBeLessThanOrEqual(1);
    }
  });

  it("aligns the context label with the quote and keeps a short link close to the label", async () => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        context: <>Replied in thread: <Link href="#delivery" inline>Delivery</Link></>,
      }} />,
    );
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const bar = host.querySelector<HTMLElement>("[data-ouro-message-quote-bar]")!;
    const label = document.createRange();
    label.selectNodeContents(context.firstChild!);
    const text = document.createRange();
    text.selectNodeContents(context.querySelector("a")!);
    const labelBox = label.getBoundingClientRect();
    const linkBox = text.getClientRects()[0]!;
    expect(Math.abs(labelBox.left - bar.getBoundingClientRect().left)).toBeLessThanOrEqual(1);
    expect(linkBox.left - labelBox.right).toBeLessThanOrEqual(minimumSpacing(host) * 3);
  });

  it("gives a plain thread action the context's text weight", async () => {
    const host = await render(
      <>
        <Button size="inline" variant="plain">Reference action</Button>
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          context: <>Replied in thread: <Button size="inline" variant="plain">Lantern delivery plans for Friday morning</Button></>,
        }} />
      </>,
    );
    host.style.width = "220px";
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const button = context.querySelector<HTMLElement>("button")!;
    expect(getComputedStyle(button).fontWeight).toBe(getComputedStyle(context).fontWeight);
  });

  it("centers a thread action's text when the root type grows", async () => {
    const rootSize = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "18px";
    try {
      const host = await render(
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          context: <>Replied in thread: <Button size="inline" variant="plain">Lantern delivery plans for Friday morning</Button></>,
        }} />,
      );
      host.style.width = "220px";
      host.style.fontFamily = "sans-serif";
      const button = host.querySelector<HTMLElement>("[data-ouro-message-quote-context] button")!;
      const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode()!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const style = getComputedStyle(text.parentElement!);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const cap = canvas.measureText("H").actualBoundingBoxAscent;
      const baseline = range.getBoundingClientRect().top + canvas.measureText(text.textContent!).fontBoundingBoxAscent;
      const box = button.getBoundingClientRect();
      expect(Math.abs(baseline - cap / 2 - (box.top + box.height / 2))).toBeLessThanOrEqual(2.5);
    } finally {
      document.documentElement.style.fontSize = rootSize;
    }
  });

  it("shows a visible focus outline around a thread context link", async () => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        context: <>Replied in thread: <Link href="#delivery" inline>Delivery</Link></>,
      }} />,
    );
    const link = host.querySelector<HTMLElement>("[data-ouro-message-quote-context] a")!;
    await focusByKeyboard(link);
    const style = getComputedStyle(link);
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(style.textDecorationLine).toContain("underline");
  });

  it("keeps a focused thread link's text clear of its own outline", async () => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        context: <>Replied in thread: <Link href="#delivery" inline>Lantern delivery plans for Friday morning</Link></>,
      }} />,
    );
    host.style.width = "220px";
    const link = host.querySelector<HTMLElement>("[data-ouro-message-quote-context] a")!;
    await focusByKeyboard(link);
    const css = getComputedStyle(link);
    const text = document.createRange();
    text.selectNodeContents(link);
    const lines = [...text.getClientRects()];
    const lastLine = lines.at(-1)!;
    const box = link.getBoundingClientRect();
    const offset = parseFloat(css.outlineOffset);
    const minimum = minimumSpacing(host);
    expect(css.overflowX).toBe("hidden");
    expect(box.bottom + offset - lastLine.bottom).toBeGreaterThanOrEqual(minimum);
    const underlineBottom = lastLine.bottom + parseFloat(css.textUnderlineOffset) + parseFloat(css.textDecorationThickness);
    expect(box.bottom + offset - underlineBottom).toBeGreaterThanOrEqual(minimum);
    for (const line of lines) {
      expect(line.left - (box.left - offset)).toBeGreaterThanOrEqual(minimum);
      const paintedRight = Math.min(line.right, box.right - parseFloat(css.paddingRight));
      expect(box.right + offset - paintedRight).toBeGreaterThanOrEqual(minimum);
    }
  });

  it.each([
    ["link", "short", " "], ["link", "long", " "], ["action", "short", " "], ["action", "long", " "],
    ["link", "short", ""], ["action", "short", ""],
  ] as const)("keeps a %s thread control's %s-label focus ring clear of adjacent text with separator %j", async (kind, length, separator) => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      const title = length === "short" ? "Delivery" : "Lantern delivery plans for Friday morning";
      const host = await render(
        <Message variant="chat" role="user" name="Robin Vale" quote={{
          author: "Fern Moss",
          excerpt: "The lanterns arrive at noon.",
          context: <>{"Replied in thread:" + separator}{kind === "link"
            ? <Link href="#delivery" inline>{title}</Link>
            : <Button size="inline" variant="plain">{title}</Button>}</>,
        }} />,
      );
      host.style.width = "600px";
      const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
      const control = context.querySelector<HTMLElement>("a, button")!;
      const quote = host.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
      const prefix = document.createRange();
      prefix.selectNodeContents(context.firstChild!);
      prefix.setEnd(context.firstChild!, context.firstChild!.textContent!.trimEnd().length);
      const minimum = minimumSpacing(host);
      await focusByKeyboard(control);
      const labelBox = prefix.getBoundingClientRect();
      const labelStyle = getComputedStyle(context);
      const font = `${labelStyle.fontStyle} ${labelStyle.fontWeight} ${labelStyle.fontSize} ${labelStyle.fontFamily}`;
      const labelInk = { left: labelBox.left, right: labelBox.left + paintedRight(context.firstChild!.textContent!.trimEnd(), font), top: labelBox.top, bottom: labelBox.bottom };
      const css = getComputedStyle(control);
      const grow = parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset);
      expect(css.outlineStyle).toBe("solid");
      expect(control.getBoundingClientRect().top).toBeLessThan(labelBox.bottom);
      const neighbours = [["context label", labelInk], ["quote", quote.getBoundingClientRect()]] as const;
      for (const fragment of control.getClientRects()) {
        const ring = {
          left: fragment.left - grow, top: fragment.top - grow,
          right: fragment.right + grow, bottom: fragment.bottom + grow,
        };
        for (const [name, neighbour] of neighbours) {
          const x = Math.max(neighbour.left - ring.right, ring.left - neighbour.right, 0);
          const y = Math.max(neighbour.top - ring.bottom, ring.top - neighbour.bottom, 0);
          expect(Math.max(x, y), `${kind} ring must clear ${name} by the smallest spacing step`).toBeGreaterThanOrEqual(minimum);
        }
      }
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it.each([
    ["link", <Link key="l" href="#delivery" inline>Lantern delivery</Link>],
    ["button", <Button key="b" size="inline" variant="plain">Lantern delivery</Button>],
  ])("leaves the thread context's focus ring room inside its clipped line (%s)", async (_name, control) => {
    const host = await render(
      <Message variant="chat" role="user" name="Robin Vale" quote={{
        author: "Fern Moss",
        excerpt: "The lanterns arrive at noon.",
        href: "#quote-ring",
        context: <>Replied in thread: {control}</>,
      }} />,
    );
    const context = host.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const target = context.querySelector<HTMLElement>("a, button")!;
    await userEvent.keyboard("{ArrowDown}");
    target.focus();
    const css = getComputedStyle(target);
    const reach = parseFloat(css.outlineOffset) + parseFloat(css.outlineWidth);
    const room = context.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const pad = getComputedStyle(context);
    expect(box.top - reach).toBeGreaterThanOrEqual(room.top);
    expect(box.bottom + reach).toBeLessThanOrEqual(room.bottom);
    expect(box.right + reach).toBeLessThanOrEqual(room.right);
    expect(parseFloat(pad.paddingTop)).toBeGreaterThan(0);
  });

  it("uses the provider's router for an internal quote destination without restyling the quote", async () => {
    const Router: OuroLinkComponent = (props) => <a data-quote-router="" {...props} />;
    await render(
      <OuroProvider linkComponent={Router}>
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "The lanterns arrive at noon.", href: "/messages/lanterns" }} />
      </OuroProvider>,
    );
    const link = page.getByRole("link").element();
    expect(link.hasAttribute("data-quote-router")).toBe(true);
    expect(link.getAttribute("href")).toBe("/messages/lanterns");
    expect(link.getAttribute("data-ouro-part")).toBe("quote-link");
    expect(getComputedStyle(link).textDecorationLine).toBe("none");
  });

  it("retains a callback-only button and a quiet noninteractive quote without href", async () => {
    const onActivate = vi.fn();
    const host = await render(
      <>
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "The lanterns arrive at noon.", onActivate }} />
        <Message role="assistant" name="Robin Vale" quote={{ author: "Fern Moss", excerpt: "Save the blue ribbon." }} />
      </>,
    );
    const button = page.getByRole("button", { name: "Reply to Fern Moss: The lanterns arrive at noon." });
    expect(button.element().getAttribute("data-ouro-part")).toBe("quote");
    await userEvent.click(button);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(host.querySelector("blockquote")!.textContent).toContain("Save the blue ribbon.");
    expect(host.querySelector("a")).toBeNull();
  });
});
