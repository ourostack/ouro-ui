import { createRoot, type Root } from "react-dom/client";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const tab = (id: string, label: string, children: ComposedNode[] = []) => node(id, "Screen.Tab", { label, icon: id === "feed" ? "chat" : "person" }, children);
const sheet = (id: string, title: string, children: ComposedNode[] = []) => node(id, "Screen.Page", { title }, children);
const feed = () => tab("feed", "Feed", [sheet("toilet", "The Toilet", [node("share", "Screen.Button", { label: "Share" })])]);
const me = () => tab("me", "Me", [sheet("mine", "My page", [node("save", "Screen.Button", { label: "Save" })])]);
const tabs = (current = "feed", children = [feed(), me()]) => node("main", "Screen.TabView", { label: "Main", current }, children);
const catalog = screenCatalog({
  "App.Note": { description: "A note.", props: { label: { description: "Its name.", type: { kind: "string" } } } },
  "App.Portal": { description: "A control outside the page's element.", props: {} },
  "App.Sheet": { description: "A question covering its page.", props: { title: { description: "Its name.", required: true, type: { kind: "string" } }, children: { description: "Content.", type: { kind: "children" } } }, events: { close: { description: "Put the question away." } }, covers: true, namedBy: "title" },
});
const components = {
  "App.Note": ({ node: { props } }: OuroScreenPartProps) => <label>{props.label as string}<input aria-label={props.label as string} data-ouro-control="ouro-screen" data-ouro-part="note" /></label>,
  "App.Portal": () => createPortal(<button data-test-harness="">Portal action</button>, document.body),
  "App.Sheet": Question,
};

function Question({ node: { props }, children, emit }: OuroScreenPartProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return <Dialog title={props.title as string} open={open} onOpenChange={(open) => { setOpen(open); if (!open) emit("close"); }}>{children}</Dialog>;
}
const hosts: HTMLElement[] = [];
const roots: Root[] = [];

async function mount(tree: ComposedNode, onEvent: OuroScreenProps["onEvent"] = () => tree) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const render = (tree: ComposedNode) => act(async () => root.render(<OuroScreen catalog={catalog} components={components} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
  await render(tree);
  return { host, render };
}

function app() {
  const answers: ((tree: ComposedNode) => void)[] = [];
  const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise((answer) => answers.push(answer)));
  return { onEvent, answer: (tree: ComposedNode) => act(async () => answers.shift()!(tree)) };
}

