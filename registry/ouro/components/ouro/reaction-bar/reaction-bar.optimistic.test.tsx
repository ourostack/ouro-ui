import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReactionBar, type Reaction } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

const roots: Root[] = [];
const nodes: Element[] = [];
const initial: Reaction[] = [{ key: "like", label: "Like", emoji: "👍", count: 3, mine: false }];

let settle: { resolve: () => void; reject: (error: unknown) => void };

function App({ describeError }: { describeError?: (error: unknown) => string }) {
  const [list, setList] = useState(initial);
  return (
    <ReactionBar
      reactions={list}
      optimistic
      {...(describeError ? { describeError } : {})}
      onReact={() =>
        new Promise<void>((resolve, reject) => {
          settle = {
            resolve: () => {
              setList([{ ...initial[0]!, count: 4, mine: true }]);
              resolve();
            },
            reject,
          };
        })
      }
    />
  );
}

async function mount(describeError?: (error: unknown) => string) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<App {...(describeError ? { describeError } : {})} />));
  const bar = host.querySelector<HTMLElement>('[data-ouro="reaction-bar"]')!;
  return { bar, button: bar.querySelector("button")! };
}

describe("ReactionBar optimistic quick reactions", () => {
  it("adds a quick reaction at once and drops a reaction the person was the last to take back", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    const never = () => new Promise<void>(() => {});
    await act(async () =>
      root.render(<ReactionBar reactions={[{ key: "like", label: "Like", emoji: "👍", count: 1, mine: true }]} quick={[{ key: "heart", label: "Heart", emoji: "❤️" }]} optimistic onReact={never} />),
    );
    const buttons = () => [...host.querySelectorAll("button")];
    await act(async () => buttons()[1]!.click());
    expect(buttons()[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(buttons()[1]!.textContent).toContain("1");
    await act(async () => buttons()[0]!.click());
    expect(buttons().map((button) => button.textContent)).toEqual(["❤️Heart, 1"]);
  });
});

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
});

