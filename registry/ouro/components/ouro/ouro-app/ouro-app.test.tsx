import { StrictMode, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";
import { OuroApp, type OuroAppOwnProps } from "@/registry/ouro/components/ouro/ouro-app/ouro-app";
import type { OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import type { ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import type { Brain } from "@/registry/ouro/lib/ouro/app-host-brain";
import { JobFailure } from "@/registry/ouro/lib/ouro/app-host-browser";
import type { Message, NormalReply } from "@/registry/ouro/lib/ouro/app-host-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { useRefusedEvent } from "@/registry/ouro/lib/ouro/use-refused-event";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const stack = (...children: ComposedNode[]) => node("root", "Stack", {}, children);
const text = (words: string) => node("text", "Text", { text: words });
const button = (id: string, label: string) => node(id, "Screen.Button", { label });

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
const names: string[] = [];

async function mount(element: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(element));
  return { host, root };
}
function appName(): string {
  const name = `test-${crypto.randomUUID()}`;
  names.push(name);
  return name;
}
const find = (host: HTMLElement, selector: string) => host.querySelector<HTMLElement>(selector)!;
const at = (host: HTMLElement, id: string) => find(host, `[data-ouro-screen-id="${id}"]`);
const control = (host: HTMLElement, part: string) => find(host, `[data-ouro-part="${part}"]`);
const pageOf = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-ouro-app-page]");
const press = (element: HTMLElement) => act(async () => { element.focus({ preventScroll: true }); element.click(); });
/** Waits with React drawing what comes in from the app. */
const until = async (look: () => unknown) => {
  for (const end = Date.now() + 9_000; Date.now() < end;) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    if (look()) return;
  }
  throw new Error(`waited for ${look}`);
};
const live = (words: string) => () => [...document.querySelectorAll("[aria-live]")].some((region) => region.textContent.includes(words));

/** A brain that keeps what it was told, and answers by its first match. */
function brainOf(answer: (message: Message) => Partial<NormalReply> | undefined) {
  const got: Message[] = [];
  const brain: Brain = (message) => {
    got.push(structuredClone(message));
    return { v: 3, ...answer(message) };
  };
  const kinds = () => got.map((message) => message.type === "device" ? `device ${message.change}` : message.type === "life" ? `life ${message.state}` : message.type);
  return { brain, got, kinds };
}
/** Counts presses. */
function counter() {
  let count = 0;
  const screen = () => stack(text(`Pressed ${count}`), button("add", "Add"));
  return brainOf((message) => {
    if (message.type === "start") return { tree: screen() };
    if (message.type !== "event") return;
    count += 1;
    return { tree: screen() };
  });
}
const app = (name: string, brain: Brain, more: Partial<OuroAppOwnProps> = {}) => <OuroApp name={name} appVersion="1" brain={brain} {...more} />;

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  await Promise.all(names.splice(0).map((name) => new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(`ouro-app:${name}`);
    request.onsuccess = request.onerror = resolve;
  })));
  vi.restoreAllMocks();
});

