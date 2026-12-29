import { createRef, Profiler, startTransition, Suspense, use, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server, userEvent } from "vitest/browser";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { CodeBlock } from "@/registry/ouro/components/ouro/code-block/code-block";
import { Lightbox } from "@/registry/ouro/components/ouro/lightbox/lightbox";
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";
import { Attachment } from "@/registry/ouro/components/ouro/message/attachment";
import { Message, type MessageAction, type MessageProps } from "@/registry/ouro/components/ouro/message/message";
import { MessageActionBar, type MessageBarData } from "@/registry/ouro/components/ouro/message/message-parts";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { ThreadSummary } from "@/registry/ouro/components/ouro/message/thread-summary";
import { Table } from "@/registry/ouro/components/ouro/table/table";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/registry/ouro/components/ouro/table/table-parts";
import { createRowLayer, RowLayerContext, type RowLayer } from "@/registry/ouro/lib/ouro/row-hover";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";

/** Tab from the top of the page, as from a fresh load: blur() alone leaves Chromium 158 tabbing on from the blurred element. */
async function tabFromTop() {
  const start = document.createElement("button");
  start.type = "button";
  start.textContent = "Start";
  start.dataset["testHarness"] = "";
  document.body.prepend(start);
  start.focus();
  await pressTab();
  start.remove();
}

const roots: Root[] = [];

/** Lets a message's action bar, whose code Message loads in the browser, arrive. */
async function barCode() {
  await act(async () => {
    await import("@/registry/ouro/components/ouro/message/message-parts");
    await new Promise((resolve) => setTimeout(resolve));
  });
}
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "600px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await barCode();
  return {
    host,
    rerender: async (next: ReactNode) => {
      await act(async () => root.render(next));
      await barCode();
    },
    get message() {
      return host.querySelector<HTMLElement>('[data-ouro="message"]')!;
    },
  };
}

// An inline picture: a path such as "/priya.png" would ask an app's dev server for its index page.
const picture = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4AWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
// WebKit emulates forced colors' media query but doesn't force the colors.
const chromiumOnly = it.skipIf(server.browser !== "chromium");
const bubbleOf = (message: HTMLElement) => message.querySelector<HTMLElement>("[data-ouro-message-content]")!;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  delete (navigator as { userAgentData?: unknown }).userAgentData;
  delete (navigator as { platform?: unknown }).platform;
});

/** Pretends the browser runs on a Mac, through the modern API and the legacy one, so a shortcut's form is deterministic. */
function onMac() {
  Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform: "macOS" } });
  Object.defineProperty(navigator, "platform", { configurable: true, value: "MacIntel" });
}