describe("ReactionBar optimistic with a refused removal", () => {
  const emoji = { emoji: "👍", count: 1, mine: true };
  const three: Reaction[] = ["Like", "Laugh", "Heart"].map((label) => ({ key: label, label, ...emoji }));

  /** A bar whose app answers each press when the test says so, and drops the reaction from its own list only when it accepts. */
  async function refusing(start = three) {
    const answers: { accept: () => void; refuse: () => void }[] = [];
    // The app's own list changing by itself, with no press on the page.
    let change!: (list: Reaction[]) => void;
    function Answering() {
      const [list, setList] = useState(start);
      change = setList;
      return (
        <div>
          <ReactionBar
            reactions={list}
            optimistic
            onReact={(key) =>
              new Promise<void>((resolve, reject) => {
                answers.push({
                  accept: () => {
                    setList((current) => current.filter((reaction) => reaction.key !== key));
                    resolve();
                  },
                  refuse: () => reject(new Error("Not now")),
                });
              })
            }
          />
          <button type="button">Reply</button>
        </div>
      );
    }
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Answering />));
    const named = (name: string) => [...host.querySelectorAll("button")].find((button) => button.textContent!.includes(name));
    const press = async (name: string) => {
      named(name)!.focus();
      await act(async () => named(name)!.click());
      expect(named(name)).toBeUndefined();
    };
    return { host, named, press, answers, change };
  }

  it("gives focus back to the reaction that is still there", async () => {
    const { host, named, press, answers } = await refusing();
    await press("Laugh");
    expect(document.activeElement).toBe(named("Heart"));
    await act(async () => answers[0]!.refuse());
    expect(document.activeElement).toBe(named("Laugh"));
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Not now");
  });

  it("gives focus back when the whole bar went with its last reaction", async () => {
    const { host, named, press, answers } = await refusing(three.slice(0, 1));
    await press("Like");
    expect(host.querySelector('[data-ouro="reaction-bar"]')).toBeNull();
    expect(document.activeElement).toBe(named("Reply"));
    await act(async () => answers[0]!.refuse());
    expect(document.activeElement).toBe(named("Like"));
  });

  it("leaves focus where the person has moved it since", async () => {
    const { named, press, answers } = await refusing();
    await press("Laugh");
    named("Reply")!.focus();
    await act(async () => answers[0]!.refuse());
    expect(named("Laugh")).toBeDefined();
    expect(document.activeElement).toBe(named("Reply"));
  });

  it.each([["keydown"], ["pointerdown"], ["click"], ["input"]])("leaves focus alone after a %s, since the person has gone on", async (type) => {
    const { host, named, press, answers } = await refusing();
    await press("Laugh");
    host.dispatchEvent(new Event(type, { bubbles: true }));
    await act(async () => answers[0]!.refuse());
    expect(named("Laugh")).toBeDefined();
    expect(document.activeElement).toBe(named("Heart"));
  });

  it("leaves focus alone after a press whose handler stops it from bubbling", async () => {
    const { host, named, press, answers } = await refusing();
    await press("Laugh");
    host.addEventListener("pointerdown", (event) => event.stopPropagation());
    host.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await act(async () => answers[0]!.refuse());
    expect(document.activeElement).toBe(named("Heart"));
  });

  it("leaves focus alone after a press between the refusal and the draw that shows it", async () => {
    const { host, named, press, answers } = await refusing();
    await press("Laugh");
    await act(async () => {
      answers[0]!.refuse();
      // The bar hears the refusal in microtasks, and act holds the draw until this callback ends.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      expect(named("Laugh")).toBeUndefined();
      host.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(named("Laugh")).toBeDefined();
    expect(document.activeElement).toBe(named("Heart"));
  });

  it("stops listening to the page at the person's next press", async () => {
    const listening = vi.spyOn(document, "addEventListener");
    try {
      const { host, press } = await refusing();
      listening.mockClear();
      await press("Laugh");
      const signals = listening.mock.calls.flatMap(([type, , options]) => (type === "input" ? [(options as AddEventListenerOptions).signal!] : []));
      expect(signals.map((signal) => signal.aborted)).toEqual([false]);
      host.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    } finally {
      listening.mockRestore();
    }
  });

  it("moves focus once for a refusal, so a later redraw leaves it where it has gone", async () => {
    const { named, press, answers, change } = await refusing();
    await press("Laugh");
    await act(async () => answers[0]!.refuse());
    expect(document.activeElement).toBe(named("Laugh"));
    named("Heart")!.focus();
    await act(async () => change(three.map((reaction) => ({ ...reaction, count: 2 }))));
    expect(document.activeElement).toBe(named("Heart"));
  });

  it("leaves focus alone when a reaction the app had dropped before refusing is added later", async () => {
    const { named, press, answers, change } = await refusing();
    await press("Laugh");
    await act(async () => {
      change(three.filter((reaction) => reaction.key !== "Laugh"));
      answers[0]!.refuse();
    });
    expect(named("Laugh")).toBeUndefined();
    await act(async () => change(three));
    expect(named("Laugh")).toBeDefined();
    expect(document.activeElement).toBe(named("Heart"));
  });

  it("gives focus back without scrolling the page to it", async () => {
    const { host, named, press, answers } = await refusing();
    const space = document.createElement("div");
    space.style.height = "5000px";
    host.after(space);
    nodes.push(space);
    await press("Laugh");
    window.scrollTo({ top: 3000, behavior: "instant" });
    const before = window.scrollY;
    expect(before).toBeGreaterThan(1000);
    await act(async () => answers[0]!.refuse());
    expect(document.activeElement).toBe(named("Laugh"));
    expect(window.scrollY).toBe(before);
  });

  it("waits for the app's own answer when someone else adds the reaction first", async () => {
    const { named, press, answers, change } = await refusing();
    await press("Laugh");
    await act(async () => change(three.map((reaction) => (reaction.key === "Laugh" ? { ...reaction, count: 2 } : reaction))));
    expect(named("Laugh")!.textContent).toContain("1");
    expect(document.activeElement).toBe(named("Heart"));
    await act(async () => answers[0]!.refuse());
    expect(document.activeElement).toBe(named("Laugh"));
  });

  it("leaves focus alone when another reaction's change is the one refused", async () => {
    const { named, press, answers, change } = await refusing();
    await press("Like");
    await press("Laugh");
    expect(document.activeElement).toBe(named("Heart"));
    await act(async () => change(three.map((reaction) => (reaction.key === "Laugh" ? { ...reaction, count: 2 } : reaction))));
    await act(async () => answers[0]!.refuse());
    expect(named("Like")).toBeDefined();
    expect(document.activeElement).toBe(named("Heart"));
  });

  it("leaves focus alone when a reaction the app did remove comes back later", async () => {
    const { named, press, answers, change } = await refusing();
    await press("Laugh");
    await act(async () => answers[0]!.accept());
    expect(document.activeElement).toBe(named("Heart"));
    await act(async () => change(three));
    expect(named("Laugh")).toBeDefined();
    expect(document.activeElement).toBe(named("Heart"));
  });
});