describe("OuroApp", () => {
  it("draws the app's first screen, and the next one after a press", async () => {
    const { brain, got } = counter();
    const { host } = await mount(app(appName(), brain, { opening: <p>Opening</p>, className: "max-w-md" }));
    const root = find(host, '[data-ouro="ouro-app"]');
    expect([root.textContent, root.getAttribute("aria-busy"), root.className]).toEqual(["Opening", "true", "min-w-0 max-w-md"]);
    await until(() => at(host, "text"));
    expect([at(host, "text").textContent, root.textContent.includes("Opening"), root.hasAttribute("aria-busy")]).toEqual(["Pressed 0", false, false]);
    await press(at(host, "add"));
    await until(() => at(host, "text").textContent === "Pressed 1");
    await press(at(host, "add"));
    await until(() => at(host, "text").textContent === "Pressed 2");
    expect(got.filter(({ type }) => type === "event")).toHaveLength(2);
  });

  it("runs one app in strict mode, which mounts it twice", async () => {
    const { brain, kinds } = counter();
    const { host } = await mount(<StrictMode>{app(appName(), brain)}</StrictMode>);
    await until(() => at(host, "text"));
    expect(kinds()).toEqual(["start"]);
    expect(pageOf(host)).toBeNull();
  });

  it("saves as it closes, and opens again in the same page with what it saved", async () => {
    const name = appName();
    const closing = brainOf((message) => message.type === "start" ? { tree: stack(text("First")) }
      : message.type === "life" && message.state === "closing" ? { jobs: [{ id: "save", kind: "setting-write", input: { key: "words", value: "Kept" } }] } : undefined);
    const { host, root } = await mount(app(name, closing.brain));
    await until(() => at(host, "text"));
    await act(async () => root.render(null));
    const reading = brainOf((message) => message.type === "start" ? { jobs: [{ id: "read", kind: "setting-read", input: { key: "words" } }] }
      : message.type === "answer" ? { tree: stack(text(message.result.ok ? message.result.value as string : message.result.error)) } : undefined);
    await act(async () => root.render(app(name, reading.brain)));
    await until(() => at(host, "text") || pageOf(host));
    expect(at(host, "text").textContent).toBe("Kept");
  });

  const field = node("email", "Screen.TextField", { label: "Email", type: "email" });
  const words = (got: Message[]) => got.slice(1).map((message) => message.type === "event" ? (message.value as { text: string }).text : message.type === "life" ? message.state : message.type === "device" ? message.change : message.type);
  const typing = async (more: Partial<OuroAppOwnProps> = {}, canBack = false) => {
    const { brain, got } = brainOf((message) => message.type === "start" ? { tree: stack(field), canBack } : undefined);
    const name = appName();
    const mounted = await mount(app(name, brain, more));
    await until(() => at(mounted.host, "email"));
    // Less than the pause after which a field sends its words by itself.
    const type = () => userEvent.fill(at(mounted.host, "email"), "ana");
    return { ...mounted, got, type, render: (now: Partial<OuroAppOwnProps> | null) => act(async () => mounted.root.render(now && app(name, brain, now))) };
  };

  it("gives the app the last words typed before it closes", async () => {
    const { got, type, render } = await typing();
    await type();
    await render(null);
    await until(() => got.length === 3);
    expect(words(got)).toEqual(["ana", "closing"]);
  });

  it("gives the app the last words typed before a link", async () => {
    const { got, type, render } = await typing();
    await type();
    await render({ link: "/list/9" });
    await until(() => got.length === 3);
    expect(words(got)).toEqual(["ana", "link"]);
  });

  it("gives the app the last words typed before a back", async () => {
    history.pushState({ page: "app" }, "");
    const { got, type } = await typing({}, true);
    await until(() => JSON.stringify(history.state).includes("guard"));
    await type();
    history.back();
    await until(() => got.length === 3);
    expect(words(got)).toEqual(["ana", "back"]);
  });

  it.each(["visibilitychange", "pagehide"])("gives the app the last words typed before it goes to the background, once, on %s", async (type) => {
    const { got, type: typeWords } = await typing();
    await typeWords();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    (type === "pagehide" ? window : document).dispatchEvent(new Event(type));
    await until(() => got.length >= 3);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    hidden.mockRestore();
    expect(words(got)).toEqual(["ana", "background"]);
  });

  it("hears of larger text though the host asked about the device in between", async () => {
    const { brain, got } = brainOf((message) => message.type === "start" ? { tree: stack(text("Hi")), wakeAt: Date.now() + 300 } : undefined);
    const { host } = await mount(app(appName(), brain));
    await until(() => at(host, "text"));
    const before = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "32px";
    try {
      await until(() => got.some((message) => message.type === "wake"));
      await until(() => got.some((message) => message.type === "device" && message.change === "textSize"));
    } finally {
      document.documentElement.style.fontSize = before;
    }
  });

  it("starts another app for another name, with nothing of the first", async () => {
    const { host, root } = await mount(app(appName(), counter().brain));
    await until(() => at(host, "add"));
    await press(at(host, "add"));
    await until(() => at(host, "text").textContent === "Pressed 1");
    await act(async () => root.render(app(appName(), counter().brain)));
    await until(() => at(host, "text")?.textContent === "Pressed 0");
  });

  it("does the app's jobs with the handlers it has now", async () => {
    const { brain, got } = brainOf((message) => message.type === "start" ? { tree: stack(button("go", "Go")) }
      : message.type === "event" ? { jobs: [{ id: "own", kind: "App.Print", input: "page" }, { id: "act", kind: "action", input: { name: "share", input: "page" } }] } : undefined);
    const draw = (words: string) => app(name, brain, {
      appJobs: { "App.Print": (input) => `${words} printed ${input as string}` }, actions: { share: () => { throw new JobFailure("refused"); } },
    });
    const name = appName();
    const { host, root } = await mount(draw("old"));
    await until(() => at(host, "go"));
    await act(async () => root.render(draw("new")));
    await press(at(host, "go"));
    await until(() => got.filter(({ type }) => type === "answer").length === 2);
    expect(got.filter((message) => message.type === "answer").map(({ id, result }) => [id, result])).toEqual(expect.arrayContaining([
      ["own", { ok: true, value: "new printed page" }], ["act", { ok: false, error: "refused" }],
    ]));
  });

  it("says what the app asks it to, and tells the app's reports what went wrong", async () => {
    const { brain } = brainOf((message) => message.type === "start" ? { tree: stack(button("go", "Go")), say: "Two things to buy" }
      : message.type === "event" ? { tree: node("root", "Nothing") } : undefined);
    const onReport = vi.fn<(problem: string) => void>();
    const { host } = await mount(app(appName(), brain, { onReport }));
    await until(live("Two things to buy"));
    await press(at(host, "go"));
    await until(() => onReport.mock.calls.length);
    expect(onReport.mock.calls[0]![0]).toContain("Nothing");
    expect(at(host, "go")).not.toBeNull();
  });

  it("gives a problem to the page's error event when the app takes no reports", async () => {
    const reported = vi.spyOn(window, "reportError").mockImplementation(() => {});
    const { brain } = brainOf((message) => message.type === "start" ? { tree: stack(text("Hi")), focus: 3 as unknown as string } : undefined);
    const { host } = await mount(app(appName(), brain));
    await until(() => at(host, "text") && reported.mock.calls.length);
    expect(String(reported.mock.calls[0]![0])).toMatch(/^Error: OuroApp: /);
  });
});

