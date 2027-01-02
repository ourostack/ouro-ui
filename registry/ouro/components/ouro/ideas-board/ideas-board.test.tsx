import { createRoot, type Root } from "react-dom/client";
import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { expectAxRendered } from "@/registry/ouro/ax/component";
import { IdeasBoard, IdeasRow, IdeasSpot } from "@/registry/ouro/components/ouro/ideas-board/ideas-board";
import { Drawing } from "@/registry/ouro/components/ouro/ideas-board/ideas-board-parts";
import { ideasBoardAx } from "@/registry/ouro/components/ouro/ideas-board/ideas-board-styles";
import { TextArea } from "@/registry/ouro/components/ouro/text-field/text-area";
import { createIdeas, IdeasRefusal, type Ideas, type IdeasOptions, type IdeasStore } from "@/registry/ouro/lib/ouro/ideas";
import type { IdeaMineInput, IdeaOtherInput, IdeasPageInput } from "@/registry/ouro/lib/ouro/ideas-page";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
const hosts: Element[] = [];
const said: string[] = [];
let warn: ReturnType<typeof vi.spyOn>;
let watcher: MutationObserver;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  said.length = 0;
  // What live regions say, wherever they are on the page.
  watcher = new MutationObserver((changes) => {
    for (const { target } of changes) {
      const region = (target instanceof Element ? target : target.parentElement)?.closest("[aria-live]");
      if (region?.textContent) said.push(region.textContent);
    }
  });
  watcher.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
});
afterEach(async () => {
  watcher.disconnect();
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

const dot = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Ccircle cx='20' cy='20' r='18'/%3E%3C/svg%3E";
const drawing = { screen: `${dot}#screen`, alone: `${dot}#alone`, says: "A kitchen timer under the steps" };
const mine = (idea: Partial<IdeaMineInput> = {}): IdeaMineInput => ({ id: "mine", words: "a timer on each step", state: "sent", ...idea });
const other = (idea: Partial<IdeaOtherInput> = {}): IdeaOtherInput => ({ id: "other", words: "halve a recipe", place: "idea", ...idea });
const finished = mine({ state: "in", spot: "recipe.timer", unseen: true });

type Kept = { yours: IdeaMineInput[]; others: IdeaOtherInput[] };

/** An app's own store, in memory: `calls` is every call it got, and `fails` what the next one throws. */
function kitchen(start: IdeasPageInput = {}, options: Partial<IdeasOptions> = {}) {
  const calls: string[] = [];
  const state: { fails: Error | undefined; held: Promise<void> | undefined; photo: Blob | undefined; isShut: boolean } = { fails: undefined, held: undefined, photo: undefined, isShut: false };
  const kept = structuredClone({ yours: [], others: [], ...start }) as Kept;
  const call = async (name: string) => {
    calls.push(name);
    await state.held;
    const { fails } = state;
    state.fails = undefined;
    if (fails) throw fails;
  };
  const own = (id: string, change: Partial<IdeaMineInput>) => ({ ...Object.assign(kept.yours.find((idea) => idea.id === id)!, change) });
  const store: IdeasStore = {
    load: async () => {
      await call("load");
      return structuredClone(state.isShut ? { ...kept, open: false } : kept);
    },
    send: async ({ id, words, photo }) => {
      await call("send");
      state.photo = photo;
      kept.yours.unshift({ id, words, state: "sent" });
      return { id, words, state: "sent" };
    },
    yes: async (id) => {
      await call("yes");
      return own(id, { state: "yes" });
    },
    changeWords: async (id, words) => {
      await call("changeWords");
      return own(id, { words, state: "sent" });
    },
    takeDown: async (id) => {
      await call("takeDown");
      kept.yours = kept.yours.filter((idea) => idea.id !== id);
    },
    takeAllBack: async () => {
      await call("takeAllBack");
      kept.yours = [];
    },
    want: async (id, wanted) => {
      await call("want");
      return { ...Object.assign(kept.others.find((idea) => idea.id === id)!, { wanted, count: 2 }) };
    },
    report: async (id) => {
      await call("report");
      kept.others = kept.others.filter((idea) => idea.id !== id);
    },
    saw: async (ideas) => void calls.push(`saw ${ideas.map(({ id }) => id).join(" ")}`),
    picture: (name) => name,
  };
  const ideas = createIdeas({ app: "Weeknights", questions: ["what bugs you?"], readBy: ["Cloudflare"], store, readAfter: 600_000, ...options });
  return { ideas, calls, state };
}

const button = (host: Element, name: string) => {
  const found = [...host.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);
  if (!found) throw new Error(`no "${name}" button: ${[...host.querySelectorAll("button")].map((each) => each.getAttribute("aria-label") ?? each.textContent).join(" | ")}`);
  return found;
};
const press = (host: Element, name: string) => act(async () => button(host, name).click());
const paper = (host: Element) => host.querySelector("textarea")!;
const write = (host: Element, words: string) => userEvent.fill(paper(host), words);
const heading = (host: Element) => host.querySelector<HTMLElement>("h1, h2")!;
const slot = (host: Element, name: string) => host.querySelector<HTMLElement>(`[data-slot="ideas-board-${name}"]`)!;
const row = (host: Element, id: string) => host.querySelector<HTMLElement>(`[data-idea="${id}"]`)!;
/** The browser has told every observer older than this one where `element` is. */
const placed = (element: Element) =>
  new Promise<void>((resolve) => {
    new IntersectionObserver((_, observer) => {
      observer.disconnect();
      resolve();
    }).observe(element);
  });

async function board(start?: IdeasPageInput, options?: Partial<IdeasOptions>) {
  const made = kitchen(start, options);
  const { host, rerender } = await render(<IdeasBoard ideas={made.ideas} />);
  return { ...made, host, rerender };
}

describe("ideas with nothing set by the app", () => {
  it("shows no row and no board, leaves a spot's own thing alone, and makes no request", async () => {
    const fetching = vi.spyOn(window, "fetch");
    const before = performance.getEntriesByType("resource").length;
    const { host } = await render(
      <>
        <IdeasRow ideas={undefined} onOpen={() => {}} />
        <IdeasBoard ideas={undefined} />
        <IdeasSpot ideas={undefined} spot="recipe.timer">
          <b>Timer</b>
        </IdeasSpot>
      </>,
    );
    expect(host.textContent).toBe("Timer");
    expect(host.querySelector("button, textarea, section")).toBeNull();
    expect(fetching).not.toHaveBeenCalled();
    expect(performance.getEntriesByType("resource").length).toBe(before);
  });

  it("calls nothing when the board is made and never shown", () => {
    expect(kitchen().calls).toEqual([]);
  });
});

describe("IdeasRow", () => {
  it("says the news with a dot, until the board has been seen", async () => {
    const { ideas } = kitchen({ yours: [mine({ state: "no", answer: "No.", unseen: true })] });
    const { host } = await render(<IdeasRow ideas={ideas} onOpen={() => {}} />);
    expect(host.textContent).toContain("Got an idea?");
    expect(host.textContent).toContain("There's an answer");
    expect(host.querySelector('[data-ouro="unread-dot"]')).not.toBeNull();
    await render(<IdeasBoard ideas={ideas} />);
    await expect.poll(() => host.textContent).not.toContain("There's an answer");
    expect(host.querySelector('[data-ouro="unread-dot"]')).toBeNull();
  });

  it("opens the board, asks first about an idea with a question, and goes to a finished one", async () => {
    const opened = vi.fn();
    const shown = vi.fn();
    const plain = kitchen();
    const first = await render(<IdeasRow ideas={plain.ideas} onOpen={opened} />);
    await press(first.host, first.host.querySelector("button")!.textContent);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(plain.ideas.getSnapshot().screen).toEqual({ at: "board" });

    const asking = kitchen({ yours: [mine({ state: "asked" })] });
    const second = await render(<IdeasRow ideas={asking.ideas} onOpen={opened} />);
    await act(async () => second.host.querySelector("button")!.click());
    expect(opened).toHaveBeenCalledTimes(2);
    expect(asking.ideas.getSnapshot().screen).toEqual({ at: "question", id: "mine" });

    const done = kitchen({ yours: [finished] }, { show: shown });
    const third = await render(<IdeasRow ideas={done.ideas} onOpen={opened} />);
    await act(async () => third.host.querySelector("button")!.click());
    expect(opened).toHaveBeenCalledTimes(2);
    expect(shown.mock.calls).toEqual([["recipe.timer"]]);
  });

  it("names the fix for a link's props and for looks set by class", async () => {
    const props = { href: "/ideas", onClick: () => {} } as object;
    await render(<IdeasRow ideas={kitchen().ideas} onOpen={() => {}} className="bg-red-500" {...props} />);
    const messages = warn.mock.calls.map(String);
    expect(messages).toContainEqual(expect.stringContaining('[ouro-ui] IdeasRow: href is not a prop. Fix: <IdeasRow onOpen={() => navigate("/ideas")} />.'));
    expect(messages).toContainEqual(expect.stringContaining('IdeasRow: onClick is not a prop. Fix: <IdeasRow onOpen={() => navigate("/ideas")} />.'));
    expect(messages).toContainEqual(expect.stringMatching(/IdeasRow: "bg-red-500" .*remove "bg-red-500"; the board takes its look from the theme/));
  });

  it("draws a lightbulb and a chevron, and asks another board for its own news", async () => {
    const { host, rerender } = await render(<IdeasRow ideas={kitchen().ideas} onOpen={() => {}} />);
    const paths = [...host.querySelectorAll("path")].map((path) => path.getAttribute("d"));
    expect(paths[0]).toMatch(/^M9 18h6M10 21\.5h4/);
    expect(slot(host, "chevron").querySelector("path")!.getAttribute("d")).toBe("m9 6 6 6-6 6");
    expect(warn).not.toHaveBeenCalled();
    const next = kitchen({ yours: [mine({ state: "no", unseen: true })] });
    await rerender(<IdeasRow ideas={next.ideas} onOpen={() => {}} />);
    expect(next.calls).toEqual(["load"]);
    expect(host.textContent).toContain("There's an answer");
  });
});

describe("IdeasBoard", () => {
  it("loads the new source when the app replaces the board", async () => {
    const { rerender } = await board();
    const next = kitchen({ yours: [mine({ words: "a replacement idea" })] });
    await rerender(<IdeasBoard ideas={next.ideas} />);
    expect(next.calls).toEqual(["load"]);
  });

  it("makes no request of its own and keeps nothing in the browser", async () => {
    const fetching = vi.spyOn(window, "fetch");
    const beacon = vi.spyOn(navigator, "sendBeacon");
    const opening = vi.spyOn(XMLHttpRequest.prototype, "open");
    const keeping = vi.spyOn(Storage.prototype, "setItem");
    const cookies = document.cookie;
    const fonts = document.fonts.size;
    const before = performance.getEntriesByType("resource").filter(({ name }) => !name.startsWith("data:")).length;
    const { host, calls } = await board({ others: [other({ drawing })] });
    await write(host, "a timer");
    await press(host, "Send");
    await press(host, "I want this: halve a recipe");
    expect(calls).toEqual(["load", "send", "want"]);
    for (const spy of [fetching, beacon, opening, keeping]) expect(spy).not.toHaveBeenCalled();
    expect(document.cookie).toBe(cookies);
    expect(document.fonts.size).toBe(fonts);
    expect(performance.getEntriesByType("resource").filter(({ name }) => !name.startsWith("data:")).length).toBe(before);
  });

  it("opens no popup, whatever has come back", async () => {
    const { host } = await board({ yours: [mine({ state: "asked", unseen: true }), { ...finished, id: "done" }], others: [other()] });
    expect(document.querySelector("dialog, [role=dialog], [role=alertdialog], [popover]")).toBeNull();
    expect(heading(host).textContent).toBe("Got an idea?");
  });

  it("is a section named by its title, at the level the app gives it", async () => {
    const { ideas } = kitchen({ others: [other()] });
    const ref = vi.fn();
    const { host, rerender } = await render(<IdeasBoard ideas={ideas} ref={ref} id="ideas" className="mt-4" />);
    const section = host.querySelector("section")!;
    expect(section.id).toBe("ideas");
    expect(section.classList.contains("mt-4")).toBe(true);
    expect(ref).toHaveBeenCalledWith(section);
    expect(document.getElementById(section.getAttribute("aria-labelledby")!)).toBe(host.querySelector("h1"));
    expect(host.querySelector("h2")!.textContent).toBe("Ideas");
    await rerender(<IdeasBoard ideas={ideas} headingLevel={2} />);
    expect(host.querySelector("h1")).toBeNull();
    expect(host.querySelector("h2")!.textContent).toBe("Got an idea?");
    expect(host.querySelector("h3")!.textContent).toBe("Ideas");
    expect(warn).not.toHaveBeenCalled();
  });

  it("names the fix for a level, an open and an onSend it doesn't take", async () => {
    const props = { headingLevel: 4, open: true, onSend: () => {}, className: "text-red-500" } as object;
    const { host } = await render(<IdeasBoard ideas={kitchen().ideas} {...props} />);
    expect(host.querySelector("h1")).not.toBeNull();
    const messages = warn.mock.calls.map(String);
    expect(messages).toContainEqual(expect.stringContaining("IdeasBoard: headingLevel={4} is not a level; use 1 or 2. Fix: <IdeasBoard ideas={ideas} headingLevel={2} />."));
    expect(messages).toContainEqual(expect.stringContaining("open is not a prop, because the board is a page and never a popup. Fix: <IdeasBoard ideas={ideas} />."));
    expect(messages).toContainEqual(expect.stringContaining("onSend is not a prop. Fix: createIdeas({ store: { send } })."));
    expect(messages).toContainEqual(expect.stringMatching(/IdeasBoard: "text-red-500" .*remove "text-red-500"/));
  });

  it("shows just the paper to the only person there, and a spinner until the ideas load", async () => {
    let release!: () => void;
    const made = kitchen();
    made.state.held = new Promise((resolve) => (release = resolve));
    const { host } = await render(<IdeasBoard ideas={made.ideas} />);
    expect(host.querySelector('[role="status"], [data-ouro="spinner"]')).not.toBeNull();
    await act(async () => release());
    expect(host.querySelector('[data-ouro="spinner"]')).toBeNull();
    expect(host.querySelector("ul")).toBeNull();
    expect(host.textContent).not.toMatch(/\d|others|Take back/);
  });

  it("keeps the writing outline outside the words and restores its natural corners after blur", async () => {
    const { ideas } = kitchen({ yours: [mine({ state: "asked" })] });
    const { host } = await render(
      <>
        <IdeasBoard ideas={ideas} />
        <TextArea label="Reference" name="reference" variant="plain" />
      </>,
    );
    await act(async () => ideas.refresh());
    const reference = host.querySelector<HTMLTextAreaElement>('textarea[name="reference"]')!;
    const natural = getComputedStyle(reference).borderTopLeftRadius;
    expect(getComputedStyle(paper(host)).borderTopLeftRadius).toBe(natural);

    await act(async () => ideas.changeWords("mine"));
    expect(document.activeElement).toBe(paper(host));
    expect(getComputedStyle(paper(host)).borderTopLeftRadius).toBe("0px");

    await act(async () => heading(host).focus());
    expect(getComputedStyle(paper(host)).borderTopLeftRadius).toBe(natural);
  });

  it("puts each idea in its section, and says how to find the rest of a long board", async () => {
    const many = Array.from({ length: 14 }, (_, i) => other({ id: `many-${i}`, words: `number ${i}`, canReport: false }));
    const { host } = await board({
      yours: [mine(), { ...finished, id: "done", words: "bigger text" }],
      others: [other({ id: "in", words: "dark mode", place: "in" }), other({ id: "soon", words: "read aloud", place: "building" }), ...many],
    });
    expect([...host.querySelectorAll("h2")].map((each) => each.textContent)).toEqual(["Yours", "New in Weeknights", "Being built", "Ideas"]);
    const lists = [...host.querySelectorAll("ul")];
    expect(lists.map((each) => each.children.length)).toEqual([1, 2, 1, 12]);
    expect(lists[1]!.textContent).toContain("bigger text");
    expect(lists[1]!.textContent).toContain("dark mode");
    expect(host.textContent).toContain("Start writing to find the rest.");
    await write(host, "number 13");
    expect(host.textContent).toContain("number 13");
  });

  it("tries again when the ideas didn't load, saying so once and keeping what's written", async () => {
    const made = kitchen({ others: [other()] });
    made.state.fails = new Error("offline");
    const { host } = await render(<IdeasBoard ideas={made.ideas} />);
    expect(host.textContent).toContain("This didn't load. Check your connection.");
    await expect.poll(() => said.filter((each) => each.includes("This didn't load")).length).toBe(1);
    await write(host, "a timer");
    await press(host, "Try again");
    expect(host.textContent).not.toContain("This didn't load");
    expect(host.textContent).toContain("halve a recipe");
    expect(paper(host).value).toBe("a timer");
  });

  it("takes no new ideas while it's shut, and still shows the rest", async () => {
    const { host } = await board({ open: false, others: [other()] });
    expect(paper(host)).toBeNull();
    expect(host.textContent).toContain("We're behind, so this is shut for now.");
    expect(host.textContent).toContain("halve a recipe");
  });
});

describe("a board that shuts while the person is writing", () => {
  it("keeps the paper with their words and the reason, without Send, until they clear and leave it", async () => {
    const start: IdeasPageInput = { yours: [mine({ state: "asked", canChange: true })] };
    const { ideas, state } = kitchen(start);
    const store = { ...ideas.options.store, load: async () => ({ ...start, open: false }) };
    const shut = createIdeas({ ...ideas.options, store });
    const { host } = await render(<IdeasBoard ideas={shut} />);
    expect(paper(host)).toBeNull();
    await press(host, "Change my words: a timer on each step");
    await write(host, "two timers");
    state.fails = new IdeasRefusal("There's an answer already.");
    await press(host, "Send");
    expect(host.textContent).toContain("this is shut for now");
    expect(host.textContent).toContain("There's an answer already.");
    expect(paper(host).value).toBe("two timers");
    expect(button(host, "Send").getAttribute("aria-disabled")).toBe("true");
    await write(host, "");
    expect(paper(host).value).toBe("");
    expect(document.activeElement).toBe(paper(host));
    expect(button(host, "Send").getAttribute("aria-disabled")).toBe("true");
    await act(async () => heading(host).dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(paper(host)).toBeNull();
    expect(document.activeElement).toBe(button(host, "Is this what you meant?: a timer on each step"));
  });

  it("keeps focus on the board when nothing else there takes it", async () => {
    const { ideas } = kitchen({ open: false });
    ideas.setDraft("a timer");
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    await expect.poll(() => host.textContent).toContain("this is shut for now");
    await act(async () => paper(host).focus());
    await write(host, "");
    await act(async () => heading(host).dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(paper(host)).toBeNull();
    expect(document.activeElement).toBe(host.querySelector("h1"));
  });

  it("keeps the paper when only a picture was on it", async () => {
    const { ideas } = kitchen({ open: false });
    ideas.setPhoto(new Blob(["1"]));
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    expect(host.textContent).toContain("this is shut for now");
    expect(paper(host)).not.toBeNull();
  });
});

describe("what a busy board says", () => {
  it("says only that the send failed when the page didn't load either", async () => {
    const { host, state } = await (async () => {
      const made = kitchen();
      made.state.fails = new Error("offline");
      return { ...made, ...(await render(<IdeasBoard ideas={made.ideas} />)) };
    })();
    expect(host.textContent).toContain("This didn't load.");
    await write(host, "a timer");
    state.fails = new Error("offline");
    await press(host, "Send");
    expect(host.textContent).toContain("That didn't send.");
    expect(host.textContent).not.toContain("This didn't load.");
  });

  it("keeps news the person's words are hiding until they've seen it", async () => {
    const crowd = Array.from({ length: 13 }, (_, i) => other({ id: `n${i}`, words: `noodles number ${i}` }));
    const no = other({ id: "no", words: "a jukebox", place: "no", answer: "Too loud.", wanted: true, unseen: true });
    const { ideas, calls } = kitchen({ others: [...crowd, no] });
    ideas.setDraft("noodles");
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    expect(host.textContent).not.toContain("a jukebox");
    expect(ideas.hasUnseen).toBe(true);
    expect(calls).toEqual(["load"]);
    await write(host, "");
    expect(host.textContent).toContain("Too loud.");
    await expect.poll(() => ideas.hasUnseen).toBe(false);
    expect(calls).toEqual(["load", "saw no"]);
  });
});

describe("writing an idea", () => {
  it("says who'll see it once there are words, then sends it with one press and says so aloud", async () => {
    const { host, calls } = await board();
    const send = button(host, "Send");
    expect(send.getAttribute("aria-disabled")).toBe("true");
    expect(send.hasAttribute("aria-describedby")).toBe(false);
    await expect.poll(() => getComputedStyle(send).opacity).toBe("0.5");
    await press(host, "Send");
    expect(calls).toEqual(["load"]);
    expect(host.textContent).not.toContain("without your name");
    await write(host, "a timer");
    const note = "Everyone can see your idea, without your name. Cloudflare's AI reads it first.";
    expect(document.getElementById(send.getAttribute("aria-describedby")!)!.textContent).toBe(note);
    expect(send.hasAttribute("aria-disabled")).toBe(false);
    await expect.poll(() => getComputedStyle(send).opacity).toBe("1");
    await press(host, "Send");
    expect(calls).toEqual(["load", "send"]);
    expect(paper(host).value).toBe("");
    expect(host.querySelector("ul")!.textContent).toContain("a timer");
    expect(host.querySelector("ul")!.textContent).toContain("Sent. You'll usually get an answer in a few minutes.");
    await expect.poll(() => said.filter((each) => each.startsWith("Sent.")).length).toBe(1);
  });

  it("sends with Command or Control and Enter, while Enter alone starts a line", async () => {
    const { host, calls } = await board();
    await write(host, "a timer");
    await userEvent.keyboard("{Enter}");
    expect(calls).toEqual(["load"]);
    expect(paper(host).value).toBe("a timer\n");
    await act(() => userEvent.keyboard("{Control>}{Enter}{/Control}"));
    expect(calls).toEqual(["load", "send"]);
    await write(host, "another");
    await act(() => userEvent.keyboard("{Meta>}{Enter}{/Meta}"));
    expect(calls).toEqual(["load", "send", "send"]);
    // What the browser would still do with the key: nothing once it has sent, and a line of its own otherwise.
    const pressed = (key: string, metaKey: boolean) => paper(host).dispatchEvent(new KeyboardEvent("keydown", { key, metaKey, bubbles: true, cancelable: true }));
    await act(async () => expect([pressed("Enter", true), pressed("Enter", false), pressed("b", true)]).toEqual([false, true, true]));
  });

  it("says nothing about who'll see it while there are only spaces", async () => {
    const { host } = await board();
    await write(host, "   ");
    expect(slot(host, "before-send")).toBeNull();
    expect(button(host, "Send").hasAttribute("aria-describedby")).toBe(false);
  });

  it("knows the person is on the paper from anything they do there, and from nothing they do elsewhere", async () => {
    const { host, ideas, rerender } = await board();
    // A part that keeps an event to itself doesn't hide it from the board.
    const words = paper(host);
    for (const type of ["focusin", "pointerdown", "click", "input"]) {
      ideas.leavePaper();
      words.addEventListener(type, (event) => event.stopPropagation(), { once: true });
      await act(async () => void words.dispatchEvent(new Event(type, { bubbles: true })));
      expect(ideas.isOnPaper, type).toBe(true);
    }
    ideas.leavePaper();
    await act(async () => void heading(host).dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(ideas.isOnPaper).toBe(false);
    ideas.takePaper();
    await rerender(null);
    await rerender(<IdeasBoard ideas={ideas} />);
    expect(ideas.isOnPaper).toBe(false);
    await rerender(null);
    ideas.takePaper();
    document.body.click();
    expect(ideas.isOnPaper).toBe(true);
  });

  it("brings back the paper that waits once the one that didn't seem to send turns out to have arrived", async () => {
    const made = kitchen({ yours: [mine({ state: "asked", canChange: true })] });
    const { options } = made.ideas;
    const lost: IdeasStore["send"] = async (idea) => {
      await options.store.send(idea);
      throw new Error("offline");
    };
    const ideas = createIdeas({ ...options, store: { ...options.store, send: lost } });
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    await write(host, "something else");
    await press(host, "Change my words: a timer on each step");
    await write(host, "two timers");
    made.state.fails = new IdeasRefusal("Too late.");
    await press(host, "Send");
    await act(async () => heading(host).click());
    expect(paper(host).value).toBe("two timers");
    await act(() => ideas.send());
    await act(() => ideas.refresh());
    expect(paper(host).value).toBe("something else");
  });

  it("keeps the words when they didn't send, and says why", async () => {
    const { host, state } = await board();
    await write(host, "a timer");
    state.fails = new Error("offline");
    await press(host, "Send");
    expect(paper(host).value).toBe("a timer");
    expect(host.textContent).toContain("That didn't send. Check your connection and send it again.");
  });

  it("keeps a cleared paper clear while the person is on it, and brings back the one that waits when they leave", async () => {
    const { host, ideas, state } = await board({ yours: [mine({ state: "asked", canChange: true })] });
    const refuse = async () => {
      await press(host, "Change my words: a timer on each step");
      await write(host, "two timers");
      state.fails = new IdeasRefusal("Too late.");
      await press(host, "Send");
      expect(paper(host).value).toBe("two timers");
      await write(host, "");
    };
    await write(host, "something else");
    await refuse();
    expect(host.textContent).not.toContain("Too late.");
    await act(() => userEvent.type(paper(host), "a bell"));
    expect(paper(host).value).toBe("a bell");
    await write(host, "");
    await act(async () => (heading(host) as HTMLElement).click());
    expect(paper(host).value).toBe("something else");
    await refuse();
    await act(pressTab);
    expect(paper(host).value).toBe("");
    const past = button(host, "Is this what you meant?: a timer on each step");
    for (let presses = 0; presses < 5 && document.activeElement !== past; presses++) await act(pressTab);
    expect(document.activeElement).toBe(past);
    expect(paper(host).value).toBe("something else");
    await refuse();
    await press(host, "Is this what you meant?: a timer on each step");
    await act(async () => ideas.backToBoard());
    expect(paper(host).value).toBe("something else");
    // On a shut board too, though the paper has nothing on it.
    await refuse();
    state.isShut = true;
    await act(() => ideas.refresh());
    await write(host, "");
    expect(paper(host).value).toBe("");
    expect(document.activeElement).toBe(paper(host));
    await act(async () => (heading(host) as HTMLElement).click());
    expect(paper(host).value).toBe("something else");
  });

  it("keeps a cleared paper clear on the way from the words to the picture button", async () => {
    const { host, state } = await board({ yours: [mine({ state: "asked", canChange: true })] });
    await write(host, "something else");
    await press(host, "Change my words: a timer on each step");
    await write(host, "two timers");
    state.fails = new IdeasRefusal("Too late.");
    await press(host, "Send");
    await write(host, "");
    // Focus is nowhere for a moment, as it is between the two in every browser.
    await act(async () => paper(host).blur());
    expect(paper(host).value).toBe("");
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    await press(host, "Add a picture");
    expect(paper(host).value).toBe("");
    await act(async () => heading(host).dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(paper(host).value).toBe("something else");
  });

  it("goes quietly when the page that takes its place takes focus", async () => {
    const { host, rerender } = await board();
    await act(async () => paper(host).focus());
    const lost = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener("error", lost);
    await rerender(<input aria-label="Next" autoFocus />);
    window.removeEventListener("error", lost);
    expect(document.activeElement).toBe(host.querySelector("input"));
    expect(lost).not.toHaveBeenCalled();
  });

  it("takes the empty paper off a shut board once new words are sent", async () => {
    const { host, state, ideas } = await board({ yours: [mine({ state: "asked", canChange: true })] });
    state.isShut = true;
    await act(() => ideas.refresh());
    expect(paper(host)).toBeNull();
    await press(host, "Change my words: a timer on each step");
    await write(host, "two timers");
    await press(host, "Send");
    expect(paper(host)).toBeNull();
    expect(host.textContent).toContain("two timers");
  });

  it("holds the paper still while the idea is on its way", async () => {
    let release!: () => void;
    const { host, state, calls } = await board();
    await write(host, "a timer");
    state.held = new Promise((resolve) => (release = resolve));
    await press(host, "Send");
    expect(paper(host).readOnly).toBe(true);
    const picture = button(host, "Add a picture");
    expect(picture.getAttribute("aria-disabled")).toBe("true");
    const choosing = vi.spyOn(HTMLInputElement.prototype, "click");
    await act(async () => picture.click());
    expect(choosing).not.toHaveBeenCalled();
    await act(async () => release());
    expect(paper(host).readOnly).toBe(false);
    expect(calls).toEqual(["load", "send"]);
  });

  it("asks one question after another on the empty paper, and stops once the person is there", async () => {
    vi.useFakeTimers();
    try {
      const { host } = await board({}, { questions: ["one?", "two?"] });
      const asks = () => paper(host).placeholder;
      expect(asks()).toBe("one?");
      await act(async () => vi.advanceTimersByTime(4500));
      expect(asks()).toBe("two?");
      await act(async () => vi.advanceTimersByTime(4500));
      expect(asks()).toBe("one?");
      await act(async () => paper(host).focus());
      await act(async () => vi.advanceTimersByTime(9000 + 4500));
      expect(asks()).toBe("one?");
      await act(async () => paper(host).blur());
      await act(async () => vi.advanceTimersByTime(4500));
      expect(asks()).toBe("two?");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the paper as tall while a longer question is asked, with room for all of it, and once they write", async () => {
    vi.useFakeTimers();
    try {
      const long = "what did you want to do here the other day, and then couldn't, or could only do by going a long way round?";
      const { host } = await board({}, { questions: ["one?", long] });
      host.style.width = "320px";
      const height = () => slot(host, "writing").getBoundingClientRect().height;
      const before = height();
      expect(before).toBeGreaterThan(3 * 30);
      await act(async () => vi.advanceTimersByTime(4500));
      expect(paper(host).placeholder).toBe(long);
      expect(height()).toBe(before);
      expect(paper(host).scrollHeight).toBeLessThanOrEqual(paper(host).clientHeight + 1);
      await write(host, "a");
      expect(height()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a lone question still, holds one while there are words, and shows none when the app has none", async () => {
    vi.useFakeTimers();
    try {
      const rotating = vi.spyOn(window, "setInterval");
      const one = await board();
      expect(rotating.mock.calls.filter(([, delay]) => delay === 4500)).toEqual([]);
      const several = await board({}, { questions: ["one?", "two?"] });
      await write(several.host, "a");
      await act(async () => paper(several.host).blur());
      await act(async () => vi.advanceTimersByTime(9000 + 4500));
      expect(paper(one.host).placeholder).toBe("what bugs you?");
      expect(paper(several.host).placeholder).toBe("one?");
    } finally {
      vi.useRealTimers();
    }
    const none = await board({}, { questions: [] });
    expect(paper(none.host).placeholder).toBe("");
  });

  it("keeps the first question under reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    vi.useFakeTimers();
    try {
      const { host } = await board({}, { questions: ["one?", "two?"] });
      await act(async () => vi.advanceTimersByTime(9000 + 4500));
      expect(paper(host).placeholder).toBe("one?");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the question's drawing", () => {
  it("does not report a pending drawing as shown", async () => {
    const { options } = kitchen().ideas;
    let settle!: (address: string) => void;
    const ideas = createIdeas({ ...options, store: { ...options.store, picture: () => new Promise<string>((resolve) => (settle = resolve)) } });
    const shown = vi.fn();
    const { host } = await render(<Drawing ideas={ideas} name="question" says="A timer." onShown={shown} />);
    expect(slot(host, "drawing-space")).not.toBeNull();
    expect(shown).not.toHaveBeenCalled();
    await act(async () => settle(""));
    expect(slot(host, "drawing-words").textContent).toBe("A timer.");
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("is fetched once while its button is on the board, and one that can't be had says nothing there", async () => {
    const asked = (id: string) => mine({ id, words: id, state: "asked", drawing: { screen: id, alone: "part", says: "A timer." } });
    const made = kitchen({ yours: ["here", "nowhere", "lost"].map(asked) });
    const picture = vi.fn(async (name: string) => {
      if (name === "lost") throw new Error("offline");
      return name === "here" ? "data:,here" : "";
    });
    const fetched: string[] = [];
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation((address) => void fetched.push(address));
    const { options } = made.ideas;
    const { host } = await render(<IdeasBoard ideas={createIdeas({ ...options, store: { ...options.store, picture } })} />);
    await expect.poll(() => picture.mock.calls.flat().filter((name) => name !== "part").sort()).toEqual(["here", "lost", "nowhere"]);
    await expect.poll(() => fetched).toContain("data:,here");
    expect(fetched).not.toContain("");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("the question's answers", () => {
  it("stay where they are while the drawing loads, when it's here, and when it can't be had", async () => {
    const tall = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="900"/>')}`;
    const long = `${"A timer under each step, with a bell. ".repeat(80)}https://example.com/${"a-long-address-".repeat(40)}`;
    for (const [found, says] of [[tall, "A timer."], ["", "A timer."], ["", long]] as const) {
      const made = kitchen({ yours: [mine({ state: "asked", drawing: { screen: "whole", alone: "part", says } })] });
      const { options } = made.ideas;
      let settle!: (address: string) => void;
      const ideas = createIdeas({ ...options, store: { ...options.store, picture: () => new Promise((resolve) => (settle = resolve)) } });
      await act(() => ideas.refresh());
      ideas.ask(ideas.getSnapshot().page!.yours[0]!.id);
      const { host, rerender } = await render(<IdeasBoard ideas={ideas} />);
      const top = () => button(host, "Yes, that!").getBoundingClientRect().top;
      const before = top();
      await act(async () => settle(found));
      if (found) await expect.poll(() => host.querySelector("img")?.naturalHeight).toBe(900);
      else await expect.poll(() => host.textContent).toContain(says);
      expect(top()).toBe(before);
      const screen = host.querySelector('[data-slot="ideas-board-screen"]')!;
      if (says === long) {
        // All of it can be read, by keyboard too, from its first line.
        await expect.poll(() => screen.getAttribute("tabindex")).toBe("0");
        expect(screen.scrollWidth).toBeLessThanOrEqual(screen.clientWidth);
        expect(screen.querySelector("p")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(screen.getBoundingClientRect().top);
      } else expect(screen.scrollHeight).toBeLessThanOrEqual(screen.clientHeight);
      await rerender(null);
    }
  });
});

describe("a picture with an idea", () => {
  async function choose(host: Element, file: File) {
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const files = new DataTransfer();
    files.items.add(file);
    input.files = files.files;
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    return input;
  }
  async function photo() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 4;
    canvas.getContext("2d")!.fillRect(0, 0, 4, 4);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!), "image/png"));
    return new File([blob], "kitchen.png", { type: "image/png" });
  }

  it("goes with the words as a plain JPEG, and can come off again", async () => {
    const { host, state } = await board();
    const choosing = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    await press(host, "Add a picture");
    expect(choosing).toHaveBeenCalledTimes(1);
    const input = await choose(host, await photo());
    await expect.poll(() => host.textContent).toContain("Added. Only we see it.");
    expect(input.value).toBe("");
    await press(host, "Take the picture off");
    expect(host.textContent).not.toContain("Added.");
    await choose(host, await photo());
    await expect.poll(() => host.textContent).toContain("Added.");
    await write(host, "like this");
    await press(host, "Send");
    expect(state.photo?.type).toBe("image/jpeg");
    expect(host.textContent).not.toContain("Added.");
  });

  it("says when a file isn't a picture, until another one opens", async () => {
    const { host } = await board();
    await choose(host, new File(["words"], "notes.png", { type: "image/png" }));
    await expect.poll(() => host.textContent).toContain("That picture didn't open. Try another.");
    await choose(host, await photo());
    await expect.poll(() => host.textContent).toContain("Added.");
    expect(host.textContent).not.toContain("didn't open");
  });

  it("changes nothing when choosing is called off", async () => {
    const { host } = await board();
    await act(async () => void host.querySelector('input[type="file"]')!.dispatchEvent(new Event("change", { bubbles: true })));
    expect(host.textContent).not.toMatch(/Added|didn't open/);
    expect(button(host, "Add a picture")).not.toBeNull();
  });
});

describe("the person's own ideas", () => {
  it("shows what came back, and only the buttons that fit", async () => {
    const { host } = await board(
      {
        yours: [
          mine({ id: "asked", words: "asked one", state: "asked", line: "One line.", drawing }),
          mine({ id: "no", words: "no one", state: "no", answer: "No, because." }),
          mine({ id: "yes", words: "yes one", state: "yes" }),
          mine({ id: "in", words: "in one", state: "in", spot: "place" }),
        ],
      },
      { show: () => {} },
    );
    const rows = [...host.querySelectorAll("li")];
    const names = rows.map((row) => [...row.querySelectorAll("button")].map((each) => each.textContent));
    expect(names).toEqual([["Is this what you meant?", "Change my words", "Take it down"], ["Take it down"], ["Take it down"], ["Show me"]]);
    expect(rows[0]!.textContent).toContain("One line.");
    expect(rows[0]!.querySelector("img")!.getAttribute("src")).toBe(drawing.alone);
    expect(rows[0]!.querySelector("img")!.alt).toBe(drawing.says);
    expect(rows[1]!.textContent).toContain("No, because.");
  });

  it("offers to tell them on this device once, on the first idea still to hear about", async () => {
    let can = true;
    const ask = vi.fn(() => {
      can = false;
    });
    const { host } = await board({ yours: [mine({ id: "no", state: "no" }), mine({ id: "a" }), mine({ id: "b" })] }, { notify: { canAsk: () => can, ask } });
    const offers = [...host.querySelectorAll("li")].map((row) => row.textContent.includes("Tell me on this device"));
    expect(offers).toEqual([false, true, false]);
    expect(ask).not.toHaveBeenCalled();
    await press(host, "Tell me on this device");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain("Tell me on this device");
  });

  it("asks about one idea on its own, with nothing else to read, and takes a yes", async () => {
    const { host, ideas } = await board({ yours: [mine({ state: "asked", line: "One line.", drawing, canChange: false })], others: [other()] });
    await press(host, "Is this what you meant?: a timer on each step");
    expect(heading(host).textContent).toBe("Your idea");
    expect(document.activeElement).toBe(heading(host));
    expect(host.querySelector("img")!.getAttribute("src")).toBe(drawing.screen);
    expect(slot(host, "question-line").textContent).toBe("One line.");
    expect(host.textContent).toContain("We like it! Is this what you meant?");
    expect(paper(host)).toBeNull();
    expect([...host.querySelectorAll("button")].map((each) => each.textContent)).toEqual(["Yes, that!", "See the other ideas"]);
    await press(host, "Yes, that!");
    expect(ideas.mine("mine")!.state).toBe("yes");
    expect(heading(host).textContent).toBe("Got an idea?");
    expect(host.textContent).toContain("Yes! We'll tell you when it's in the app.");
  });

  it("goes back from the question without an answer, and says why a yes failed", async () => {
    const { host, state } = await board({ yours: [mine({ state: "asked" })] });
    await press(host, "Is this what you meant?: a timer on each step");
    expect(slot(host, "question-line")).toBeNull();
    state.fails = new Error("offline");
    await press(host, "Yes, that!");
    expect(host.textContent).toContain("That didn't go through. Check your connection and try again.");
    await press(host, "Not now");
    expect(heading(host).textContent).toBe("Got an idea?");
  });

  it("puts the words back on the paper to change them, and leaves them as they were", async () => {
    const { host, ideas } = await board({ yours: [mine({ state: "asked" })] });
    await write(host, "half a thought");
    await press(host, "Is this what you meant?: a timer on each step");
    await press(host, "Change my words");
    expect(heading(host).textContent).toBe("Your idea");
    expect(document.activeElement).toBe(paper(host));
    expect(paper(host).value).toBe("a timer on each step");
    expect(host.textContent).toContain("This replaces what you sent.");
    expect(host.querySelector("ul")).toBeNull();
    expect(document.getElementById(button(host, "Send").getAttribute("aria-describedby")!)!.textContent).toBe("This replaces what you sent.");
    expect(host.querySelector('input[type="file"]')).toBeNull();
    await press(host, "Leave it as it was");
    expect(paper(host).value).toBe("half a thought");
    await press(host, "Change my words: a timer on each step");
    await write(host, "a louder timer");
    await press(host, "Send");
    expect(ideas.mine("mine")!.words).toBe("a louder timer");
    expect(paper(host).value).toBe("half a thought");
  });

  it("leaves focus alone when it is elsewhere in the app", async () => {
    const { host, ideas } = await board({ yours: [mine({ state: "asked" })] });
    const elsewhere = document.createElement("button");
    host.append(elsewhere);
    elsewhere.focus();
    await act(async () => ideas.ask("mine"));
    expect(heading(host).textContent).toBe("Your idea");
    expect(document.activeElement).toBe(elsewhere);
  });

  it("takes one down, and hands focus on", async () => {
    const { host } = await board({ yours: [mine(), mine({ id: "next", words: "next" })] });
    button(host, "Take it down: a timer on each step").focus();
    await press(host, "Take it down: a timer on each step");
    expect(host.querySelectorAll("li")).toHaveLength(1);
    await expect.poll(() => host.contains(document.activeElement)).toBe(true);
  });

  it("hands focus on when a section goes with its last idea", async () => {
    const { host } = await board({ yours: [mine()], others: [{ id: "other", words: "a shopping list", place: "idea" }] });
    button(host, "Take it down: a timer on each step").focus();
    await press(host, "Take it down: a timer on each step");
    expect(host.textContent).not.toContain("a timer on each step");
    await expect.poll(() => host.contains(document.activeElement)).toBe(true);
  });

  it("holds an idea's buttons while a change is on its way", async () => {
    let release!: () => void;
    const { host, state } = await board({ yours: [mine(), mine({ id: "next", words: "next" })] });
    state.held = new Promise((resolve) => (release = resolve));
    await press(host, "Take it down: a timer on each step");
    expect(button(host, "Take it down: a timer on each step").getAttribute("aria-disabled")).toBe("true");
    expect(button(host, "Take it down: next").hasAttribute("aria-disabled")).toBe(false);
    await act(async () => release());
    expect(row(host, "mine")).toBeNull();
  });

  it("goes to a finished idea from its row", async () => {
    const show = vi.fn();
    const { host } = await board({ yours: [finished] }, { show });
    await press(host, "Show me: a timer on each step");
    expect(show).toHaveBeenCalledWith("recipe.timer");
  });

  it("goes to where another person's finished idea is, from its row", async () => {
    const show = vi.fn();
    const { host } = await board({ others: [other({ place: "in", spot: "recipe.half" })] }, { show });
    await press(host, "Show me: halve a recipe");
    expect(show).toHaveBeenCalledWith("recipe.half");
  });

  it("shows no drawing in the list when there's only the whole screen's, which is for the question", async () => {
    const only = { screen: drawing.screen, says: drawing.says };
    const { host } = await board({ yours: [mine({ state: "asked", drawing: only })], others: [other({ drawing: only })] });
    expect(host.querySelector("li img")).toBeNull();
    await press(host, "Is this what you meant?: a timer on each step");
    expect(host.querySelector("img")!.getAttribute("src")).toBe(drawing.screen);
  });

  it("says an idea was sent even when the service asks about it at once", async () => {
    const made = kitchen();
    const { store } = made.ideas.options;
    const ideas = createIdeas({ ...made.ideas.options, store: { ...store, send: async ({ id, words }) => ({ id, words, state: "asked" }) } });
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    await write(host, "a timer");
    await press(host, "Send");
    await expect.poll(() => said.filter((each) => each.startsWith("Sent.")).length).toBe(1);
    expect(button(host, "Is this what you meant?: a timer")).toBeDefined();
  });

  it("settles the paper just sent when its swing ends, and at once under reduced motion", async () => {
    const { host, ideas } = await board();
    await write(host, "a timer");
    await press(host, "Send");
    const sent = host.querySelector('li [data-slot="ideas-board-paper"]')!;
    const id = ideas.getSnapshot().page!.yours[0]!.id;
    const swinging = sent.className;
    await act(async () => ideas.settled("another"));
    await act(async () => void sent.querySelector("p")!.dispatchEvent(new TransitionEvent("transitionend", { bubbles: true })));
    expect(ideas.getSnapshot().justSent).toBe(id);
    expect(sent.className).toBe(swinging);
    await act(async () => void sent.dispatchEvent(new TransitionEvent("transitionend", { bubbles: true })));
    expect(ideas.getSnapshot().justSent).toBeUndefined();
    expect(sent.className).not.toBe(swinging);
    expect(ideas.mine(id)).toBeDefined();
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const still = await board();
    await write(still.host, "another");
    await press(still.host, "Send");
    expect(still.ideas.getSnapshot().justSent).toBeUndefined();
  });
});

describe("other people's ideas", () => {
  it("keeps a want unavailable only while its request is pending", async () => {
    const { host, state } = await board({ others: [other()] });
    const want = button(host, "I want this: halve a recipe");
    expect(want.getAttribute("aria-disabled")).toBeNull();
    let release!: () => void;
    state.held = new Promise<void>((resolve) => (release = resolve));
    await act(async () => want.click());
    expect(want.getAttribute("aria-disabled")).toBe("true");
    await act(async () => release());
    expect(want.getAttribute("aria-disabled")).toBeNull();
  });

  it("wants one with a press, then says how many do, aloud too, and takes it back with another", async () => {
    const { host, ideas } = await board({ others: [other({ count: 2 })] });
    const want = button(host, "I want this: halve a recipe");
    expect(want.getAttribute("aria-pressed")).toBe("false");
    expect(host.textContent).not.toContain("others");
    await press(host, "I want this: halve a recipe");
    expect(want.getAttribute("aria-pressed")).toBe("true");
    const count = "You and 2 others want this. We'll tell you when it's in the app.";
    expect(host.textContent).toContain(count);
    await expect.poll(() => said.filter((each) => each === count).length).toBe(1);
    await press(host, "I want this: halve a recipe");
    expect(ideas.others[0]!.wanted).toBe(false);
    expect(host.textContent).not.toContain("want this.");
  });

  it("puts a want back and says why when it didn't go through", async () => {
    const { host, state } = await board({ others: [other()] });
    state.fails = new Error("offline");
    await press(host, "I want this: halve a recipe");
    expect(button(host, "I want this: halve a recipe").getAttribute("aria-pressed")).toBe("false");
    expect(host.textContent).toContain("That didn't go through.");
  });

  it("offers to say when one being built is in", async () => {
    const { host } = await board({ others: [other({ place: "building", drawing })] });
    expect(button(host, "Tell me when it's in: halve a recipe").textContent).toBe("Tell me when it's in");
    expect(host.querySelector("img")!.getAttribute("src")).toBe(drawing.alone);
  });

  it("opens what's behind one, closed at first, and hides a reported one at once", async () => {
    const { host, calls } = await board({ others: [other({ answer: "After the timer.", canReport: true })] });
    const more = button(host, "halve a recipe");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    const note = document.getElementById(more.getAttribute("aria-controls")!)!;
    expect(note.hidden).toBe(true);
    await press(host, "halve a recipe");
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe("After the timer.Report this");
    await press(host, "halve a recipe");
    expect(note.hidden).toBe(true);
    await press(host, "Report this: halve a recipe");
    expect(calls).toContain("report");
    expect(host.textContent).not.toContain("halve a recipe");
  });

  it("has nothing to open on the app's own idea, and always shows a no's reason", async () => {
    const { host } = await board({
      others: [other({ canReport: false }), other({ id: "no", words: "a chart", place: "no", wanted: true, answer: "No, somebody comes last.", canReport: false })],
    });
    expect(host.querySelector("[aria-expanded]")).toBeNull();
    expect(host.textContent).toContain("No, somebody comes last.");
    expect(host.textContent.split("No, somebody comes last.")).toHaveLength(2);
    expect([...host.querySelectorAll("button")].filter((each) => each.textContent === "I want this")).toHaveLength(1);
  });

  it("still shows an idea with nothing left to say about it", async () => {
    const { host } = await board({ others: [{ id: "gone", place: "building", wanted: true, count: 2 }] });
    expect(host.querySelector("li")!.textContent).toContain("An idea");
    expect(host.querySelector("li")!.textContent).toContain("You and 2 others want this.");
  });

  it("keeps a drawing's words, once, when its sender took the idea back", async () => {
    const { host } = await board({ others: [other({ words: null, drawing, canReport: false }), other({ id: "line", words: null, line: "It would sort itself.", canReport: false })] });
    expect(host.textContent.split(drawing.says)).toHaveLength(2);
    expect(host.querySelector("img")!.alt).toBe("");
    expect(host.textContent).toContain("It would sort itself.");
  });

  it("shows a drawing's words when it can't be loaded, unless they're already there", async () => {
    const { host } = await board({ others: [other({ drawing: { ...drawing, alone: "data:,", says: "A lost drawing" } }), other({ id: "two", words: null, drawing: { ...drawing, alone: "data:,", says: "Another" }, canReport: false })] });
    await expect.poll(() => host.querySelector("img")).toBeNull();
    expect(host.textContent).toContain("A lost drawing");
    expect(host.textContent.split("Another")).toHaveLength(2);
  });

  it("asks for a drawing's address once more when it has run out, and again the next time the board opens", async () => {
    const { options } = kitchen({ others: [other({ drawing })] }).ideas;
    const addresses = ["data:,", drawing.alone];
    const picture = vi.fn(() => addresses.shift() ?? "data:,");
    const ideas = createIdeas({ ...options, store: { ...options.store, picture } });
    const { host, rerender } = await render(<IdeasBoard ideas={ideas} />);
    await expect.poll(() => host.querySelector("img")?.getAttribute("src")).toBe(drawing.alone);
    expect(picture).toHaveBeenCalledTimes(2);
    await act(async () => host.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(host.querySelector("img")).toBeNull();
    await rerender(null);
    addresses.push(drawing.alone);
    await rerender(<IdeasBoard ideas={ideas} />);
    await expect.poll(() => host.querySelector("img")?.getAttribute("src")).toBe(drawing.alone);
    expect(picture).toHaveBeenCalledTimes(3);
  });

  it("stands a named space in for a drawing while its address is on the way, and its words if that fails", async () => {
    let refuse!: (error: Error) => void;
    const made = kitchen({ others: [other({ drawing })] });
    const ideas = createIdeas({ ...made.ideas.options, store: { ...made.ideas.options.store, picture: () => new Promise((_, reject) => (refuse = reject)) } });
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    expect(host.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe(drawing.says);
    await act(async () => refuse(new Error("offline")));
    expect(host.querySelector('[role="img"]')).toBeNull();
    expect(host.textContent).toContain(drawing.says);
  });

  it("drops a drawing's address that comes after the board has gone, or that is empty", async () => {
    let answer!: (address: string) => void;
    const { options } = kitchen({ others: [other({ drawing })] }).ideas;
    const ideas = createIdeas({ ...options, store: { ...options.store, picture: () => new Promise((resolve) => (answer = resolve)) } });
    const { host, rerender } = await render(<IdeasBoard ideas={ideas} />);
    await rerender(null);
    await act(async () => answer(drawing.alone));
    expect(host.textContent).toBe("");
    await rerender(<IdeasBoard ideas={createIdeas({ ...options, store: { ...options.store, picture: () => "" } })} />);
    await act(async () => {});
    expect(host.querySelector('img, [role="img"]')).toBeNull();
    expect(host.textContent).toContain(drawing.says);
  });
});

describe("taking everything back", () => {
  it("says what it does, with focus on the button that changes nothing, then does it", async () => {
    const { host, ideas, calls } = await board({ yours: [mine()] });
    expect(document.activeElement).toBe(document.body);
    await press(host, "Take back my ideas");
    const group = host.querySelector('[role="group"]')!;
    expect(document.getElementById(group.getAttribute("aria-describedby")!)!.textContent).toBe("This takes down everything you've sent, and everything you said you want.");
    const [yes, no] = [...group.querySelectorAll("button")];
    expect(document.activeElement).toBe(no);
    await act(async () => no!.click());
    expect(calls).not.toContain("takeAllBack");
    expect(document.activeElement).toBe(button(host, "Take back my ideas"));
    await press(host, "Take back my ideas");
    await act(async () => host.querySelector<HTMLButtonElement>('[data-ouro-part="take-back-yes"]')!.click());
    expect(calls).toContain("takeAllBack");
    expect(yes).toBeDefined();
    expect(ideas.getSnapshot().page!.yours).toEqual([]);
    expect(host.textContent).not.toContain("Take back my ideas");
  });

  it("stays, with the reason, when it was refused", async () => {
    const { host, state } = await board({ yours: [mine()] });
    await press(host, "Take back my ideas");
    state.fails = new IdeasRefusal("Not today.");
    await act(async () => host.querySelector<HTMLButtonElement>('[data-ouro-part="take-back-yes"]')!.click());
    expect(host.querySelector('[role="group"]')!.textContent).toContain("Not today.");
  });

  it("can't be called off once it has started", async () => {
    let release!: () => void;
    const { host, state } = await board({ yours: [mine()], others: [other()] });
    await press(host, "Take back my ideas");
    state.held = new Promise((resolve) => (release = resolve));
    await act(async () => host.querySelector<HTMLButtonElement>('[data-ouro-part="take-back-yes"]')!.click());
    const no = host.querySelector<HTMLButtonElement>('[data-ouro-part="take-back-no"]')!;
    expect(no.getAttribute("aria-disabled")).toBe("true");
    for (const name of ["Take it down: a timer on each step", "I want this: halve a recipe"]) expect(button(host, name).getAttribute("aria-disabled")).toBe("true");
    await act(async () => no.click());
    expect(host.querySelector('[role="group"]')).not.toBeNull();
    await act(async () => release());
    expect(host.querySelector('[role="group"]')).toBeNull();
  });
});

describe("IdeasSpot", () => {
  const Place = ({ ideas }: { ideas: Ideas | undefined }) => (
    <IdeasSpot ideas={ideas} spot="recipe.timer" className="mt-4">
      <b>Timer</b>
    </IdeasSpot>
  );

  it("frames the person's words under the thing once, and not after they leave", async () => {
    const { ideas } = kitchen({ yours: [finished] }, { show: () => {} });
    await act(() => ideas.refresh());
    ideas.show("mine");
    const { host, rerender } = await render(<StrictMode><Place ideas={ideas} /></StrictMode>);
    expect(host.querySelector('[data-slot="ideas-board-frame"]')!.textContent).toBe("a timer on each stepYour idea");
    expect(host.querySelector("b")).not.toBeNull();
    await rerender(null);
    await rerender(<StrictMode><Place ideas={ideas} /></StrictMode>);
    expect(host.textContent).toBe("Timer");
  });

  it("tells somebody who wanted it that they did, without the sender's words", async () => {
    const { ideas } = kitchen({ others: [other({ words: "can the steps have a timer", place: "in", wanted: true, spot: "recipe.timer" })] }, { show: () => {} });
    await act(() => ideas.refresh());
    ideas.show("other");
    const { host } = await render(<Place ideas={ideas} />);
    expect(host.textContent).toBe("TimerYou wanted this too");
  });

  it("leaves the frame out when the app does", async () => {
    const { ideas } = kitchen({ yours: [finished] }, { show: () => {}, parts: { frame: false } });
    await act(() => ideas.refresh());
    ideas.show("mine");
    const { host } = await render(<Place ideas={ideas} />);
    expect(host.textContent).toBe("TimerYour idea");
  });

  it("gives everybody else one line under the newest thing, until they've met it", async () => {
    const { ideas, calls } = kitchen({ new: { id: "timer", spot: "recipe.timer", name: "the timer" } });
    const { host, rerender } = await render(<Place ideas={ideas} />);
    expect(host.textContent).toBe("TimerNew: the timer");
    expect(calls).toEqual(["load", "saw timer"]);
    await rerender(null);
    await rerender(<Place ideas={ideas} />);
    expect(host.textContent).toBe("Timer");
    expect(calls).toEqual(["load", "saw timer"]);
  });

  it("keeps the line until they leave, though the next page no longer has it", async () => {
    let news: IdeasPageInput["new"] = { id: "timer", spot: "recipe.timer", name: "the timer" };
    const { options } = kitchen().ideas;
    const ideas = createIdeas({ ...options, store: { ...options.store, load: async () => ({ new: news }), saw: async () => void (news = undefined) } });
    const { host, rerender } = await render(<Place ideas={ideas} />);
    expect(host.textContent).toBe("TimerNew: the timer");
    await act(() => ideas.refresh());
    expect(host.textContent).toBe("TimerNew: the timer");
    expect(ideas.newAt("oven")).toBeUndefined();
    await rerender(null);
    await rerender(<Place ideas={ideas} />);
    expect(host.textContent).toBe("Timer");
  });

  it("says nothing under a thing somewhere else in the app", async () => {
    const { ideas } = kitchen({ new: { id: "oven", spot: "oven", name: "the oven" }, yours: [{ ...finished, spot: "oven" }] }, { show: () => {} });
    await act(() => ideas.refresh());
    ideas.show("mine");
    const { host } = await render(<Place ideas={ideas} />);
    expect(host.textContent).toBe("Timer");
  });

  it("colours a pencil drawing in to the real thing, which stays the same element", async () => {
    const { ideas } = kitchen({ yours: [{ ...finished, drawing }] }, { show: () => {} });
    await act(() => ideas.refresh());
    const { host } = await render(<Place ideas={ideas} />);
    const thing = host.querySelector("b");
    const wrap = host.querySelector('[data-slot="ideas-board-thing"]')!;
    await act(async () => ideas.show("mine"));
    await expect.poll(() => host.querySelector("img")?.getAttribute("src")).toBe(drawing.alone);
    expect(wrap.classList.contains("opacity-0")).toBe(true);
    await expect.poll(() => wrap.classList.contains("opacity-0")).toBe(false);
    expect(host.querySelector("img")!.classList.contains("opacity-0")).toBe(true);
    expect(host.querySelector("b")).toBe(thing);
    await act(async () => ideas.left("recipe.timer"));
    expect(host.querySelector("img")).toBeNull();
  });

  it("shows the real thing at once under reduced motion, and when its drawing won't load", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { ideas } = kitchen({ yours: [{ ...finished, drawing }] }, { show: () => {} });
    await act(() => ideas.refresh());
    const picture = vi.spyOn(ideas, "picture");
    ideas.show("mine");
    const still = await render(<Place ideas={ideas} />);
    expect(still.host.querySelector("img")).toBeNull();
    expect(picture).not.toHaveBeenCalled();
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const lost = kitchen({ yours: [{ ...finished, drawing: { ...drawing, alone: "data:," } }] }, { show: () => {} });
    await act(() => lost.ideas.refresh());
    const asked = vi.spyOn(lost.ideas, "picture");
    lost.ideas.show("mine");
    const { host } = await render(<Place ideas={lost.ideas} />);
    await expect.poll(() => asked.mock.calls.length).toBe(2);
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector('[data-slot="ideas-board-thing"]')!.classList.contains("opacity-0")).toBe(false);
  });

  it("asks for its drawing once more when the address it had has run out", async () => {
    const made = kitchen({ yours: [{ ...finished, drawing }] }, { show: () => {} });
    const addresses = ["data:,", drawing.alone];
    const ideas = createIdeas({ ...made.ideas.options, store: { ...made.ideas.options.store, picture: async () => addresses.shift()! } });
    await act(() => ideas.refresh());
    const { host } = await render(<Place ideas={ideas} />);
    await act(async () => ideas.show("mine"));
    await expect.poll(() => host.querySelector("img")?.getAttribute("src")).toBe(drawing.alone);
  });

  it("never covers the real thing with a drawing that comes after they've left", async () => {
    let answer!: (address: string) => void;
    const made = kitchen({ yours: [{ ...finished, drawing }] }, { show: () => {} });
    const ideas = createIdeas({ ...made.ideas.options, store: { ...made.ideas.options.store, picture: () => new Promise((resolve) => (answer = resolve)) } });
    await act(() => ideas.refresh());
    const decoded = vi.spyOn(HTMLImageElement.prototype, "decode");
    const { host } = await render(<Place ideas={ideas} />);
    await act(async () => ideas.show("mine"));
    await act(async () => ideas.left("recipe.timer"));
    await act(async () => answer(drawing.alone));
    await expect.poll(() => decoded.mock.results.length).toBe(1);
    await act(async () => void (await decoded.mock.results[0]!.value));
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector('[data-slot="ideas-board-thing"]')!.classList.contains("opacity-0")).toBe(false);
  });

  it("asks once for the ideas, and names the fix for a name prop", async () => {
    const made = kitchen();
    await act(() => made.ideas.refresh());
    const props = { name: "recipe.timer", className: "bg-red-500" } as object;
    await render(<IdeasSpot ideas={made.ideas} spot="recipe.timer" {...props}>x</IdeasSpot>);
    expect(made.calls).toEqual(["load"]);
    const messages = warn.mock.calls.map(String);
    expect(messages).toContainEqual(expect.stringContaining('IdeasSpot: name is not a prop. Fix: <IdeasSpot spot="recipe.timer">.'));
    expect(messages).toContainEqual(expect.stringMatching(/IdeasSpot: "bg-red-500" .*remove "bg-red-500"/));
  });
});

describe("IdeasBoard by keyboard", () => {
  it("reaches the paper, then its buttons, then what each idea offers, in reading order", async () => {
    const { host } = await board({ yours: [mine()], others: [other()] });
    await write(host, "a timer");
    paper(host).focus();
    const names: string[] = [];
    for (let i = 0; i < 7; i++) {
      await pressTab();
      const now = document.activeElement!;
      names.push(now.getAttribute("aria-label") ?? now.textContent);
    }
    expect(names).toEqual([
      "Add a picture",
      "Send",
      "Change my words: a timer on each step",
      "Take it down: a timer on each step",
      "halve a recipe",
      "I want this: halve a recipe",
      "Take back my ideas",
    ]);
  });

  it("keeps the paper open when the app hands over new ideas with the person on it", async () => {
    const { host, rerender } = await board();
    await act(async () => paper(host).focus());
    const next = kitchen({ open: false });
    await rerender(<IdeasBoard ideas={next.ideas} />);
    expect(document.activeElement).toBe(paper(host));
    expect(next.ideas.isOnPaper).toBe(true);
  });

  it("fits a phone's width with a long word on the paper", async () => {
    await page.viewport(390, 844);
    const long = "w".repeat(200);
    const { host } = await board({ yours: [mine({ words: long })], others: [other({ words: long })] });
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  });
});

describe("IdeasBoard for an agent", () => {
  it("marks each declared action on the control that does it", async () => {
    const { host, ideas } = await board({ yours: [mine({ state: "asked" }), { ...finished, id: "done" }], others: [other()] }, { show: () => {} });
    await press(host, "Take back my ideas");
    expectAxRendered(ideasBoardAx, host, { ids: ["send", "want", "report", "change-words", "take-down", "take-all-back", "show"] });
    await act(async () => ideas.ask("mine"));
    expectAxRendered(ideasBoardAx, host, { ids: ["yes", "change-words"] });
  });

  it("declares the same actions the agent's door runs", async () => {
    const { ideas } = await board({ yours: [mine({ state: "asked" }), { ...finished, id: "done" }], others: [other()] }, { show: () => {} });
    expect(ideasBoardAx.actions.map(({ id }) => id).sort()).toEqual(ideas.agent.actions().map(({ id }) => id).sort());
    expect(Object.keys(ideas.agent.read()).sort()).toEqual([...ideasBoardAx.reads[0]!.fields].sort());
  });

  it("shows the person what an agent did for them", async () => {
    const { host, ideas } = await board();
    await act(async () => void (await ideas.agent.run({ action: "send", words: "from the agent" })));
    expect(host.querySelector("ul")!.textContent).toContain("from the agent");
  });
});

describe("what counts as seen", () => {
  const crowd = Array.from({ length: 15 }, (_, i) => mine({ id: `m${i}`, words: `number ${i}` }));
  const far = mine({ id: "far", words: "far down", state: "no", answer: "Too loud.", unseen: true });

  it("does not watch an idea whose news has already been seen", async () => {
    const observing = vi.spyOn(IntersectionObserver.prototype, "observe");
    const { host, calls } = await board({ yours: [mine({ unseen: false })] });
    expect(observing.mock.calls.some(([element]) => element === row(host, "mine"))).toBe(false);
    expect(calls).toEqual(["load"]);
  });

  it("does not scroll to an idea named undefined when there is no opening news", async () => {
    const { ideas } = kitchen({ yours: [mine({ id: "undefined" })] });
    await act(() => ideas.refresh());
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    expect(row(host, "undefined")).not.toBeNull();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("does not watch a question whose news has already been seen", async () => {
    const observing = vi.spyOn(IntersectionObserver.prototype, "observe");
    const { host, calls } = await board({ yours: [mine({ state: "asked", unseen: false })] });
    await press(host, "Is this what you meant?: a timer on each step");
    expect(observing.mock.calls.some(([element]) => element === slot(host, "question"))).toBe(false);
    expect(calls.some((call) => call.startsWith("saw"))).toBe(false);
  });

  it("scrolls to newly opened news while the board is already mounted", async () => {
    const { host, ideas } = await board({ yours: [...crowd, far, ...crowd.map((idea) => ({ ...idea, id: `${idea.id}-more` }))] });
    await act(async () => ideas.open());
    expect(ideas.getSnapshot().opensAt).toBeUndefined();
    const { top, bottom } = row(host, "far").getBoundingClientRect();
    expect(Math.abs((top + bottom) / 2 - window.innerHeight / 2)).toBeLessThan(2);
  });

  it("leaves news further down than they went as news", async () => {
    const { host, ideas, calls } = await board({ yours: [mine({ id: "top", state: "no", unseen: true }), ...crowd, far] });
    await expect.poll(() => calls).toEqual(["load", "saw top"]);
    await placed(row(host, "far"));
    expect(calls).toEqual(["load", "saw top"]);
    expect(ideas.hasUnseen).toBe(true);
    await act(async () => row(host, "far").scrollIntoView());
    await expect.poll(() => calls).toEqual(["load", "saw top", "saw far"]);
    expect(ideas.hasUnseen).toBe(false);
  });

  it("opens where the news the row names is, once", async () => {
    const { ideas, calls } = kitchen({ yours: [...crowd, far, ...crowd.map((idea) => ({ ...idea, id: `${idea.id}-more` }))] });
    const first = await render(<IdeasRow ideas={ideas} onOpen={() => {}} />);
    await act(async () => first.host.querySelector("button")!.click());
    expect(ideas.getSnapshot().opensAt).toBe("far");
    await first.rerender(null);
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    expect(ideas.getSnapshot().opensAt).toBeUndefined();
    const { top, bottom } = row(host, "far").getBoundingClientRect();
    expect(Math.abs((top + bottom) / 2 - window.innerHeight / 2)).toBeLessThan(2);
    await expect.poll(() => calls).toContain("saw far");
  });

  it("opens at the top when what the person wrote hides the news the row names", async () => {
    const noodles = Array.from({ length: 13 }, (_, i) => other({ id: `n${i}`, words: `noodles number ${i}` }));
    const { ideas } = kitchen({ others: [...noodles, other({ id: "no", words: "a jukebox", place: "no", wanted: true, unseen: true })] });
    await act(() => ideas.refresh());
    ideas.setDraft("noodles");
    expect(ideas.open()).toBe(true);
    expect(ideas.getSnapshot().opensAt).toBe("no");
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    expect(row(host, "no")).toBeNull();
    expect(ideas.getSnapshot().opensAt).toBeUndefined();
    expect(ideas.hasUnseen).toBe(true);
  });

  it("tells of news that comes while its row is already there", async () => {
    const made = kitchen();
    let start: IdeasPageInput = { yours: [mine()], others: [other({ wanted: true })] };
    const { options } = made.ideas;
    const ideas = createIdeas({ ...options, store: { ...options.store, load: async () => start } });
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    await placed(row(host, "other"));
    expect(made.calls).toEqual([]);
    start = { yours: [mine({ state: "no", unseen: true })], others: [other({ wanted: true, place: "building", unseen: true })] };
    await act(() => ideas.refresh());
    await expect.poll(() => [...made.calls].sort()).toEqual(["saw mine", "saw other"]);
  });

  it("stops waiting for a row that has gone", async () => {
    const { rerender } = await board({ yours: [...crowd, far] });
    const stopped = vi.spyOn(IntersectionObserver.prototype, "disconnect");
    await rerender(null);
    expect(stopped).toHaveBeenCalled();
  });

  it("takes a question as seen on its own screen, and not from its row", async () => {
    const { host, ideas, calls } = await board({ yours: [mine({ state: "asked", unseen: true }), mine({ id: "no", state: "no", unseen: true })] });
    await expect.poll(() => calls).toEqual(["load", "saw no"]);
    await placed(row(host, "mine"));
    expect(calls).toEqual(["load", "saw no"]);
    expect(ideas.hasUnseen).toBe(true);
    await press(host, "Is this what you meant?: a timer on each step");
    await expect.poll(() => calls).toEqual(["load", "saw no", "saw mine"]);
  });

  it("keeps a row of a crowded board where it is once its news has been seen, until they next come", async () => {
    const others = Array.from({ length: 14 }, (_, i) => other({ id: `n${i}`, words: `number ${i}`, unseen: i === 13 }));
    const { host, ideas, calls } = await board({ others });
    expect(row(host, "n12")).toBeNull();
    await act(async () => row(host, "n13").scrollIntoView({ block: "center" }));
    await expect.poll(() => calls).toEqual(["load", "saw n13"]);
    expect(row(host, "n13")).not.toBeNull();
    expect(row(host, "n12")).toBeNull();
    await act(async () => void ideas.open());
    expect(row(host, "n13")).toBeNull();
  });

  it("takes a question further down than they went as seen once they reach it", async () => {
    for (const drawn of [undefined, drawing]) {
      const { ideas, calls } = kitchen({ yours: [mine({ state: "asked", unseen: true, drawing: drawn })] });
      await act(() => ideas.refresh());
      ideas.ask("mine");
      const { host, rerender } = await render(
        <>
          <div style={{ height: "200vh" }} />
          <IdeasBoard ideas={ideas} headingLevel={2} />
        </>,
      );
      if (drawn) await expect.poll(() => slot(host, "screen")?.querySelector("img")?.complete).toBe(true);
      await placed(slot(host, "question"));
      expect(calls).toEqual(["load", "load"]);
      await act(async () => slot(host, drawn ? "screen" : "question").scrollIntoView({ block: "center" }));
      await expect.poll(() => calls).toEqual(["load", "load", "saw mine"]);
      await rerender(null);
    }
  });

  it("goes back to the board when the idea it asks about is taken down elsewhere", async () => {
    const { host, ideas } = await board({ yours: [mine({ state: "asked" })] });
    await press(host, "Is this what you meant?: a timer on each step");
    await act(() => ideas.takeDown("mine"));
    expect(slot(host, "question")).toBeNull();
    expect(paper(host)).not.toBeNull();
  });

  it("takes a question with a drawing as seen once the drawing, or its words, can be", async () => {
    for (const found of [drawing.screen, ""]) {
      const made = kitchen({ yours: [mine({ state: "asked", unseen: true, drawing })] });
      const { options } = made.ideas;
      let settle!: (address: string) => void;
      const picture = () => new Promise<string>((resolve) => (settle = resolve));
      const ideas = createIdeas({ ...options, store: { ...options.store, picture } });
      await act(() => ideas.refresh());
      ideas.ask("mine");
      const { host, rerender } = await render(<IdeasBoard ideas={ideas} />);
      expect(slot(host, "drawing-space")).not.toBeNull();
      expect(ideas.hasUnseen).toBe(true);
      await placed(slot(host, "screen"));
      expect(made.calls.some((call) => call.startsWith("saw"))).toBe(false);
      await act(async () => settle(found));
      await expect.poll(() => made.calls.filter((call) => call.startsWith("saw"))).toEqual(["saw mine"]);
      await rerender(null);
    }
  });
});

describe("what the board draws", () => {
  const icon = (host: Element) => host.querySelector("path")?.getAttribute("d");

  it("keeps the writing control's edge in forced colours before focus", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      const { host } = await board();
      const style = getComputedStyle(paper(host));
      expect(parseFloat(style.outlineWidth)).toBeGreaterThan(0);
      expect(style.outlineStyle).toBe("solid");
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("gives each button its icon and weight, and turns the chevron of what's open", async () => {
    const { host } = await board(
      { yours: [mine({ state: "in", spot: "mine" })], others: [other(), other({ id: "wanted", words: "a chart", wanted: true }), other({ id: "in", words: "a bell", place: "in", spot: "bell" })] },
      { show: () => {} },
    );
    expect(icon(button(host, "Send"))).toBe("M12 19V5M5 12l7-7 7 7");
    expect(icon(button(host, "I want this: a chart"))).toBe("m5 12.5 4.5 4.5L19 7.5");
    expect(icon(button(host, "I want this: halve a recipe"))).toBeUndefined();
    const weights = ["I want this: a chart", "I want this: halve a recipe", "Show me: a timer on each step", "Show me: a bell"].map((name) => button(host, name).getAttribute("data-variant"));
    expect(weights).toEqual(["solid", "soft", "solid", "soft"]);
    const more = button(host, "halve a recipe");
    expect(icon(more)).toBe("m6 9 6 6 6-6");
    const chevron = slot(more, "more-icon");
    expect(chevron.classList.contains("rotate-180")).toBe(false);
    await act(async () => more.click());
    expect(chevron.classList.contains("rotate-180")).toBe(true);
  });

  it("leaves no empty line where an idea has nothing to say", async () => {
    const { host } = await board({
      yours: [mine(), mine({ id: "asked", state: "asked" }), mine({ id: "in", state: "in" })],
      others: [other(), other({ id: "line", words: null, line: "It would sort itself." }), other({ id: "none", words: null, canReport: false }), other({ id: "building", place: "building" })],
    });
    const empty = () => [...host.querySelectorAll('p[data-slot^="ideas-board-"], [data-slot^="ideas-board-other-"]')].filter((each) => each.textContent === "");
    expect(empty()).toEqual([]);
    expect(row(host, "building").textContent).toContain("Report this");
    await press(host, "Is this what you meant?: a timer on each step");
    expect(empty()).toEqual([]);
  });

  it("puts a long button under an idea being built, and a short one beside the rest", async () => {
    const { host } = await board({ others: [other(), other({ id: "building", place: "building" })] });
    const isUnder = (id: string) => slot(row(host, id), "other-head").classList.contains("flex-col");
    expect([isUnder("building"), isUnder("other")]).toEqual([true, false]);
    expect(slot(row(host, "other"), "other-head").classList.contains("justify-between")).toBe(true);
  });

  it("says why paper stays light in the dark, and holds it with a round pin", async () => {
    const { host } = await board();
    const sheet = slot(host, "paper");
    expect(sheet.getAttribute("data-ouro-allow")).toBe("dark-miss");
    expect(sheet.getAttribute("data-ouro-allow-why")).toBe("paper is the same in light and dark, and sets the colours of what is on it");
    expect(slot(host, "pin").style.borderRadius).toBe("50%");
    // Nothing waits for the empty paper to settle.
    await act(async () => void sheet.dispatchEvent(new TransitionEvent("transitionend", { bubbles: true })));
    expect(paper(host)).not.toBeNull();
  });

  it("draws no rule under a section's title", async () => {
    const { host } = await board({ others: [other()] });
    expect(host.querySelector('[data-ouro="section-header"]')!.classList.contains("border-b")).toBe(false);
  });

  it("keeps the last drawing asked for, whichever comes first", async () => {
    const answers = new Map<string, (address: string) => void>();
    const { options } = kitchen().ideas;
    let alone = "first";
    const store: IdeasStore = {
      ...options.store,
      load: async () => ({ others: [other({ drawing: { ...drawing, alone } })] }),
      picture: (name) => new Promise((resolve) => void answers.set(name, resolve)),
    };
    const ideas = createIdeas({ ...options, store });
    const { host } = await render(<IdeasBoard ideas={ideas} />);
    alone = "second";
    await act(() => ideas.refresh());
    await act(async () => answers.get("second")!(`${dot}#second`));
    await act(async () => answers.get("first")!(`${dot}#first`));
    expect(slot(host, "drawing").getAttribute("src")).toBe(`${dot}#second`);
  });

  it("fetches ahead only the drawing of a question, and the new one when it changes", async () => {
    let screen: string | undefined = "first";
    const { options } = kitchen().ideas;
    const picture = vi.fn(() => dot);
    const load = async (): Promise<IdeasPageInput> => ({
      yours: [
        mine({ id: "asked", state: "asked", ...(screen ? { drawing: { screen, says: "A timer." } } : {}) }),
        mine({ id: "sent", drawing: { screen: "sent", says: "A bell." } }),
      ],
    });
    const ideas = createIdeas({ ...options, store: { ...options.store, load, picture } });
    await render(<IdeasBoard ideas={ideas} />);
    screen = "second";
    await act(() => ideas.refresh());
    screen = undefined;
    await act(() => ideas.refresh());
    expect(picture.mock.calls).toEqual([["first"], ["second"]]);
  });
});

describe("a board among other things", () => {
  it("takes no focus as it opens, and its title and file field are out of the tab order", async () => {
    const { host } = await board({ yours: [mine()] });
    expect(document.activeElement).toBe(document.body);
    expect(heading(host).tabIndex).toBe(-1);
    expect(host.querySelector<HTMLInputElement>('input[type="file"]')!.tabIndex).toBe(-1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("offers nothing more to hear about once every answer is in", async () => {
    const { host } = await board({ yours: [mine({ state: "no" })] }, { notify: { canAsk: () => true, ask: () => {} } });
    expect(host.textContent).toContain("We're not doing this one.");
    expect(host.textContent).not.toContain("Tell me on this device");
  });

  it("says how to find the rest only when some are left out and there's paper to write on", async () => {
    const many = Array.from({ length: 14 }, (_, i) => other({ id: `many-${i}`, words: `number ${i}` }));
    const shut = await board({ open: false, others: many });
    expect(slot(shut.host, "find-rest")).toBeNull();
    const short = await board({ others: [other()] });
    expect(slot(short.host, "find-rest")).toBeNull();
  });

  it("lets a button's own words finish before it says what came of the press", async () => {
    vi.useFakeTimers();
    try {
      const { host, state } = await board({ others: [other({ id: "first", words: "a chart" }), other()] });
      const heard = (words: string) => said.filter((each) => each.includes(words)).length;
      const says = async (name: string, words: string) => {
        said.length = 0;
        await press(host, name);
        await act(async () => vi.advanceTimersByTime(1400));
        expect(heard(words), words).toBe(0);
        await act(async () => vi.advanceTimersByTime(200));
        expect(heard(words), words).toBe(1);
      };
      await says("I want this: halve a recipe", "You and 2 others want this.");
      state.fails = new Error("offline");
      await says("I want this: halve a recipe", "That didn't go through.");
      expect(heard("others want this")).toBe(0);
      await write(host, "a timer");
      await says("Send", "Sent.");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a drawing colouring in", () => {
  it("stays pencil for a moment, then gives way, and doesn't come back once they've left", async () => {
    const { ideas } = kitchen({ yours: [{ ...finished, drawing }] }, { show: () => {} });
    await act(() => ideas.refresh());
    const { host } = await render(<IdeasSpot ideas={ideas} spot="recipe.timer">Timer</IdeasSpot>);
    const thing = slot(host, "thing");
    expect(thing.className).toBe("");
    const decode = Image.prototype.decode;
    let loaded: Promise<void> | undefined;
    vi.spyOn(Image.prototype, "decode").mockImplementation(function () {
      return loaded = decode.call(this);
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      for (const isStaying of [true, false]) {
        await act(async () => ideas.show("mine"));
        expect(loaded).toBeDefined();
        await act(async () => { await loaded; });
        expect(slot(host, "pencil")).not.toBeNull();
        await act(async () => vi.advanceTimersByTime(899));
        expect(slot(host, "pencil").classList.contains("opacity-0")).toBe(false);
        expect(thing.classList.contains("opacity-0")).toBe(true);
        if (isStaying) {
          await act(async () => vi.advanceTimersByTime(1));
          expect(slot(host, "pencil").classList.contains("opacity-0")).toBe(true);
          expect(slot(host, "pencil").getAttribute("src")).toBe(drawing.alone);
          expect(thing.classList.contains("transition-opacity")).toBe(true);
        }
        await act(async () => ideas.left("recipe.timer"));
        await act(async () => vi.advanceTimersByTime(900));
        expect(slot(host, "pencil")).toBeNull();
        expect(thing.className).toBe("");
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks another board for what's new at its place", async () => {
    const { rerender } = await render(<IdeasSpot ideas={kitchen().ideas} spot="recipe.timer">Timer</IdeasSpot>);
    expect(warn).not.toHaveBeenCalled();
    const next = kitchen();
    await rerender(<IdeasSpot ideas={next.ideas} spot="recipe.timer">Timer</IdeasSpot>);
    expect(next.calls).toEqual(["load"]);
  });
});