describe("ReactionBar optimistic with an app that updates first", () => {
  it("keeps the new reaction while the promise waits, though the app's list already has it", async () => {
    function Early() {
      const [list, setList] = useState(initial);
      return (
        <ReactionBar
          reactions={list}
          optimistic
          onReact={() => {
            setList([{ ...initial[0]!, count: 4, mine: true }]);
            return new Promise<void>(() => {});
          }}
        />
      );
    }
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Early />));
    const button = host.querySelector("button")!;
    await act(async () => button.click());
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toContain("4");
  });
});

describe("ReactionBar optimistic", () => {
  it("shows a press at once, marks the group pending, and keeps it once the promise settles", async () => {
    const { bar, button } = await mount();
    expect(bar.hasAttribute("data-ouro-pending")).toBe(false);
    expect(bar.hasAttribute("aria-busy")).toBe(false);
    await act(async () => button.click());
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toContain("4");
    expect(bar.hasAttribute("data-ouro-pending")).toBe(true);
    expect(bar.getAttribute("aria-busy")).toBe("true");
    await act(async () => settle.resolve());
    expect(bar.hasAttribute("data-ouro-pending")).toBe(false);
    expect(bar.hasAttribute("aria-busy")).toBe(false);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toContain("4");
  });

  it("undoes a refused press and says why, announced politely", async () => {
    const { bar, button } = await mount();
    await act(async () => button.click());
    await act(async () => settle.reject(new Error("You can't react here")));
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.textContent).toContain("3");
    const status = bar.querySelector('[role="status"]')!;
    expect(status.textContent).toBe("You can't react here");
    expect(bar.hasAttribute("data-ouro-pending")).toBe(false);
  });

  it("announces distinct refused presses separately when an earlier answer arrives before the next press", async () => {
    const { button } = await mount();
    const reason = "The server refused that reaction";
    await act(async () => button.click());
    const earlier = settle;
    const heard = watchAnnouncements();
    try {
      // The next action's watcher can start before its click: an earlier answer arrives
      // while Playwright is bringing the next control into view.
      await act(async () => earlier.reject(new Error(reason)));
      expect(heard.count(reason)).toBe(1);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await act(async () => button.click());
      await act(async () => settle.reject(new Error(reason)));
      expect(heard.count(reason)).toBe(2);
      expect(heard.changes[0]!.region).toBe(heard.changes[1]!.region);
    } finally {
      heard.stop();
    }
  });

  it("says a refusal in the app's words when describeError gives them", async () => {
    const { bar, button } = await mount(() => "Sign in to react");
    await act(async () => button.click());
    await act(async () => settle.reject(new Error("403")));
    expect(bar.querySelector('[role="status"]')!.textContent).toBe("Sign in to react");
  });
});