describe("OuroApp and where it was opened", () => {
  it("gives the app its link at the start, and a later one as it runs", async () => {
    const { brain, got } = counter();
    const name = appName();
    const { host, root } = await mount(app(name, brain, { link: "/list/1" }));
    await until(() => at(host, "text"));
    expect(got[0]).toMatchObject({ type: "start", link: "/list/1" });
    await act(async () => root.render(app(name, brain, { link: "/list/2" })));
    await until(() => got.length > 1);
    await act(async () => root.render(app(name, brain, { link: null })));
    await act(async () => root.render(app(name, brain, { link: "/list/2" })));
    await press(at(host, "add"));
    await until(() => got.some(({ type }) => type === "event"));
    expect(got.filter(({ type }) => type === "device")).toMatchObject([{ change: "link", value: "/list/2" }]);
  });

  it("tells the app when the page goes to the back, comes to the front, or the device changes", async () => {
    const { brain, got, kinds } = counter();
    const { host } = await mount(app(appName(), brain));
    await until(() => at(host, "text"));
    let hidden = false;
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    const turn = async (now: boolean, event: string, target: EventTarget = document) => { hidden = now; await act(async () => { target.dispatchEvent(new Event(event)); }); };
    await turn(true, "visibilitychange");
    await turn(true, "pagehide", window);
    await turn(false, "pageshow", window);
    await turn(false, "visibilitychange");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => { dispatchEvent(new Event("offline")); dispatchEvent(new Event("focus")); });
    await until(() => got.length > 3);
    expect(kinds()).toEqual(["start", "life background", "life foreground", "device network"]);
    expect(got.at(-1)).toMatchObject({ value: "offline" });
  });
});