describe("Message", () => {
  it("shows nameContent as the author's name, while screen readers hear name and the initials come from it", async () => {
    const picture = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    const content = (
      <>
        Riley Example <img alt="" src={picture} width={12} height={12} data-testid="sparkle" />
      </>
    );
    const { host } = await render(
      <>
        <Message role="assistant" name="Riley Example" nameContent={content}>
          Default layout.
        </Message>
        <Message variant="post" role="assistant" name="Riley Example" nameContent={content}>
          Post layout.
        </Message>
      </>,
    );
    const messages = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    for (const message of messages) {
      const author = message.querySelector<HTMLElement>("[data-ouro-message-author]")!;
      expect(author.querySelector('[aria-hidden="true"] [data-testid="sparkle"]')).not.toBeNull();
      expect(author.querySelector(".sr-only")!.textContent).toBe("Riley Example");
      expect(message.querySelector("[data-ouro-avatar-initials]")!.getAttribute("data-ouro-avatar-initials")).toBe("RE");
    }
  });

  it("reserves no bubble-high row above attachments when the message has no words", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Ana" actionsPlacement="beside" actions={actionsFor([])} attachments={<img alt="Picture" width={120} height={80} src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />} />,
    );
    await vi.waitFor(() => expect(barOf(message)).not.toBeNull(), { timeout: 10_000 });
    const row = bubbleOf(message).parentElement!;
    expect(row.getBoundingClientRect().height).toBeLessThan(2);
  });

  it("sets its text on a whole-pixel line height, so each line's baseline sits on the pixel grid", async () => {
    const { message } = await render(
      <>
        <Message variant="chat" role="assistant" name="Ana" bubble="raised">
          Hi
        </Message>
        <Message variant="chat" role="assistant" name="Bo">
          Hi
        </Message>
      </>,
    );
    for (const bubble of document.querySelectorAll<HTMLElement>("[data-ouro-message-content]")) {
      const lineHeight = parseFloat(getComputedStyle(bubble).lineHeight);
      expect(Number.isInteger(lineHeight)).toBe(true);
    }
    expect(message).toBeTruthy();
  });

  it("keeps a worded message's row as tall as the bar beside it, and only while it has a bar", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Ana" actionsPlacement="beside" actions={actionsFor([])}>
        Hi
      </Message>,
    );
    await vi.waitFor(() => expect(barOf(message)).not.toBeNull(), { timeout: 10_000 });
    expect(parseFloat(getComputedStyle(bubbleOf(message).parentElement!).minHeight)).toBeGreaterThanOrEqual(36);
    const { message: bare } = await render(
      <Message variant="chat" role="assistant" name="Bo" actionsPlacement="beside">
        Hi
      </Message>,
    );
    expect(parseFloat(getComputedStyle(bubbleOf(bare).parentElement!).minHeight) || 0).toBe(0);
  });

  it("is an article that says who wrote it, then what they wrote", async () => {
    const { message } = await render(
      <Message role="assistant" name="Ouro">
        Preheat the oven to 220°C.
      </Message>,
    );
    expect(message.tagName).toBe("ARTICLE");
    await expect.element(page.getByRole("article")).toBeVisible();
    const author = message.querySelector<HTMLElement>("[data-ouro-message-author]")!;
    expect(author.textContent).toBe("Ouro");
    // Without nameContent, the name is plain text.
    expect(author.querySelector('[aria-hidden="true"], .sr-only')).toBeNull();
    expect(author.getBoundingClientRect().width).toBeGreaterThan(1);
    expect(bubbleOf(message).textContent).toBe("Preheat the oven to 220°C.");
    // The name comes first in reading order, so it is heard before the message.
    expect(author.compareDocumentPosition(bubbleOf(message)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("names the article by its author and time, unless the app names it", async () => {
    await render(
      <>
        <Message role="assistant" name="Mara" time="9:41">
          Hello
        </Message>
        <Message role="assistant" name="Theo" time="9:42" aria-label="Theo says hi">
          Hi
        </Message>
        <Message role="user" variant="reply" name="Ana" time="9:43">
          Hey
        </Message>
      </>,
    );
    await expect.element(page.getByRole("article", { name: /^Mara\s*,?\s*9:41$/ })).toBeVisible();
    await expect.element(page.getByRole("article", { name: "Theo says hi" })).toBeVisible();
    await expect.element(page.getByRole("article", { name: /^Ana\s*,?\s*9:43$/ })).toBeVisible();
  });

  it("builds the name from the elements' own text, so an id is a real reference in both layouts", async () => {
    const { host } = await render(
      <>
        <Message role="assistant" name="Mara" time="9:41">
          Hello
        </Message>
        <Message role="user" variant="reply" name="Ana" time="9:43">
          Hey
        </Message>
      </>,
    );
    const names = [...host.querySelectorAll("article")].map((article) => {
      const ids = article.getAttribute("aria-labelledby")!.split(" ");
      expect(ids.every((id) => id !== "" && document.getElementById(id) !== null)).toBe(true);
      return ids.map((id) => document.getElementById(id)!.textContent!.trim());
    });
    expect(names[0]).toHaveLength(1);
    expect(names[0]![0]).toMatch(/^Mara\s*,?\s*9:41$/);
    expect(names[1]).toEqual(["Ana", "9:43"]);
  });

  it("leaves an app's own aria-labelledby as it is, in both layouts", async () => {
    const { host } = await render(
      <>
        <Message role="assistant" name="Mara" time="9:41" aria-labelledby="custom">
          Hello
        </Message>
        <Message role="user" variant="reply" name="Ana" time="9:43" aria-labelledby="custom">
          Hey
        </Message>
      </>,
    );
    const articles = [...host.querySelectorAll("article")];
    expect(articles).toHaveLength(2);
    for (const article of articles) expect(article.getAttribute("aria-labelledby")).toBe("custom");
  });

  it("keeps an app's own aria-label and adds no aria-labelledby, in both layouts", async () => {
    const { host } = await render(
      <>
        <Message role="assistant" name="Mara" time="9:41" aria-label="From Mia">
          Hello
        </Message>
        <Message role="user" variant="reply" name="Ana" time="9:43" aria-label="From Mia">
          Hey
        </Message>
      </>,
    );
    const articles = [...host.querySelectorAll("article")];
    expect(articles).toHaveLength(2);
    for (const article of articles) {
      expect(article.getAttribute("aria-label")).toBe("From Mia");
      expect(article.hasAttribute("aria-labelledby")).toBe(false);
    }
  });

  it("keeps Sending out of the article's name while it is described as Sending", async () => {
    const { message } = await render(
      <Message role="user" variant="reply" name="Ana" time="9:43" pending>
        Hey
      </Message>,
    );
    await expect.poll(() => message.getAttribute("aria-describedby") && document.getElementById(message.getAttribute("aria-describedby")!)?.textContent).toBeTruthy();
    await expect.element(page.getByRole("article", { name: /^Ana\s*,?\s*9:43$/ })).toBeVisible();
  });

  it("puts the user's messages at the end in the primary color and others at the start", async () => {
    const { host } = await render(
      <>
        <Message role="user" name="Ana">
          How hot?
        </Message>
        <Message role="assistant" name="Ouro">
          220°C.
        </Message>
      </>,
    );
    const [user, assistant] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const hostBox = host.getBoundingClientRect();
    const userBubble = bubbleOf(user!).getBoundingClientRect();
    expect(userBubble.right).toBeGreaterThan(hostBox.right - 60);
    expect(userBubble.left).toBeGreaterThan(hostBox.left + hostBox.width / 2);
    // The user's avatar is at the far end, after the bubble.
    expect(user!.querySelector('[data-ouro="avatar"]')!.getBoundingClientRect().left).toBeGreaterThanOrEqual(userBubble.right);
    expect(bubbleOf(assistant!).getBoundingClientRect().left).toBeGreaterThan(hostBox.left);
    expect(bubbleOf(assistant!).getBoundingClientRect().left).toBeLessThan(hostBox.left + 60);
    const probe = document.createElement("span");
    probe.style.color = "var(--primary)";
    host.append(probe);
    expect(getComputedStyle(bubbleOf(user!)).backgroundColor).toBe(getComputedStyle(probe).color);
    probe.style.color = "var(--muted)";
    expect(getComputedStyle(bubbleOf(assistant!)).backgroundColor).toBe(getComputedStyle(probe).color);
    probe.remove();
  });

  it("hides the user's own name visually but keeps it for screen readers", async () => {
    const { message } = await render(
      <Message role="user" name="Ana">
        Hi
      </Message>,
    );
    const author = message.querySelector<HTMLElement>("[data-ouro-message-author]")!;
    expect(author.textContent).toBe("Ana");
    expect(author.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  });

  it("shows the author's avatar from main's Avatar, silent because the name is written", async () => {
    const { host } = await render(
      <>
        <Message role="assistant" name="Ouro Agent">
          Hi
        </Message>
        <Message role="user" name="Ana" avatar={false}>
          Hi
        </Message>
      </>,
    );
    const avatars = host.querySelectorAll<HTMLElement>('[data-ouro="avatar"]');
    expect(avatars).toHaveLength(1);
    expect(avatars[0]!.querySelector("[data-ouro-avatar-initials]")!.getAttribute("data-ouro-avatar-initials")).toBe("OA");
    expect(avatars[0]!.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows a system message centered and quiet, without avatar or bubble", async () => {
    const { host, message } = await render(
      <Message role="system" name="Ouro">
        Ana joined the conversation
      </Message>,
    );
    expect(message.querySelector('[data-ouro="avatar"]')).toBeNull();
    const content = bubbleOf(message);
    expect(getComputedStyle(content).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    const box = content.getBoundingClientRect();
    const hostBox = host.getBoundingClientRect();
    expect(Math.abs(box.left - hostBox.left - (hostBox.right - box.right))).toBeLessThan(2);
  });

  it("lists attachments under the bubble", async () => {
    const { message } = await render(
      <Message role="user" name="Ana" attachments={<Attachment name="menu.pdf" />}>
        Here it is
      </Message>,
    );
    const attachment = message.querySelector<HTMLElement>('[data-ouro="attachment"]')!;
    expect(bubbleOf(message).contains(attachment)).toBe(false);
    expect(attachment.getBoundingClientRect().top).toBeGreaterThanOrEqual(bubbleOf(message).getBoundingClientRect().bottom);
  });

  it("is busy while streaming, with a typing indicator the app can name", async () => {
    const { message, rerender } = await render(<Message role="assistant" name="Ouro" streaming />);
    expect(message.getAttribute("aria-busy")).toBe("true");
    expect(bubbleOf(message).textContent).toBe("Writing");
    await rerender(<Message role="assistant" name="Ouro" streaming streamingLabel="Écrit" />);
    expect(bubbleOf(message).textContent).toBe("Écrit");
    await rerender(
      <Message role="assistant" name="Ouro">
        Done
      </Message>,
    );
    expect(message.hasAttribute("aria-busy")).toBe(false);
    expect(bubbleOf(message).textContent).toBe("Done");
  });

  it("draws the typing indicator's dots in the text's colour under forced colours, so they never vanish into the page", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      const { message } = await render(<Message role="assistant" name="Ouro" streaming />);
      const probe = document.createElement("span");
      probe.style.color = "CanvasText";
      document.body.append(probe);
      const canvasText = getComputedStyle(probe).color;
      probe.remove();
      const dots = [...message.querySelectorAll<HTMLElement>("[data-ouro-message-typing] > [aria-hidden]")];
      expect(dots).toHaveLength(3);
      for (const dot of dots) expect(getComputedStyle(dot).backgroundColor).toBe(canvasText);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("pulses the typing indicator's three dots in turn, each 0.2s after the one before", async () => {
    const { message } = await render(<Message role="assistant" name="Ouro" streaming />);
    const dots = [...message.querySelectorAll("[data-ouro-message-typing] > [aria-hidden]")];
    expect(dots.map((dot) => getComputedStyle(dot).animationName)).toEqual(["ouro-pulse", "ouro-pulse", "ouro-pulse"]);
    expect(dots.map((dot) => getComputedStyle(dot).animationDelay)).toEqual(["0s", "0.2s", "0.4s"]);
  });

  it("stands the typing indicator's dots still under reduced motion, all three drawn", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      const { message } = await render(<Message role="assistant" name="Ouro" streaming />);
      const dots = [...message.querySelectorAll("[data-ouro-message-typing] > [aria-hidden]")];
      expect(dots).toHaveLength(3);
      expect(dots.map((dot) => getComputedStyle(dot).animationName)).toEqual(["none", "none", "none"]);
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("mounts in one commit, without drawing itself again once its element is there, in a list's layer too", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    const layer = createRowLayer<MessageBarData>();
    let commits = 0;
    flushSync(() =>
      root.render(
        <Profiler id="messages" onRender={() => (commits += 1)}>
          <Message role="assistant" name="Ana">
            Hi
          </Message>
          <RowLayerContext.Provider value={layer as RowLayer<unknown>}>
            <Message variant="chat" role="assistant" name="Ana" actions={actionsFor([])}>
              Hello
            </Message>
          </RowLayerContext.Provider>
        </Profiler>,
      ),
    );
    expect(commits).toBe(1);
    expect(layer.get(host.querySelectorAll("article")[1]!)?.slot()).toBe(host.querySelectorAll("article")[1]!.querySelector("[data-ouro-message-content]")!.parentElement);
    await act(async () => root.unmount());
    host.remove();
  });

  it("keeps one element in a list's layer as it draws again and changes variant, and takes it out as it unmounts", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    const layer = createRowLayer<MessageBarData>();
    // Each row the layer tells of, with whether the layer has it at that moment.
    const told: { row: Element; has: boolean }[] = [];
    layer.listen((row) => told.push({ row, has: layer.get(row) !== undefined }));
    const show = (variant: MessageProps["variant"], text: string) =>
      root.render(
        <RowLayerContext.Provider value={layer as RowLayer<unknown>}>
          <Message variant={variant} role="assistant" name="Ana" actions={actionsFor([])}>
            {text}
          </Message>
        </RowLayerContext.Provider>,
      );
    await act(async () => show("chat", "Hello"));
    const article = host.querySelector("article")!;
    await act(async () => show("chat", "Hello again"));
    await act(async () => show("default", "Hello again"));
    // Both variants draw an article in the same place, so React keeps the node and the layer keeps it in throughout.
    expect(host.querySelector("article")).toBe(article);
    expect(told.length).toBe(3);
    expect(told.every(({ row, has }) => row === article && has)).toBe(true);
    await act(async () => root.unmount());
    expect(layer.get(article)).toBeUndefined();
    expect(told.at(-1)).toEqual({ row: article, has: false });
    host.remove();
  });

  it("keeps an aria-busy the app passes while it is not streaming", async () => {
    const { message } = await render(
      <Message role="assistant" name="Ouro" aria-busy>
        Done
      </Message>,
    );
    expect(message.getAttribute("aria-busy")).toBe("true");
  });

  it("shows partial text, not the indicator, while text streams in", async () => {
    const { message } = await render(
      <Message role="assistant" name="Ouro" streaming>
        Preheat
      </Message>,
    );
    expect(bubbleOf(message).textContent).toBe("Preheat");
    expect(message.getAttribute("aria-busy")).toBe("true");
  });

  it("wraps long words inside the bubble", async () => {
    const { host, message } = await render(
      <Message role="assistant" name="Ouro">
        {"x".repeat(400)}
      </Message>,
    );
    expect(bubbleOf(message).getBoundingClientRect().right).toBeLessThanOrEqual(host.getBoundingClientRect().right);
  });

  it("renders in server HTML and hydrates without a warning", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const node = (
      <Message role="assistant" name="Ouro" attachments={<Attachment name="menu.pdf" />}>
        Hello
      </Message>
    );
    const html = renderToString(node);
    expect(html).toContain("<article");
    expect(html).toContain("Hello");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const recoverable = vi.fn();
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(host, node, { onRecoverableError: recoverable });
    });
    roots.push(root);
    expect(recoverable).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("forwards a ref and lets app layout classes win", async () => {
    let element: HTMLElement | null = null;
    const { message } = await render(
      <Message role="user" name="Ana" className="mt-4" ref={(node) => void (element = node)}>
        Hi
      </Message>,
    );
    expect(element).toBe(message);
    expect(getComputedStyle(message).marginTop).toBe("16px");
  });

  it("keeps the loading name's line and avatar visible in forced colours", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      const { message } = await render(
        <Message variant="post" role="assistant" name={null} time="9:41">
          Hi
        </Message>,
      );
      for (const shape of message.querySelectorAll<HTMLElement>('[data-ouro="skeleton"]')) {
        const bar = shape.matches("[data-shape=text]") ? shape.querySelector<HTMLElement>(":scope > span > span")! : shape;
        expect(getComputedStyle(bar).outlineStyle).toBe("solid");
      }
      expect(message.querySelectorAll('[data-ouro="skeleton"]').length).toBe(2);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("holds the name's place with a name-sized line while it loads, so nothing moves when it arrives", async () => {
    for (const variant of ["default", "chat", "post", "reply"] as const) {
      const shown = (name: string | null) => (
        <Message variant={variant} role="assistant" name={name} time="9:41">
          Preheat the oven to 220°C.
        </Message>
      );
      const { message, rerender } = await render(shown(null));
      const author = message.querySelector<HTMLElement>("[data-ouro-message-author]")!;
      const loading = author.querySelector<HTMLElement>("[data-ouro-message-name-loading]")!;
      expect(loading.querySelector('[data-ouro="skeleton"]')).not.toBeNull();
      expect(loading.querySelector(".sr-only")!.textContent).toBe("Name loading");
      expect(loading.getBoundingClientRect().width).toBeGreaterThan(20);
      const avatar = message.querySelector<HTMLElement>('[data-ouro="avatar"]');
      expect(avatar!.getAttribute("data-name-loading")).toBe("");
      const [height, authorHeight] = [message.getBoundingClientRect().height, author.getBoundingClientRect().height];
      await rerender(shown("Ana Lind"));
      expect(message.querySelector("[data-ouro-message-name-loading]")).toBeNull();
      expect(message.querySelector("[data-ouro-message-author]")!.textContent).toContain("Ana Lind");
      expect(message.querySelector("[data-name-loading]")).toBeNull();
      expect(message.getBoundingClientRect().height).toBe(height);
      expect(message.querySelector<HTMLElement>("[data-ouro-message-author]")!.getBoundingClientRect().height).toBe(authorHeight);
    }
    await render(
      <Message role="assistant" name={null} nameLoadingLabel="Nom en cours" nameContent={<b>Ana</b>}>
        Hi
      </Message>,
    );
    const last = mounted.at(-1)!.querySelector<HTMLElement>("[data-ouro-message-name-loading] .sr-only")!;
    expect(last.textContent).toBe("Nom en cours");
    expect(mounted.at(-1)!.querySelector("b")).toBeNull();
    // An Avatar element with a presence gets a fix that keeps the name loading.
    await render(
      <Message role="assistant" name={null} avatar={<Avatar name={null} alt="" />} presence="busy" presenceLabel="Busy">
        Hi
      </Message>,
    );
    expect(String(warn.mock.calls.at(-1)?.[0])).toContain('avatar={<Avatar name={null} alt="" size="sm" presence="busy"');
  });
});

describe("Message development messages", () => {
  it("warns of nothing when the props are right", async () => {
    await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM" actions={actionsFor([])} menu={menu} footer={<span>Seen</span>}>
          Hi
        </Message>
        <Message variant="post" role="assistant" name="Jonah Vale" subject="Agenda" actions={actionsFor([])}>
          Hi
        </Message>
        <Message variant="reply" role="user" name="Priya Okafor" continued>
          Hi
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" actionsPlacement="beside" actions={actionsFor([])}>
          Hi
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" statusMark={<span>Seen</span>}>
          Hi
        </Message>
        <Message role="user" name="Ana" statusMark={<span>Sent</span>}>
          Default layout
        </Message>
        <Message role="assistant" name="Ouro">
          Hi
        </Message>
        <Message variant="chat" role="assistant" name="Theo Brandt" presence="away" presenceLabel="Away">
          Hi
        </Message>
        <Message variant="chat" role="assistant" name="Theo Brandt" avatar={<Avatar name="Theo Brandt" alt="" size="sm" presence="away" presenceLabel="Away" />}>
          Hi
        </Message>
      </>,
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown role", { role: "bot" }, 'role="bot" is not a role; use "user", "assistant" or "system"', '<Message role="assistant" name="Ouro">'],
    ["from", { from: "user" }, "from is not a prop", '<Message role="user" name="Ana">'],
    ["sender", { sender: "Ana" }, "sender is not a prop", '<Message role="user" name="Ana">'],
    ["author", { author: "Ana" }, "author is not a prop", '<Message role="user" name="Ana">'],
    ["content", { content: "Hi" }, "content is not a prop; the message is the children", '<Message role="user" name="Ana">Hi</Message>'],
    ["an unknown variant", { variant: "bubble" }, 'variant="bubble" is not a variant; use "default", "chat", "post" or "reply"', '<Message variant="chat" role="assistant" name="Grace">'],
    ["an unknown bubble", { variant: "chat", bubble: "glass" }, 'bubble="glass" is not a bubble; use "filled" or "raised"', '<Message variant="chat" bubble="raised">'],
    ["own", { own: true }, 'own is not a prop; the user\'s own messages are role="user"', '<Message role="user" variant="chat">'],
    ["timestamp", { timestamp: "9:41" }, "timestamp is not a prop", '<Message time="9:41 AM" dateTime={iso}>'],
    ["replyTo", { replyTo: "message-1" }, "replyTo is not a prop; the message this one replies to is quote", '<Message quote={{ author: "Ana", excerpt: "Lunch?" }}>'],
    ["error", { error: "Not sent" }, "error is not a prop; a message that did not send is failed", '<Message role="user" failed={{ onRetry: retry }}>'],
    ["status", { status: "failed" }, "status is not a prop; a message that did not send is failed", '<Message role="user" failed={{ onRetry: retry }}>'],
    ["onRetry", { onRetry: () => {} }, "onRetry is not a prop; a message that did not send is failed", '<Message role="user" failed={{ onRetry: retry }}>'],
    ["a continued post", { variant: "post", continued: true }, "a post is never continued: every post shows its author", '<Message variant="reply" continued>'],
    ["a subject off a post", { variant: "chat", subject: "Hi" }, "subject shows only on a post", '<Message variant="post" subject="Launch plan">'],
    [
      'a statusMark off role="user"',
      { statusMark: <span>Seen</span> },
      'statusMark shows only on role="user" with a bubble, where it has a corner to seat against: variant="default", or variant="chat" or a bubbled reply',
      '<Message role="user" statusMark={<Text size="xs" tone="secondary">Seen</Text>}>',
    ],
    [
      "a statusMark on a post",
      { role: "user", variant: "post", statusMark: <span>Seen</span> },
      'statusMark shows only on role="user" with a bubble, where it has a corner to seat against: variant="default", or variant="chat" or a bubbled reply',
      '<Message role="user" statusMark={<Text size="xs" tone="secondary">Seen</Text>}>',
    ],
    ["an unknown actions placement", { variant: "reply", actionsPlacement: "below" }, 'actionsPlacement="below" is not a placement; use "corner" or "beside"', '<Message variant="chat" actionsPlacement="beside">'],
    [
      "a presence beside an Avatar element",
      { presence: "busy", presenceLabel: "In a meeting", avatar: <Avatar name="Ouro" alt="" size="sm" /> },
      "presence does not reach an Avatar element passed as avatar; give that Avatar the presence",
      'avatar={<Avatar name="Ouro" alt="" size="sm" presence="busy" presenceLabel="In a meeting" />}',
    ],
    [
      "a presence without words beside an Avatar element",
      { presence: "out-of-office", avatar: <Avatar name="Ouro" alt="" size="sm" /> },
      "presence does not reach an Avatar element passed as avatar; give that Avatar the presence",
      'avatar={<Avatar name="Ouro" alt="" size="sm" presence="out-of-office" presenceLabel="Out of office" />}',
    ],
  ])("warns for %s with the fix", async (_name, extra, problem, fix) => {
    const props = { role: "assistant", name: "Ouro", children: "Hi", ...extra } as unknown as Parameters<typeof Message>[0];
    const { message } = await render(<Message {...props} />);
    expect(warn).toHaveBeenCalledWith(`[ouro-ui] Message: ${problem}. Fix: ${fix}.`);
    expect(message.hasAttribute("from")).toBe(false);
    expect(message.hasAttribute("content")).toBe(false);
  });

  it("shows no subject off a post", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Ouro" subject="Agenda">
        Hi
      </Message>,
    );
    expect(message.querySelector("[data-ouro-message-subject]")).toBeNull();
  });

  it("shows no statusMark off role=\"user\" or without a bubble", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Ouro" statusMark={<span>Seen</span>}>
          Hi
        </Message>
        <Message variant="post" role="user" name="Ana" statusMark={<span>Seen</span>}>
          Hi
        </Message>
        <Message role="assistant" name="Ouro" statusMark={<span>Seen</span>}>
          Default layout
        </Message>
      </>,
    );
    const [assistant, post, defaultAssistant] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(assistant!.querySelector("[data-ouro-message-status-mark]")).toBeNull();
    expect(post!.querySelector("[data-ouro-message-status-mark]")).toBeNull();
    expect(defaultAssistant!.querySelector("[data-ouro-message-status-mark]")).toBeNull();
  });

  it.each([
    ["null", null],
    ["false", false as const],
  ])("shows no statusMark that is %s, in the default layout or a bubble", async (_label, mark) => {
    const { host } = await render(
      <>
        <Message role="user" name="Ana" statusMark={mark}>
          Default layout
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" statusMark={mark}>
          Hi
        </Message>
      </>,
    );
    const [defaultLayout, chat] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(defaultLayout!.querySelector("[data-ouro-message-status-mark]")).toBeNull();
    expect(chat!.querySelector("[data-ouro-message-status-mark]")).toBeNull();
  });

  it("renders an unknown role as an assistant message", async () => {
    const props = { role: "bot", name: "Ouro", children: "Hi" } as unknown as Parameters<typeof Message>[0];
    const { message } = await render(<Message {...props} />);
    expect(message.getAttribute("data-role")).toBe("assistant");
  });

  it("warns when name is missing", async () => {
    const props = { role: "assistant", children: "Hi" } as unknown as Parameters<typeof Message>[0];
    await render(<Message {...props} />);
    expect(warn).toHaveBeenCalledWith(
      '[ouro-ui] Message: name is missing, so screen readers cannot say who wrote it. Fix: <Message role="assistant" name="Ouro">.',
    );
  });

  it("checks the className", async () => {
    await render(
      <Message role="user" name="Ana" className="bg-blue-500">
        Hi
      </Message>,
    );
    expect(warn).toHaveBeenCalledWith(
      '[ouro-ui] Message: "bg-blue-500" sets appearance, and className is for layout only. Fix: remove "bg-blue-500"; the bubble color follows role.',
    );
  });
});

const probeColor = (host: HTMLElement, value: string) => {
  const probe = document.createElement("span");
  probe.style.color = value;
  host.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
};
const headerOf = (message: HTMLElement) => message.querySelector<HTMLElement>("[data-ouro-message-header]")!;
const visible = (element: Element) => element.getBoundingClientRect().width > 1;

const lunch = "Lunch on Friday? The bakery on the corner opens at noon, and they keep a long table for groups if you call ahead.";

describe("Message quote", () => {
  it("shows the quote at the top of the message: a bar, the author in semibold and the excerpt on one line, cut with an ellipsis", async () => {
    for (const variant of ["default", "chat", "post", "reply"] as const) {
      const { message } = await render(
        <Message variant={variant} role="assistant" name="Mara Quill" subject={variant === "post" ? "Friday" : undefined} quote={{ author: "Ana Lind", excerpt: lunch }}>
          Count me in.
        </Message>,
      );
      const content = bubbleOf(message);
      const quote = content.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
      expect(quote.tagName, variant).toBe("BLOCKQUOTE");
      expect(getComputedStyle(quote).marginInlineStart, variant).toBe("0px");
      expect(quote.compareDocumentPosition(content.lastChild!) & Node.DOCUMENT_POSITION_FOLLOWING, variant).toBeTruthy();
      const bar = quote.querySelector<HTMLElement>("[data-ouro-message-quote-bar]")!;
      const author = quote.querySelector<HTMLElement>("[data-ouro-message-quote-author]")!;
      const excerpt = quote.querySelector<HTMLElement>("[data-ouro-message-quote-excerpt]")!;
      expect(bar.getAttribute("aria-hidden"), variant).toBe("true");
      expect(bar.getBoundingClientRect().width, variant).toBe(2);
      expect(getComputedStyle(quote).backgroundColor, variant).toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(quote).boxShadow, variant).toBe("none");
      expect(getComputedStyle(author).fontWeight, variant).toBe("600");
      expect(author.textContent, variant).toBe("Ana Lind");
      expect(getComputedStyle(excerpt).textOverflow, variant).toBe("ellipsis");
      expect(getComputedStyle(excerpt).whiteSpace, variant).toBe("nowrap");
      expect(excerpt.scrollWidth, variant).toBeGreaterThan(excerpt.clientWidth);
      expect(excerpt.getBoundingClientRect().height, variant).toBeCloseTo(parseFloat(getComputedStyle(excerpt).lineHeight), 0);
    }
  });

  it("is read before the text, as the label and the excerpt", async () => {
    const { message } = await render(
      <Message variant="chat" role="user" name="Priya Okafor" quote={{ author: "Ana Lind", excerpt: "Lunch on Friday?" }}>
        Count me in.
      </Message>,
    );
    const quote = message.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    expect(quote.querySelector("[data-ouro-message-quote-author]")!.getAttribute("aria-hidden")).toBe("true");
    expect(quote.querySelector(".sr-only")!.textContent).toBe("Reply to Ana Lind: ");
    expect(bubbleOf(message).textContent).toBe("Reply to Ana Lind: Ana LindLunch on Friday?Count me in.");
  });

  it("reads label for other languages, and shows the author's avatar before the name", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Mittagessen?", label: "Zitat von Ana", avatar: <Avatar name="Ana Lind" alt="" size="xs" /> }}>
        Ja.
      </Message>,
    );
    const quote = message.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    expect(quote.querySelector(".sr-only")!.textContent).toBe("Zitat von Ana: ");
    const avatar = quote.querySelector('[data-ouro="avatar"]')!;
    expect(quote.querySelector("[data-ouro-message-quote-bar]")!.compareDocumentPosition(avatar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(avatar.compareDocumentPosition(quote.querySelector("[data-ouro-message-quote-author]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is a button with onActivate, named by the quote, which keyboard and pointer press", async () => {
    const onActivate = vi.fn();
    const { message } = await render(
      <Message role="user" name="Priya Okafor" quote={{ author: "Ana Lind", excerpt: "Lunch on Friday?", onActivate }}>
        Count me in.
      </Message>,
    );
    const button = page.getByRole("button", { name: "Reply to Ana Lind: Lunch on Friday?" });
    await userEvent.click(button);
    expect(onActivate).toHaveBeenCalledTimes(1);
    const element = button.element() as HTMLButtonElement;
    expect(element.type).toBe("button");
    expect(element.getAttribute("data-ouro-control")).toBe("message");
    expect(element.getAttribute("data-ouro-part")).toBe("quote");
    expect(element.hasAttribute("data-ouro-message-quote")).toBe(true);
    expect(bubbleOf(message).firstElementChild).toBe(element);
    await tabFromTop();
    expect(document.activeElement).toBe(element);
    await userEvent.keyboard("{Enter}");
    expect(onActivate).toHaveBeenCalledTimes(2);
    expect(element.getBoundingClientRect().width).toBeCloseTo(bubbleOf(message).getBoundingClientRect().width - 2 * parseFloat(getComputedStyle(bubbleOf(message)).paddingInlineStart), 0);
  });

  it("reads the day with the author, as a date in the reader's language and time zone or as the app's own words, in a time element", async () => {
    const at = Date.UTC(2026, 2, 3, 12);
    const { message } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Lunch?", at }}>
          One
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Lunch?", at, atText: "Yesterday" }}>
          Two
        </Message>
      </>,
    );
    const quotes = [...message.parentElement!.querySelectorAll<HTMLElement>("[data-ouro-message-quote]")];
    const times = quotes.map((quote) => quote.querySelector<HTMLElement>("[data-ouro-message-quote-day] time")!);
    expect(times[0]!.getAttribute("datetime")).toBe(new Date(at).toISOString());
    expect(times[1]!.textContent).toBe("Yesterday");
    expect(times[1]!.parentElement!.textContent).toBe(" \u00b7 Yesterday");
    expect(times[1]!.getAttribute("datetime")).toBe(new Date(at).toISOString());
    expect(quotes[1]!.querySelector(".sr-only")!.textContent).toBe("Reply to Ana Lind, Yesterday: ");
    expect(times[0]!.textContent).toBe(new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" }));
    expect(quotes[0]!.querySelector(".sr-only")!.textContent).toBe(`Reply to Ana Lind, ${times[0]!.textContent}: `);
  });

  it("writes the quote's day with a formatter it keeps, not one built or read from the date each time", async () => {
    const at = Date.UTC(2026, 2, 3, 12);
    const quoted = <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Lunch?", at }}>One</Message>;
    await render(quoted);
    const made = vi.spyOn(Intl, "DateTimeFormat");
    const read = vi.spyOn(Date.prototype, "toLocaleDateString");
    try {
      const { message } = await render(quoted);
      expect(message.querySelector("[data-ouro-message-quote-day] time")!.textContent).not.toBe("");
      expect(made).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    } finally {
      made.mockRestore();
      read.mockRestore();
    }
  });

  it("on a default message's primary bubble, draws the quote in the bubble's text color, with a gap above the text", async () => {
    const { message } = await render(
      <Message role="user" name="Priya Okafor" quote={{ author: "Ana Lind", excerpt: "Lunch on Friday?" }}>
        Count me in.
      </Message>,
    );
    const bubble = bubbleOf(message);
    const quote = message.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    // As drawn: the excerpt's color is a color-mix, which reads back in oklab.
    const rgb = (color: string) => {
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data].join();
    };
    const ink = rgb(getComputedStyle(bubble).color);
    expect(rgb(getComputedStyle(quote.querySelector("[data-ouro-message-quote-author]")!).color)).toBe(ink);
    expect(rgb(getComputedStyle(quote.querySelector("[data-ouro-message-quote-excerpt]")!).color)).toBe(ink);
    expect(getComputedStyle(quote).marginBlockEnd).toBe("8px");
    expect(quote.getAttribute("data-ouro-allow-why")).toBe("the quote rule is a 2px stroke, which cannot hold a concentric corner");
  });

  it("writes the quote's day in en-US in UTC on the server, hydrates without a mismatch, then writes the reader's", async () => {
    const at = Date.UTC(2026, 2, 3, 23, 30);
    const node = (
      <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Lunch?", at }}>
        One
      </Message>
    );
    const html = renderToString(node);
    expect(html).toContain(`>${new Date(at).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" })}</time>`);
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const recoverable = vi.fn();
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(host, node, { onRecoverableError: recoverable });
    });
    roots.push(root);
    expect(recoverable).not.toHaveBeenCalled();
    expect(host.querySelector("[data-ouro-message-quote-day] time")!.textContent).toBe(new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" }));
  });

  it("draws no day for an at that is not a date", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Lunch?", at: "never", atText: "Yesterday" }}>
        Hi
      </Message>,
    );
    expect(message.querySelector("[data-ouro-message-quote-day]")).toBeNull();
    expect(message.querySelector(".sr-only")!.textContent).toBe("Reply to Ana Lind: ");
  });

  it("puts a quote's context above it, outside the button, so its link is its own control", async () => {
    const onActivate = vi.fn();
    const onOpen = vi.fn();
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Lunch?", onActivate, context: <>Replied in thread: <Button size="inline" variant="plain" onClick={onOpen}>Friday plans</Button></> }}>
        Hi
      </Message>,
    );
    const context = message.querySelector<HTMLElement>("[data-ouro-message-quote-context]")!;
    const quote = message.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    expect(quote.contains(context)).toBe(false);
    expect(context.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(page.getByRole("button", { name: "Friday plans" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("reads a quote's context on the primary bubble's own colours", async () => {
    const { message } = await render(
      <Message role="user" name="Mara Quill" quote={{ author: "Ana Lind", excerpt: "Lunch?", context: "Replied in thread" }}>
        Hi
      </Message>,
    );
    expect(message.querySelector<HTMLElement>("[data-ouro-message-quote-group]")!.style.cssText).not.toBe("");
  });

  it("shows no quote without one", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill">
        Hi
      </Message>,
    );
    expect(message.querySelector("[data-ouro-message-quote]")).toBeNull();
  });
});

describe("Message context", () => {
  it.each(["default", "chat", "post", "reply"] as const)("shows the context above the quote and the text, first in the content: %s", async (variant) => {
    const { message } = await render(
      <Message variant={variant} role="assistant" name="Mara Quill" subject={variant === "post" ? "Friday" : undefined} context="Replied in thread" quote={{ author: "Ana Lind", excerpt: "Lunch on Friday?" }}>
        <span data-line="">Count me in.</span>
      </Message>,
    );
    const content = bubbleOf(message);
    const context = message.querySelector<HTMLElement>("[data-ouro-message-context]")!;
    const quote = message.querySelector<HTMLElement>("[data-ouro-message-quote]")!;
    const text = message.querySelector<HTMLElement>("[data-line]")!;
    expect(message.hasAttribute("context"), variant).toBe(false);
    expect(content.firstElementChild, variant).toBe(context);
    expect(context.textContent, variant).toBe("Replied in thread");
    expect(visible(context), variant).toBe(true);
    expect(context.getBoundingClientRect().bottom, variant).toBeLessThanOrEqual(quote.getBoundingClientRect().top);
    expect(context.getBoundingClientRect().bottom, variant).toBeLessThanOrEqual(text.getBoundingClientRect().top);
  });

  it("is read before the quote and the text", async () => {
    const { message } = await render(
      <Message variant="chat" role="user" name="Priya Okafor" context="Replied in thread" quote={{ author: "Ana Lind", excerpt: "Lunch on Friday?" }}>
        Count me in.
      </Message>,
    );
    expect(bubbleOf(message).textContent).toBe("Replied in threadReply to Ana Lind: Ana LindLunch on Friday?Count me in.");
  });

  it.each([undefined, null, false, ""])("renders no context for %j", async (context) => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" context={context}>
        Hi
      </Message>,
    );
    expect(message.querySelector("[data-ouro-message-context]")).toBeNull();
    expect(bubbleOf(message).textContent).toBe("Hi");
  });

  it.each(["default", "chat", "reply"] as const)("shows the context on a continued %s message too", async (variant) => {
    const { message } = await render(
      <Message variant={variant} role="assistant" name="Mara Quill" continued context="Replied in thread" quote={{ author: "Ana Lind", excerpt: "Lunch on Friday?" }}>
        Count me in.
      </Message>,
    );
    const context = message.querySelector<HTMLElement>("[data-ouro-message-context]")!;
    expect(message.hasAttribute("data-continued"), variant).toBe(true);
    expect(visible(context), variant).toBe(true);
    expect(bubbleOf(message).firstElementChild, variant).toBe(context);
  });

  it.each(["chat", "post", "reply"] as const)("shows a context on a message with no text, so the line is not hidden: %s", async (variant) => {
    const { message } = await render(<Message variant={variant} role="user" name="Priya Okafor" context="Replied in thread" />);
    expect(bubbleOf(message).hidden, variant).toBe(false);
    expect(visible(message.querySelector("[data-ouro-message-context]")!), variant).toBe(true);
  });

  it("takes the bubble's text color on a default user's primary bubble, where a muted line would fail contrast", async () => {
    const { message } = await render(
      <Message role="user" name="Priya Okafor" context="Replied in thread">
        Count me in.
      </Message>,
    );
    const context = message.querySelector<HTMLElement>("[data-ouro-message-context]")!;
    expect(getComputedStyle(context).color).toBe(getComputedStyle(bubbleOf(message)).color);
  });

  it("keeps the context muted on other surfaces, such as an assistant's default bubble and a raised chat bubble", async () => {
    const { message } = await render(
      <Message role="assistant" name="Mara Quill" context="Replied in thread">
        Count me in.
      </Message>,
    );
    const context = message.querySelector<HTMLElement>("[data-ouro-message-context]")!;
    expect(getComputedStyle(context).color).not.toBe(getComputedStyle(bubbleOf(message)).color);
    const mine = await render(
      <Message variant="chat" role="user" name="Bo">
        Mine
      </Message>,
    );
    expect(mine.host.querySelector("[data-ouro-message-content]")!.className).toContain("group-has-[+[data-continued]]/message:rounded-ee-(--ouro-jr)");
    const raised = await render(
      <Message variant="chat" role="user" bubble="raised" name="Priya Okafor" context="Replied in thread">
        Count me in.
      </Message>,
    );
    const raisedContext = raised.message.querySelector<HTMLElement>("[data-ouro-message-context]")!;
    expect(getComputedStyle(raisedContext).color).not.toBe(getComputedStyle(bubbleOf(raised.message)).color);
  });
});

describe("Message chat", () => {
  it.each(["default", "chat", "post", "reply"] as const)("keeps adjacent rich blocks apart in a %s message", async (variant) => {
    const { message } = await render(
      <Message variant={variant} role="assistant" name="Assistant">
        <Table caption="Tasks" columns={[{ key: "task", header: "Task" }]} rows={[{ task: "Launch" }]} />
        <CodeBlock code="npm test" />
      </Message>,
    );
    const table = message.querySelector<HTMLElement>('[data-ouro="table"]')!;
    const code = message.querySelector<HTMLElement>('[data-ouro="code-block"]')!;
    const step = document.createElement("div");
    step.style.height = "calc(var(--spacing) * 0.5)";
    bubbleOf(message).append(step);
    expect(code.getBoundingClientRect().top - table.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(step.getBoundingClientRect().height - 0.5);
    step.remove();
  });

  it.each(["light", "dark"])("keeps a wide table's scrolling surface distinct from its bubble in %s", async (scheme) => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.toggle("dark", scheme === "dark");
    try {
      const { message } = await render(
        <Message variant="chat" role="assistant" name="Assistant">
          <Table caption="Tasks" columns={[{ key: "task", header: "Task" }]} rows={[{ task: "A long task ".repeat(20) }]} />
        </Message>,
      );
      const viewport = message.querySelector<HTMLElement>("[data-scroll-viewport]")!;
      expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth);
      expect(getComputedStyle(viewport).backgroundColor).not.toBe(getComputedStyle(bubbleOf(message)).backgroundColor);
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("shows that a wide table or a long line of code in a bubble scrolls sideways", async () => {
    const columns = ["Task", "Owner", "Status", "Due", "Notes"];
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill">
        <Table caption="Launch tasks">
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column}>{column}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              {columns.map((column) => (
                // No-break spaces, so each cell is one long line.
                <TableCell key={column}>{`Waiting on the final copy of the ${column.toLowerCase()}`.replaceAll(" ", "\u00a0")}</TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
        <CodeBlock code={`curl https://api.example.com/v1/launches?${"status=waiting&".repeat(8)}`} />
      </Message>,
    );
    const viewport = message.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const code = message.querySelector<HTMLElement>('[data-ouro-part="code"]')!;
    for (const box of [viewport, code]) {
      await expect.poll(() => box.scrollWidth > box.clientWidth).toBe(true);
    }
    await expect.poll(() => getComputedStyle(viewport).maskImage).toContain("linear-gradient");
    expect(getComputedStyle(code).maskImage).toContain("linear-gradient");
    // The bubble stays inside the list's width, rather than growing to the table's.
    expect(message.getBoundingClientRect().width).toBeLessThanOrEqual(600);
  });

  it("evens its inset around a code block that starts or ends the bubble, instead of the text inset", async () => {
    const { message: ending } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill">
        <CodeBlock code="echo hi" />
      </Message>,
    );
    const endingBubble = bubbleOf(ending).getBoundingClientRect();
    const endingCode = ending.querySelector<HTMLElement>('[data-ouro="code-block"]')!.getBoundingClientRect();
    const endingSideGap = endingCode.left - endingBubble.left;
    expect(endingBubble.bottom - endingCode.bottom).toBeCloseTo(endingSideGap, 0);

    const { message: starting } = await render(
      <Message variant="chat" role="user" bubble="raised" name="Priya Okafor">
        <CodeBlock code="echo hi" />
      </Message>,
    );
    const startingBubble = bubbleOf(starting).getBoundingClientRect();
    const startingCode = starting.querySelector<HTMLElement>('[data-ouro="code-block"]')!.getBoundingClientRect();
    const startingSideGap = startingCode.left - startingBubble.left;
    expect(startingCode.top - startingBubble.top).toBeCloseTo(startingSideGap, 0);
  });

  it("evens its inset around a table or a Markdown reply's code that starts or ends the bubble, and adds none under a post's text", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill">
          <Table caption="Tasks" hideCaption columns={[{ key: "task", header: "Task" }]} rows={[{ task: "Launch" }]} />
        </Message>
        <Message variant="chat" bubble="raised" role="user" name="Priya Okafor">
          <Markdown>{"```\necho hi\n```\n\nThen run it again."}</Markdown>
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor">
          <Markdown>{"Run this:\n\n```\necho hi\n```"}</Markdown>
        </Message>
        <Message variant="post" role="assistant" name="Jonah Vale">
          <CodeBlock code="echo hi" />
        </Message>
      </>,
    );
    const [table, startsWithCode, endsWithCode, post] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const gaps = (message: HTMLElement, selector: string) => {
      const bubble = box(bubbleOf(message));
      const block = box(message.querySelector(selector)!);
      return { side: block.left - bubble.left, top: block.top - bubble.top, bottom: bubble.bottom - block.bottom };
    };
    const around = gaps(table!, '[data-ouro="table"]');
    expect(around.top).toBeCloseTo(around.side, 0);
    expect(around.bottom).toBeCloseTo(around.side, 0);
    const first = gaps(startsWithCode!, '[data-ouro="code-block"]');
    expect(first.top).toBeCloseTo(first.side, 0);
    const last = gaps(endsWithCode!, '[data-ouro="code-block"]');
    expect(last.bottom).toBeCloseTo(last.side, 0);
    // A post's text has no bubble, so nothing evens out there.
    expect(getComputedStyle(bubbleOf(post!)).paddingBottom).toBe("0px");
  });

  it("rounds pictures that fill a bubble's edges from the bubble's own corner, less the inset they sit at, in both looks", async () => {
    const image = { src: picture, alt: "The lake beside the venue", width: 1200, height: 800 };
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill">
          <Lightbox label="Photo from Mara Quill" layout="mosaic" framed={false} images={[image]} />
        </Message>
        <Message variant="chat" bubble="raised" role="user" name="Priya Okafor">
          <Lightbox label="Photo from Priya Okafor" layout="mosaic" framed={false} images={[image]} />
        </Message>
      </>,
    );
    const radius = (element: Element) => Number.parseFloat(getComputedStyle(element).borderTopLeftRadius);
    for (const message of host.querySelectorAll<HTMLElement>('[data-ouro="message"]')) {
      const bubble = bubbleOf(message);
      const frame = message.querySelector<HTMLElement>('[data-ouro="lightbox"] ul')!;
      const inset = box(frame).left - box(bubble).left;
      expect(box(frame).top - box(bubble).top).toBeCloseTo(inset, 0);
      expect(box(bubble).bottom - box(frame).bottom).toBeCloseTo(inset, 0);
      expect(radius(frame)).toBeGreaterThan(0);
      expect(radius(frame)).toBeCloseTo(radius(bubble) - inset, 0);
    }
  });

  it("draws a code block in a bubble as one quiet tonal block: no caption band, hairline or border, and a copy button that shows on hover and focus", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill">
        <CodeBlock code={"npm ci\nnpm test"} language="bash" />
      </Message>,
    );
    const block = message.querySelector<HTMLElement>('[data-ouro="code-block"]')!;
    const style = getComputedStyle(block);
    expect(style.borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(block.querySelector('[data-slot="code-block-rule"]')!).display).toBe("none");
    // The language stays for screen readers, but takes no room.
    const caption = block.querySelector<HTMLElement>('[data-slot="code-block-caption"]')!;
    expect(caption.textContent).toBe("bash");
    expect(caption.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    const code = block.querySelector<HTMLElement>('[data-ouro-part="code"]')!;
    expect(block.getBoundingClientRect().height).toBeLessThan(code.scrollHeight + 4);
    // Only the transparent border sits above the code, where a band was 44px.
    expect(code.getBoundingClientRect().top - block.getBoundingClientRect().top).toBeLessThanOrEqual(1);
    const copy = block.querySelector<HTMLElement>('[data-ouro-part="copy"]')!;
    const floating = copy.closest<HTMLElement>('[data-ouro="copy-button"]')!;
    expect(getComputedStyle(floating).position).toBe("absolute");
    expect(getComputedStyle(floating).opacity).toBe("0");
    copy.focus();
    await expect.poll(() => getComputedStyle(floating).opacity).toBe("1");
  });

  it("fills the user's own bubble with the primary color and puts others' on the muted surface by default, each round with equal corners", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM">
          Morning!
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" time="9:45 AM">
          Hi Mara
        </Message>
      </>,
    );
    const [other, mine] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const hostBox = host.getBoundingClientRect();
    const theirs = getComputedStyle(bubbleOf(other!));
    expect(theirs.backgroundColor).toBe(probeColor(host, "var(--muted)"));
    expect(theirs.color).toBe(probeColor(host, "var(--foreground)"));
    expect(theirs.boxShadow).toBe("none");
    expect(bubbleOf(other!).getBoundingClientRect().left).toBeLessThan(hostBox.left + 60);
    const own = getComputedStyle(bubbleOf(mine!));
    expect(own.backgroundColor).toBe(probeColor(host, "var(--primary)"));
    expect(own.color).toBe(probeColor(host, "var(--primary-foreground)"));
    expect(bubbleOf(mine!).getBoundingClientRect().right).toBeGreaterThan(hostBox.right - 2);
    // A lone bubble has four equal corners, with no sharper tail.
    const radius = (style: CSSStyleDeclaration, corner: string) => Number.parseFloat(style.getPropertyValue(`border-${corner}-radius`));
    expect(radius(own, "top-left")).toBeGreaterThanOrEqual(16);
    for (const style of [own, theirs]) {
      for (const corner of ["top-right", "bottom-right", "bottom-left"]) expect(radius(style, corner)).toBe(radius(style, "top-left"));
    }
  });

  it("keeps the primary color readable inside the user's filled bubble: a link or mention in it takes the bubble's text color", async () => {
    const { host } = await render(
      <Message variant="chat" role="user" name="Priya Okafor">
        <p>
          See <a href="#notes" style={{ color: "var(--primary)" }}>the notes</a> with <span style={{ color: "var(--muted-foreground)" }}>Mara</span>
        </p>
      </Message>,
    );
    const link = host.querySelector("a")!;
    const ink = probeColor(host, "var(--primary-foreground)");
    expect(getComputedStyle(link).color).toBe(ink);
    // Muted text in it reads in the bubble's text color too, which the theme keeps readable on the primary color.
    expect(getComputedStyle(host.querySelector("span[style]")!).color).toBe(ink);
    // Inside it, each color the theme lends what it holds reads as the bubble's text color or its fill.
    const fill = probeColor(host, "var(--primary)");
    const inside = host.querySelector("p")!;
    const read = (token: string) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${token})`;
      inside.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    for (const token of ["--foreground", "--muted-foreground", "--card-foreground", "--ouro-action", "--ring"]) expect(read(token), token).toBe(ink);
    // A primary button's hover and press, and a hover's highlight, are shades between the two, never the page's own.
    for (const token of ["--ouro-action-hover", "--ouro-action-active", "--accent"]) {
      expect(read(token), token).not.toBe(ink);
      expect(read(token), token).not.toBe(probeColor(host, "var(--ouro-bubble)"));
    }
    expect(read("--ouro-action-hover")).not.toBe(read("--ouro-action-active"));
    for (const token of ["--primary-foreground", "--muted", "--card", "--ouro-action-foreground"]) expect(read(token), token).toBe(fill);
    // Outside the bubble the theme is untouched.
    expect(probeColor(host, "var(--primary)")).not.toBe(ink);
  });

  it("draws a reply given a bubble as a chat's message: the user's own filled at the end, others' at the start, and a reply without one unboxed", async () => {
    const { host } = await render(
      <>
        <Message variant="reply" bubble="filled" role="assistant" name="Mara Quill" time="9:41 AM">
          Morning!
        </Message>
        <Message variant="reply" bubble="filled" role="user" name="Priya Okafor" time="9:45 AM">
          Hi Mara
        </Message>
        <Message variant="reply" bubble="raised" role="user" name="Priya Okafor" time="9:46 AM">
          Raised
        </Message>
        <Message variant="reply" role="user" name="Priya Okafor" time="9:47 AM">
          Unboxed
        </Message>
      </>,
    );
    const [other, mine, raised, plain] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const hostBox = host.getBoundingClientRect();
    expect(other!.dataset.variant).toBe("reply");
    expect(other!.dataset.bubble).toBe("filled");
    expect(getComputedStyle(bubbleOf(other!)).backgroundColor).toBe(probeColor(host, "var(--muted)"));
    expect(bubbleOf(other!).getBoundingClientRect().left).toBeLessThan(hostBox.left + 60);
    expect(getComputedStyle(bubbleOf(mine!)).backgroundColor).toBe(probeColor(host, "var(--primary)"));
    expect(bubbleOf(mine!).getBoundingClientRect().right).toBeGreaterThan(hostBox.right - 2);
    expect(visible(mine!.querySelector("[data-ouro-message-author]")!)).toBe(false);
    expect(raised!.dataset.bubble).toBe("raised");
    expect(getComputedStyle(bubbleOf(raised!)).backgroundColor).not.toBe(probeColor(host, "var(--primary)"));
    expect(bubbleOf(raised!).getBoundingClientRect().right).toBeGreaterThan(hostBox.right - 2);
    // Without a bubble a reply stays as it was: unboxed, at the start, under the user's name.
    expect(plain!.hasAttribute("data-bubble")).toBe(false);
    expect(getComputedStyle(bubbleOf(plain!)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(bubbleOf(plain!).getBoundingClientRect().left).toBeLessThan(hostBox.left + 60);
    expect(visible(plain!.querySelector("[data-ouro-message-author]")!)).toBe(true);
  });

  const bubblesWithLinks = () =>
    render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill">
          <a href="#theirs">Their notes</a>
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor">
          <a href="#mine">My notes</a>
        </Message>
      </>,
    );
  const bubblesOf = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((m) => bubbleOf(m));
  const seen = (bubble: HTMLElement) => getComputedStyle(bubble).borderTopColor !== "rgba(0, 0, 0, 0)";

  it("underlines a link in the user's own filled bubble, and gives both filled bubbles a clear edge", async () => {
    const { host } = await bubblesWithLinks();
    const [other, mine] = bubblesOf(host);
    // The text's own color is the link's in the user's bubble, so the underline says it is one.
    expect(getComputedStyle(mine!.querySelector("a")!).textDecorationLine).toContain("underline");
    const edge = (bubble: HTMLElement) => {
      const style = getComputedStyle(bubble);
      return ["top", "right", "bottom", "left"].every((side) => parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 && style.getPropertyValue(`border-${side}-style`) === "solid");
    };
    expect([other, mine].every((b) => edge(b!))).toBe(true);
    expect([other, mine].some((b) => seen(b!))).toBe(false);
  });

  it("leaves a Button with href unstyled by the bubble's own underline, even in the user's filled bubble", async () => {
    const { host } = await render(
      <Message variant="chat" role="user" name="Priya Okafor">
        <Button href="#mine">Open</Button>
      </Message>,
    );
    const link = host.querySelector<HTMLAnchorElement>('a[data-ouro-control="button"]')!;
    expect(getComputedStyle(link).textDecorationLine).not.toContain("underline");
  });

  chromiumOnly("keeps both filled bubbles' edges under forced colors", async () => {
    try {
      const { host } = await bubblesWithLinks();
      await commands.emulateMedia({ forcedColors: "active" });
      expect(matchMedia("(forced-colors: active)").matches).toBe(true);
      // Forced colors drop the fills and draw the border in the system's text color, so each bubble keeps its edge.
      await expect.poll(() => bubblesOf(host).every((b) => seen(b))).toBe(true);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("fills the user's own bubble as a primary button is, from --ouro-action when the theme sets it", async () => {
    const { host } = await render(
      <div style={{ ["--ouro-action" as string]: "rgb(10, 20, 120)", ["--ouro-action-foreground" as string]: "rgb(250, 250, 250)" }}>
        <Message variant="chat" role="user" name="Priya Okafor">
          Hi Mara
        </Message>
      </div>,
    );
    const bubble = getComputedStyle(bubbleOf(host.querySelector<HTMLElement>('[data-ouro="message"]')!));
    expect(bubble.backgroundColor).toBe("rgb(10, 20, 120)");
    expect(bubble.color).toBe("rgb(250, 250, 250)");
  });

  it("fills the user's own bubble from --ouro-bubble-user and its text from --ouro-bubble-user-foreground before the action colors", async () => {
    const { host } = await render(
      <div
        style={{
          ["--ouro-bubble-user" as string]: "rgb(120, 30, 60)",
          ["--ouro-bubble-user-foreground" as string]: "rgb(255, 240, 240)",
          ["--ouro-action" as string]: "rgb(10, 20, 120)",
          ["--ouro-action-foreground" as string]: "rgb(250, 250, 250)",
        }}
      >
        <Message variant="chat" role="user" name="Priya Okafor">
          Hi Mara
        </Message>
      </div>,
    );
    const bubble = getComputedStyle(bubbleOf(host.querySelector<HTMLElement>('[data-ouro="message"]')!));
    expect(bubble.backgroundColor).toBe("rgb(120, 30, 60)");
    expect(bubble.color).toBe("rgb(255, 240, 240)");
  });

  it("fills others' bubble from --ouro-bubble-other and its text from --ouro-bubble-other-foreground before the muted surface", async () => {
    const { host } = await render(
      <div
        style={{
          ["--ouro-bubble-other" as string]: "rgb(60, 60, 65)",
          ["--ouro-bubble-other-foreground" as string]: "rgb(235, 235, 240)",
        }}
      >
        <Message variant="chat" role="assistant" name="Mara Quill">
          Morning!
        </Message>
      </div>,
    );
    const bubble = getComputedStyle(bubbleOf(host.querySelector<HTMLElement>('[data-ouro="message"]')!));
    expect(bubble.backgroundColor).toBe("rgb(60, 60, 65)");
    expect(bubble.color).toBe("rgb(235, 235, 240)");
  });

  it("mixes a link, a success mark and muted text toward --ouro-bubble-other-foreground, not the page's own foreground, once it is set", async () => {
    const pale = await render(
      <div style={{ ["--ouro-bubble-other" as string]: "rgb(230, 230, 235)", ["--ouro-bubble-other-foreground" as string]: "rgb(20, 20, 25)" }}>
        <Message variant="chat" role="assistant" name="Mara Quill">
          <a href="#notes" style={{ color: "var(--primary)" }}>
            the notes
          </a>
        </Message>
      </div>,
    );
    const ink = await render(
      <div style={{ ["--ouro-bubble-other" as string]: "rgb(230, 230, 235)", ["--ouro-bubble-other-foreground" as string]: "rgb(0, 60, 0)" }}>
        <Message variant="chat" role="assistant" name="Mara Quill">
          <a href="#notes" style={{ color: "var(--primary)" }}>
            the notes
          </a>
        </Message>
      </div>,
    );
    // Setting only --ouro-bubble-other-foreground, with the fill unchanged, still moves the link's mix: it tracks
    // the ink the message resolves (mutedColors → mutedInk), never a fixed page foreground.
    expect(getComputedStyle(pale.host.querySelector("a")!).color).not.toBe(getComputedStyle(ink.host.querySelector("a")!).color);
  });

  it("keeps a link in the primary color at 4.5:1 or more on others' muted bubble", async () => {
    const { host } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill">
        <a href="#notes" style={{ color: "var(--primary)" }}>
          the notes
        </a>
      </Message>,
    );
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgb = (color: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const luminance = (color: string) =>
      rgb(color)
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const contrast = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    const bubble = bubbleOf(host.querySelector<HTMLElement>('[data-ouro="message"]')!);
    const link = getComputedStyle(host.querySelector("a")!).color;
    expect(contrast(link, getComputedStyle(bubble).backgroundColor)).toBeGreaterThanOrEqual(4.5);
    // Muted text in it, such as a table's header, is a shade nearer the text color too.
    const quiet = document.createElement("span");
    quiet.style.color = "var(--muted-foreground)";
    bubble.append(quiet);
    expect(contrast(getComputedStyle(quiet).color, getComputedStyle(bubble).backgroundColor)).toBeGreaterThan(contrast(probeColor(host, "var(--muted-foreground)"), getComputedStyle(bubble).backgroundColor));
    // A shade between the two, not the text color itself.
    expect(rgb(getComputedStyle(quiet).color)).not.toEqual(rgb(getComputedStyle(bubble).color));
    // And a success mark, a shade of the success color nearer the text color.
    const done = document.createElement("span");
    done.style.color = "var(--success)";
    bubble.append(done);
    expect(rgb(getComputedStyle(done).color)).not.toEqual(rgb(probeColor(host, "var(--success)")));
    expect(rgb(getComputedStyle(done).color)).not.toEqual(rgb(getComputedStyle(bubble).color));
    // A shade of the primary color nearer the text color: neither the theme's own primary nor the text color itself.
    expect(link).not.toBe(probeColor(host, "var(--primary)"));
    expect(rgb(link)).not.toEqual(rgb(getComputedStyle(bubble).color));
    const [r, g, b] = rgb(link);
    const [pr, pg, pb] = rgb(probeColor(host, "var(--primary)"));
    // The same hue: its channels keep the primary color's order.
    expect(Math.sign(b! - r!)).toBe(Math.sign(pb! - pr!));
    expect(Math.sign(b! - g!)).toBe(Math.sign(pb! - pg!));
  });

  it("puts others' messages at the start on a raised bubble under their name and time, and the user's own at the end in a tint", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" bubble="raised" role="assistant" name="Mara Quill" time="9:41 AM" dateTime="2026-05-04T09:41">
          Morning!
        </Message>
        <Message variant="chat" bubble="raised" role="user" name="Priya Okafor" time="9:45 AM">
          Hi Mara
        </Message>
      </>,
    );
    const [other, mine] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(other!.dataset.variant).toBe("chat");
    const hostBox = host.getBoundingClientRect();
    // Others: avatar, then the name and time over a card-colored bubble at the start.
    const author = other!.querySelector<HTMLElement>("[data-ouro-message-author]")!;
    expect(visible(author)).toBe(true);
    expect(author.textContent).toBe("Mara Quill");
    const time = headerOf(other!).querySelector("time")!;
    expect(time.textContent).toBe("9:41 AM");
    expect(time.getAttribute("dateTime")).toBe("2026-05-04T09:41");
    expect(time.getBoundingClientRect().top).toBeLessThan(bubbleOf(other!).getBoundingClientRect().top);
    expect(other!.querySelector('[data-ouro="avatar"]')!.getBoundingClientRect().left).toBeLessThan(bubbleOf(other!).getBoundingClientRect().left);
    expect(getComputedStyle(bubbleOf(other!)).backgroundColor).toBe(probeColor(host, "var(--card)"));
    expect(bubbleOf(other!).getBoundingClientRect().left).toBeLessThan(hostBox.left + 60);
    // Screen readers hear the name, then the time, then the message.
    expect(headerOf(other!).textContent).toBe("Mara Quill, 9:41 AM");
    expect(headerOf(other!).compareDocumentPosition(bubbleOf(other!)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Own: at the end, no avatar, the name hidden but read, the time shown.
    expect(mine!.querySelector('[data-ouro="avatar"]')).toBeNull();
    expect(bubbleOf(mine!).getBoundingClientRect().right).toBeGreaterThan(hostBox.right - 2);
    expect(visible(mine!.querySelector("[data-ouro-message-author]")!)).toBe(false);
    expect(visible(headerOf(mine!).querySelector("time")!)).toBe(true);
    const tint = getComputedStyle(bubbleOf(mine!)).backgroundColor;
    expect(tint).not.toBe(probeColor(host, "var(--card)"));
    expect(tint).not.toBe(probeColor(host, "var(--primary)"));
    expect(tint).not.toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(bubbleOf(mine!)).color).toBe(probeColor(host, "var(--foreground)"));
  });

  it("groups a continued message under the one before, without avatar or name, its time read but not shown", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM">
          Morning!
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:42 AM" dateTime="2026-05-04T09:42" continued>
          The venue confirmed.
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" continued>
          No time on this one.
        </Message>
      </>,
    );
    const [first, second, third] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(second!.getAttribute("data-continued")).toBe("");
    expect(first!.hasAttribute("data-continued")).toBe(false);
    expect(second!.querySelector('[data-ouro="avatar"]')).toBeNull();
    // The bubbles line up in one column.
    expect(bubbleOf(second!).getBoundingClientRect().left).toBeCloseTo(bubbleOf(first!).getBoundingClientRect().left, 0);
    // The name and time are read, not shown: the time is the header's, with its machine date.
    expect(visible(headerOf(second!))).toBe(false);
    expect(headerOf(second!).textContent).toBe("Mara Quill, 9:42 AM");
    expect(headerOf(second!).querySelector("time")!.getAttribute("dateTime")).toBe("2026-05-04T09:42");
    // Hovering shows no time: the gutter stays empty, and the bubble's tooltip waits for keyboard focus.
    await userEvent.hover(bubbleOf(second!));
    expect(second!.querySelector("[data-ouro-message-gutter]")!.childElementCount).toBe(0);
    expect(visible(second!.querySelector("[data-ouro-message-time-tooltip]")!)).toBe(false);
    expect(third!.querySelector("[data-ouro-message-gutter]")!.childElementCount).toBe(0);
    expect(third!.querySelector("[data-ouro-message-time-tooltip]")).toBeNull();
  });

  it("shows a continued message's time in its own tooltip on keyboard focus, which screen readers do not hear twice", async () => {
    const seen: string[] = [];
    const { host } = await render(
      <>
        <button type="button">Before</button>
        <Message
          variant="chat"
          role="assistant"
          name="Mara Quill"
          time="9:42 AM"
          dateTime="2026-05-04T09:42"
          continued
          tabIndex={0}
          onFocus={() => seen.push("focus")}
          onBlur={() => seen.push("blur")}
        >
          The venue confirmed.
        </Message>
        <Message variant="chat" role="user" name="You" time="9:43 AM" continued tabIndex={0}>
          See you there.
        </Message>
        <Message variant="chat" role="user" name="You" time="9:44 AM" continued tabIndex={0} actions={actionsFor([])} actionsPlacement="beside">
          Candles?
        </Message>
        <Message variant="chat" role="user" name="You" time="9:45 AM" continued tabIndex={0} actions={actionsFor([])}>
          Cake?
        </Message>
      </>,
    );
    const [theirs, mine, besideBar, barred] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const tip = (message: HTMLElement) => message.querySelector<HTMLElement>("[data-ouro-message-time-tooltip]")!;
    const shown = (message: HTMLElement) => getComputedStyle(tip(message)).display !== "none";
    const box = (element: Element) => element.getBoundingClientRect();
    expect(shown(theirs!)).toBe(false);
    host.querySelector("button")!.focus();
    await pressTab();
    expect(document.activeElement).toBe(theirs);
    expect(shown(theirs!)).toBe(true);
    // The time is the tooltip's text, hidden from screen readers and kept out of the bubble, so it is not read after the header's.
    expect(tip(theirs!).textContent).toBe("9:42 AM");
    expect(tip(theirs!).closest('[aria-hidden="true"]')).not.toBeNull();
    expect(bubbleOf(theirs!).contains(tip(theirs!))).toBe(false);
    // Ouro's tooltip colours: the foreground behind the background's ink.
    expect(getComputedStyle(tip(theirs!)).backgroundColor).toBe(probeColor(host, "var(--foreground)"));
    expect(getComputedStyle(tip(theirs!)).color).toBe(probeColor(host, "var(--background)"));
    // It sits above the bubble, at the bubble's start for others' messages and at its end for the user's own.
    expect(box(tip(theirs!)).bottom).toBeLessThan(box(bubbleOf(theirs!)).top);
    expect(box(tip(theirs!)).left).toBeCloseTo(box(bubbleOf(theirs!)).left, 0);
    await pressTab();
    // The app's own focus handlers still run.
    expect(seen).toEqual(["focus", "blur"]);
    expect(document.activeElement).toBe(mine);
    expect(shown(theirs!)).toBe(false);
    expect(shown(mine!)).toBe(true);
    expect(tip(mine!).textContent).toBe("9:43 AM");
    expect(box(tip(mine!)).right).toBeCloseTo(box(bubbleOf(mine!)).right, 0);
    // A bar beside the bubble leaves the corner above it free, so the time stays above.
    await pressTab();
    expect(document.activeElement).toBe(besideBar);
    expect(box(tip(besideBar!)).bottom).toBeLessThan(box(bubbleOf(besideBar!)).top);
    // Where the action bar takes the corner above the bubble, the time goes below it instead.
    // (Tab goes through the beside bar's own controls first.)
    while (document.activeElement !== barred && besideBar!.contains(document.activeElement)) await pressTab();
    expect(document.activeElement).toBe(barred);
    expect(shown(barred!)).toBe(true);
    expect(box(tip(barred!)).top).toBeGreaterThan(box(bubbleOf(barred!)).bottom);
    // Focus in the message's bar is not on the message, and its time goes.
    await pressTab();
    expect(barred!.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(barred);
    expect(shown(barred!)).toBe(false);
    // A pointer's focus shows none: the time is for the keyboard, as a slide shows the times to a pointer.
    await userEvent.click(bubbleOf(theirs!));
    expect(shown(theirs!)).toBe(false);
  });

  it("keeps its fixed sizes at a compact --spacing: the typing dots, the sending and failed icons, the gutter, a reply's column, and the bar's icons and reactions", async () => {
    const quickReactions = [{ key: "like", label: "Like", icon: "👍", onClick: () => {} }];
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" streaming />
        <Message variant="chat" role="user" name="Priya Okafor" failed={{ onRetry: () => {} }}>
          Sent?
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" pending>
          On my way
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])} menu={menu} quickReactions={quickReactions}>
          Morning!
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" continued>
          The venue confirmed.
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" continued pending>
          Still sending.
        </Message>
        <Message role="assistant" name="Mara Quill" continued>
          Default.
        </Message>
      </>,
    );
    const [typing, failed, pending, bar, continued, later, beside] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')] as HTMLElement[];
    await expect.poll(() => pending!.querySelector("[data-ouro-message-pending] svg")).not.toBeNull();
    await expect.poll(() => later!.querySelector("[data-ouro-message-pending-gutter]")).not.toBeNull();
    await userEvent.hover(bubbleOf(bar!));
    await expect.poll(() => barOf(bar!).querySelector<HTMLElement>('[data-ouro-message-action="reply"] svg')!.getBoundingClientRect().width).toBe(16);
    await act(async () => barOf(bar!).querySelector<HTMLElement>('[data-ouro-part="menu"]')!.focus());
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.querySelector('[data-ouro-message-menu-reaction="like"]')).not.toBeNull();
    const width = (element: Element | null) => (element ? element.getBoundingClientRect().width : "missing");
    const measure = () => [
      width(typing!.querySelector("[data-ouro-message-typing] > [aria-hidden]")),
      width(failed!.querySelector("[data-ouro-message-failed] svg")),
      width(pending!.querySelector("[data-ouro-message-pending] svg")),
      width(bar!.querySelector("[data-ouro-message-gutter]")),
      width(barOf(bar!).querySelector('[data-ouro-part="menu"] svg')),
      width(barOf(bar!).querySelector('[data-ouro-message-action="reply"] svg')),
      width(document.querySelector('[data-ouro-message-menu-reaction="like"]')),
      width(continued!.firstElementChild),
      width(later!.querySelector("[data-ouro-message-pending-gutter]")),
      width(beside!.firstElementChild),
    ];
    expect(measure()).toEqual([6, 14, 14, 32, 16, 16, 20, 32, 14, 32]);
    host.style.setProperty("--spacing", "0.2rem");
    expect(measure()).toEqual([6, 14, 14, 32, 16, 16, 20, 32, 14, 32]);
  });

  it("shows an Avatar element the app passes, and no avatar on the user's own chat messages", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Theo Brandt" avatar={<Avatar name="Theo Brandt" initials="TB!" alt="" size="lg" />}>
          Hi
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" avatar={picture}>
          Hi
        </Message>
        <Message variant="reply" role="assistant" name="Mara Quill" avatar={false}>
          Hi
        </Message>
      </>,
    );
    const [theo, priya, mara] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(theo!.querySelector("[data-ouro-avatar-initials]")!.getAttribute("data-ouro-avatar-initials")).toBe("TB!");
    // Without a time, the header is the name alone.
    expect(headerOf(theo!).textContent).toBe("Theo Brandt");
    expect(headerOf(theo!).querySelector("time")).toBeNull();
    expect(priya!.querySelector('[data-ouro="avatar"]')).toBeNull();
    expect(mara!.querySelector("[data-ouro-message-gutter]")).toBeNull();
  });

  it("shows the footer under the bubble on the message's side, and attachments above it", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="user" name="Priya Okafor" attachments={<Attachment name="plan.pdf" />} footer={<span>Seen</span>}>
          Here
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" footer={null} thread={false}>
          No footer
        </Message>
      </>,
    );
    const [mine, other] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const footer = mine!.querySelector<HTMLElement>("[data-ouro-message-footer]")!;
    const attachment = mine!.querySelector<HTMLElement>('[data-ouro="attachment"]')!;
    expect(footer.textContent).toBe("Seen");
    expect(bubbleOf(mine!).contains(footer)).toBe(false);
    expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(attachment.getBoundingClientRect().bottom);
    expect(footer.getBoundingClientRect().right).toBeCloseTo(bubbleOf(mine!).getBoundingClientRect().right, 0);
    expect(other!.querySelector("[data-ouro-message-footer]")).toBeNull();
    expect(other!.querySelector("[data-ouro-message-thread]")).toBeNull();
  });
});

describe("Message statusMark", () => {
  it('draws on role="user" only, not on assistant or a bubbleless post', async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="user" name="Priya Okafor" statusMark={<span>Seen</span>}>
          Here
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" statusMark={<span>Seen</span>}>
          Not mine
        </Message>
        <Message role="user" name="Ana" statusMark={<span>Sent</span>}>
          Default layout
        </Message>
        <Message variant="post" role="user" name="Ana" statusMark={<span>Sent</span>}>
          Post
        </Message>
      </>,
    );
    const [mine, other, defaultLayout, post] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(mine!.querySelector("[data-ouro-message-status-mark]")!.textContent).toBe("Seen");
    expect(other!.querySelector("[data-ouro-message-status-mark]")).toBeNull();
    expect(defaultLayout!.querySelector("[data-ouro-message-status-mark]")!.textContent).toBe("Sent");
    expect(post!.querySelector("[data-ouro-message-status-mark]")).toBeNull();
  });

  it("sits inside the bubble's own box, against its bottom end corner, in room the bubble reserves for it", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="user" name="Priya Okafor" footer={<span>Footer</span>}>
          Here
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" statusMark={<span>Seen</span>} footer={<span>Footer</span>}>
          Here
        </Message>
      </>,
    );
    const [without, withMark] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const mark = withMark!.querySelector<HTMLElement>("[data-ouro-message-status-mark]")!;
    const bubbleBox = bubbleOf(withMark!).getBoundingClientRect();
    const markBox = mark.getBoundingClientRect();
    // Inside the bubble's own box, seated at its bottom end corner.
    expect(bubbleOf(withMark!).contains(mark)).toBe(true);
    expect(markBox.bottom).toBeLessThanOrEqual(bubbleBox.bottom + 1);
    expect(bubbleBox.bottom - markBox.bottom).toBeLessThanOrEqual(8);
    expect(markBox.right).toBeLessThanOrEqual(bubbleBox.right + 1);
    expect(bubbleBox.right - markBox.right).toBeLessThanOrEqual(8);
    // The bubble reserves the room itself, taller than one without a mark, instead of the mark adding a row of
    // its own: its footer keeps the same gap below the bubble either way.
    const bubbleA = bubbleOf(without!).getBoundingClientRect();
    const footerA = without!.querySelector<HTMLElement>("[data-ouro-message-footer]")!.getBoundingClientRect();
    const footerB = withMark!.querySelector<HTMLElement>("[data-ouro-message-footer]")!.getBoundingClientRect();
    expect(bubbleBox.height).toBeGreaterThan(bubbleA.height);
    expect(Math.abs(footerB.top - bubbleBox.bottom - (footerA.top - bubbleA.bottom))).toBeLessThanOrEqual(1);
  });
});

describe("Message chat", () => {

  it("joins a standalone message's corner to a continued sibling by its own rule, and leaves that rule to the list inside a list's layer", async () => {
    const layer = createRowLayer<MessageBarData>();
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Ana">
          Alone
        </Message>
        <RowLayerContext.Provider value={layer as RowLayer<unknown>}>
          <Message variant="chat" role="user" name="Bo">
            Listed
          </Message>
        </RowLayerContext.Provider>
      </>,
    );
    const [alone, listed] = [...host.querySelectorAll<HTMLElement>("[data-ouro-message-content]")];
    expect(alone!.className).toContain("group-has-[+[data-continued]]/message:rounded-es-(--ouro-jr)");
    expect(listed!.className).not.toContain("group-has-[+[data-continued]]");
    const raised = await render(
      <Message variant="chat" bubble="raised" role="assistant" name="Ana">
        Raised
      </Message>,
    );
    expect(raised.host.querySelector("[data-ouro-message-content]")!.className).not.toContain("group-has-[+[data-continued]]");
    expect(raised.host.querySelector("article")!.className).not.toContain("group-has-[+[data-continued]]");
  });

  it("adds time, continued runs, a footer and a thread to the default layout too", async () => {
    const { host } = await render(
      <>
        <Message role="assistant" name="Ouro" time="9:41 AM" dateTime="2026-05-04T09:41" footer={<span>Edited</span>} thread={<span>2 replies</span>}>
          First
        </Message>
        <Message role="assistant" name="Ouro" continued>
          Second
        </Message>
        <Message role="user" name="Ana" continued>
          Mine
        </Message>
        <Message role="system" name="Ouro" continued>
          Ana joined
        </Message>
      </>,
    );
    const [first, second, mine, system] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const author = first!.querySelector<HTMLElement>("[data-ouro-message-author]")!;
    expect(author.textContent).toBe("Ouro, 9:41 AM");
    expect(author.querySelector("time")!.getAttribute("dateTime")).toBe("2026-05-04T09:41");
    expect(first!.querySelector("[data-ouro-message-footer]")!.textContent).toBe("Edited");
    expect(first!.querySelector("[data-ouro-message-thread]")!.textContent).toBe("2 replies");
    expect(second!.getAttribute("data-continued")).toBe("");
    expect(second!.querySelector('[data-ouro="avatar"]')).toBeNull();
    expect(visible(second!.querySelector("[data-ouro-message-author]")!)).toBe(false);
    expect(bubbleOf(second!).getBoundingClientRect().left).toBeCloseTo(bubbleOf(first!).getBoundingClientRect().left, 0);
    expect(mine!.querySelector('[data-ouro="avatar"]')).toBeNull();
    expect(system!.hasAttribute("data-continued")).toBe(false);
  });

  it("centers a system note in every variant", async () => {
    const { host, message } = await render(
      <Message variant="chat" role="system" name="Ouro" time="9:40 AM">
        Mara joined
      </Message>,
    );
    expect(message.dataset.variant).toBe("chat");
    const box = bubbleOf(message).getBoundingClientRect();
    const hostBox = host.getBoundingClientRect();
    expect(Math.abs(box.left - hostBox.left - (hostBox.right - box.right))).toBeLessThan(2);
  });

  it("renders an unknown variant as the default layout", async () => {
    const props = { role: "assistant", name: "Ouro", variant: "bubble", children: "Hi" } as unknown as MessageProps;
    const { message } = await render(<Message {...props} />);
    expect(message.hasAttribute("data-variant")).toBe(false);
  });
});

// Three 200px chips: wider than a message's column, so they wrap onto a second row.
const chips = (label: string) => (
  <>
    {[1, 2, 3].map((n) => (
      <span key={n} data-chip={`${label}${n}`} style={{ display: "inline-block", width: 200, height: 20 }} />
    ))}
  </>
);
const chip = (message: HTMLElement, name: string) => message.querySelector(`[data-chip="${name}"]`)!.getBoundingClientRect();

describe("Message rows", () => {
  it.each([
    ["default", undefined],
    ["chat", "chat"],
  ] as const)("lines up wrapped attachments, footer and thread rows at the user's end in the %s layout, and at the start for others", async (_name, variant) => {
    const { host } = await render(
      <>
        <Message variant={variant} role="user" name="Priya Okafor" attachments={chips("a")} footer={chips("f")} thread={chips("t")}>
          Mine
        </Message>
        <Message variant={variant} role="assistant" name="Mara Quill" attachments={chips("a")} footer={chips("f")} thread={chips("t")}>
          Theirs
        </Message>
      </>,
    );
    const [mine, theirs] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    for (const row of ["a", "f", "t"]) {
      // The third chip wraps onto a row of its own.
      expect(chip(mine!, `${row}3`).top).toBeGreaterThan(chip(mine!, `${row}1`).top);
      expect(chip(mine!, `${row}3`).right).toBeCloseTo(chip(mine!, `${row}2`).right, 0);
      expect(chip(theirs!, `${row}3`).left).toBeCloseTo(chip(theirs!, `${row}1`).left, 0);
    }
    // A short message sits at the same side as the rows under it.
    expect(bubbleOf(mine!).getBoundingClientRect().right).toBeCloseTo(chip(mine!, "f2").right, 0);
    expect(bubbleOf(theirs!).getBoundingClientRect().left).toBeCloseTo(chip(theirs!, "f1").left, 0);
  });

  it("keeps 8px between a message and its footer", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" footer={chips("f")}>
          Hi
        </Message>
        <Message role="assistant" name="Ouro" footer={chips("f")}>
          Hi
        </Message>
      </>,
    );
    for (const message of host.querySelectorAll<HTMLElement>('[data-ouro="message"]')) {
      const footer = message.querySelector("[data-ouro-message-footer]")!;
      expect(footer.getBoundingClientRect().top - bubbleOf(message).getBoundingClientRect().bottom).toBeCloseTo(8, 0);
    }
  });

  it("keeps 8px between a message and its footer in the default layout, and the footer above the thread", async () => {
    const { message } = await render(
      <Message role="assistant" name="Ouro" footer={chips("f")} thread={chips("t")}>
        Hi
      </Message>,
    );
    const footer = message.querySelector("[data-ouro-message-footer]")!.getBoundingClientRect();
    const thread = message.querySelector("[data-ouro-message-thread]")!.getBoundingClientRect();
    expect(footer.top - bubbleOf(message).getBoundingClientRect().bottom).toBeCloseTo(8, 0);
    expect(thread.top).toBeGreaterThanOrEqual(footer.bottom);
  });

  it("keeps 8px between a message and its thread in the default layout, and lifts the avatar 2px off the row's foot", async () => {
    const { message } = await render(
      <Message role="assistant" name="Ouro" thread={chips("t")}>
        Hi
      </Message>,
    );
    const thread = message.querySelector("[data-ouro-message-thread]")!;
    expect(thread.getBoundingClientRect().top - bubbleOf(message).getBoundingClientRect().bottom).toBeCloseTo(8, 0);
    const avatar = message.querySelector<HTMLElement>('[data-ouro="avatar"]')!;
    expect(message.getBoundingClientRect().bottom - avatar.getBoundingClientRect().bottom).toBeCloseTo(2, 0);
  });

  it("keeps 8px above an unanswered thread summary in the default layout, where it does not move up into a post's row", async () => {
    const { message } = await render(
      <Message role="assistant" name="Ouro" thread={<ThreadSummary count={0} onOpen={() => {}} />}>
        Hi
      </Message>,
    );
    const thread = message.querySelector("[data-ouro-message-thread]")!;
    expect(thread.getBoundingClientRect().top - bubbleOf(message).getBoundingClientRect().bottom).toBeCloseTo(8, 0);
  });

  it("leaves out the attachments row when there are none", async () => {
    const { host } = await render(
      <>
        <Message role="assistant" name="Ouro">
          Hi
        </Message>
        <Message role="user" name="Ana" attachments={null}>
          Hi
        </Message>
        <Message variant="chat" role="user" name="Ana" attachments={null}>
          Hi
        </Message>
      </>,
    );
    expect(host.querySelector("[data-ouro-message-attachments]")).toBeNull();
  });

  it("centers a system note over a wider footer", async () => {
    const { host, message } = await render(
      <Message role="system" name="Ouro" footer={<span style={{ display: "inline-block", width: 300, height: 20 }} />}>
        Ana joined
      </Message>,
    );
    const box = bubbleOf(message).getBoundingClientRect();
    const hostBox = host.getBoundingClientRect();
    expect(box.width).toBeLessThan(200);
    expect(Math.abs(box.left - hostBox.left - (hostBox.right - box.right))).toBeLessThan(2);
  });

  it("marks a chat's message with its bubble, and leaves a post and the default layout as they are when given one", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="user" name="Priya Okafor">
          Mine
        </Message>
        <Message variant="post" bubble="filled" role="user" name="Priya Okafor">
          A post with <a href="#notes" style={{ color: "var(--primary)" }}>the notes</a>
        </Message>
        <Message bubble="filled" role="assistant" name="Ouro">
          Default
        </Message>
      </>,
    );
    const [chat, post, plain] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(chat!.dataset.bubble).toBe("filled");
    expect(post!.hasAttribute("data-bubble")).toBe(false);
    expect(getComputedStyle(bubbleOf(post!)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // Nor does a post re-point the theme's colors: its link is the page's.
    expect(getComputedStyle(post!.querySelector("a")!).color).toBe(probeColor(host, "var(--primary)"));
    expect(plain!.hasAttribute("data-bubble")).toBe(false);
    // A chat's message with no bubble given takes the default and says nothing about it.
    expect(warn).not.toHaveBeenCalled();
  });

  it("keeps a bubble to 85% of its row and 36rem, however wide the window", async () => {
    for (const bubble of ["filled", "raised"] as const) {
      const { host, message } = await render(
        <Message variant="chat" bubble={bubble} role="assistant" name="Mara Quill">
          {"A long message that goes on and on. ".repeat(20)}
        </Message>,
      );
      expect(bubbleOf(message).getBoundingClientRect().width).toBeLessThanOrEqual(host.getBoundingClientRect().width * 0.85 + 1);
      host.style.width = "1800px";
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      expect(bubbleOf(message).getBoundingClientRect().width).toBeLessThanOrEqual(36 * rem + 1);
      expect(bubbleOf(message).getBoundingClientRect().width).toBeGreaterThan(30 * rem);
    }
  });

  it("keeps a bubble to 85% of its row and the app's --ouro-message-measure once it sets one", async () => {
    const { host, message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill">
        {"A long message that goes on and on. ".repeat(20)}
      </Message>,
    );
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    host.style.width = "1800px";
    host.style.setProperty("--ouro-message-measure", "20rem");
    expect(box(bubbleOf(message)).width).toBeLessThanOrEqual(20 * rem + 1);
    expect(box(bubbleOf(message)).width).toBeGreaterThan(18 * rem);
    // In a row narrower than the measure, 85% of the row still wins.
    host.style.width = "300px";
    expect(box(bubbleOf(message)).width).toBeLessThanOrEqual(300 * 0.85 + 1);
  });

  it("widens a bubble that holds a code block or a table to the whole measure, and leaves a reply's text unboxed and its own width", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])}>
          Run this:
          <CodeBlock code="ls" />
        </Message>
        <Message variant="chat" bubble="raised" role="user" name="Priya Okafor">
          <Table caption="Tasks" columns={[{ key: "task", header: "Task" }]} rows={[{ task: "Launch" }]} />
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" time="9:41 AM">
          Short
        </Message>
        <Message variant="reply" role="assistant" name="Theo Brandt" actions={actionsFor([])}>
          <CodeBlock code="ls" />
        </Message>
      </>,
    );
    const [code, table, short, reply] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const measure = box(host).width * 0.85;
    expect(box(bubbleOf(code!)).width).toBeCloseTo(measure, 0);
    expect(box(bubbleOf(table!)).width).toBeCloseTo(measure, 0);
    expect(box(bubbleOf(table!)).right).toBeCloseTo(box(host).right, 0);
    // A bubble of words alone keeps to its words.
    expect(box(bubbleOf(short!)).width).toBeLessThan(120);
    // A reply's text is on the page, not in a bubble: it keeps its own width, and its bar stays beside it.
    expect(box(bubbleOf(reply!)).width).toBeLessThan(measure / 2);
    expect(box(barOf(reply!)).left).toBeCloseTo(box(bubbleOf(reply!)).right + 4, 0);
  });

  it("takes the whole measure from fillsMeasure when passed, and looks for a code block or table itself when left out", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" fillsMeasure>
          Short
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill" fillsMeasure={false}>
          <CodeBlock code="ls" />
        </Message>
        <Message variant="chat" role="assistant" name="Mara Quill">
          <CodeBlock code="ls" />
        </Message>
      </>,
    );
    const [passedTrue, passedFalse, omitted] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const measure = box(host).width * 0.85;
    expect(box(bubbleOf(passedTrue!)).width).toBeCloseTo(measure, 0);
    expect(box(bubbleOf(passedFalse!)).width).toBeLessThan(measure - 20);
    expect(box(bubbleOf(omitted!)).width).toBeCloseTo(measure, 0);
    expect(passedTrue!.querySelector("[data-ouro-message-content]")!.className).not.toContain("has-[[data-ouro=code-block]");
    expect(omitted!.querySelector("[data-ouro-message-content]")!.className).toContain("has-[[data-ouro=code-block]");
    const edgeGap = (message: HTMLElement) => {
      const block = message.querySelector<HTMLElement>("[data-ouro=code-block]")!;
      const bubble = bubbleOf(message);
      return [box(block).top - box(bubble).top, box(bubble).bottom - box(block).bottom];
    };
    for (const gaps of [edgeGap(passedFalse!), edgeGap(omitted!)]) expect(gaps[0]).toBeCloseTo(gaps[1]!, 0);
    expect(edgeGap(omitted!)[0]).toBeGreaterThan(edgeGap(passedFalse!)[0]! - 0.5);
    expect(passedFalse!.querySelector("[data-ouro-message-content]")!.className).not.toMatch(/(^| )has-\[/);
 
    const post = await render(
      <Message variant="post" role="assistant" name="Mara Quill" fillsMeasure>
        Short
      </Message>,
    );
    expect(post.message.querySelector("[data-ouro-message-content]")!.className).not.toMatch(/(^| )w-full( |$)/);
  });
});

describe("Message post", () => {
  it("is unboxed, with the name and time over the subject and text, and the footer and thread under them", async () => {
    const { host, message } = await render(
      <Message
        variant="post"
        role="user"
        name="Jonah Vale"
        time="7:30 AM"
        subject="Agenda for Friday"
        footer={<span>4 likes</span>}
        thread={<span>3 replies</span>}
        attachments={<Attachment name="agenda.pdf" />}
      >
        We start with onboarding.
      </Message>,
    );
    expect(message.querySelector("[data-ouro-message-card]")).toBeNull();
    // The user's own post sits at the start too, with their name shown.
    expect(visible(message.querySelector("[data-ouro-message-author]")!)).toBe(true);
    expect(message.querySelector('[data-ouro="avatar"]')).not.toBeNull();
    // No surface: nothing but the page behind the text, and no edge or shadow around it.
    for (const element of [message, bubbleOf(message), bubbleOf(message).parentElement!]) {
      const style = getComputedStyle(element);
      expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(style.boxShadow).toBe("none");
      expect(style.borderTopWidth).toBe("0px");
    }
    const subject = message.querySelector<HTMLElement>("[data-ouro-message-subject]")!;
    expect(subject.textContent).toBe("Agenda for Friday");
    expect(getComputedStyle(subject).fontWeight).toBe("600");
    expect(getComputedStyle(subject).fontSize).toBe("16px");
    expect(bubbleOf(message).contains(subject)).toBe(true);
    // The text starts after the avatar's 32px column and a 12px gap.
    expect(box(bubbleOf(message)).left - box(message).left).toBeCloseTo(44, 0);
    expect(box(message.querySelector("[data-ouro-message-header]")!).left).toBeCloseTo(box(bubbleOf(message)).left, 0);
    // Under the text, in order and 8px apart: the attachments, the footer, then the thread, each at the text's start.
    const attachments = message.querySelector<HTMLElement>("[data-ouro-message-attachments]")!;
    const footer = message.querySelector<HTMLElement>("[data-ouro-message-footer]")!;
    const thread = message.querySelector<HTMLElement>("[data-ouro-message-thread]")!;
    expect(footer.textContent).toBe("4 likes");
    expect(bubbleOf(message).contains(footer)).toBe(false);
    let above: HTMLElement = bubbleOf(message);
    for (const row of [attachments, footer, thread]) {
      expect(box(row).top - box(above).bottom).toBeCloseTo(8, 0);
      expect(box(row).left).toBeCloseTo(box(subject).left, 0);
      above = row;
    }
    expect(box(thread).right).toBeLessThanOrEqual(box(host).right);
  });

  it("ends every post the same way, with a thread or without, and keeps 4px above and below", async () => {
    const { host } = await render(
      <>
        <Message variant="post" role="assistant" name="Jonah Vale" time="7:30 AM">
          No thread.
        </Message>
        <Message variant="post" role="assistant" name="Build bot" time="7:52 AM" thread={<ThreadSummary count={0} onOpen={() => {}} />}>
          Nobody has replied.
        </Message>
        <Message variant="post" role="assistant" name="Mara Quill" time="8:05 AM" thread={<ThreadSummary count={2} onOpen={() => {}} />}>
          Two replies.
        </Message>
        <Message variant="reply" role="assistant" name="Theo Brandt" time="8:10 AM">
          A reply.
        </Message>
      </>,
    );
    const [plain, unanswered, answered, reply] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const last = (message: HTMLElement) => message.querySelector("[data-ouro-message-thread]:not(:has([data-ouro-thread-summary-unanswered]))") ?? bubbleOf(message);
    for (const message of [plain!, unanswered!, answered!]) {
      expect(getComputedStyle(message).paddingTop).toBe("4px");
      expect(box(message).bottom - box(last(message)).bottom).toBeCloseTo(4, 0);
    }
    // Reply adds no row: the post with only Reply is as tall as the one with no thread.
    expect(box(unanswered!).height).toBeCloseTo(box(plain!).height, 0);
    expect(getComputedStyle(reply!).paddingTop).toBe("0px");
  });

  it("puts Reply at the end of the name line when nobody has replied, adding no row", async () => {
    const { message } = await render(
      <Message variant="post" role="assistant" name="Build bot" nameTag="App" time="7:52 AM" thread={<ThreadSummary count={0} onOpen={() => {}} />}>
        Build 1432 passed.
      </Message>,
    );
    const header = message.querySelector<HTMLElement>("[data-ouro-message-header]")!;
    const reply = message.querySelector<HTMLElement>('[data-ouro-control="thread-summary"]')!;
    expect(reply.textContent).toBe("Reply");
    // On the name line, just after the time, and as tall as the line.
    expect(box(reply).top).toBeCloseTo(box(header).top, 0);
    expect(box(reply).height).toBeCloseTo(box(header).height, 0);
    expect(box(reply).left).toBeGreaterThan(box(header.querySelector("time")!).right);
    expect(box(reply).left - box(header.querySelector("time")!).right).toBeLessThan(8);
    expect(box(reply).bottom).toBeLessThanOrEqual(box(bubbleOf(message)).top);
    // Still read after the text, as a thread's row.
    expect(bubbleOf(message).compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts a post's rows under its text in order after the text, a waiting Reply on the name line, and leaves a chat message's in place", async () => {
    const order = (message: HTMLElement, selector: string) => getComputedStyle(message.querySelector(selector)!).order;
    const unanswered = <ThreadSummary count={0} onOpen={() => {}} />;
    const post = await render(
      <Message variant="post" role="user" name="Ana Lind" time="7:52 AM" failed={{ onRetry: () => {} }} footer={unanswered} thread={unanswered}>
        Notes
      </Message>,
    );
    expect(order(post.message, "[data-ouro-message-failed]")).toBe("3");
    // Only the thread's own row takes the name line; a footer that holds a summary stays under the text.
    expect(order(post.message, "[data-ouro-message-footer]")).toBe("3");
    expect(order(post.message, "[data-ouro-message-thread]")).toBe("2");
    const chat = await render(
      <Message variant="chat" role="user" name="Ana Lind" time="7:52 AM" failed={{ onRetry: () => {} }} footer={<span>Seen</span>} thread={unanswered}>
        Notes
      </Message>,
    );
    expect(order(chat.message, "[data-ouro-message-failed]")).toBe("0");
    expect(order(chat.message, "[data-ouro-message-thread]")).toBe("0");
  });

  it("gives a post's name line order 1 in its row, and a chat message's name line none", async () => {
    const post = await render(
      <Message variant="post" role="assistant" name="Build bot" time="7:52 AM" thread={<ThreadSummary count={0} onOpen={() => {}} />}>
        Build 1432 passed.
      </Message>,
    );
    expect(getComputedStyle(headerOf(post.message)).order).toBe("1");
    const chat = await render(
      <Message variant="chat" role="assistant" name="Build bot" time="7:52 AM">
        Build 1432 passed.
      </Message>,
    );
    expect(getComputedStyle(headerOf(chat.message)).order).toBe("0");
  });

  it("draws a hairline from the text's start to the end between two posts, and none above the first", async () => {
    const { host } = await render(
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Message variant="post" role="assistant" name="Jonah Vale" time="7:30 AM">
          First.
        </Message>
        <Message variant="post" role="assistant" name="Mara Quill" time="8:05 AM">
          Second.
        </Message>
        <Message variant="reply" role="assistant" name="Theo Brandt" time="8:10 AM">
          A reply.
        </Message>
      </div>,
    );
    const [first, second, reply] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const line = (message: HTMLElement) => getComputedStyle(message.querySelector("[data-ouro-message-body]")!, "::before");
    expect(line(first!).content).toBe("none");
    expect(line(reply!).content).toBe("none");
    const hairline = line(second!);
    expect(hairline.borderTopStyle).toBe("solid");
    expect(hairline.borderTopWidth).toBe("1px");
    expect(hairline.borderTopColor).toBe(probeColor(host, "var(--border)"));
    // From the text's start to the end, midway between the first post's last line and the second's name.
    const body = box(second!.querySelector("[data-ouro-message-body]")!);
    expect(parseFloat(hairline.width)).toBeCloseTo(body.width, 0);
    const at = body.top + parseFloat(hairline.top);
    expect(at - box(bubbleOf(first!)).bottom).toBeCloseTo(12, 0);
    expect(box(second!.querySelector("[data-ouro-message-header]")!).top - at).toBeCloseTo(12, 0);
  });

  it("caps a post's and a reply's text at --ouro-post-measure, while the hairline still spans the row", async () => {
    const long = "We will look at the new onboarding flow first, then the settings page. ".repeat(6);
    const { host } = await render(
      <div style={{ display: "flex", flexDirection: "column", gap: 16, "--ouro-post-measure": "20rem" } as CSSProperties}>
        <Message variant="post" role="assistant" name="Jonah Vale" time="7:30 AM">
          First.
        </Message>
        <Message variant="post" role="assistant" name="Mara Quill" time="8:05 AM" subject="Agenda for Friday">
          {long}
        </Message>
        <Message variant="reply" role="assistant" name="Theo Brandt" time="8:10 AM">
          {long}
        </Message>
        <Message variant="chat" role="assistant" name="Ana Lind">
          {long}
        </Message>
      </div>,
    );
    const [, post, reply, chat] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    for (const message of [post!, reply!]) {
      expect(box(bubbleOf(message)).width).toBeLessThanOrEqual(20 * rem + 1);
      expect(box(bubbleOf(message)).width).toBeGreaterThan(18 * rem);
    }
    const body = box(post!.querySelector("[data-ouro-message-body]")!);
    const hairline = getComputedStyle(post!.querySelector("[data-ouro-message-body]")!, "::before");
    expect(body.width).toBeGreaterThan(30 * rem);
    expect(parseFloat(hairline.width)).toBeCloseTo(body.width, 0);
    // A chat's bubble keeps its own measure.
    expect(box(bubbleOf(chat!)).width).toBeGreaterThan(30 * rem);
  });

  it("starts a reply's text where a post's text starts", async () => {
    const { host } = await render(
      <>
        <Message variant="post" role="assistant" name="Jonah Vale" time="7:30 AM">
          A post.
        </Message>
        <Message variant="reply" role="assistant" name="Mara Quill" time="7:36 AM">
          A reply.
        </Message>
        <Message variant="reply" role="assistant" name="Mara Quill" time="7:36 AM" continued>
          Another.
        </Message>
      </>,
    );
    const [post, reply, more] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    for (const message of [reply!, more!]) expect(box(bubbleOf(message)).left).toBeCloseTo(box(bubbleOf(post!)).left, 0);
    expect(box(reply!.querySelector("[data-ouro-message-header]")!).left).toBeCloseTo(box(bubbleOf(post!)).left, 0);
  });

  it("names the author in the text's size on posts and replies, and smaller above a chat's bubble", async () => {
    const { host } = await render(
      <>
        <Message variant="post" role="assistant" name="Jonah Vale" nameTag="App" time="7:30 AM">
          A post.
        </Message>
        <Message variant="reply" role="assistant" name="Mara Quill" nameTag="Guest" time="7:36 AM">
          A reply.
        </Message>
        <Message variant="chat" role="assistant" name="Theo Brandt" nameTag="Guest" time="7:40 AM">
          A chat.
        </Message>
      </>,
    );
    const sizes = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((message) =>
      ["[data-ouro-message-author]", "[data-ouro-message-name-tag]", "time"].map((part) => getComputedStyle(message.querySelector(part)!).fontSize),
    );
    expect(sizes).toEqual([
      ["14px", "12px", "12px"],
      ["14px", "12px", "12px"],
      ["12px", "12px", "12px"],
    ]);
    const gaps = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((message) => getComputedStyle(message).columnGap);
    expect(gaps).toEqual(["12px", "12px", "8px"]);
  });

  it("draws no empty bubble for a message of pictures or files alone", async () => {
    const files = <Attachment name="agenda.pdf" />;
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" attachments={files} />
        <Message variant="post" role="assistant" name="Jonah Vale" attachments={files}>
          {""}
        </Message>
        <Message variant="post" role="assistant" name="Jonah Vale" subject="Agenda" attachments={files} />
        <Message variant="chat" role="assistant" name="Mara Quill" quote={{ author: "Theo Brandt", excerpt: "Lunch?" }} attachments={files} />
        <Message variant="chat" role="assistant" name="Ouro" streaming />
        <Message variant="reply" role="assistant" name="Theo Brandt">
          Words.
        </Message>
      </>,
    );
    const shown = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((message) => visible(bubbleOf(message)));
    expect(shown).toEqual([false, false, true, true, true, true]);
  });

  it("sets the subject a size above the text, its lines balanced, with room under it", async () => {
    const { message } = await render(
      <Message variant="post" role="assistant" name="Jonah Vale" time="7:30 AM" subject="Agenda for Friday's design review">
        We start with onboarding.
      </Message>,
    );
    const subject = message.querySelector<HTMLElement>("[data-ouro-message-subject]")!;
    const style = getComputedStyle(subject);
    expect(Number.parseFloat(style.fontSize)).toBeGreaterThan(Number.parseFloat(getComputedStyle(bubbleOf(message)).fontSize));
    expect(style.textWrapStyle).toBe("balance");
    expect(style.marginBottom).toBe("6px");
  });

  it("shows no subject line without one, and no footer without a footer", async () => {
    const { host } = await render(
      <>
        <Message variant="post" role="assistant" name="Jonah Vale" subject={null}>
          Short post.
        </Message>
        <Message variant="post" role="assistant" name="Jonah Vale">
          Another.
        </Message>
      </>,
    );
    for (const message of host.querySelectorAll('[data-ouro="message"]')) {
      expect(message.querySelector("[data-ouro-message-subject]")).toBeNull();
      expect(message.querySelector("[data-ouro-message-footer]")).toBeNull();
    }
  });

  it("lays a reply out unboxed under its name and time, at the start for everyone", async () => {
    const { host } = await render(
      <>
        <Message variant="reply" role="assistant" name="Mara Quill" time="7:36 AM">
          Can we swap?
        </Message>
        <Message variant="reply" role="user" name="Priya Okafor" time="7:44 AM" footer={<span>Edited</span>}>
          Swapped.
        </Message>
      </>,
    );
    const [other, mine] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(getComputedStyle(bubbleOf(other!)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(visible(mine!.querySelector("[data-ouro-message-author]")!)).toBe(true);
    expect(bubbleOf(mine!).getBoundingClientRect().left).toBeCloseTo(bubbleOf(other!).getBoundingClientRect().left, 0);
    expect(mine!.querySelector("[data-ouro-message-footer]")!.textContent).toBe("Edited");
  });

  it("keeps its avatar and name when continued, since every post shows its author", async () => {
    const props = { variant: "post", role: "assistant", name: "Jonah Vale", continued: true, children: "Hi" } as const;
    const { message } = await render(<Message {...props} />);
    expect(message.hasAttribute("data-continued")).toBe(false);
    expect(message.querySelector('[data-ouro="avatar"]')).not.toBeNull();
  });
});

describe("Message name tag", () => {
  it("shows a quiet tag after the name in every layout, read after the name", async () => {
    const { host } = await render(
      <>
        {(["default", "chat", "post", "reply"] as const).map((variant) => (
          <Message key={variant} variant={variant} role="assistant" name="Halden" nameTag="AI agent" time="3:24 PM">
            I'll post the summary by 4:00.
          </Message>
        ))}
      </>,
    );
    const probe = document.createElement("span");
    probe.style.color = "var(--muted-foreground)";
    host.append(probe);
    const messages = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(messages).toHaveLength(4);
    for (const message of messages) {
      const author = message.querySelector<HTMLElement>("[data-ouro-message-author]")!;
      const tag = message.querySelector<HTMLElement>("[data-ouro-message-name-tag]")!;
      const line = message.getAttribute("data-variant") ? headerOf(message) : author;
      // Read in order: the name, its tag, then the time.
      expect(line.textContent).toBe("Halden, AI agent, 3:24 PM");
      expect(tag.getBoundingClientRect().width).toBeGreaterThan(1);
      expect(getComputedStyle(tag).color).toBe(getComputedStyle(probe).color);
      expect(getComputedStyle(tag).fontWeight).toBe("400");
      expect(parseFloat(getComputedStyle(tag).fontSize)).toBeLessThanOrEqual(12);
      const name = document.createRange();
      name.selectNodeContents(author.firstChild!);
      expect(tag.getBoundingClientRect().left).toBeGreaterThan(name.getBoundingClientRect().right);
      expect(Math.abs(tag.getBoundingClientRect().bottom - name.getBoundingClientRect().bottom)).toBeLessThan(3);
    }
    probe.remove();
  });

  it("wraps a wide tag under the name in a narrow column instead of cutting the name short", async () => {
    const { host } = await render(
      <div style={{ width: 200 }}>
        <Message variant="post" role="assistant" name="Alex Example" nameTag="External · Fabrikam · not trusted" time="3:24 PM">
          Launch crew sync
        </Message>
      </div>,
    );
    const message = host.querySelector<HTMLElement>('[data-ouro="message"]')!;
    const author = message.querySelector<HTMLElement>("[data-ouro-message-author]")!;
    const tag = message.querySelector<HTMLElement>("[data-ouro-message-name-tag]")!;
    expect(author.scrollWidth).toBeLessThanOrEqual(author.clientWidth);
    expect(tag.getBoundingClientRect().top).toBeGreaterThanOrEqual(author.getBoundingClientRect().bottom - 1);
    expect(headerOf(message).getBoundingClientRect().right).toBeLessThanOrEqual(host.getBoundingClientRect().right);
  });

  it("hides the tag with the name, and still reads it", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Halden" nameTag="AI agent">
          Hi
        </Message>
        <Message variant="chat" role="assistant" name="Halden" nameTag="AI agent" continued>
          Again
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" nameTag="Guest" time="3:29 PM">
          Thanks
        </Message>
        <Message role="assistant" name="Halden" nameTag="AI agent" continued>
          Again
        </Message>
      </>,
    );
    const [, continued, mine, plain] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    // Hidden as screen-reader text is: the tag, or a box around it, clipped to a pixel.
    const clipped = (node: HTMLElement, message: HTMLElement) => {
      for (let at: HTMLElement | null = node; at && at !== message; at = at.parentElement) if (at.getBoundingClientRect().width <= 1) return true;
      return false;
    };
    for (const message of [continued!, mine!, plain!]) {
      const tag = message.querySelector<HTMLElement>("[data-ouro-message-name-tag]")!;
      expect(clipped(tag, message)).toBe(true);
      expect(tag.textContent).toMatch(/AI agent|Guest/);
    }
    expect(headerOf(mine!).textContent).toBe("Priya Okafor, Guest, 3:29 PM");
  });
});

describe("Message presence", () => {
  it("shows the author's presence on the avatar in every variant, and says it", async () => {
    const { host } = await render(
      <>
        {(["default", "chat", "post", "reply"] as const).map((variant) => (
          <Message key={variant} variant={variant} role="assistant" name="Theo Brandt" avatar={picture} presence="busy" presenceLabel="In a meeting">
            Hi
          </Message>
        ))}
        <Message role="user" name="Priya Okafor" presence="available" presenceLabel="Available">
          Hi
        </Message>
      </>,
    );
    const messages = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(messages).toHaveLength(5);
    for (const message of messages) {
      const avatar = message.querySelector<HTMLElement>('[data-ouro="avatar"]')!;
      expect(avatar.querySelector("[data-ouro-avatar-presence]")).not.toBeNull();
      // Avatar's own words for a presence beside a written name: the presence alone.
      expect(avatar.getAttribute("role")).toBe("img");
      expect(avatar.getAttribute("aria-label")).toBe(message.getAttribute("data-role") === "user" ? "Available" : "In a meeting");
    }
    expect(messages[1]!.querySelector('[data-ouro="avatar"]')!.getAttribute("data-presence")).toBe("busy");
    await expect.element(page.getByRole("img", { name: "In a meeting" }).first()).toBeVisible();
  });

  it("shows no dot where there is no avatar", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Theo Brandt" continued presence="busy" presenceLabel="Busy">
          Hi
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" presence="available" presenceLabel="Available">
          Hi
        </Message>
        <Message role="assistant" name="Mara Quill" avatar={false} presence="away" presenceLabel="Away">
          Hi
        </Message>
        <Message role="assistant" name="Mara Quill" continued presence="away" presenceLabel="Away">
          Hi
        </Message>
      </>,
    );
    expect(host.querySelectorAll('[data-ouro="message"]')).toHaveLength(4);
    expect(host.querySelector("[data-ouro-avatar-presence]")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["do-not-disturb", "do not disturb", "Do not disturb"],
    ["do-not-disturb-out-of-office", "do not disturb, out of office", "Do not disturb, out of office"],
  ])("names the presence label when it is missing, and still speaks the presence (%s)", async (presence, spoken, label) => {
    const props = { role: "assistant", name: "Theo Brandt", presence, children: "Hi" } as unknown as MessageProps;
    const { message } = await render(<Message {...props} />);
    expect(message.querySelector('[data-ouro="avatar"]')!.getAttribute("aria-label")).toBe(spoken);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      `[ouro-ui] Message: presenceLabel is missing, so screen readers hear no presence. Fix: <Message presence="${presence}" presenceLabel="${label}">.`,
    );
  });
});

const ReplyIcon = () => (
  <svg viewBox="0 0 24 24">
    <path d="M9 14 4 9l5-5" />
  </svg>
);

function actionsFor(log: string[], extra: Partial<MessageAction> = {}): MessageAction[] {
  return [
    { key: "like", label: "Like", icon: "👍", onClick: () => void log.push("like") },
    { key: "reply", label: "Reply", icon: <ReplyIcon />, onClick: () => void log.push("reply"), ...extra },
  ];
}
const menu = [{ label: "Copy link", onClick: () => {} }];
const barOf = (message: HTMLElement) => message.querySelector<HTMLElement>('[role="toolbar"]')!;
const box = (element: Element) => element.getBoundingClientRect();


describe("Message actions", () => {
  it.each(["ltr", "rtl"] as const)("keeps neighboring actions clear of each focused ring in %s", async (direction) => {
    const { message } = await render(
      <Message dir={direction} variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])}>
        Morning!
      </Message>,
    );
    const bar = barOf(message);
    await userEvent.hover(bubbleOf(message));
    await expect.poll(() => getComputedStyle(bar).opacity).toBe("1");
    const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons).toHaveLength(2);
    await userEvent.keyboard("{ArrowDown}");
    for (const [index, button] of buttons.entries()) {
      await act(async () => button.focus({ preventScroll: true, focusVisible: true } as FocusOptions));
      const style = getComputedStyle(button);
      expect(style.outlineStyle).toBe("solid");
      const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const current = box(button);
      const neighbor = box(buttons[1 - index]!);
      const gap = Math.max(neighbor.left - current.right, current.left - neighbor.right);
      expect(gap).toBeGreaterThanOrEqual(ring - 0.5);
    }
  });

  // The bar's code loads after the message is drawn, so its room is kept from the first frame: the row is as tall before
  // the bar arrives as after, and nothing under it moves when it does.
  it("keeps the action bar's room from the first frame drawn, before the bar's code arrives", async () => {
    const host = document.createElement("div");
    host.style.width = "600px";
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() =>
      root.render(
        <>
          <Message variant="reply" role="assistant" name="Theo Brandt" time="7:44 AM" actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
            On it.
          </Message>
          <p data-test-harness="">Under it</p>
        </>,
      ),
    );
    const message = host.querySelector<HTMLElement>('[data-ouro="message"]')!;
    const under = host.querySelector("p")!;
    // Drawn, with no bar yet: the bar's code comes a task later.
    expect(message.querySelector('[role="toolbar"]')).toBeNull();
    const [height, top] = [message.getBoundingClientRect().height, under.getBoundingClientRect().top];
    await barCode();
    await expect.poll(() => message.querySelector('[role="toolbar"]')).not.toBeNull();
    expect(message.getBoundingClientRect().height).toBe(height);
    expect(under.getBoundingClientRect().top).toBe(top);
  });

  // The bar beside the bubble sits level with its top, so a one-line bubble's row keeps the bar's height (#3617); a
  // row with no bar keeps no such room.
  it("keeps a row beside the bubble as tall as its action bar, and a row with no bar as tall as what it holds", async () => {
    const rowOf = (message: HTMLElement) => message.querySelector<HTMLElement>("[data-ouro-message-body] > .box-border")!;
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" actionsPlacement="beside" actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
        Hi
      </Message>,
    );
    expect(Number.parseFloat(getComputedStyle(rowOf(message)).minHeight)).toBeGreaterThanOrEqual(36);
    const { message: bare } = await render(<Message variant="chat" role="assistant" name="Mara Quill" actionsPlacement="beside" attachments={<Attachment name="menu.pdf" />} />);
    expect(getComputedStyle(rowOf(bare)).minHeight).toMatch(/^(0px|auto)$/);
    // A bar in the corner sits over the bubble, not beside it, so its row keeps no bar-sized room either.
    const { message: corner } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" actionsPlacement="corner" actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
        Hi
      </Message>,
    );
    expect(getComputedStyle(rowOf(corner)).minHeight).toMatch(/^(0px|auto)$/);
  });

  it("names each action, runs it, and shows its label in a tooltip", async () => {
    const log: string[] = [];
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor(log)}>
        Morning!
      </Message>,
    );
    const bar = barOf(message);
    expect(bar.getAttribute("aria-label")).toBe("Message actions");
    // The bar is not part of what MessageList reads out as the message.
    expect(bubbleOf(message).contains(bar)).toBe(false);
    const buttons = [...bar.querySelectorAll<HTMLElement>("button")];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Like", "Reply"]);
    expect(buttons.every((button) => button.dataset.ouroControl === "message" && button.dataset.ouroPart === "action")).toBe(true);
    expect(buttons[1]!.querySelector("svg")!.closest('[aria-hidden="true"]')).not.toBeNull();
    await userEvent.hover(bubbleOf(message));
    const [like, reply] = [...bar.querySelectorAll<HTMLElement>("button")];
    await userEvent.click(reply!);
    expect(log).toEqual(["reply"]);
    await userEvent.hover(like!);
    await expect.poll(() => document.querySelector<HTMLElement>('[data-ouro="tooltip"]')?.textContent).toBe("Like");
    await userEvent.unhover(document.body);
  });

  it("shows the bar on hover and while focus is in the message, and hides it otherwise", async () => {
    const { message } = await render(
      <>
        <button type="button">Before</button>
        <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])}>
          Morning!
        </Message>
      </>,
    );
    const bar = barOf(message);
    expect(getComputedStyle(bar).opacity).toBe("0");
    await userEvent.hover(bubbleOf(message));
    await expect.poll(() => getComputedStyle(bar).opacity).toBe("1");
    await userEvent.unhover(document.body);
    await expect.poll(() => getComputedStyle(bar).opacity).toBe("0");
    await act(async () => page.getByRole("button", { name: "Before" }).element().focus());
    await pressTab();
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Like");
    await expect.poll(() => getComputedStyle(bar).opacity).toBe("1");
  });

  it("is one Tab stop, and the arrow keys, Home and End move between its buttons", async () => {
    const { message } = await render(
      <>
        <button type="button">Before</button>
        <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])} menu={menu}>
          Morning!
        </Message>
        <button type="button">After</button>
      </>,
    );
    const [like, reply, more] = [...barOf(message).querySelectorAll<HTMLElement>("button")];
    expect(more!.getAttribute("aria-label")).toBe("More actions");
    expect(more!.querySelectorAll("svg circle")).toHaveLength(3);
    expect([like, reply, more].map((button) => button!.tabIndex)).toEqual([0, -1, -1]);
    await act(async () => page.getByRole("button", { name: "Before" }).element().focus());
    await pressTab();
    expect(document.activeElement).toBe(like);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(reply);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(more);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(like);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(more);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(like);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(more);
    // Other keys do nothing, and the button last focused is the Tab stop.
    await userEvent.keyboard("x");
    expect(document.activeElement).toBe(more);
    expect([like, reply, more].map((button) => button!.tabIndex)).toEqual([-1, -1, 0]);
    await pressTab();
    expect(document.activeElement!.textContent).toBe("After");
  });

  it("moves the other way in a right-to-left page", async () => {
    const { host } = await render(
      <div dir="rtl">
        <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])} menu={menu}>
          Morning!
        </Message>
      </div>,
    );
    const [like, reply, more] = [...host.querySelectorAll<HTMLElement>('[role="toolbar"] button')];
    await act(async () => like!.focus());
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(reply);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(like);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(more);
  });

  it("skips a disabled action, and moves the Tab stop off one that turns disabled", async () => {
    function Toggling() {
      const [off, setOff] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOff(true)}>
            Turn off
          </button>
          <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([], { disabled: off })}>
            Morning!
          </Message>
        </>
      );
    }
    const { host } = await render(<Toggling />);
    const bar = host.querySelector<HTMLElement>('[role="toolbar"]')!;
    const [like, reply] = [...bar.querySelectorAll<HTMLButtonElement>("button")];
    await act(async () => reply!.focus());
    expect(reply!.tabIndex).toBe(0);
    await userEvent.click(page.getByRole("button", { name: "Turn off" }));
    expect(reply!.disabled).toBe(true);
    expect(like!.tabIndex).toBe(0);
    await act(async () => like!.focus());
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(like);
  });

  it("ignores keys and focus that are not on one of its buttons", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])}>
        Morning!
      </Message>,
    );
    const bar = barOf(message);
    const away = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    await act(async () => {
      bar.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      bar.dispatchEvent(away);
    });
    expect(away.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(document.body);
    expect([...bar.querySelectorAll("button")].map((button) => button.tabIndex)).toEqual([0, -1]);
    // An arrow key on a button moves focus instead of scrolling the page.
    const [like, reply] = [...bar.querySelectorAll<HTMLElement>("button")];
    const arrow = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    await act(async () => void like!.dispatchEvent(arrow));
    expect(arrow.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(reply);
  });

  it("puts the quick reactions at the top of the menu, named, and the arrow keys move along them", async () => {
    const reacted = vi.fn();
    const { message } = await render(
      <Message
        variant="chat"
        role="assistant"
        name="Jonah Vale"
        quickReactions={[
          { key: "like", label: "Like", icon: "👍", onClick: () => reacted("like") },
          { key: "laugh", label: "Laugh", icon: "😄", onClick: () => reacted("laugh") },
          { key: "more", label: "More reactions", icon: "+", onClick: () => reacted("more"), disabled: true },
        ]}
        quickReactionsLabel="Réactions"
        menu={[{ label: "Copy link", onClick: () => {} }]}
      >
        Agenda
      </Message>,
    );
    const more = () => barOf(message).querySelector<HTMLElement>('[data-ouro-part="menu"]')!;
    await expect.poll(() => message.querySelector('[data-ouro-part="menu"]')).not.toBeNull();
    await act(async () => more().focus());
    await userEvent.keyboard("{Enter}");
    const reactions = page.getByRole("group", { name: "Réactions" });
    await expect.element(reactions.getByRole("menuitem", { name: "Like" })).toBeVisible();
    // Each reaction is a menu item named by its label; the emoji is not read.
    expect(reactions.getByRole("menuitem").elements().map((item) => item.textContent)).toEqual(["👍Like", "😄Laugh", "+More reactions"]);
    await act(async () => (reactions.getByRole("menuitem", { name: "Like" }).element() as HTMLElement).focus());
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(reactions.getByRole("menuitem", { name: "Laugh" }).element());
    // Past the end (a disabled one is passed over), round to the start; and back.
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(reactions.getByRole("menuitem", { name: "Like" }).element());
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(reactions.getByRole("menuitem", { name: "Laugh" }).element());
    await userEvent.keyboard("{Enter}");
    expect(reacted).toHaveBeenCalledWith("laugh");
    // A line between the reactions and the rest.
    await expect.poll(() => document.querySelector('[data-ouro="menu"]')).toBeNull();
    await userEvent.click(more());
    await expect.poll(() => document.querySelector('[data-ouro-message-menu-reactions]')?.nextElementSibling?.getAttribute("role")).toBe("separator");
  });

  it("names an action's mod as the platform's modifier, not both", async () => {
    onMac();
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Jonah Vale" actions={[{ key: "edit", label: "Edit", icon: "✎", onClick: () => {}, shortcut: ["mod", "e"] }]}>
        Agenda
      </Message>,
    );
    await expect.poll(() => barOf(message).querySelector('[data-ouro-message-action="edit"]')).not.toBeNull();
    expect(barOf(message).querySelector('[data-ouro-message-action="edit"]')!.getAttribute("aria-keyshortcuts")).toBe("Meta+E");
  });

  it("leaves out an action an app hides with display none, so the Tab stop and the arrow keys skip it", async () => {
    const style = document.createElement("style");
    style.textContent = '[data-ouro-message-action="like"] { display: none; }';
    document.head.append(style);
    try {
      const { message } = await render(
        <Message
          variant="chat"
          role="assistant"
          name="Jonah Vale"
          actions={[
            { key: "like", label: "Like", icon: "+", onClick: () => {} },
            { key: "reply", label: "Reply", icon: "-", onClick: () => {} },
            { key: "share", label: "Share", icon: "*", onClick: () => {} },
          ]}
        >
          Agenda
        </Message>,
      );
      const action = (key: string) => barOf(message).querySelector<HTMLElement>(`[data-ouro-message-action="${key}"]`)!;
      await expect.poll(() => [action("like").tabIndex, action("reply").tabIndex]).toEqual([-1, 0]);
      await act(async () => action("reply").focus());
      await userEvent.keyboard("{ArrowLeft}");
      expect(document.activeElement).toBe(action("share"));
    } finally {
      style.remove();
    }
  });

  it("moves the Tab stop off a button hidden after mount while an equal-width sibling is shown, and keeps one when a row changes or an action is disabled", async () => {
    const style = document.createElement("style");
    document.head.append(style);
    try {
      style.textContent = '[data-ouro-message-action="share"] { display: none; }';
      const make = (disabled: boolean) => (
        <Message
          variant="chat"
          role="assistant"
          name="Jonah Vale"
          actions={[
            { key: "like", label: "Like", icon: "+", onClick: () => {} },
            { key: "reply", label: "Reply", icon: "-", onClick: () => {}, disabled },
            { key: "share", label: "Share", icon: "*", onClick: () => {} },
          ]}
        >
          Agenda
        </Message>
      );
      const { message, rerender } = await render(make(false));
      const action = (key: string) => barOf(message).querySelector<HTMLElement>(`[data-ouro-message-action="${key}"]`)!;
      const stops = () => ["like", "reply", "share"].map((key) => action(key).tabIndex);
      await expect.poll(stops).toEqual([0, -1, -1]);
      style.textContent = '[data-ouro-message-action="like"] { display: none; }';
      await expect.poll(stops).toEqual([-1, 0, -1]);
      style.textContent = '[data-ouro-message-action="reply"] { display: none; }';
      await expect.poll(stops).toEqual([0, -1, -1]);
      await rerender(make(true));
      await expect.poll(stops).toEqual([0, -1, -1]);
      style.textContent = '[data-ouro-message-action="like"] { display: none; }';
      await expect.poll(stops).toEqual([-1, -1, 0]);
    } finally {
      style.remove();
    }
  });

  it("keeps exactly one shown Tab stop as a shared bar moves to another row with the same keys, and as the menu's trigger replaces the button", async () => {
    const style = document.createElement("style");
    style.textContent = '[data-ouro-message-action="like"] { display: none; }';
    document.head.append(style);
    let spy: { mockRestore: () => void } | undefined;
    let stopSpy: { mockRestore: () => void } | undefined;
    try {
      const rows = [document.createElement("div"), document.createElement("div")];
      const bar = (row: Element) => (
        <MessageActionBar
          row={row}
          actions={[
            { key: "like", label: "Like", icon: "+", onClick: () => {} },
            { key: "reply", label: "Reply", icon: "-", onClick: () => {} },
          ]}
          menu={[{ label: "Copy link", onClick: () => {} }]}
          label="Actions"
          menuLabel="More"
          start={false}
          post={false}
        />
      );
      const observed = new Map<ResizeObserver, Set<Element>>();
      const observe = ResizeObserver.prototype.observe;
      spy = vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (this: ResizeObserver, target, options) {
        observed.set(this, (observed.get(this) ?? new Set()).add(target));
        return observe.call(this, target, options);
      });
      const disconnected = new Set<ResizeObserver>();
      const disconnect = ResizeObserver.prototype.disconnect;
      stopSpy = vi.spyOn(ResizeObserver.prototype, "disconnect").mockImplementation(function (this: ResizeObserver) {
        disconnected.add(this);
        return disconnect.call(this);
      });
      const { host, rerender } = await render(bar(rows[0]!));
      const shown = () => [...host.querySelectorAll<HTMLElement>("[data-ouro-message-action]")].filter((button) => getComputedStyle(button).display !== "none");
      const stops = () => shown().filter((button) => button.tabIndex === 0).map((button) => button.getAttribute("data-ouro-message-action"));
      await expect.poll(stops).toEqual(["reply"]);
      await act(async () => shown()[0]!.focus());
      await rerender(bar(rows[1]!));
      await expect.poll(stops).toEqual(["reply"]);
      const trigger = () => host.querySelector<HTMLElement>('[data-ouro-message-action=" menu"]')!;
      const plain = trigger();
      await act(async () => plain.focus());
      await expect.poll(stops).toEqual([" menu"]);
      await act(async () => plain.click());
      await expect.poll(() => trigger() !== plain).toBe(true);
      const toolbar = host.querySelector('[role="toolbar"]')!;
      const live = () => [...observed].filter(([observer, targets]) => !disconnected.has(observer) && targets.has(toolbar));
      await expect.poll(() => live().length).toBe(1);
      await expect.poll(() => live()[0]![1].has(trigger())).toBe(true);
      style.textContent = '[data-ouro-message-action="like"], [data-ouro-message-action=" menu"] { display: none; }';
      await expect.poll(stops).toEqual(["reply"]);
      // Each earlier observer was given up when its buttons changed, and the last one as the bar unmounts.
      const last = live()[0]![0];
      await act(async () => roots.pop()!.unmount());
      expect(disconnected.has(last)).toBe(true);
      expect([...observed.keys()].every((observer) => disconnected.has(observer))).toBe(true);
    } finally {
      stopSpy?.mockRestore();
      spy?.mockRestore();
      style.remove();
    }
  });

  it("keeps the last chosen Tab stop through every action being hidden and shown again", async () => {
    const style = document.createElement("style");
    document.head.append(style);
    try {
      const { host } = await render(
        <MessageActionBar
          row={document.createElement("div")}
          actions={[
            { key: "like", label: "Like", icon: "+", onClick: () => {} },
            { key: "reply", label: "Reply", icon: "-", onClick: () => {} },
          ]}
          menu={undefined}
          label="Actions"
          menuLabel="More"
          start={false}
          post={false}
        />,
      );
      const buttons = () => [...host.querySelectorAll<HTMLElement>("[data-ouro-message-action]")];
      const stops = () => buttons().filter((button) => getComputedStyle(button).display !== "none" && button.tabIndex === 0).map((button) => button.getAttribute("data-ouro-message-action"));
      await expect.poll(stops).toEqual(["like"]);
      await act(async () => buttons()[1]!.focus());
      await expect.poll(stops).toEqual(["reply"]);
      style.textContent = "[data-ouro-message-action] { display: none; }";
      await expect.poll(() => buttons().every((button) => getComputedStyle(button).display === "none")).toBe(true);
      // The observer reports before the next paint: let it see the empty bar.
      for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
      style.textContent = "";
      await expect.poll(stops).toEqual(["reply"]);
    } finally {
      style.remove();
    }
  });

  it("draws an action's button again only when it changes, and a click reaches the action's latest handler", async () => {
    let reads = 0;
    const shortcut = new Proxy(["1"], { get: (target, key, receiver) => (reads++, Reflect.get(target, key, receiver)) });
    const log: string[] = [];
    const actions = (tag: string): MessageAction[] => [
      { key: "like", label: "Like", icon: "+", onClick: () => void log.push(`like ${tag}`), shortcut },
      { key: "reply", label: "Reply", icon: "-", onClick: () => void log.push(`reply ${tag}`) },
    ];
    const { message, rerender } = await render(
      <Message variant="chat" role="assistant" name="Jonah Vale" actions={actions("first")}>
        Agenda
      </Message>,
    );
    const like = () => barOf(message).querySelector<HTMLElement>('[data-ouro-message-action="like"]')!;
    const reply = () => barOf(message).querySelector<HTMLElement>('[data-ouro-message-action="reply"]')!;
    await act(async () => like().focus());
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(reply());
    await act(async () => reply().blur());
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')).toBeNull();
    const drawn = reads;
    await rerender(
      <Message variant="chat" role="assistant" name="Jonah Vale" actions={actions("second")}>
        Agenda
      </Message>,
    );
    expect(reads).toBe(drawn);
    await userEvent.click(like());
    await userEvent.click(reply());
    expect(log).toEqual(["like second", "reply second"]);
  });

  it("a click reaches the displayed action while an update suspends, and the new handler once it commits", async () => {
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let setTag!: (tag: string) => void;
    const Gate = ({ tag }: { tag: string }): null => {
      if (tag === "second") use(gate);
      return null;
    };
    const Page = () => {
      const [tag, set] = useState("first");
      useEffect(() => void (setTag = set), [set]);
      return (
        <>
          <Message variant="chat" role="assistant" name="Jonah Vale" actions={[{ key: "like", label: "Like", icon: "+", onClick: () => void log.push(`like ${tag}`) }]}>
            Agenda
          </Message>
          <Suspense fallback={null}>
            <Gate tag={tag} />
          </Suspense>
        </>
      );
    };
    const { message } = await render(<Page />);
    const like = () => barOf(message).querySelector<HTMLElement>('[data-ouro-message-action="like"]')!;
    await act(async () => startTransition(() => setTag("second")));
    await userEvent.click(like());
    expect(log).toEqual(["like first"]);
    await act(async () => release());
    await userEvent.click(like());
    expect(log).toEqual(["like first", "like second"]);
  });

  it("shows each action's shortcut in its tooltip and under its reaction in the menu, and gives it to screen readers", async () => {
    const { message } = await render(
      <Message
        variant="chat"
        role="assistant"
        name="Jonah Vale"
        actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {}, shortcut: ["1"] }, { key: "plain", label: "Plain", icon: "+", onClick: () => {} }]}
        quickReactions={[
          { key: "like", label: "Like", icon: "👍", onClick: () => {}, shortcut: ["1"] },
          { key: "more", label: "More reactions", icon: "+", onClick: () => {} },
        ]}
        menu={[{ label: "Copy link", onClick: () => {} }]}
      >
        Agenda
      </Message>,
    );
    await expect.poll(() => message.querySelector('[data-ouro-part="menu"]')).not.toBeNull();
    const [like, plain] = [...barOf(message).querySelectorAll<HTMLElement>("[data-ouro-message-action]")];
    expect(like!.getAttribute("aria-keyshortcuts")).toBe("1");
    expect(plain!.hasAttribute("aria-keyshortcuts")).toBe(false);
    const tip = () => document.querySelector<HTMLElement>('[data-ouro="tooltip"]');
    await userEvent.hover(bubbleOf(message));
    await userEvent.hover(like!);
    await expect.poll(() => tip()?.textContent).toBe("Like1");
    expect(tip()!.querySelector('[data-ouro="kbd"]')!.getAttribute("aria-hidden")).toBe("true");
    await userEvent.hover(plain!);
    await expect.poll(() => tip()?.textContent).toBe("Plain");
    // An action with no shortcut has its label alone: no empty key beside it.
    expect(tip()!.querySelector('[data-ouro="kbd"]')).toBeNull();
    await userEvent.click(barOf(message).querySelector<HTMLElement>('[data-ouro-part="menu"]')!);
    const row = page.getByRole("group", { name: "Reactions" });
    const item = row.getByRole("menuitem", { name: "Like" });
    await expect.element(item).toHaveAttribute("aria-keyshortcuts", "1");
    // Under the emoji, in the item's own column.
    const box = (selector: string) => item.element().querySelector(selector)!.getBoundingClientRect();
    expect(box('[data-ouro="kbd"]').top).toBeGreaterThanOrEqual(box("[data-ouro-message-menu-reaction]").bottom);
    expect(row.getByRole("menuitem", { name: "More reactions" }).element().hasAttribute("aria-keyshortcuts")).toBe(false);
  });

  it("has a menu button for quick reactions alone, with no menu, and none for an empty list of them", async () => {
    const reply = { key: "reply", label: "Reply", icon: "↩", onClick: () => {} };
    const { message, rerender } = await render(
      <Message variant="chat" role="assistant" name="Jonah Vale" actions={[reply]} quickReactions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
        Agenda
      </Message>,
    );
    await expect.poll(() => barOf(message).querySelector('[data-ouro-part="menu"]')).not.toBeNull();
    await rerender(
      <Message variant="chat" role="assistant" name="Jonah Vale" actions={[reply]} quickReactions={[]}>
        Agenda
      </Message>,
    );
    await expect.poll(() => barOf(message).querySelectorAll("[data-ouro-message-action]").length).toBe(1);
    expect(barOf(message).querySelector('[data-ouro-part="menu"]')).toBeNull();
  });

  it("draws no bar for an empty list of quick reactions alone", async () => {
    const { host } = await render(
      <>
        <Message id="empty" variant="chat" role="assistant" name="Jonah Vale" quickReactions={[]}>
          Agenda
        </Message>
        <Message id="one" variant="chat" role="assistant" name="Ana Lind" quickReactions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
          Minutes
        </Message>
      </>,
    );
    await expect.poll(() => host.querySelector("#one [data-ouro-message-actions]")).not.toBeNull();
    expect(host.querySelector("#empty [data-ouro-message-actions]")).toBeNull();
  });

  it("marks no bar of its own as a list's layer", async () => {
    const { host } = await render(
      <Message variant="chat" role="assistant" name="Jonah Vale" actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
        Agenda
      </Message>,
    );
    await expect.poll(() => host.querySelector("[data-ouro-message-actions]")).not.toBeNull();
    expect(host.querySelector("[data-ouro-row-layer]")).toBeNull();
  });

  it("opens the menu from the last button, and keeps the bar while it is open", async () => {
    const copied = vi.fn();
    const { message } = await render(
      <Message
        variant="post"
        role="assistant"
        name="Jonah Vale"
        menu={[{ label: "Copy link", icon: <svg data-testid="link-icon" viewBox="0 0 16 16" />, onClick: copied }]}
        menuLabel="Plus d'actions"
        actionsLabel="Actions du message"
      >
        Agenda
      </Message>,
    );
    const bar = barOf(message);
    expect(bar.getAttribute("aria-label")).toBe("Actions du message");
    await userEvent.hover(bubbleOf(message));
    const more = bar.querySelector<HTMLElement>('[data-ouro-part="menu"]')!;
    expect(more.getAttribute("aria-label")).toBe("Plus d'actions");
    expect(more.tabIndex).toBe(0);
    await userEvent.click(more);
    await expect.element(page.getByRole("menuitem", { name: "Copy link", exact: true })).toBeVisible();
    // An entry's icon shows before its label, as in Menu.
    expect(page.getByRole("menuitem", { name: "Copy link" }).element().querySelector('[data-ouro-menu-icon] [data-testid="link-icon"]')).not.toBeNull();
    await userEvent.unhover(document.body);
    expect(bar.getAttribute("data-menu-open")).toBe("");
    expect(getComputedStyle(bar).opacity).toBe("1");
    await userEvent.click(page.getByRole("menuitem", { name: "Copy link" }));
    expect(copied).toHaveBeenCalledTimes(1);
    await expect.poll(() => bar.hasAttribute("data-menu-open")).toBe(false);
  });

  it("moves the Tab stop back to the first action when the menu goes, and shows no menu button for an empty menu", async () => {
    const node = (entries: typeof menu) => (
      <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])} menu={entries}>
        Morning!
      </Message>
    );
    const { message, rerender } = await render(node(menu));
    const more = barOf(message).querySelector<HTMLElement>('[data-ouro-part="menu"]')!;
    await act(async () => more.focus());
    expect(more.tabIndex).toBe(0);
    await rerender(node([]));
    expect(barOf(message).querySelector('[data-ouro-part="menu"]')).toBeNull();
    expect([...barOf(message).querySelectorAll("button")].map((button) => button.tabIndex)).toEqual([0, -1]);
  });

  it("opens the menu from its plain button, once Menu arrives", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" menu={menu}>
        Morning!
      </Message>,
    );
    // A click alone, with no pointer over the message first, as assistive technology sends it.
    await act(async () => barOf(message).querySelector<HTMLElement>('[data-ouro-part="menu"]')!.click());
    await expect.element(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    expect(barOf(message).getAttribute("data-menu-open")).toBe("");
  });

  it("hands focus from the plain menu button to Menu's, which takes it back when the menu closes", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])} menu={menu}>
        Morning!
      </Message>,
    );
    const plain = barOf(message).querySelector<HTMLElement>('[data-ouro-part="menu"]')!;
    // Until Menu arrives, the plain button says what it opens, as Menu's trigger does.
    expect(plain.getAttribute("aria-haspopup")).toBe("menu");
    expect(plain.getAttribute("aria-expanded")).toBe("false");
    await act(async () => plain.focus());
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    expect(plain.isConnected).toBe(false);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.activeElement?.getAttribute("data-ouro-part")).toBe("menu");
    const trigger = document.activeElement as HTMLElement;
    expect(barOf(message).contains(trigger)).toBe(true);
    // Menu's trigger keeps the bar's one Tab stop.
    const like = barOf(message).querySelector<HTMLElement>('[data-ouro-message-action="like"]')!;
    expect([like.tabIndex, trigger.tabIndex]).toEqual([-1, 0]);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(like);
    expect([like.tabIndex, trigger.tabIndex]).toEqual([0, -1]);
  });

  it("adds the bar when a message gains actions", async () => {
    const node = (actions?: MessageAction[]) => (
      <Message variant="chat" role="assistant" name="Mara Quill" actions={actions}>
        Morning!
      </Message>
    );
    const { message, rerender } = await render(node());
    expect(message.querySelector('[role="toolbar"]')).toBeNull();
    await rerender(node(actionsFor([])));
    await expect.poll(() => message.querySelector('[role="toolbar"]')).not.toBeNull();
  });

  it("has no bar without actions or menu entries", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" actions={[]} menu={[]}>
        Morning!
      </Message>,
    );
    expect(message.querySelector('[role="toolbar"]')).toBeNull();
  });

  it("puts the bar at the start of the user's own chat message, and adds it to the default layout", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="user" name="Priya Okafor" actions={actionsFor([])}>
          Mine
        </Message>
        <Message role="user" name="Ana" actions={actionsFor([])}>
          Default
        </Message>
        <Message role="assistant" name="Ouro" actions={actionsFor([])}>
          Default
        </Message>
      </>,
    );
    const [mine, user, assistant] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(box(barOf(mine!)).left).toBeCloseTo(box(bubbleOf(mine!)).left + 8, 0);
    expect(box(bubbleOf(user!)).right).toBeGreaterThan(box(host).right - 60);
    // Elsewhere it sits at the bubble's end corner, 30px above it.
    for (const message of [user!, assistant!]) {
      expect(box(barOf(message)).right).toBeCloseTo(box(bubbleOf(message)).right - 8, 0);
      expect(box(barOf(message)).top).toBeCloseTo(box(bubbleOf(message)).top - 30, 0);
    }
  });

  it("puts the bar at the end corner of others' chat messages, and over a post's top end", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])}>
          Theirs
        </Message>
        <Message variant="post" role="user" name="Priya Okafor" actions={actionsFor([])}>
          My post
        </Message>
        <Message variant="reply" role="user" name="Priya Okafor" actionsPlacement="corner" actions={actionsFor([])}>
          My reply
        </Message>
      </>,
    );
    const [chat, post, reply] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(box(barOf(chat!)).right).toBeCloseTo(box(bubbleOf(chat!)).right - 8, 0);
    expect(box(barOf(chat!)).top).toBeCloseTo(box(bubbleOf(chat!)).top - 30, 0);
    const body = post!.querySelector("[data-ouro-message-body]")!;
    expect(box(barOf(post!)).right).toBeCloseTo(box(body).right - 8, 0);
    expect(box(barOf(post!)).top).toBeCloseTo(box(body).top - 20, 0);
    expect(box(barOf(reply!)).right).toBeCloseTo(box(bubbleOf(reply!)).right - 8, 0);
    expect(box(barOf(reply!)).top).toBeCloseTo(box(bubbleOf(reply!)).top - 30, 0);
  });

  it("puts a reply's bar beside its text, level with its top, clear of the name", async () => {
    const { host } = await render(
      <>
        <Message variant="reply" role="assistant" name="Jonah Vale" time="1:05 PM" actions={actionsFor([])} style={{ marginTop: 40 }}>
          OK
        </Message>
        <Message variant="reply" role="assistant" name="Mara Quill" actionsPlacement="corner" actions={actionsFor([])}>
          OK
        </Message>
        <Message variant="reply" role="assistant" name="Theo Brandt">
          No actions
        </Message>
      </>,
    );
    const [beside, corner, plain] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const bar = box(barOf(beside!));
    const text = box(bubbleOf(beside!));
    expect(bar.left).toBeCloseTo(text.right + 4, 0);
    expect(bar.top).toBeCloseTo(text.top, 0);
    expect(bar.width).toBeCloseTo(box(barOf(corner!)).width, 0);
    // The name and time are wider than "OK", and the bar stays below their line.
    expect(box(headerOf(beside!)).right).toBeGreaterThan(bar.left);
    expect(bar.top).toBeGreaterThanOrEqual(box(headerOf(beside!)).bottom);
    // The room around the bar takes no presses: a press beside it lands on the message.
    const hit = document.elementFromPoint(bar.right + 20, bar.top + 4)!;
    expect(beside!.contains(hit) && hit.closest("[data-ouro-message-actions-room]") === null).toBe(true);
    // Only a message with a bar beside it measures its width, and it keeps the app's style.
    expect(getComputedStyle(beside!).containerType).toBe("inline-size");
    expect(getComputedStyle(beside!).marginTop).toBe("40px");
    expect(getComputedStyle(corner!).containerType).toBe("normal");
    expect(getComputedStyle(plain!).containerType).toBe("normal");
  });

  it("places a reply's bar beside its text for a placement that is not one", async () => {
    const props = { variant: "reply", role: "assistant", name: "Jonah Vale", actionsPlacement: "below", actions: actionsFor([]), children: "OK" } as unknown as Parameters<typeof Message>[0];
    const { message } = await render(<Message {...props} />);
    expect(box(barOf(message)).left).toBeCloseTo(box(bubbleOf(message)).right + 4, 0);
  });

  it("ends a bar beside a bubble at the row's edge when the bubble fills the row, with an avatar or without, right to left too", async () => {
    const long = "a".repeat(400);
    const { host } = await render(
      <>
        <Message variant="reply" role="assistant" name="Jonah Vale" actions={actionsFor([])}>
          {long}
        </Message>
        <Message variant="reply" role="assistant" name="Jonah Vale" avatar={false} actions={actionsFor([])}>
          {long}
        </Message>
        <div dir="rtl">
          <Message variant="reply" role="assistant" name="Jonah Vale" actions={actionsFor([])}>
            {long}
          </Message>
          <Message variant="reply" role="assistant" name="Jonah Vale" actions={actionsFor([])}>
            OK
          </Message>
        </div>
      </>,
    );
    const [avatar, bare, rtlLong, rtlShort] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    for (const message of [avatar!, bare!]) {
      expect(box(barOf(message)).right).toBeCloseTo(box(message).right, 0);
      expect(box(barOf(message)).top).toBeCloseTo(box(bubbleOf(message)).top, 0);
    }
    expect(box(barOf(rtlLong!)).left).toBeCloseTo(box(rtlLong!).left, 0);
    expect(box(barOf(rtlShort!)).right).toBeCloseTo(box(bubbleOf(rtlShort!)).left - 4, 0);
  });

  it("leaves room for the avatar's column, and none without one, when it places a bar beside a bubble", async () => {
    // Bubbles sized so the bar just fits beside each, 10px to spare: counting the avatar's
    // column where there is none, or missing it where there is one, moves the bar.
    const reply = (width: number, avatar?: false) => (
      <Message variant="reply" role="assistant" name="Jonah Vale" avatar={avatar} actions={actionsFor([])}>
        <span style={{ display: "inline-block", width }} />
      </Message>
    );
    const mine = (width: number) => (
      <Message variant="chat" role="user" name="Priya Okafor" actionsPlacement="beside" actions={actionsFor([])}>
        <span style={{ display: "inline-block", width }} />
      </Message>
    );
    const { host, rerender } = await render(
      <>
        {reply(100)}
        {reply(100, false)}
        {mine(100)}
      </>,
    );
    const all = () => [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const width = box(barOf(all()[0]!)).width;
    // The row beside each bubble: from its start to the message's end, or for the user's own, from the message's start to its end.
    const [withAvatar, without, own] = all().map((message, index) => (index < 2 ? box(message).right - box(bubbleOf(message)).left : box(bubbleOf(message)).right - box(message).left));
    // Each bubble's width for a 100px child, less the 100px, is its padding.
    const padding = all().map((message) => box(bubbleOf(message)).width - 100);
    const fit = (row: number, index: number) => row - width - 4 - 10 - padding[index]!;
    await rerender(
      <>
        {reply(fit(withAvatar!, 0), undefined)}
        {reply(fit(without!, 1), false)}
        {mine(fit(own!, 2))}
      </>,
    );
    const [first, second, third] = all();
    expect(box(barOf(first!)).left).toBeCloseTo(box(bubbleOf(first!)).right + 4, 0);
    expect(box(barOf(second!)).left).toBeCloseTo(box(bubbleOf(second!)).right + 4, 0);
    expect(box(barOf(third!)).right).toBeCloseTo(box(bubbleOf(third!)).left - 4, 0);
  });

  it("counts the avatar's column out of the room beside the bubble only where it stands before the bubble", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" actionsPlacement="beside" actions={actionsFor([])}>
          Theirs
        </Message>
        <Message variant="reply" role="user" name="Priya Okafor" actions={actionsFor([])}>
          My reply
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" actionsPlacement="beside" actions={actionsFor([])}>
          Mine
        </Message>
        <Message variant="reply" role="assistant" name="Jonah Vale" avatar={false} actions={actionsFor([])}>
          No avatar
        </Message>
      </>,
    );
    const rooms = [...host.querySelectorAll<HTMLElement>("[data-ouro-message-actions-room]")].map((room) => room.style.width);
    // Each room runs to the message's edge (100cqw); the browser may reorder the terms it reads back.
    expect(rooms.every((width) => width.includes("100cqw"))).toBe(true);
    // A chat's avatar column and gap are 2.5rem, a reply's 2.75rem; neither stands before the user's own chat bubble.
    expect(rooms.map((width) => width.match(/\d+(\.\d+)?rem/)?.[0] ?? "none")).toEqual(["2.5rem", "2.75rem", "none", "none"]);
  });

  it("puts a chat bar beside the bubble when asked: past others' bubbles, before the user's own", async () => {
    const { host } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" actionsPlacement="beside" actions={actionsFor([])}>
          Theirs
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" actionsPlacement="beside" actions={actionsFor([])}>
          Mine
        </Message>
        <Message variant="chat" role="user" name="Priya Okafor" actionsPlacement="beside" actions={actionsFor([])} menu={menu}>
          {"a".repeat(400)}
        </Message>
      </>,
    );
    const [theirs, mine, wide] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(box(barOf(theirs!)).left).toBeCloseTo(box(bubbleOf(theirs!)).right + 4, 0);
    expect(box(barOf(theirs!)).top).toBeCloseTo(box(bubbleOf(theirs!)).top, 0);
    expect(box(barOf(mine!)).right).toBeCloseTo(box(bubbleOf(mine!)).left - 4, 0);
    expect(box(barOf(mine!)).top).toBeCloseTo(box(bubbleOf(mine!)).top, 0);
    // Where the user's own bubble (at most 85% of the row) leaves less room than the bar needs, the bar starts at the row's start.
    expect(box(bubbleOf(wide!)).left - box(wide!).left).toBeLessThan(box(barOf(wide!)).width);
    expect(box(barOf(wide!)).left).toBeCloseTo(box(wide!).left, 0);
  });

  it("keeps a post's bar, the default layout's and a system note's over the corner, beside or not", async () => {
    const { host } = await render(
      <>
        <Message variant="post" role="assistant" name="Jonah Vale" actionsPlacement="beside" actions={actionsFor([])}>
          A post
        </Message>
        <Message role="assistant" name="Ouro" actionsPlacement="beside" actions={actionsFor([])}>
          Default
        </Message>
        <Message variant="reply" role="system" name="Ouro" actions={actionsFor([])}>
          A note
        </Message>
      </>,
    );
    const [post, plain, note] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const body = post!.querySelector("[data-ouro-message-body]")!;
    expect(box(barOf(post!)).right).toBeCloseTo(box(body).right - 8, 0);
    expect(box(barOf(post!)).top).toBeCloseTo(box(body).top - 20, 0);
    for (const message of [plain!, note!]) {
      expect(box(barOf(message)).right).toBeCloseTo(box(bubbleOf(message)).right - 8, 0);
      expect(box(barOf(message)).top).toBeCloseTo(box(bubbleOf(message)).top - 30, 0);
      expect(getComputedStyle(message).containerType).toBe("normal");
    }
  });

  it("shows the bar after a tap on a touch screen, until a press lands outside the message", async () => {
    const onPointerUp = vi.fn();
    const { host, message } = await render(
      <>
        <Message variant="chat" role="assistant" name="Mara Quill" actions={actionsFor([])} onPointerUp={onPointerUp}>
          Morning! <a href="#venue">Venue</a>
        </Message>
        <p>Elsewhere</p>
      </>,
    );
    const tap = (target: Element, type = "pointerup", pointerType = "touch") =>
      act(async () => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType })));
    // A mouse press, or a tap on a link inside, does not.
    await tap(bubbleOf(message), "pointerup", "mouse");
    await tap(message.querySelector("a")!);
    expect(message.hasAttribute("data-ouro-message-active")).toBe(false);
    expect(onPointerUp).toHaveBeenCalledTimes(2);
    await tap(bubbleOf(message));
    expect(message.getAttribute("data-ouro-message-active")).toBe("");
    await expect.poll(() => getComputedStyle(barOf(message)).opacity).toBe("1");
    // A press inside keeps it; one outside hides it.
    await tap(bubbleOf(message), "pointerdown");
    expect(message.hasAttribute("data-ouro-message-active")).toBe(true);
    const removed = vi.spyOn(document, "removeEventListener");
    await tap(host.querySelector("p")!, "pointerdown");
    expect(message.hasAttribute("data-ouro-message-active")).toBe(false);
    // It stops listening once hidden.
    expect(removed).toHaveBeenCalledWith("pointerdown", expect.any(Function));
  });

  it("shows the default layout's bar after a tap too", async () => {
    const { message } = await render(
      <Message role="assistant" name="Ouro" actions={actionsFor([])}>
        Hi
      </Message>,
    );
    await act(async () => void bubbleOf(message).dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" })));
    expect(message.getAttribute("data-ouro-message-active")).toBe("");
  });

  it.each(["default", "chat"] as const)("draws a rounded focus ring on a %s message that takes keyboard focus, as one in a MessageList does", async (variant) => {
    const { host } = await render(
      <>
        <button type="button">Before</button>
        <Message variant={variant} role="assistant" name="Mara Quill" tabIndex={0}>
          Morning!
        </Message>
      </>,
    );
    const message = host.querySelector<HTMLElement>('[data-ouro="message"]')!;
    host.querySelector("button")!.focus();
    await pressTab();
    expect(document.activeElement).toBe(message);
    const style = getComputedStyle(message);
    expect([style.outlineStyle, style.outlineWidth, style.outlineOffset]).toEqual(["solid", "2px", "2px"]);
    const ring = document.createElement("span");
    ring.style.color = "var(--ring)";
    host.append(ring);
    expect(style.outlineColor).toBe(getComputedStyle(ring).color);
    expect(style.borderTopLeftRadius).not.toBe("0px");
  });

  it("shows the bar after a tap on a message that takes focus itself, as one in a MessageList does", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" tabIndex={-1} actions={actionsFor([])}>
        Morning!
      </Message>,
    );
    await act(async () => void bubbleOf(message).dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" })));
    expect(message.getAttribute("data-ouro-message-active")).toBe("");
  });

  it("ignores taps on a message with no actions", async () => {
    const { message } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill">
        Morning!
      </Message>,
    );
    await act(async () => void bubbleOf(message).dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" })));
    expect(message.hasAttribute("data-ouro-message-active")).toBe(false);
  });

  it("forwards an object ref, and a function ref, to the article", async () => {
    const ref = createRef<HTMLElement>();
    const { message, rerender } = await render(
      <Message variant="chat" role="assistant" name="Mara Quill" ref={ref}>
        Hi
      </Message>,
    );
    expect(ref.current).toBe(message);
    let element: HTMLElement | null = null;
    await rerender(
      <Message variant="chat" role="assistant" name="Mara Quill" ref={(node) => void (element = node)}>
        Hi
      </Message>,
    );
    expect(element).toBe(message);
  });

  it("renders a message with actions in server HTML without its bar, hydrates without a warning, then adds the bar", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const node = (
      <Message variant="post" role="assistant" name="Jonah Vale" time="7:30 AM" subject="Agenda" actions={actionsFor([])} menu={menu} footer={<span>Edited</span>}>
        Hello
      </Message>
    );
    const html = renderToString(node);
    expect(html).not.toContain('role="toolbar"');
    expect(html).toContain("Agenda");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const recoverable = vi.fn();
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(host, node, { onRecoverableError: recoverable });
    });
    roots.push(root);
    await barCode();
    expect(host.querySelector('[role="toolbar"]')).not.toBeNull();
    expect(recoverable).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("Message in a list's layer", () => {
  it("leaves the list's layer as it stops being layered, and as it goes", async () => {
    const layer = createRowLayer<MessageBarData>();
    const reply = { key: "reply", label: "Reply", icon: "↩", onClick: () => {} };
    function Harness({ withBar }: { withBar: boolean }) {
      return (
        <RowLayerContext.Provider value={layer as RowLayer<unknown>}>
          <Message variant="chat" role="assistant" name="Mara Quill" actions={withBar ? [reply] : []}>
            Morning!
          </Message>
        </RowLayerContext.Provider>
      );
    }
    const { host, rerender } = await render(<Harness withBar={true} />);
    const element = host.querySelector<HTMLElement>('[data-ouro="message"]')!;
    expect(layer.get(element)).not.toBeUndefined();
    // Its actions removed: hasBar goes false, so it is no longer layered, and the layer no longer holds it.
    await rerender(<Harness withBar={false} />);
    expect(layer.get(element)).toBeUndefined();
    // Layered again, then unmounted outright: the layer gives it up either way.
    await rerender(<Harness withBar={true} />);
    expect(layer.get(element)).not.toBeUndefined();
    await act(async () => roots.pop()!.unmount());
    expect(layer.get(element)).toBeUndefined();
  });
});

describe("Message content identity", () => {
  const menu = [{ label: "Copy text", onClick: () => {} }];
  const photo = <img src={picture} width={120} height={80} alt="The dough" />;
  const pictureOf = (message: HTMLElement) => message.querySelector("[data-ouro-message-content] img")!;

  it.each(["default", "chat", "reply", "post"] as const)("keeps a %s message's picture the same element as it is sent and gains its menu", async (variant) => {
    const { message, rerender } = await render(<Message variant={variant} role="user" name="Ana Lind" pending>{photo}</Message>);
    const before = pictureOf(message);
    await rerender(<Message variant={variant} role="user" name="Ana Lind" menu={menu}>{photo}</Message>);
    expect(message.querySelector("[data-ouro-message-action]")).not.toBeNull();
    expect(pictureOf(message)).toBe(before);
    // Once sent, it keeps its place without the menu too.
    await rerender(<Message variant={variant} role="user" name="Ana Lind">{photo}</Message>);
    expect(message.querySelector("[data-ouro-message-action]")).toBeNull();
    expect(pictureOf(message)).toBe(before);
  });

  it("keeps the picture of a message that did not send as it is sent again and gains its menu", async () => {
    const { message, rerender } = await render(<Message variant="chat" role="user" name="Ana Lind" failed={{ onRetry: () => {} }}>{photo}</Message>);
    const before = pictureOf(message);
    await rerender(<Message variant="chat" role="user" name="Ana Lind" pending>{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
    await rerender(<Message variant="chat" role="user" name="Ana Lind" menu={menu}>{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
  });

  it("keeps the picture of a sent message given an empty actions list, as it gains its first action and loses it", async () => {
    const reply = { key: "reply", label: "Reply", icon: "↩", onClick: () => {} };
    const { message, rerender } = await render(<Message variant="chat" role="assistant" name="Mara Quill" actions={[]}>{photo}</Message>);
    const before = pictureOf(message);
    await rerender(<Message variant="chat" role="assistant" name="Mara Quill" actions={[reply]}>{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
    await rerender(<Message variant="chat" role="assistant" name="Mara Quill" actions={[]}>{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
  });

  it.each([["menu", { menu: [] }], ["quickReactions", { quickReactions: [] }]] as const)("keeps the picture of a sent message given an empty %s list as it gains a menu", async (_, empty) => {
    const { message, rerender } = await render(<Message variant="chat" role="assistant" name="Mara Quill" {...empty}>{photo}</Message>);
    const before = pictureOf(message);
    await rerender(<Message variant="chat" role="assistant" name="Mara Quill" menu={menu}>{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
  });

  it("keeps the picture of a message shown with no actions as it is marked not sent, then as sending", async () => {
    const { message, rerender } = await render(<Message variant="chat" role="user" name="Ana Lind">{photo}</Message>);
    const before = pictureOf(message);
    await rerender(<Message variant="chat" role="user" name="Ana Lind" failed={{ onRetry: () => {} }}>{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
    await rerender(<Message variant="chat" role="user" name="Ana Lind" pending>{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
  });

  it("keeps the picture through every change after a sent message gains its first bar", async () => {
    const { message, rerender } = await render(<Message variant="chat" role="assistant" name="Mara Quill">{photo}</Message>);
    await rerender(<Message variant="chat" role="assistant" name="Mara Quill" menu={menu}>{photo}</Message>);
    const before = pictureOf(message);
    await rerender(<Message variant="chat" role="assistant" name="Mara Quill">{photo}</Message>);
    expect(pictureOf(message)).toBe(before);
  });

  it("keeps a pending message's picture in a MessageList as it is sent and gains its menu", async () => {
    const list = (sent: boolean) => (
      <MessageList label="Conversation" style={{ height: 400 }}>
        <Message key="m1" id="m1" variant="chat" role="user" name="Ana Lind" pending={!sent} menu={sent ? menu : undefined}>{photo}</Message>
      </MessageList>
    );
    const { host, rerender } = await render(list(false));
    const before = host.querySelector("[data-ouro-message-content] img");
    expect(before).not.toBeNull();
    await rerender(list(true));
    expect(host.querySelector("[data-ouro-message-content] img")).toBe(before);
  });
});

describe("Message not sent", () => {
  it("marks a post that did not send on its own line under the text, at the text's start", async () => {
    const { message } = await render(
      <Message variant="post" role="user" name="Priya Okafor" time="8:21 AM" failed={{ onRetry: () => {} }}>
        The mockups are in the Files tab.
      </Message>,
    );
    const marker = message.querySelector<HTMLElement>("[data-ouro-message-failed]")!;
    expect(box(marker).left).toBeCloseTo(box(bubbleOf(message)).left, 0);
    expect(box(marker).top).toBeGreaterThanOrEqual(box(bubbleOf(message)).bottom);
    // A line of its own, as wide as the post's text column.
    expect(box(marker).width).toBeCloseTo(box(message.querySelector("[data-ouro-message-body]")!).width, 0);
  });

  const rect = (element: Element) => element.getBoundingClientRect();
  const markerOf = (message: HTMLElement) => message.querySelector<HTMLElement>("[data-ouro-message-failed]");
  const buttonsOf = (message: HTMLElement) => [...markerOf(message)!.querySelectorAll("button")].map((button) => button.textContent);

  it("marks the message not sent under its bubble, with Retry and Delete, and describes the message with it", async () => {
    const log: string[] = [];
    const { message } = await render(
      <Message variant="chat" role="user" name="Priya Okafor" time="9:45 AM" failed={{ onRetry: () => void log.push("retry"), onDelete: () => void log.push("delete") }}>
        On my way
      </Message>,
    );
    const marker = markerOf(message)!;
    expect(marker.textContent).toBe("Not sentRetryDelete");
    expect(marker.querySelector("svg[aria-hidden='true'] circle")).not.toBeNull();
    expect(rect(marker).top).toBeGreaterThanOrEqual(rect(bubbleOf(message)).bottom);
    expect(rect(marker).right).toBeCloseTo(rect(bubbleOf(message)).right, 0);
    const description = document.getElementById(message.getAttribute("aria-describedby")!)!;
    expect(description.textContent).toBe("Not sent");
    expect(marker.contains(description)).toBe(true);
    await userEvent.click(page.getByRole("button", { name: "Retry" }));
    await userEvent.click(page.getByRole("button", { name: "Delete" }));
    expect(log).toEqual(["retry", "delete"]);
    expect([...marker.querySelectorAll("button")].map((button) => button.getAttribute("data-ouro-part"))).toEqual(["retry", "delete"]);
  });

  it("offers Retry alone without onDelete, and goes once the app clears failed", async () => {
    const { message, rerender } = await render(
      <Message variant="reply" role="user" name="Priya Okafor" failed={{ onRetry: () => {} }}>
        On my way
      </Message>,
    );
    expect(buttonsOf(message)).toEqual(["Retry"]);
    await rerender(
      <Message variant="reply" role="user" name="Priya Okafor">
        On my way
      </Message>,
    );
    expect(markerOf(message)).toBeNull();
    expect(message.hasAttribute("aria-describedby")).toBe(false);
  });

  it("keeps the app's own description beside the marker's", async () => {
    const { host } = await render(
      <>
        <p id="hint">Sent from your phone</p>
        <Message role="user" name="Ana" aria-describedby="hint" failed={{ onRetry: () => {}, onDelete: () => {} }} failedLabel="No enviado" retryLabel="Reintentar" deleteLabel="Eliminar">
          Hola
        </Message>
        <Message role="user" name="Ana" aria-describedby="hint">
          Hola
        </Message>
      </>,
    );
    const [failed, sent] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const [hint, own] = failed!.getAttribute("aria-describedby")!.split(" ");
    expect(hint).toBe("hint");
    expect(document.getElementById(own!)!.textContent).toBe("No enviado");
    expect(buttonsOf(failed!)).toEqual(["Reintentar", "Eliminar"]);
    // The default layout puts the marker under the bubble too.
    expect(rect(markerOf(failed!)!).top).toBeGreaterThanOrEqual(rect(bubbleOf(failed!)).bottom);
    expect(sent!.getAttribute("aria-describedby")).toBe("hint");
  });

  it("puts focus on the message once Retry's marker goes, keeping a tabindex it has, and leaves focus the app moved", async () => {
    function Retrying({ moveFocus = false, tabIndex }: { moveFocus?: boolean; tabIndex?: number }) {
      const [failed, setFailed] = useState(true);
      const retry = () => {
        setFailed(false);
        if (moveFocus) document.getElementById("composer")!.focus();
      };
      return (
        <div>
          {failed ? (
            <Message variant="chat" role="user" name="Priya Okafor" tabIndex={tabIndex} failed={{ onRetry: retry }}>
              On my way
            </Message>
          ) : (
            <Message variant="chat" role="user" name="Priya Okafor" tabIndex={tabIndex}>
              On my way
            </Message>
          )}
          <textarea id="composer" aria-label="Message" />
        </div>
      );
    }
    const { host, rerender } = await render(<Retrying />);
    const message = () => host.querySelector<HTMLElement>('[data-ouro="message"]')!;
    await userEvent.click(page.getByRole("button", { name: "Retry" }));
    expect(document.activeElement).toBe(message());
    expect(message().getAttribute("tabindex")).toBe("-1");
    await rerender(<></>);
    await rerender(<Retrying tabIndex={0} />);
    await userEvent.click(page.getByRole("button", { name: "Retry" }));
    expect(document.activeElement).toBe(message());
    expect(message().getAttribute("tabindex")).toBe("0");
    await rerender(<></>);
    await rerender(<Retrying moveFocus />);
    await userEvent.click(page.getByRole("button", { name: "Retry" }));
    expect(document.activeElement!.id).toBe("composer");
  });

  it("moves focus once for each Retry press", async () => {
    const one = (failed: boolean) => (
      <Message variant="chat" role="user" name="Priya Okafor" failed={failed && { onRetry: () => {} }}>
        On my way
      </Message>
    );
    const { message, rerender } = await render(one(true));
    await userEvent.click(page.getByRole("button", { name: "Retry" }));
    await rerender(one(false));
    expect(document.activeElement).toBe(message);
    // It fails again, and later the app sends it some other way: no press, so focus stays put.
    await rerender(one(true));
    message.blur();
    await rerender(one(false));
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus on Retry while the message still did not send", async () => {
    const onRetry = vi.fn();
    const { message, rerender } = await render(
      <Message variant="chat" role="user" name="Priya Okafor" failed={{ onRetry }}>
        On my way
      </Message>,
    );
    await userEvent.click(page.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(document.activeElement!.textContent).toBe("Retry");
    // The retry failed again: the marker stays, and so does focus.
    await rerender(
      <Message variant="chat" role="user" name="Priya Okafor" failed={{ onRetry }}>
        On my way, again
      </Message>,
    );
    expect(document.activeElement!.textContent).toBe("Retry");
    expect(message.hasAttribute("tabindex")).toBe(false);
  });

  const appearsAtOnce = async (reducedMotion: "no-preference" | "reduce") => {
    await commands.emulateMedia({ reducedMotion });
    const { message, rerender } = await render(
      <Message variant="chat" role="user" name="Priya Okafor">
        On my way
      </Message>,
    );
    await rerender(
      <Message variant="chat" role="user" name="Priya Okafor" failed={{ onRetry: () => {} }}>
        On my way
      </Message>,
    );
    const marker = markerOf(message)!;
    expect(marker.getAnimations({ subtree: true })).toEqual([]);
    expect(getComputedStyle(marker).opacity).toBe("1");
    await commands.emulateMedia({ reducedMotion: "no-preference" });
  };

  it("shows the marker at once, with nothing animating", () => appearsAtOnce("no-preference"));

  it("shows the marker at once, with nothing animating, under reduced motion too", () => appearsAtOnce("reduce"));
});

describe("Message pending", () => {
  const markerOf = (message: HTMLElement) => message.querySelector<HTMLElement>("[data-ouro-message-pending]");
  const rect = (element: Element) => element.getBoundingClientRect();
  // The page's timers stand still until a test moves them on: the second before the clock shows is one of them.
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
  const mount = async (node: ReactNode) => {
    const host = document.createElement("div");
    host.style.width = "600px";
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(node));
    return { host, rerender: (next: ReactNode) => act(async () => root.render(next)), message: () => host.querySelector<HTMLElement>('[data-ouro="message"]')! };
  };
  const pair = ({ variant, role = "user", continued = false, text = "On my way" }: { variant: "default" | "chat" | "reply" | "post"; role?: "user" | "assistant"; continued?: boolean; text?: string }) => (
    <>
      <Message variant={variant} role={role} continued={continued} name="Priya Okafor" time="9:45 AM" pending>
        {text}
      </Message>
      <Message variant={variant} role={role} continued={continued} name="Priya Okafor" time="9:45 AM">
        {text}
      </Message>
    </>
  );

  it.each([
    ["default", "user", "before"],
    ["default", "assistant", "after"],
    ["chat", "user", "before"],
    ["chat", "assistant", "after"],
  ] as const)("shows a %s %s message's clock %s its bubble after a second, taking no room", async (variant, role, side) => {
    const { host } = await mount(pair({ variant, role }));
    const [pending, sent] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    await wait(999);
    expect(markerOf(pending!)).toBeNull();
    await wait(1);
    const marker = markerOf(pending!)!;
    expect(marker.querySelector("svg[aria-hidden='true'] circle")).not.toBeNull();
    // Out of the flow: the pending message is laid out exactly as the sent one.
    expect(rect(pending!).height).toBe(rect(sent!).height);
    expect(rect(bubbleOf(pending!)).width).toBe(rect(bubbleOf(sent!)).width);
    const bubble = rect(bubbleOf(pending!));
    if (side === "before") expect(rect(marker).right).toBeLessThanOrEqual(bubble.left);
    else expect(rect(marker).left).toBeGreaterThanOrEqual(bubble.right);
    expect(rect(marker).width).toBeGreaterThan(0);
    expect(markerOf(sent!)).toBeNull();
  });

  it.each(["reply", "post"] as const)("puts a pending %s's clock after its time, on the same line, taking no room", async (variant) => {
    const { host } = await mount(pair({ variant }));
    await wait(1000);
    const [pending, sent] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    expect(pending!.querySelectorAll("[data-ouro-message-pending]")).toHaveLength(1);
    const marker = rect(markerOf(pending!)!);
    expect(rect(pending!).height).toBe(rect(sent!).height);
    const time = rect(pending!.querySelector("time")!);
    expect(marker.left).toBeGreaterThan(time.right);
    // Centred on the time's line, not sat on its baseline.
    expect(Math.abs(marker.top + marker.height / 2 - (time.top + time.height / 2))).toBeLessThanOrEqual(1);
    expect(marker.bottom).toBeLessThanOrEqual(rect(bubbleOf(pending!)).top);
  });

  it("puts a continued reply's clock in its gutter, clear of a long first line", async () => {
    const long = "I will bring the printed mockups, the colour swatches and the spare cable for the projector in the big room.";
    const { host } = await mount(pair({ variant: "reply", continued: true, text: long }));
    await wait(1000);
    const [pending, sent] = [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const clock = pending!.querySelector("[data-ouro-message-gutter] [data-ouro-message-pending-gutter]")!;
    expect(rect(clock).right).toBeLessThanOrEqual(rect(bubbleOf(pending!)).left);
    expect(rect(clock).width).toBeGreaterThan(0);
    expect(rect(pending!).height).toBe(rect(sent!).height);
    // The words screen readers hear are in the hidden header, as the message's description.
    expect(document.getElementById(pending!.getAttribute("aria-describedby")!)!.textContent).toBe("Sending");
  });

  it("puts the clock before a user's bubble right to left too", async () => {
    const { message } = await mount(
      <div dir="rtl">
        <Message variant="chat" role="user" name="Priya Okafor" pending>
          On my way
        </Message>
      </div>,
    );
    await wait(1000);
    expect(rect(markerOf(message())!).left).toBeGreaterThanOrEqual(rect(bubbleOf(message())).right);
  });

  it.each(["no-preference", "reduce"] as const)("fades the clock in as it shows, changing only its opacity, motion %s", async (reducedMotion) => {
    await commands.emulateMedia({ reducedMotion });
    const { message } = await mount(
      <Message variant="chat" role="user" name="Priya Okafor" pending>
        On my way
      </Message>,
    );
    await wait(1000);
    const marker = markerOf(message())!;
    const transitions = marker.getAnimations() as CSSTransition[];
    expect(transitions.map((transition) => transition.transitionProperty)).toEqual(["opacity"]);
    expect(Number(getComputedStyle(marker).opacity)).toBeLessThan(1);
    await expect.poll(() => getComputedStyle(marker).opacity).toBe("1");
  });

  it("still waits its second inside OuroProvider's reduced motion, which ends every transition", async () => {
    const { message } = await mount(
      <OuroProvider motion="reduced">
        <Message variant="chat" role="user" name="Priya Okafor" pending>
          On my way
        </Message>
      </OuroProvider>,
    );
    await wait(999);
    expect(markerOf(message())).toBeNull();
    await wait(1);
    expect(getComputedStyle(markerOf(message())!).opacity).toBe("1");
  });

  it("describes a pending message as Sending once it shows, gives way to failed, and drops the description once confirmed", async () => {
    const { message, rerender } = await mount(
      <Message variant="chat" role="user" name="Ana" pending pendingLabel="Enviando">
        Hola
      </Message>,
    );
    expect(message().hasAttribute("aria-describedby")).toBe(false);
    await wait(1000);
    expect(document.getElementById(message().getAttribute("aria-describedby")!)!.textContent).toBe("Enviando");
    await rerender(
      <Message variant="chat" role="user" name="Ana" pending failed={{ onRetry: () => {} }}>
        Hola
      </Message>,
    );
    expect(markerOf(message())).toBeNull();
    expect(document.getElementById(message().getAttribute("aria-describedby")!)!.textContent).toBe("Not sent");
    await rerender(
      <Message variant="chat" role="user" name="Ana">
        Hola
      </Message>,
    );
    expect(message().hasAttribute("aria-describedby")).toBe(false);
    // Pending again, as after Retry: it waits its second again.
    await rerender(
      <Message variant="chat" role="user" name="Ana" pending>
        Hola
      </Message>,
    );
    expect(markerOf(message())).toBeNull();
    await wait(1000);
    expect(markerOf(message())).not.toBeNull();
  });

  it("shows no clock on a system note", async () => {
    const { message } = await mount(
      <Message role="system" name="Ouro" pending>
        Ana joined
      </Message>,
    );
    await wait(1000);
    expect(markerOf(message())).toBeNull();
    expect(message().hasAttribute("aria-describedby")).toBe(false);
  });

  describe("announcements", () => {
    const sending = (pending: boolean, label?: string, since?: number) => (
      <>
        <Message variant="chat" role="user" name="Ana" pending={pending} pendingLabel={label} pendingSince={since}>
          Hola
        </Message>
        <Message variant="chat" role="user" name="Ana" pending={pending} pendingLabel={label} pendingSince={since}>
          ¿Vienes?
        </Message>
      </>
    );

    it("says Sending once a second has passed, once for every message pending together", async () => {
      const announced = watchAnnouncements();
      try {
        await mount(sending(true));
        await wait(999);
        expect(announced.count("Sending")).toBe(0);
        await wait(101);
        await expect.poll(() => announced.count("Sending")).toBe(1);
        await wait(5000);
        expect(announced.count("Sending")).toBe(1);
      } finally {
        announced.stop();
      }
    });

    it("says Sent once when a pending send is confirmed, quick or slow, and never for a message that was not pending", async () => {
      const announced = watchAnnouncements();
      try {
        const { rerender } = await mount(sending(true, "Enviando"));
        await wait(600);
        await rerender(sending(false, "Enviando"));
        await expect.poll(() => announced.count("Sent")).toBe(1);
        await wait(2000);
        expect(announced.count("Sent")).toBe(1);
        await rerender(<Message variant="chat" role="user" name="Ana">Hola</Message>);
        await wait(500);
        expect(announced.count("Sent")).toBe(1);
      } finally {
        announced.stop();
      }
    });

    it("says Not sent once when a pending send fails, and Sent for none of them", async () => {
      const announced = watchAnnouncements();
      try {
        const { rerender } = await mount(<Message variant="chat" role="user" name="Ana" pending>Hola</Message>);
        await rerender(<Message variant="chat" role="user" name="Ana" failed={{ onRetry: () => {} }}>Hola</Message>);
        await expect.poll(() => announced.count("Not sent")).toBe(1);
        await wait(1500);
        expect(announced.count("Not sent")).toBe(1);
        expect(announced.count("Sent")).toBe(0);
      } finally {
        announced.stop();
      }
    });

    it("says Not sent once for a message that fails without having been pending", async () => {
      const announced = watchAnnouncements();
      try {
        const { rerender } = await mount(<Message variant="chat" role="user" name="Ana">Hola</Message>);
        await rerender(<Message variant="chat" role="user" name="Ana" failed={{ onRetry: () => {} }}>Hola</Message>);
        await expect.poll(() => announced.count("Not sent")).toBe(1);
        expect(announced.count("Sent")).toBe(0);
      } finally {
        announced.stop();
      }
    });

    it("stays quiet when a failed message is cleared, when a label changes, and when a send goes pending again", async () => {
      const announced = watchAnnouncements();
      try {
        const failedMessage = (label: string) => (
          <Message variant="chat" role="user" name="Ana" failed={{ onRetry: () => {} }} failedLabel={label} sentLabel="Enviado">Hola</Message>
        );
        const { rerender } = await mount(failedMessage("Fallo"));
        await rerender(failedMessage("Error"));
        await wait(600);
        await rerender(<Message variant="chat" role="user" name="Ana" sentLabel="Enviado">Hola</Message>);
        await wait(600);
        await rerender(<Message variant="chat" role="user" name="Ana" pending sentLabel="Enviado">Hola</Message>);
        await wait(600);
        expect(announced.count("Fallo")).toBe(0);
        expect(announced.count("Error")).toBe(0);
        expect(announced.count("Enviado")).toBe(0);
      } finally {
        announced.stop();
      }
    });

    it("says nothing for a send confirmed within the second", async () => {
      const announced = watchAnnouncements();
      try {
        const { rerender } = await mount(sending(true, "Enviando"));
        await wait(600);
        await rerender(sending(false, "Enviando"));
        await wait(5000);
        await act(async () => {});
        expect(announced.count("Enviando")).toBe(0);
      } finally {
        announced.stop();
      }
    });

    it("shows the clock at once and says nothing for a message drawn again after its second", async () => {
      const announced = watchAnnouncements();
      try {
        const { host } = await mount(sending(true, undefined, Date.now() - 5000));
        expect(host.querySelectorAll("[data-ouro-message-pending]")).toHaveLength(2);
        await wait(5000);
        await act(async () => {});
        expect(announced.count("Sending")).toBe(0);
      } finally {
        announced.stop();
      }
    });

    it("says nothing for a send confirmed just as its clock shows, before Sending is spoken", async () => {
      const announced = watchAnnouncements();
      try {
        const { rerender, host } = await mount(sending(true));
        await wait(1050);
        expect(host.querySelector("[data-ouro-message-pending]")).not.toBeNull();
        await rerender(sending(false));
        await wait(5000);
        await act(async () => {});
        expect(announced.count("Sending")).toBe(0);
      } finally {
        announced.stop();
      }
    });

    it("shows the clock at once and says nothing for a message drawn again exactly a second after it was sent", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: 1_000_000 });
      const announced = watchAnnouncements();
      try {
        const { host } = await mount(sending(true, undefined, 999_000));
        expect(host.querySelectorAll("[data-ouro-message-pending]")).toHaveLength(2);
        await wait(5000);
        await act(async () => {});
        expect(announced.count("Sending")).toBe(0);
      } finally {
        announced.stop();
      }
    });

    it("counts the second from pendingSince for a message drawn again within it", async () => {
      // The page's clock stands still too, so however long the mount takes, the message was sent 400 ms before it.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: 1_000_000 });
      const announced = watchAnnouncements();
      try {
        const { host } = await mount(sending(true, undefined, 999_600));
        await wait(590);
        expect(host.querySelector("[data-ouro-message-pending]")).toBeNull();
        await wait(20);
        expect(host.querySelectorAll("[data-ouro-message-pending]")).toHaveLength(2);
        await wait(100);
        await expect.poll(() => announced.count("Sending")).toBe(1);
      } finally {
        announced.stop();
      }
    });
  });
});