const current = () => document.querySelector<HTMLButtonElement>('[data-tab][aria-current="page"]')!.dataset.tab;
const visible = () => [...document.querySelectorAll<HTMLElement>('[data-slot="ouro-screen-tab-page"]')].filter((page) => !page.hidden).map((page) => page.dataset.tabPage);

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  document.documentElement.style.removeProperty("font-size");
  document.documentElement.style.removeProperty("overflow-anchor");
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("OuroScreen's main tabs", () => {
  it("puts the named navigation after the page, with symbols and every tab a keyboard stop", async () => {
    await page.viewport(390, 700);
    await mount(tabs());
    const nav = page.getByRole("navigation", { name: "Main" }).element();
    expect(nav.previousElementSibling!.getAttribute("data-tab-page")).toBe("me");
    expect(current()).toBe("feed");
    expect(visible()).toEqual(["feed"]);
    expect(page.getByRole("heading", { name: "My page" }).elements()).toEqual([]);
    const share = page.getByRole("button", { name: "Share" });
    await share.element().focus();
    await pressTab();
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Feed" }).element());
    await pressTab();
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Me", exact: true }).element());
    expect(nav.querySelector('[data-icon="chat"]')!.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows a choice before its answer and sends another select when going back, ignoring the older answer", async () => {
    await page.viewport(390, 700);
    const slow = app();
    const { render } = await mount(tabs(), slow.onEvent);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    expect(current()).toBe("me");
    expect(visible()).toEqual(["me"]);
    expect(document.title).toBe("My page");
    expect(slow.onEvent).toHaveBeenCalledTimes(1);
    await userEvent.click(page.getByRole("button", { name: "Feed" }));
    expect(current()).toBe("feed");
    await render(tabs("me"));
    expect(current()).toBe("feed");
    await slow.answer(tabs("me"));
    expect(current()).toBe("feed");
    expect(slow.onEvent).toHaveBeenCalledTimes(2);
    expect(slow.onEvent.mock.calls.map(([event]) => event.value)).toEqual([{ tab: "me" }, { tab: "feed" }]);
    await slow.answer(tabs("feed"));
    expect(current()).toBe("feed");
    await render(tabs("me"));
    expect(current()).toBe("me");
  });

  it("scrolls the visual current page to its top without sending a select, even before the app answers", async () => {
    await page.viewport(390, 700);
    const long = tab("me", "Me", [sheet("mine", "My page", [node("rows", "List", { items: Array.from({ length: 100 }, (_, i) => `Row ${i}`) })])]);
    const slow = app();
    await mount(tabs("feed", [feed(), long]), slow.onEvent);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    window.scrollTo(0, 500);
    expect(window.scrollY).toBe(500);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    expect(window.scrollY).toBe(0);
    expect(slow.onEvent).toHaveBeenCalledTimes(1);
  });

  it("checks a tab press against the visible page, not a sheet on the page the host still names", async () => {
    const slow = app();
    const { render } = await mount(tabs(), slow.onEvent);
    const covered = tabs("feed", [tab("feed", "Feed", [sheet("toilet", "The Toilet", [
      node("question", "App.Sheet", { title: "Question" }, [node("answer", "Screen.Button", { label: "Answer" })]),
    ])]), me()]);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await render(covered);
    expect(current()).toBe("me");
    expect(page.getByRole("dialog").elements()).toEqual([]);
    await userEvent.click(page.getByRole("button", { name: "Feed" }));
    await slow.answer(covered);
    expect(slow.onEvent).toHaveBeenCalledTimes(2);
    expect(slow.onEvent.mock.calls.map(([event]) => event.value)).toEqual([{ tab: "me" }, { tab: "feed" }]);
    await slow.answer(covered);
    await expect.element(page.getByRole("dialog", { name: "Question" })).toBeVisible();
  });

  it("refuses a tab activated behind its page's sheet without changing the visible page", async () => {
    const covered = tabs("feed", [tab("feed", "Feed", [sheet("toilet", "The Toilet", [
      node("question", "App.Sheet", { title: "Question" }),
    ])]), me()]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => covered);
    const { host } = await mount(covered, onEvent);
    await expect.element(page.getByRole("dialog", { name: "Question" })).toBeVisible();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-tab="me"]')!.click());
    expect(current()).toBe("feed");
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("keeps a retained page's sheet blocking its navigation when the newest tree omits that page", async () => {
    const question = tab("me", "Me", [sheet("mine", "My page", [node("question", "App.Sheet", { title: "Question" })])]);
    const slow = app();
    const { host, render } = await mount(tabs("feed", [feed(), question]), slow.onEvent);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await expect.element(page.getByRole("dialog", { name: "Question" })).toBeVisible();
    await render(tabs("feed", [feed(), tab("me", "Me")]));
    await act(async () => host.querySelector<HTMLButtonElement>('[data-tab="feed"]')!.click());
    expect(current()).toBe("me");
    expect(slow.onEvent).toHaveBeenCalledTimes(1);
  });

  it("checks newly published tab names against the latest tree rather than a retained page's older tree", async () => {
    const slow = app();
    const { render } = await mount(tabs(), slow.onEvent);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    const next = tabs("feed", [feed(), tab("me", "Me"), tab("pals", "Pals", [sheet("friends", "Friends")])]);
    await render(next);
    await userEvent.click(page.getByRole("button", { name: "Pals" }));
    expect(current()).toBe("pals");
    await slow.answer(next);
    expect(slow.onEvent).toHaveBeenCalledTimes(2);
    expect(slow.onEvent.mock.calls[1]![0].value).toEqual({ tab: "pals" });
    await slow.answer(tabs("pals", next.children));
  });

  it("does not keep a moved sheet covering its former tab's retained page", async () => {
    const question = node("question", "App.Sheet", { title: "Question" });
    const pals = tab("pals", "Pals", [sheet("friends", "Friends")]);
    const slow = app();
    const { render } = await mount(tabs("feed", [feed(), tab("me", "Me", [sheet("mine", "My page", [question])]), pals]), slow.onEvent);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await expect.element(page.getByRole("dialog", { name: "Question" })).toBeVisible();
    const moved = tabs("feed", [tab("feed", "Feed", [sheet("toilet", "The Toilet", [question])]), tab("me", "Me"), pals]);
    await render(moved);
    expect(page.getByRole("dialog").elements()).toEqual([]);
    await userEvent.click(page.getByRole("button", { name: "Pals" }));
    expect(current()).toBe("pals");
    await slow.answer(moved);
    expect(slow.onEvent).toHaveBeenCalledTimes(2);
    await slow.answer(tabs("pals", moved.children));
  });

  it("allows a visible page action while a hidden page named by the host is covered", async () => {
    const slow = app();
    const pals = tab("pals", "Pals", [sheet("friends", "Friends")]);
    const { render } = await mount(tabs("feed", [feed(), me(), pals]), slow.onEvent);
    const covered = tabs("feed", [tab("feed", "Feed", [sheet("toilet", "The Toilet", [
      node("question", "App.Sheet", { title: "Question" }),
    ])]), me(), pals]);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await render(covered);
    await userEvent.click(page.getByRole("button", { name: "Save" }));
    await userEvent.click(page.getByRole("button", { name: "Pals" }));
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await slow.answer(covered);
    expect(slow.onEvent).toHaveBeenCalledTimes(2);
    expect(slow.onEvent.mock.calls[1]![0].id).toBe("save");
    expect(current()).toBe("me");
    await slow.answer(covered);
    await slow.answer(covered);
    await slow.answer(tabs("me", covered.children));
  });

  it("lets the last row scroll wholly clear of the floating navigation at normal and large text sizes", async () => {
    await page.viewport(390, 700);
    const long = tab("feed", "Feed", [sheet("reading", "Reading", [
      node("rows", "List", { items: Array.from({ length: 40 }, (_, i) => `Reading row ${i}`) }),
    ])]);
    const { host } = await mount(tabs("feed", [long, me()]));
    for (const size of ["100%", "200%"]) {
      document.documentElement.style.fontSize = size;
      await expect.poll(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
        const last = page.getByText("Reading row 39", { exact: true }).element().getBoundingClientRect();
        const bar = host.querySelector<HTMLElement>('[data-slot="ouro-screen-tab-bar"]')!.getBoundingClientRect();
        return last.top >= 0 && last.bottom <= bar.top;
      }).toBe(true);
    }
  });

  it("keeps each page's document scroll and typed text through switches and an omitted page", async () => {
    await page.viewport(390, 700);
    document.documentElement.style.setProperty("overflow-anchor", "none");
    const long = tab("feed", "Feed", [sheet("toilet", "The Toilet", [
      node("note", "App.Note", { label: "Note" }),
      node("rows", "List", { items: Array.from({ length: 100 }, (_, i) => `Row ${i}`) }),
    ])]);
    const slow = app();
    const { render } = await mount(tabs("feed", [long, me()]), slow.onEvent);
    const input = page.getByRole("textbox", { name: "Note" }).element() as HTMLInputElement;
    await userEvent.fill(input, "Still here");
    window.scrollTo(0, 500);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    expect(window.scrollY).toBe(0);
    await render(tabs("me", [tab("feed", "Feed"), me()]));
    await userEvent.click(page.getByRole("button", { name: "Feed" }));
    expect(window.scrollY).toBe(500);
    expect(page.getByRole("textbox", { name: "Note" }).element()).toBe(input);
    expect(input.value).toBe("Still here");
    await slow.answer(tabs("me", [tab("feed", "Feed"), me()]));
    expect(window.scrollY).toBe(500);
    await slow.answer(tabs("feed", [long, me()]));
  });

  it("checks a press on a retained page against its last tree and refuses one that has left the newest tree", async () => {
    const slow = app();
    const { render } = await mount(tabs(), slow.onEvent);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await render(tabs("me", [tab("feed", "Feed"), me()]));
    await userEvent.click(page.getByRole("button", { name: "Feed" }));
    await userEvent.click(page.getByRole("button", { name: "Share" }));
    await slow.answer(tabs("me", [tab("feed", "Feed"), me()]));
    await slow.answer(tabs());
    expect(slow.onEvent).toHaveBeenCalledTimes(3);
    expect(slow.onEvent.mock.calls[2]![0].id).toBe("share");
    await slow.answer(tabs());
    await render(tabs("me", [tab("feed", "Feed"), me()]));
    await userEvent.click(page.getByRole("button", { name: "Feed" }));
    await userEvent.click(page.getByRole("button", { name: "Share" }));
    await slow.answer(tabs("me", [tab("feed", "Feed"), me()]));
    expect(slow.onEvent).toHaveBeenCalledTimes(4);
  });

  it("uses a real keyboard press and keeps focus on the chosen tab", async () => {
    const slow = app();
    await mount(tabs(), slow.onEvent);
    const button = page.getByRole("button", { name: "Me", exact: true }).element();
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(current()).toBe("me");
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard(" ");
    expect(slow.onEvent).toHaveBeenCalledTimes(1);
  });

  it("moves focus out of a page the app hides and releases removed tabs and their cached pages", async () => {
    const { render } = await mount(tabs("feed", [feed(), me(), tab("pals", "Pals", [sheet("friends", "Friends")])]));
    page.getByRole("button", { name: "Share" }).element().focus();
    await render(tabs("me"));
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Me", exact: true }).element());
    expect(document.querySelector('[data-tab-page="pals"]')).toBeNull();
    expect(document.querySelector('[data-tab="pals"]')).toBeNull();
    expect(document.title).toBe("My page");
  });

  it("hides an app part's portal with its page and hands its focus to the new current tab", async () => {
    const first = tab("feed", "Feed", [sheet("toilet", "The Toilet", [node("portal", "App.Portal")])]);
    const { render } = await mount(tabs("feed", [first, me()]));
    const action = page.getByRole("button", { name: "Portal action" }).element();
    action.focus();
    await render(tabs("me", [first, me()]));
    expect(page.getByRole("button", { name: "Portal action" }).elements()).toEqual([]);
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Me", exact: true }).element());
    await render(tabs("feed", [first, me()]));
    expect(page.getByRole("button", { name: "Portal action" }).element()).toBe(action);
  });

  it("does not resurrect a removed optimistic choice when a tab with the same id returns", async () => {
    const slow = app();
    const { render } = await mount(tabs(), slow.onEvent);
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await render(tabs("feed", [feed(), tab("pals", "Pals", [sheet("friends", "Friends")])]));
    expect(current()).toBe("feed");
    await render(tabs());
    expect(current()).toBe("feed");
    await slow.answer(tabs());
  });

  it("draws a part that moved to another tab only there, keeping its text instead of filling a stale slot", async () => {
    const note = node("note", "App.Note", { label: "Note" });
    const first = tab("feed", "Feed", [sheet("toilet", "The Toilet", [note])]);
    const slow = app();
    const { render } = await mount(tabs("feed", [first, me()]), slow.onEvent);
    const input = page.getByRole("textbox", { name: "Note" }).element() as HTMLInputElement;
    await userEvent.fill(input, "Moved with me");
    await render(tabs("me", [tab("feed", "Feed"), tab("me", "Me", [sheet("mine", "My page", [note])])]));
    expect(page.getByRole("textbox", { name: "Note" }).element()).toBe(input);
    expect(input.value).toBe("Moved with me");
    await userEvent.click(page.getByRole("button", { name: "Feed" }));
    expect(page.getByRole("textbox", { name: "Note" }).elements()).toEqual([]);
    expect(document.querySelectorAll("input")).toHaveLength(1);
  });

  it("does not resurrect a relocated part from its old page after the destination removes it", async () => {
    const note = node("note", "App.Note", { label: "Note" });
    const first = tab("feed", "Feed", [sheet("toilet", "The Toilet", [note])]);
    const slow = app();
    const { render } = await mount(tabs("feed", [first, me()]), slow.onEvent);
    await userEvent.fill(page.getByRole("textbox", { name: "Note" }), "Removed for good");
    await render(tabs("me", [tab("feed", "Feed"), tab("me", "Me", [sheet("mine", "My page", [note])])]));
    await render(tabs("me", [tab("feed", "Feed"), me()]));
    expect(document.querySelectorAll("input")).toHaveLength(0);
    await userEvent.click(page.getByRole("button", { name: "Feed" }));
    expect(page.getByRole("textbox", { name: "Note" }).elements()).toEqual([]);
    await slow.answer(tabs("feed", [first, me()]));
    expect((page.getByRole("textbox", { name: "Note" }).element() as HTMLInputElement).value).toBe("");
  });

  it("shows and announces loading only after a second on an empty choice, and cancels it when its page arrives", async () => {
    const slow = app();
    const { render } = await mount(tabs("feed", [feed(), tab("me", "Me")]), slow.onEvent);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    expect(page.getByRole("status").elements()).toEqual([]);
    await act(async () => vi.advanceTimersByTime(999));
    expect(page.getByRole("status").elements()).toEqual([]);
    await act(async () => vi.advanceTimersByTime(1));
    expect(page.getByRole("status").element().textContent).toBe("Loading");
    await render(tabs("me"));
    expect(page.getByRole("status").element().textContent).toBe("");
    await slow.answer(tabs("me"));
  });

  it("keeps the page clear of the bottom controls, grows them for large text, and puts them at the start from 768px", async () => {
    await page.viewport(390, 700);
    const { host } = await mount(tabs());
    const bar = host.querySelector<HTMLElement>('[data-slot="ouro-screen-tab-bar"]')!;
    const nav = host.querySelector<HTMLElement>("nav")!;
    expect(bar.getBoundingClientRect().bottom).toBe(684);
    expect(bar.getBoundingClientRect().left).toBe(8);
    expect(nav.getBoundingClientRect().height).toBe(bar.offsetHeight + 32);
    document.documentElement.style.fontSize = "200%";
    await expect.poll(() => nav.getBoundingClientRect().height).toBe(bar.offsetHeight + 64);
    expect(bar.scrollWidth).toBe(bar.clientWidth);
    await page.viewport(767, 700);
    expect(bar.getBoundingClientRect().width).toBe(735);
    await page.viewport(768, 700);
    expect(bar.getBoundingClientRect().left).toBe(16);
    expect(nav.offsetHeight).toBe(0);
    expect(host.querySelector('[data-slot="ouro-screen-page"]')!.getBoundingClientRect().left).toBe(224);
  });
});