describe("OuroApp when it can't show a screen", () => {
  it("offers to carry on in the tab that came second, and takes the app over there", async () => {
    const name = appName();
    const first = await mount(app(name, counter().brain));
    await until(() => at(first.host, "add"));
    await press(at(first.host, "add"));
    const second = await mount(app(name, counter().brain));
    await until(() => pageOf(second.host));
    expect(pageOf(second.host)!.getAttribute("data-ouro-app-page")).toBe("store-in-use");
    expect(second.host.textContent).toContain("You can carry on here instead. The other tab saves its work and stops.");
    expect(at(first.host, "add")).not.toBeNull();
    await press(control(second.host, "carry-on"));
    expect(control(second.host, "carry-on").getAttribute("aria-busy")).toBe("true");
    await until(() => at(second.host, "add"));
    expect(pageOf(second.host)).toBeNull();
    await until(() => pageOf(first.host));
    // What was typed there stays, out of sight.
    expect(at(first.host, "add").closest("[hidden]")).not.toBeNull();
    await press(control(first.host, "carry-on"));
    await until(() => !pageOf(first.host));
    expect(at(first.host, "add").closest("[hidden]")).toBeNull();
    await until(() => pageOf(second.host));
  });

  it("says the link went to the tab that has the app", async () => {
    const name = appName();
    const { brain, got } = counter();
    const first = await mount(app(name, brain));
    await until(() => at(first.host, "add"));
    const second = await mount(app(name, counter().brain, { link: "/list/9" }));
    await until(() => pageOf(second.host));
    expect(second.host.textContent).toContain("The link you opened went to the other tab.");
    await until(() => got.length > 1);
    expect(got[1]).toMatchObject({ type: "errand", value: { link: "/list/9" } });
  });

  it("says nothing of a link that came after the page was shown", async () => {
    const name = appName();
    const first = await mount(app(name, counter().brain));
    await until(() => at(first.host, "add"));
    const { brain } = counter();
    const second = await mount(app(name, brain));
    await until(() => pageOf(second.host));
    await act(async () => second.root.render(app(name, brain, { link: "/list/9" })));
    expect(second.host.textContent).toContain("You can carry on here instead. The other tab saves its work and stops.");
  });

  it("can be asked to carry on again after another tab was asked later", async () => {
    const name = appName();
    const channel = new BroadcastChannel(`ouro-app:${name}`);
    let release!: () => void;
    await new Promise<void>((locked) => { void navigator.locks.request(`ouro-app:${name}`, () => { locked(); return new Promise<void>((resolve) => { release = resolve; }); }); });
    const { host } = await mount(app(name, counter().brain));
    await until(() => pageOf(host));
    const asked = new Promise<{ at: number }>((resolve) => { channel.onmessage = ({ data }) => { if (data && typeof data === "object" && "at" in data) resolve(data as { at: number }); }; });
    await press(control(host, "carry-on"));
    expect(control(host, "carry-on").getAttribute("aria-busy")).toBe("true");
    const ask = await asked;
    channel.postMessage({ ...ask, at: ask.at + 1, by: "zz" });
    await until(() => control(host, "carry-on").getAttribute("aria-busy") !== "true");
    release();
    channel.close();
    await until(() => at(host, "add"));
  });

  it("offers a reload when the page is older than the shared code", async () => {
    const { host } = await mount(app(appName(), () => ({ v: 3, unsupportedVersion: 3 }), { onReport: () => {} }));
    await until(() => pageOf(host));
    expect(pageOf(host)!.getAttribute("data-ouro-app-page")).toBe("version");
    expect(host.textContent).toContain("This page is out of date");
    expect(control(host, "reload").textContent).toBe("Reload");
    expect(pageOf(host)!.getAttribute("aria-label")).toBe("This page is out of date");
  });

  it("offers a reload when the shared code can't be made", async () => {
    const onReport = vi.fn<(problem: string) => void>();
    const { host } = await mount(<OuroApp name={appName()} appVersion="1" worker={() => { throw new Error("no such file"); }} onReport={onReport} labels={{ stoppedTitle: "Er ging iets mis", reload: "Opnieuw laden" }} />);
    await until(() => pageOf(host));
    expect(host.textContent).toContain("Er ging iets mis");
    expect(host.textContent).toContain("Reload the page to start again.");
    expect(control(host, "reload").textContent).toBe("Opnieuw laden");
    expect(onReport.mock.calls.flat().join()).toContain("no such file");
  });

  it("offers a reload in a browser that can't tell its tabs apart", async () => {
    vi.stubGlobal("BroadcastChannel", class { constructor() { throw new Error("no channels here"); } });
    try {
      const onReport = vi.fn<(problem: string) => void>();
      const { host } = await mount(app(appName(), counter().brain, { onReport }));
      await until(() => pageOf(host));
      expect(pageOf(host)!.getAttribute("data-ouro-app-page")).toBe("brain-stopped");
      expect(onReport.mock.calls).toEqual([["Error: no channels here"]]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows the app's own page in place of its own, and lets it carry on", async () => {
    const name = appName();
    const fallback = vi.fn<NonNullable<OuroAppOwnProps["fallback"]>>(({ reason, carryOn, carryingOn }) => <button data-test-harness data-mine onClick={carryOn}>{reason}{carryingOn && " waiting"}</button>);
    const first = await mount(app(name, counter().brain));
    await until(() => at(first.host, "add"));
    const second = await mount(app(name, counter().brain, { fallback }));
    await until(() => pageOf(second.host));
    expect(second.host.textContent).toBe("store-in-use");
    await press(find(second.host, "[data-mine]"));
    await until(() => at(second.host, "add"));
    expect(fallback.mock.calls.some(([given]) => given.carryingOn)).toBe(true);
    expect(fallback.mock.calls[0]![0].hasLink).toBe(false);
  });
});

describe("OuroApp keeps focus where a person is", () => {
  const parts = { "App.Note": { description: "A note.", namedBy: "label", props: { label: { description: "Its name.", required: true, type: { kind: "string" } } }, events: { send: { description: "Sent." } } } } as const;
  const Note = ({ node: { id }, emit }: OuroScreenPartProps) => {
    const [words, setWords] = useState("");
    useRefusedEvent(id, (event) => setWords(`${event} came back`));
    return <p>A note <span data-words>{words}</span><button data-test-harness data-send onClick={() => { setWords(""); emit("send"); }}>Send</button></p>;
  };
  const own = { parts: parts as unknown as OuroAppOwnProps["parts"], components: { "App.Note": Note } };
  const note = node("note", "App.Note", { label: "Note" });

  it.each([
    ["a button", "two", "[data-ouro-screen-node=two]"],
    ["a heading, which takes no focus by itself", "title", "h2"],
    ["the first control in a part", "note", "[data-send]"],
    ["the button of a row", "maya", "[data-slot=item-select]"],
    ["a text field", "email", "input[type=email]"],
    ["the first box of a code", "code", "[data-ouro-otp-slot]"],
    ["a reaction", "fire", "[data-slot=reaction]"],
  ])("moves it to %s when the app asks", async (_, focus, selector) => {
    const { brain } = brainOf((message) => message.type === "start" ? { tree: stack(node("title", "Heading", { text: "List" }), button("one", "One"), button("two", "Two"), note, node("maya", "Screen.Item", { title: "Maya", pressable: true }), node("email", "Screen.TextField", { label: "Email", type: "email" }), node("code", "Screen.OtpField", { label: "Code" }), node("fire", "Screen.Reaction", { label: "Fire", emoji: "🔥" })) } : message.type === "event" ? { focus } : undefined);
    const { host } = await mount(app(appName(), brain, own));
    await until(() => at(host, "one"));
    await press(at(host, "one"));
    await until(() => document.activeElement === find(host, selector));
  });

  it.each([
    ["title", {}, "h1"],
    ["content, when its title is hidden", { hideTitle: true }, "main"],
  ])("moves it to a page's %s when the app asks for the page", async (_, props, selector) => {
    const { brain } = brainOf((message) => message.type === "start" ? { tree: node("orders", "Screen.Page", { title: "Orders", ...props }, [button("one", "One")]) } : message.type === "event" ? { focus: "orders" } : undefined);
    const { host } = await mount(app(appName(), brain));
    await until(() => at(host, "one"));
    await press(at(host, "one"));
    await until(() => document.activeElement === find(host, selector));
  });

  it.each([["an open ring", true], ["a ring that comes with it", false]])("moves it to a reaction in %s", async (_, open) => {
    const ring = (shown: boolean) => stack(button("one", "One"), ...(shown ? [node("ring", "Screen.ReactionRing", { label: "React", open: true }, ["Fire", "Heart"].map((label) => node(label.toLowerCase(), "Screen.Reaction", { label, emoji: "🔥" })))] : []));
    const { brain } = brainOf((message) => message.type === "start" ? { tree: ring(open) } : message.type === "event" ? { tree: ring(true), focus: "heart" } : undefined);
    const { host } = await mount(app(appName(), brain));
    await until(() => at(host, "one"));
    if (open) await until(() => document.querySelector("[data-reaction-id=heart]"));
    await act(async () => { at(host, "one").click(); });
    await until(() => document.activeElement?.closest("[data-reaction-id=heart]"));
    // It stays there once the ring has opened.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.activeElement!.closest("[data-reaction-id]")!.getAttribute("data-reaction-id")).toBe("heart");
  });

  it("moves it to the page that takes the screen's place, and back to where it was", async () => {
    const name = appName();
    const first = await mount(app(name, counter().brain));
    await until(() => at(first.host, "add"));
    const second = await mount(app(name, counter().brain));
    await until(() => pageOf(second.host));
    await act(async () => { at(first.host, "add").focus(); });
    // A click, so focus stays in the first one.
    await act(async () => { control(second.host, "carry-on").click(); });
    await until(() => pageOf(first.host));
    expect(document.activeElement).toBe(pageOf(first.host));
    await press(control(first.host, "carry-on"));
    await until(() => !pageOf(first.host));
    expect(document.activeElement).toBe(at(first.host, "add"));
  });

  it("leaves it alone when it was elsewhere, and says the page's title", async () => {
    const outside = await mount(<button data-test-harness>Outside</button>);
    find(outside.host, "button").focus();
    const { host } = await mount(app(appName(), () => ({ v: 3, unsupportedVersion: 3 }), { onReport: () => {} }));
    await until(() => pageOf(host));
    expect(document.activeElement).toBe(find(outside.host, "button"));
    await until(live("This page is out of date"));
  });

  it("goes to the new screen from the button that carried on", async () => {
    const name = appName();
    const first = await mount(app(name, counter().brain));
    await until(() => at(first.host, "add"));
    const second = await mount(app(name, counter().brain));
    await until(() => pageOf(second.host));
    await press(control(second.host, "carry-on"));
    await until(() => at(second.host, "add"));
    expect(document.activeElement).toBe(find(second.host, '[data-ouro="ouro-screen"]'));
  });

  it("tells a part that what it sent was refused", async () => {
    const { brain, got } = brainOf((message) => message.type === "start" ? { tree: stack(button("go", "Go"), note) }
      : message.type === "event" ? { tree: stack(text("Gone"), note) } : undefined);
    const { host } = await mount(app(appName(), brain, { ...own, parts: { "App.Note": { ...parts["App.Note"], events: {} } } as unknown as OuroAppOwnProps["parts"] }));
    await until(() => at(host, "go"));
    await press(find(host, "[data-send]"));
    await until(() => find(host, "[data-words]").textContent === "send came back");
    expect(got.filter(({ type }) => type === "event")).toEqual([]);
  });
});

describe("OuroApp and the browser's back", () => {
  it("gives the app a back while it has somewhere to go back to", async () => {
    history.pushState({ before: true }, "");
    history.pushState({ page: "app" }, "");
    const { brain, kinds } = brainOf((message) => {
      if (message.type === "start") return { tree: stack(button("open", "Open")) };
      if (message.type === "event") return { tree: stack(text("Recipe")), canBack: true };
      if (message.type === "device" && message.change === "back") return { tree: stack(button("open", "Open")), canBack: false };
      return undefined;
    });
    const { host } = await mount(app(appName(), brain));
    await until(() => at(host, "open"));
    await press(at(host, "open"));
    await until(() => at(host, "text"));
    history.back();
    await until(() => at(host, "open"));
    expect(kinds()).toEqual(["start", "event", "device back"]);
    history.back();
    await until(() => (history.state as { before?: boolean } | null)?.before);
    expect(kinds()).toEqual(["start", "event", "device back"]);
  });
});

// Only Chromium lets a page ask for its memory to be cleared.
describe.skipIf(server.browser !== "chromium")("OuroApp and the page's memory", () => {
  const kept = async (things: WeakRef<object>[]) => {
    await cdp().send("HeapProfiler.collectGarbage");
    return things.filter((thing) => thing.deref()).length;
  };

  it("keeps nothing of 200 screens that were replaced", { timeout: 60_000 }, async () => {
    let count = 0;
    const screen = () => stack(text(`Screen ${count}`), node(`only-${count}`, "Card", {}, [button(`next-${count}`, "Next")]));
    const { host } = await mount(app(appName(), (message) => {
      if (message.type === "event") count += 1;
      return message.type === "start" || message.type === "event" ? { v: 3, tree: screen() } : { v: 3 };
    }));
    const old: WeakRef<object>[] = [];
    for (let turn = 0; turn < 200; turn += 1) {
      await until(() => at(host, `next-${turn}`));
      old.push(new WeakRef(at(host, `only-${turn}`)));
      await press(at(host, `next-${turn}`));
    }
    await until(() => at(host, "next-200"));
    // React keeps the last drawing beside the one on screen.
    await expect.poll(() => kept(old)).toBeLessThanOrEqual(2);
  });

  it("keeps nothing of 50 apps that were closed while they saved", { timeout: 60_000 }, async () => {
    const name = appName();
    const old: WeakRef<object>[] = [];
    const { host, root } = await mount(null);
    for (let turn = 0; turn < 50; turn += 1) {
      const brain: Brain = (message) => message.type === "start"
        ? { v: 3, tree: stack(button("one", "One")), jobs: [{ id: "save", kind: "file-write", input: { path: "list", bytes: new Uint8Array(100_000) } }] }
        : { v: 3 };
      old.push(new WeakRef(brain));
      await act(async () => root.render(app(name, brain)));
      await until(() => at(host, "one"));
      old.push(new WeakRef(at(host, "one")));
      await act(async () => root.render(null));
    }
    await expect.poll(() => kept(old)).toBeLessThanOrEqual(4);
  });
});
