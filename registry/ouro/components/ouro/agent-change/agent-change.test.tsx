import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { expectAxRendered } from "@/registry/ouro/ax/component";
import { AgentChange, AgentChangeTarget, type AgentChangeInfo, type AgentChangeProps } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { agentChangeAx } from "@/registry/ouro/components/ouro/agent-change/agent-change-styles";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "420px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const textSize: AgentChangeInfo = { summary: "Text size set to Large", by: "Your agent" };
const row = (name: string) => document.querySelector<HTMLElement>(`[data-slot="agent-change-target"][data-name="${name}"]`)!;
const field = (name: string) => row(name).querySelector("input")!;
const receipt = () => document.querySelector<HTMLElement>('[data-slot="agent-change-receipt"]');
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[data-ouro-control=agent-change]")].find((candidate) => candidate.textContent === name);

/** A text field standing for a setting, showing the value it is given. */
function Field({ label, value, onChange }: { label: string; value: string; onChange?: (value: string) => void }) {
  return <input aria-label={label} value={value} onChange={(event) => onChange?.(event.target.value)} />;
}

/** A pane as an app writes it: Text size already holds "large", and the app clears the receipt when told. */
function Pane({ initial = textSize, before, onDismiss, ...rest }: { initial?: AgentChangeInfo | null; before?: ReactNode } & Partial<AgentChangeProps>) {
  const [change, setChange] = useState<AgentChangeInfo | null>(initial);
  const [size, setSize] = useState("large");
  return (
    <AgentChange
      {...rest}
      change={change}
      onDismiss={(kind) => {
        setChange(null);
        onDismiss?.(kind);
      }}
    >
      {before}
      <AgentChangeTarget name="Text size" before="medium" after={size}>
        {(value) => <Field label="Text size" value={value} onChange={setSize} />}
      </AgentChangeTarget>
    </AgentChange>
  );
}

const spacer = <div style={{ height: 900 }} />;
/** A pane that scrolls, with the setting below the fold. */
const scroller = (children: ReactNode) => <div data-testid="scroller" style={{ height: 120, overflowY: "auto" }}>{children}</div>;

describe("AgentChange", () => {
  it("shows the before value until the setting is in view, then the after value", async () => {
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    await render(scroller(<Pane before={spacer} />));
    const scrolled = document.querySelector<HTMLElement>("[data-testid=scroller]")!;
    expect(field("Text size").value).toBe("medium");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(field("Text size").value).toBe("medium");
    expect(row("Text size").hasAttribute("data-highlighted")).toBe(false);
    scrolled.scrollTop = scrolled.scrollHeight;
    await expect.poll(() => field("Text size").value).toBe("large");
    expect(row("Text size").hasAttribute("data-highlighted")).toBe(true);
  });

  it("holds the old value long enough to read, then fades a highlight over the row", async () => {
    const start = performance.now();
    await render(<Pane />);
    expect(field("Text size").value).toBe("medium");
    expect(row("Text size").getAttribute("data-ouro-replay-pending")).toBe("");
    await expect.poll(() => field("Text size").value).toBe("large");
    expect(row("Text size").hasAttribute("data-ouro-replay-pending")).toBe(false);
    expect(performance.now() - start).toBeGreaterThanOrEqual(750);
    await expect.poll(() => row("Text size").hasAttribute("data-faded")).toBe(true);
    expect(getComputedStyle(row("Text size")).transitionProperty).toBe("background-color");
  });

  it.each(["no-preference", "reduce"] as const)("uses the theme's highlight fade duration with motion set to %s", async (reducedMotion) => {
    await commands.emulateMedia({ reducedMotion });
    try {
      const view = await render(null);
      view.host.style.setProperty("--ouro-duration-reading", "830ms");
      view.host.style.setProperty("--ouro-duration-fast", "115ms");
      await view.rerender(<Pane />);
      expect(field("Text size").value).toBe(reducedMotion === "reduce" ? "large" : "medium");
      await expect.poll(() => row("Text size").hasAttribute("data-faded")).toBe(true);
      const style = getComputedStyle(row("Text size"));
      expect(style.transitionProperty).toBe("background-color");
      expect(parseDuration(style.transitionDuration)).toBe(reducedMotion === "reduce" ? 115 : 830);
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("does not flash a finished highlight again when the device starts reducing motion", async () => {
    const view = await render(<Pane />);
    view.host.style.setProperty("--ouro-duration-fast", "750ms");
    const target = row("Text size");
    await expect.poll(() => target.hasAttribute("data-faded")).toBe(true);
    await expect.poll(() => target.getAnimations().length).toBe(0);
    const clear = getComputedStyle(target).backgroundColor;
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      await expect.poll(() => parseDuration(getComputedStyle(target).transitionDuration)).toBe(750);
      expect(target.getAnimations()).toHaveLength(0);
      expect(getComputedStyle(target).backgroundColor).toBe(clear);
      expect(field("Text size").value).toBe("large");
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("scrolls a changed setting into view without moving focus", async () => {
    await render(scroller(<Pane before={spacer} />));
    const scrolled = document.querySelector<HTMLElement>("[data-testid=scroller]")!;
    const outside = document.createElement("button");
    document.body.append(outside);
    mounted.push(outside);
    outside.focus();
    await expect.poll(() => scrolled.scrollTop).toBeGreaterThan(0);
    await expect.poll(() => field("Text size").value).toBe("large");
    expect(document.activeElement).toBe(outside);
  });

  it("leaves the reader's scroll position alone when a changed setting mounts inside an inert preview", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    await render(scroller(<div inert><Pane before={spacer} /></div>));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(scroll).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>("[data-testid=scroller]")!.scrollTop).toBe(0);
  });

  it("shows the after value at once under reduced motion, and still fades the highlight", async () => {
    await render(
      <OuroProvider motion="reduced">
        <Pane />
      </OuroProvider>,
    );
    expect(field("Text size").value).toBe("large");
    expect(row("Text size").hasAttribute("data-highlighted")).toBe(true);
    expect(row("Text size").hasAttribute("data-ouro-replay-pending")).toBe(false);
    await expect.poll(() => row("Text size").hasAttribute("data-faded")).toBe(true);
  });

  it.each(["initially", "during the hold"])("keeps the rendered setting after reducing motion %s and returning to normal", async (when) => {
    const committed: string[] = [];
    const pane = (id: string) => (
      <AgentChange change={{ ...textSize, id }} onDismiss={() => {}}>
        <AgentChangeTarget name="Text size" before="medium" after="large">
          {(value) => <input aria-label="Text size" readOnly value={value} ref={(input) => { if (input) committed.push(input.value); }} />}
        </AgentChangeTarget>
      </AgentChange>
    );
    await commands.emulateMedia({ reducedMotion: when === "initially" ? "reduce" : "no-preference" });
    try {
      const view = await render(pane("first"));
      const target = row("Text size");
      if (when === "during the hold") {
        expect(field("Text size").value).toBe("medium");
        await commands.emulateMedia({ reducedMotion: "reduce" });
      }
      await expect.poll(() => field("Text size").value).toBe("large");
      await expect.poll(() => target.hasAttribute("data-faded") && target.getAnimations().length === 0).toBe(true);
      const observe = vi.spyOn(IntersectionObserver.prototype, "observe");
      committed.length = 0;
      await commands.emulateMedia({ reducedMotion: "no-preference" });
      await expect.poll(() => committed.length).toBeGreaterThan(0);
      expect(committed).not.toContain("medium");
      expect(field("Text size").value).toBe("large");
      expect(row("Text size")).toBe(target);
      expect(target.hasAttribute("data-faded")).toBe(true);
      expect(target.getAnimations()).toHaveLength(0);
      expect(observe).not.toHaveBeenCalledWith(target);

      await view.rerender(pane("second"));
      expect(field("Text size").value).toBe("medium");
      await expect.poll(() => field("Text size").value).toBe("large");
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("names the setting and who in the line, and keeps the line the same throughout the replay", async () => {
    await render(<Pane initial={{ ...textSize, reason: "so the page is easier to read" }} />);
    const line = receipt()!.querySelector('[data-slot="agent-change-text"]')!;
    const before = line.textContent;
    expect(before).toBe("Text size set to Large · Your agent so the page is easier to read");
    await expect.poll(() => field("Text size").value).toBe("large");
    expect(line.textContent).toBe(before);
  });

  it("shows a line of the app's own while the settings replay, when it passes one", async () => {
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    await render(scroller(<Pane before={spacer} showingLabel="Showing the Text size change" />));
    expect(receipt()!.textContent).toContain("Showing the Text size change");
    const scrolled = document.querySelector<HTMLElement>("[data-testid=scroller]")!;
    scrolled.scrollTop = scrolled.scrollHeight;
    await expect.poll(() => receipt()!.textContent).toContain("Text size set to Large · Your agent");
  });

  it("announces a receipt once, politely, with who and why, even when its text updates", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const heard = watchAnnouncements();
    try {
      const change = { ...textSize, id: "r1", reason: "so it is easier to read" };
      const view = await render(<AgentChange change={change} onDismiss={() => {}} />);
      await act(async () => vi.advanceTimersByTime(2000));
      expect(heard.count("Text size set to Large. Your agent. so it is easier to read")).toBe(1);
      expect(document.querySelector('[data-ouro-announcer][aria-live="polite"]')).not.toBeNull();
      // The same receipt with new text is not news.
      await view.rerender(<AgentChange change={{ ...change, summary: "Text size set to Large (14pt)" }} onDismiss={() => {}} />);
      await act(async () => vi.advanceTimersByTime(2000));
      expect(heard.changes.filter((announcement) => announcement.text !== "")).toHaveLength(1);
      // A new receipt is.
      const second = { ...change, id: "r2" };
      await view.rerender(<AgentChange change={second} onDismiss={() => {}} />);
      await act(async () => vi.advanceTimersByTime(2000));
      expect(heard.changes.filter((announcement) => announcement.text !== "")).toHaveLength(2);
      // Clearing resets announced tracking immediately; only the fold LEAVE_MS timer runs (no announce timer).
      await view.rerender(<AgentChange change={null} onDismiss={() => {}} />);
      expect(vi.getTimerCount()).toBe(1);
      await view.rerender(<AgentChange change={second} onDismiss={() => {}} />);
      await act(async () => vi.advanceTimersByTime(2000));
      expect(heard.changes.filter((announcement) => announcement.text !== "")).toHaveLength(3);
    } finally {
      heard.stop();
    }
  });

  it("Dismiss clears the line and the highlight and keeps the setting changed", async () => {
    const onDismiss = vi.fn();
    await render(<Pane onDismiss={onDismiss} />);
    await expect.poll(() => row("Text size").hasAttribute("data-highlighted")).toBe(true);
    await userEvent.click(button("Dismiss")!);
    expect(onDismiss).toHaveBeenCalledWith("dismiss");
    await expect.poll(receipt).toBeNull();
    expect(row("Text size").hasAttribute("data-highlighted")).toBe(false);
    expect(field("Text size").value).toBe("large");
  });

  it("declares undo an agent's and dismiss the person's, each on the button that does it", async () => {
    const view = await render(<Pane onUndo={() => {}} />);
    expectAxRendered(agentChangeAx, view.host);
    expect(["Undo", "Dismiss"].map((name) => button(name)!.getAttribute("data-ax-action"))).toEqual(["undo", "dismiss"]);
    expect(agentChangeAx.actions.map((action) => [action.id, action.agent === true])).toEqual([["undo", true], ["dismiss", false]]);
    expect(agentChangeAx.reads.map((read) => [read.id, read.fields])).toEqual([["change", ["summary", "by", "reason", "targets"]]]);
  });

  it("offers Undo only with onUndo, and runs it", async () => {
    const view = await render(<Pane />);
    expect(button("Undo")).toBeUndefined();
    const onUndo = vi.fn();
    await view.rerender(<Pane onUndo={onUndo} />);
    const undo = button("Undo")!;
    expect(undo.getAttribute("data-variant")).toBe("plain");
    // On the tinted receipt surface, a plain primary Undo mixes 20% toward --foreground for >= 4.5:1 contrast.
    receipt()!.style.setProperty("--primary", "#9b6834");
    receipt()!.style.setProperty("--foreground", "#28231d");
    const expected = document.createElement("span");
    expected.style.color = "color-mix(in oklab, #9b6834 80%, #28231d)";
    receipt()!.append(expected);
    expect(getComputedStyle(undo).color).toBe(getComputedStyle(expected).color);
    expected.remove();
    await userEvent.click(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("takes its words in another language", async () => {
    await render(<Pane onUndo={() => {}} labels={{ dismiss: "Cerrar", undo: "Deshacer" }} />);
    expect([...receipt()!.querySelectorAll("button")].map((each) => each.textContent)).toEqual(["Deshacer", "Cerrar"]);
  });

  it("with no change draws no line and makes no layout read or observer", async () => {
    const observed = vi.fn();
    class Observer {
      constructor() {
        observed();
      }
      observe = observed;
      disconnect() {}
    }
    vi.stubGlobal("IntersectionObserver", Observer);
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect");
    const clientRects = vi.spyOn(Element.prototype, "getClientRects");
    try {
      await render(<Pane initial={null} />);
      expect(receipt()).toBeNull();
      expect(field("Text size").value).toBe("large");
      expect(row("Text size").hasAttribute("data-highlighted")).toBe(false);
      expect([observed.mock.calls.length, scroll.mock.calls.length, rects.mock.calls.length, clientRects.mock.calls.length]).toEqual([0, 0, 0, 0]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("treats arrays as equal entry by entry, and uses isEqual for other values", async () => {
    const dismissed = vi.fn();
    await render(
      <AgentChange change={textSize} onDismiss={dismissed}>
        <AgentChangeTarget name="Days" before={["Mon", "Tue"]} after={["Mon", "Tue"]}>
          {(value) => <Field label="Days" value={value.join()} />}
        </AgentChangeTarget>
        <AgentChangeTarget name="Hours" before={{ from: 9 }} after={{ from: 9 }} isEqual={(a, b) => a.from === b.from}>
          {(value) => <Field label="Hours" value={String(value.from)} />}
        </AgentChangeTarget>
        <AgentChangeTarget name="Zone" before={{ id: "a" }} after={{ id: "b" }} isEqual={(a, b) => a.id === b.id}>
          {(value) => <Field label="Zone" value={value.id} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    expect(["Days", "Hours", "Zone"].map((name) => row(name).hasAttribute("data-highlighted"))).toEqual([false, false, false]);
    await expect.poll(() => field("Zone").value).toBe("b");
    expect(row("Zone").hasAttribute("data-highlighted")).toBe(true);
    expect(row("Days").hasAttribute("data-highlighted")).toBe(false);
  });

  it("counts an array that differs in length, in one entry, or from a non-array as changed", async () => {
    await render(
      <AgentChange change={textSize} onDismiss={() => {}}>
        <AgentChangeTarget name="Longer" before={["Mon"]} after={["Mon", "Tue"]}>
          {(value) => <Field label="Longer" value={value.join()} />}
        </AgentChangeTarget>
        <AgentChangeTarget name="Swapped" before={["Mon", "Tue"]} after={["Mon", "Wed"]}>
          {(value) => <Field label="Swapped" value={value.join()} />}
        </AgentChangeTarget>
        <AgentChangeTarget name="Mixed" before={["M"] as unknown} after={"M" as unknown}>
          {(value) => <Field label="Mixed" value={String(value)} />}
        </AgentChangeTarget>
        <AgentChangeTarget name="Reversed" before={"M" as unknown} after={["M"] as unknown}>
          {(value) => <Field label="Reversed" value={String(value)} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    await expect.poll(() => field("Swapped").value).toBe("Mon,Wed");
    expect(["Longer", "Swapped", "Mixed", "Reversed"].map((name) => row(name).hasAttribute("data-highlighted"))).toEqual([true, true, true, true]);
  });

  it("names the fix for a guessed prop and an empty summary in development", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // @ts-expect-error onClose is not a prop.
    await render(<AgentChange change={textSize} onDismiss={() => {}} onClose={() => {}} />);
    // @ts-expect-error text is not a field.
    await render(<AgentChange change={{ summary: " ", by: "Your agent", text: "Text size set to Large" }} onDismiss={() => {}} />);
    expect(warn.mock.calls.map((call: unknown[]) => String(call[0]))).not.toEqual(
      expect.arrayContaining([expect.stringContaining("change.summary is empty")]),
    );
    await render(<AgentChange change={{ summary: " ", by: "Your agent" }} onDismiss={() => {}} />);
    await render(<AgentChange change={textSize} onDismiss={() => {}} className="bg-red-500" />);
    const said = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(said).toEqual(
      expect.arrayContaining([
        "[ouro-ui] AgentChange: onClose is not a prop; dismissing is onDismiss. Fix: <AgentChange onDismiss={(kind) => setChange(null)}>.",
        "[ouro-ui] AgentChange: change.text is not a field; what changed is summary. Fix: change={{ summary, by }}.",
        "[ouro-ui] AgentChange: change.summary is empty; name the setting, as in 'Text size set to Large'. Fix: <AgentChange change={{ summary: 'Text size set to Large', by: 'Your agent' }}>.",
        '[ouro-ui] AgentChange: "bg-red-500" sets appearance, and className is for layout only. Fix: remove "bg-red-500"; AgentChange sets its own look from the theme.',
      ]),
    );
  });

  it("replays after the hold and cancels its timer on unmount when IntersectionObserver is unavailable", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("IntersectionObserver", undefined);
    try {
      const first = await render(<Pane />);
      expect(field("Text size").value).toBe("medium");
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(field("Text size").value).toBe("large");
      await first.rerender(null);

      const second = await render(
        <AgentChange change={textSize} onDismiss={() => {}}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => <Field label="Text size" value={value} />}
          </AgentChangeTarget>
        </AgentChange>,
      );
      expect(field("Text size").value).toBe("medium");
      const beforeUnmount = vi.getTimerCount();
      // Unmounting only the target must cancel its 1000ms hold timer while AgentChange stays mounted.
      await second.rerender(<AgentChange change={textSize} onDismiss={() => {}} />);
      expect(vi.getTimerCount()).toBe(beforeUnmount - 1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("re-announces when summary or reason changes without an id and omits an empty reason", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const heard = watchAnnouncements();
    const texts = () => heard.changes.filter((a) => a.text !== "").map((a) => a.text);
    try {
      const view = await render(<AgentChange change={{ summary: "Text size set to Large", by: "Your agent", reason: "" }} onDismiss={() => {}} />);
      expect(document.querySelector('[data-slot="agent-change-reason"]')).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(texts()).toEqual(["Text size set to Large. Your agent"]);

      // Switching between "" and undefined keeps the same derived key and does not re-announce.
      await view.rerender(<AgentChange change={{ summary: "Text size set to Large", by: "Your agent", reason: undefined }} onDismiss={() => {}} />);
      expect(document.querySelector('[data-slot="agent-change-reason"]')).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(texts()).toEqual(["Text size set to Large. Your agent"]);

      // Changing reason or summary without an id derives a new key and announces again.
      await view.rerender(<AgentChange change={{ summary: "Text size set to Large", by: "Your agent", reason: "for legibility" }} onDismiss={() => {}} />);
      expect(document.querySelector('[data-slot="agent-change-reason"]')?.textContent).toBe("for legibility");
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(texts()).toEqual(["Text size set to Large. Your agent", "Text size set to Large. Your agent. for legibility"]);

      await view.rerender(<AgentChange change={{ summary: "Text size set to Large", by: "Your agent", reason: "for contrast" }} onDismiss={() => {}} />);
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(texts()).toEqual([
        "Text size set to Large. Your agent",
        "Text size set to Large. Your agent. for legibility",
        "Text size set to Large. Your agent. for contrast",
      ]);

      await view.rerender(<AgentChange change={{ summary: "Reduce motion turned on", by: "Your agent" }} onDismiss={() => {}} />);
      expect(document.querySelector('[data-slot="agent-change-reason"]')).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(texts()).toHaveLength(4);
    } finally {
      heard.stop();
      vi.useRealTimers();
    }
  });

  it("skips unchanged and unmounted targets when handing focus back on Dismiss", async () => {
    function Dynamic() {
      const [change, setChange] = useState<AgentChangeInfo | null>(textSize);
      const [showRemoved, setShowRemoved] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setShowRemoved(false)}>
            Remove first
          </button>
          <AgentChange change={change} onDismiss={() => setChange(null)}>
            <AgentChangeTarget name="Unchanged" before="same" after="same">
              {(value) => <Field label="Unchanged" value={value} />}
            </AgentChangeTarget>
            {showRemoved ? (
              <AgentChangeTarget name="Removed" before="old" after="new">
                {(value) => <Field label="Removed" value={value} />}
              </AgentChangeTarget>
            ) : null}
            <AgentChangeTarget name="Kept" before="old" after="new">
              {(value) => <Field label="Kept" value={value} />}
            </AgentChangeTarget>
          </AgentChange>
        </>
      );
    }
    await render(<Dynamic />);
    const removeButton = [...document.querySelectorAll("button")].find((b) => b.textContent === "Remove first")!;
    await act(async () => removeButton.click());
    await expect.poll(() => button("Dismiss")).toBeTruthy();
    await act(async () => button("Dismiss")!.click());
    expect(document.activeElement).toBe(field("Kept"));
  });

  it("marks both fold wrappers with data-leaving while dismissing, clears leaving on a new receipt, and sets no timer at rest", async () => {
    vi.useFakeTimers();
    try {
      const view = await render(
        <OuroProvider motion="full">
          <AgentChange change={null} onDismiss={() => {}} />
        </OuroProvider>,
      );
      expect(vi.getTimerCount()).toBe(0);

      await view.rerender(
        <OuroProvider motion="full">
          <AgentChange change={textSize} onDismiss={() => {}} />
        </OuroProvider>,
      );
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      const fold = () => document.querySelector<HTMLElement>('[data-slot="agent-change-fold"]');
      const inner = () => document.querySelector<HTMLElement>('[data-slot="agent-change-fold-inner"]');
      expect(fold()?.getAttribute("data-leaving")).toBeNull();
      expect(inner()?.getAttribute("data-leaving")).toBeNull();
      expect(getComputedStyle(inner()!).overflow).toBe("visible");

      await view.rerender(
        <OuroProvider motion="full">
          <AgentChange change={null} onDismiss={() => {}} />
        </OuroProvider>,
      );
      expect(fold()?.getAttribute("data-leaving")).toBe("");
      expect(inner()?.getAttribute("data-leaving")).toBe("");
      expect(getComputedStyle(inner()!).overflow).toBe("hidden");
      expect(vi.getTimerCount()).toBe(1);

      await view.rerender(
        <OuroProvider motion="reduced">
          <AgentChange change={{ summary: "Theme set to Dark", by: "Your agent" }} onDismiss={() => {}} />
        </OuroProvider>,
      );
      // With reducedMotion=true the else-if branch cannot clear leaving: only `if (change !== null) setLeaving(null)` clears it and its timer.
      expect(vi.getTimerCount()).toBe(1);
      expect(fold()?.getAttribute("data-leaving")).toBeNull();
      expect(inner()?.getAttribute("data-leaving")).toBeNull();

      // If leaving was not cleared when the new receipt arrived, clearing under reduced motion would still draw the stale leaving receipt.
      await view.rerender(
        <OuroProvider motion="reduced">
          <AgentChange change={null} onDismiss={() => {}} />
        </OuroProvider>,
      );
      expect(receipt()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resets replay state when cleared so the same receipt replays again, and clears data-faded and data-highlighted", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IntersectionObserver", undefined);
    try {
      const same: AgentChangeInfo = { ...textSize, id: "same-receipt" };
      const view = await render(
        <AgentChange change={same} onDismiss={() => {}}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => <Field label="Text size" value={value} />}
          </AgentChangeTarget>
        </AgentChange>,
      );
      expect(row("Text size").hasAttribute("data-faded")).toBe(false);
      expect(row("Text size").getAttribute("data-highlighted")).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(row("Text size").getAttribute("data-highlighted")).toBe("");
      expect(row("Text size").getAttribute("data-faded")).toBe("");

      await view.rerender(
        <AgentChange change={null} onDismiss={() => {}}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => <Field label="Text size" value={value} />}
          </AgentChangeTarget>
        </AgentChange>,
      );
      expect(row("Text size").hasAttribute("data-faded")).toBe(false);
      expect(row("Text size").style.transition).toBe("");

      await view.rerender(
        <AgentChange change={same} onDismiss={() => {}}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => <Field label="Text size" value={value} />}
          </AgentChangeTarget>
        </AgentChange>,
      );
      expect(field("Text size").value).toBe("medium");
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("scrolls only changed targets with exact options, reacts when a target becomes changed, and cancels pending scroll frames on unmount", async () => {
    const scrollSpy = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    const view = await render(
      <AgentChange change={null} onDismiss={() => {}}>
        <AgentChangeTarget name="Text size" before="medium" after="large">
          {(value) => <Field label="Text size" value={value} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(scrollSpy).not.toHaveBeenCalled();

    await view.rerender(
      <AgentChange change={textSize} onDismiss={() => {}}>
        <AgentChangeTarget name="Text size" before="medium" after="large">
          {(value) => <Field label="Text size" value={value} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    await expect.poll(() => scrollSpy.mock.calls.length).toBeGreaterThan(0);
    expect(scrollSpy).toHaveBeenCalledWith({ block: "nearest", inline: "nearest", behavior: "smooth" });

    scrollSpy.mockClear();
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(4242);
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const ephemeral = await render(<Pane />);
    expect(rafSpy).toHaveBeenCalled();
    await ephemeral.rerender(null);
    expect(cancelSpy).toHaveBeenCalledWith(4242);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("disconnects IntersectionObserver on first intersection, cleans up observer and hold timer on unmount, and observes targets changed after mount", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let latestCallback: IntersectionObserverCallback | undefined;
    const disconnects: ReturnType<typeof vi.fn>[] = [];
    const observes: ReturnType<typeof vi.fn>[] = [];
    class FakeObserver {
      disconnect = vi.fn();
      observe = vi.fn();
      unobserve = vi.fn();
      takeRecords = () => [];
      root = null;
      rootMargin = "";
      thresholds = [0, 0.5, 1];
      constructor(callback: IntersectionObserverCallback) {
        latestCallback = callback;
        disconnects.push(this.disconnect);
        observes.push(this.observe);
      }
    }
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    try {
      // Observes only once a target becomes changed after mount, and disconnects on first intersection.
      const delayed = await render(
        <AgentChange change={null} onDismiss={() => {}}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => <Field label="Text size" value={value} />}
          </AgentChangeTarget>
        </AgentChange>,
      );
      expect(observes).toHaveLength(0);
      await delayed.rerender(
        <AgentChange change={textSize} onDismiss={() => {}}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => <Field label="Text size" value={value} />}
          </AgentChangeTarget>
        </AgentChange>,
      );
      expect(observes).toHaveLength(1);
      const firstDisconnect = disconnects[0]!;
      expect(firstDisconnect).not.toHaveBeenCalled();
      // Not intersecting, missing rootBounds with ratio < 0.5, or filling less than rootBounds.height - 1 does not start replay.
      await act(async () => {
        latestCallback!(
          [{ isIntersecting: false, intersectionRatio: 1, rootBounds: { height: 100 }, intersectionRect: { height: 100 } } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
        latestCallback!(
          [{ isIntersecting: true, intersectionRatio: 0.49, rootBounds: null, intersectionRect: { height: 100 } } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
        latestCallback!(
          [{ isIntersecting: true, intersectionRatio: 0.49, rootBounds: { height: 100 }, intersectionRect: { height: 98 } } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(firstDisconnect).not.toHaveBeenCalled();
      // Filling rootBounds.height - 1 starts replay even when intersectionRatio < 0.5 (tall target).
      await act(async () => {
        latestCallback!(
          [{ isIntersecting: true, intersectionRatio: 0.49, rootBounds: { height: 100 }, intersectionRect: { height: 99 } } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(firstDisconnect).toHaveBeenCalledTimes(1);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const beforeUnmount = vi.getTimerCount();
      // Unmounting only the target cancels its 1000ms hold timer while AgentChange stays mounted.
      await delayed.rerender(<AgentChange change={textSize} onDismiss={() => {}} />);
      expect(vi.getTimerCount()).toBe(beforeUnmount - 1);

      // Exact 0.5 intersectionRatio triggers replay, and unmounting before its paint frame cancels that frame.
      const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockReturnValueOnce(7371).mockReturnValueOnce(7373).mockReturnValue(7375);
      const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
      const halfView = await render(<Pane />);
      const halfDisconnect = disconnects[1]!;
      await act(async () => {
        latestCallback!(
          [{ isIntersecting: true, intersectionRatio: 0.5, rootBounds: { height: 100 }, intersectionRect: { height: 50 } } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });
      expect(halfDisconnect).toHaveBeenCalledTimes(1);
      expect(rafSpy).toHaveBeenCalledTimes(2);
      await halfView.rerender(null);
      expect(cancelSpy).toHaveBeenCalledWith(7373);

      // Unmounting before intersection disconnects the observer cleanly without cancelling an unscheduled frame.
      cancelSpy.mockClear();
      const unmountedEarly = await render(<Pane />);
      const thirdDisconnect = disconnects[2]!;
      expect(thirdDisconnect).not.toHaveBeenCalled();
      await unmountedEarly.rerender(null);
      expect(thirdDisconnect).toHaveBeenCalledTimes(1);
      expect(cancelSpy).not.toHaveBeenCalledWith(undefined);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("does not re-render an unchanged or reduced-motion target when pressed during an active receipt", async () => {
    let unchangedRenders = 0;
    let reducedRenders = 0;
    await render(
      <OuroProvider motion="reduced">
        <AgentChange change={textSize} onDismiss={() => {}}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => {
              reducedRenders++;
              return <Field label="Text size" value={value} />;
            }}
          </AgentChangeTarget>
          <AgentChangeTarget name="Theme" before="light" after="light">
            {(value) => {
              unchangedRenders++;
              return <Field label="Theme" value={value} />;
            }}
          </AgentChangeTarget>
        </AgentChange>
      </OuroProvider>,
    );
    const beforeUnchanged = unchangedRenders;
    const beforeReduced = reducedRenders;
    await act(async () => {
      field("Theme").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      field("Text size").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(unchangedRenders).toBe(beforeUnchanged);
    expect(reducedRenders).toBe(beforeReduced);
  });

  it("replays only the targets the receipt names, and every one it names", async () => {
    await render(
      <AgentChange change={{ ...textSize, targets: ["A", "C"] }} onDismiss={() => {}}>
        {["A", "B", "C"].map((name) => (
          <AgentChangeTarget key={name} name={name} before="old" after="new">
            {(value) => <Field label={name} value={value} />}
          </AgentChangeTarget>
        ))}
      </AgentChange>,
    );
    await expect.poll(() => ["A", "B", "C"].map((name) => row(name).hasAttribute("data-highlighted"))).toEqual([true, false, true]);
  });

  it("replays a setting that arrives after the others have finished", async () => {
    const children = (late: boolean) => (
      <AgentChange change={{ ...textSize, targets: ["A", "B"] }} onDismiss={() => {}}>
        <AgentChangeTarget name="A" before="old" after="new">
          {(value) => <Field label="A" value={value} />}
        </AgentChangeTarget>
        {late ? (
          <AgentChangeTarget name="B" before="old" after="new">
            {(value) => <Field label="B" value={value} />}
          </AgentChangeTarget>
        ) : null}
      </AgentChange>
    );
    const view = await render(children(false));
    await expect.poll(() => field("A").value).toBe("new");
    await view.rerender(children(true));
    expect(field("B").value).toBe("old");
    await expect.poll(() => field("B").value).toBe("new");
  });

  it("tells the app when a setting it names changes again, and not when another does", async () => {
    const onDismiss = vi.fn();
    const Probe = ({ a, b }: { a: string; b: string }) => (
      <AgentChange change={{ ...textSize, targets: ["A"] }} onDismiss={onDismiss}>
        <AgentChangeTarget name="A" before="old" after={a}>
          {(value) => <Field label="A" value={value} />}
        </AgentChangeTarget>
        <AgentChangeTarget name="B" before="old" after={b}>
          {(value) => <Field label="B" value={value} />}
        </AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(<Probe a="new" b="new" />);
    await view.rerender(<Probe a="new" b="newer" />);
    expect(onDismiss).not.toHaveBeenCalled();
    await view.rerender(<Probe a="newer" b="newer" />);
    expect(onDismiss).toHaveBeenCalledExactlyOnceWith("changed");
  });

  it("tells the app's latest handler when a named setting changes again", async () => {
    const first = vi.fn();
    const latest = vi.fn();
    const Probe = ({ a, onDismiss }: { a: string; onDismiss: () => void }) => (
      <AgentChange change={{ ...textSize, targets: ["A"] }} onDismiss={onDismiss}>
        <AgentChangeTarget name="A" before="old" after={a}>
          {(value) => <Field label="A" value={value} />}
        </AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(<Probe a="new" onDismiss={first} />);
    await view.rerender(<Probe a="new" onDismiss={latest} />);
    await view.rerender(<Probe a="newer" onDismiss={latest} />);
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledExactlyOnceWith("changed");
  });

  it("shows a setting's value as it is when no receipt wraps it", async () => {
    await render(
      <AgentChangeTarget name="Text size" before="medium" after="large">
        {(value) => <Field label="Text size" value={value} />}
      </AgentChangeTarget>,
    );
    expect(field("Text size").value).toBe("large");
  });

  it("hands focus to a setting that becomes changed after mount", async () => {
    function Delayed() {
      const [change, setChange] = useState<AgentChangeInfo | null>(null);
      return (
        <>
          <button type="button" onClick={() => setChange(textSize)}>
            Trigger
          </button>
          <AgentChange change={change} onDismiss={() => setChange(null)}>
            <AgentChangeTarget name="Text size" before="medium" after="large">
              {(value) => <Field label="Text size" value={value} />}
            </AgentChangeTarget>
          </AgentChange>
        </>
      );
    }
    await render(<Delayed />);
    const trigger = [...document.querySelectorAll("button")].find((b) => b.textContent === "Trigger")!;
    await act(async () => trigger.click());
    await expect.poll(() => button("Dismiss")).toBeTruthy();
    await act(async () => button("Dismiss")!.click());
    expect(document.activeElement).toBe(field("Text size"));
  });

  it("does not dismiss when a new receipt replaces the current one with a new after value", async () => {
    const onDismiss = vi.fn();
    const view = await render(
      <AgentChange change={{ ...textSize, id: "first" }} onDismiss={onDismiss}>
        <AgentChangeTarget name="Text size" before="medium" after="large">
          {(value) => <Field label="Text size" value={value} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    await view.rerender(
      <AgentChange change={{ summary: "Text size set to Extra large", by: "Your agent", id: "second" }} onDismiss={onDismiss}>
        <AgentChangeTarget name="Text size" before="large" after="xl">
          {(value) => <Field label="Text size" value={value} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("hands focus to the changed setting's control on Dismiss, not to a setting before it", async () => {
    await render(<Pane before={<input aria-label="Suggestions" />} onUndo={() => {}} />);
    const scrolled = window.scrollY;
    await userEvent.click(button("Dismiss")!);
    await expect.poll(receipt).toBeNull();
    expect(document.activeElement).toBe(field("Text size"));
    expect(window.scrollY).toBe(scrolled);
  });

  describe("focus ring on Dismiss", () => {
    function ButtonPane() {
      const [change, setChange] = useState<AgentChangeInfo | null>(textSize);
      return (
        <AgentChange change={change} onDismiss={() => setChange(null)}>
          <AgentChangeTarget name="Text size" before="medium" after="large">
            {(value) => <button type="button">{value}</button>}
          </AgentChangeTarget>
        </AgentChange>
      );
    }
    const pane = () => render(<ButtonPane />);
    const control = () => row("Text size").querySelector("button")!;

    it("shows the ring on the setting when Dismiss was pressed with the keyboard", async () => {
      await pane();
      button("Dismiss")!.focus({ focusVisible: true } as FocusOptions);
      await userEvent.keyboard("{Enter}");
      await expect.poll(receipt).toBeNull();
      expect(document.activeElement).toBe(control());
      expect(control().matches(":focus-visible")).toBe(true);
    });

    it("draws no outline on a real Select after a pointer Dismiss, and does after a keyboard one", async () => {
      const sizes = [{ value: "medium", label: "Medium" }, { value: "large", label: "Large" }];
      function SelectPane() {
        const [change, setChange] = useState<AgentChangeInfo | null>(textSize);
        return (
          <AgentChange change={change} onDismiss={() => setChange(null)}>
            <AgentChangeTarget name="Text size" before="medium" after="large">
              {(value) => <Select label="Text size" options={sizes} value={value} onValueChange={() => {}} />}
            </AgentChangeTarget>
          </AgentChange>
        );
      }
      await render(<SelectPane />);
      await userEvent.click(button("Dismiss")!);
      await expect.poll(receipt).toBeNull();
      const trigger = document.activeElement as HTMLElement;
      expect(trigger.getAttribute("role")).toBe("combobox");
      const style = getComputedStyle(trigger);
      expect(style.outlineStyle === "none" || style.outlineWidth === "0px").toBe(true);
      expect(style.boxShadow).toBe("none");
    });

    it("leaves the ring off the setting when Dismiss was pressed with a pointer", async () => {
      await pane();
      await userEvent.click(button("Dismiss")!);
      await expect.poll(receipt).toBeNull();
      expect(document.activeElement).toBe(control());
      expect(control().matches(":focus-visible")).toBe(false);
    });
  });

  it("hands focus to the changed setting's control on Undo too", async () => {
    await render(<Pane before={<input aria-label="Suggestions" />} onUndo={() => {}} />);
    await userEvent.click(button("Undo")!);
    expect(document.activeElement).toBe(field("Text size"));
  });

  it("leaves focus where it is when the app clears the receipt itself", async () => {
    const view = await render(
      <>
        <input aria-label="Suggestions" />
        <Pane />
      </>,
    );
    const suggestions = document.querySelector<HTMLInputElement>('input[aria-label="Suggestions"]')!;
    suggestions.focus();
    await view.rerender(
      <>
        <input aria-label="Suggestions" />
        <Pane initial={null} />
      </>,
    );
    expect(document.activeElement).toBe(suggestions);
  });

  it("hands focus to the first changed setting whose control a person can reach, in page order", async () => {
    const Order = ({ first }: { first: boolean }) => (
      <AgentChange change={{ ...textSize, targets: ["A", "B", "C"] }} onDismiss={() => {}}>
        {first ? (
          <AgentChangeTarget name="A" before="old" after="new">
            {(value) => <Field label="A" value={value} />}
          </AgentChangeTarget>
        ) : null}
        <AgentChangeTarget name="B" before="old" after="new">
          {(value) => (
            <div aria-hidden="true">
              <Field label="B" value={value} />
            </div>
          )}
        </AgentChangeTarget>
        <AgentChangeTarget name="C" before="old" after="new">
          {(value) => <Field label="C" value={value} />}
        </AgentChangeTarget>
      </AgentChange>
    );
    // A mounts after B and C, so page order, not mounting order, says who is first; B is on screen but hidden from assistive tech.
    const view = await render(<Order first={false} />);
    await view.rerender(<Order first />);
    await userEvent.click(button("Dismiss")!);
    expect(document.activeElement).toBe(field("A"));
  });

  it("skips a control that is on screen but hidden from assistive tech", async () => {
    await render(
      <AgentChange change={{ ...textSize, targets: ["B", "C"] }} onDismiss={() => {}}>
        <AgentChangeTarget name="B" before="old" after="new">
          {(value) => (
            <div aria-hidden="true">
              <Field label="B" value={value} />
            </div>
          )}
        </AgentChangeTarget>
        <AgentChangeTarget name="C" before="old" after="new">
          {(value) => <Field label="C" value={value} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    await userEvent.click(button("Dismiss")!);
    expect(document.activeElement).toBe(field("C"));
  });

  it.each([
    ["Switch", Switch],
    ["Checkbox", Checkbox],
  ])("acts on the current value when only a click presses a %s during the replay, as assistive tech can", async (_name, Control) => {
    const pressed = vi.fn();
    const { host } = await render(
      <AgentChange change={{ summary: "Alerts turned on", by: "Your agent" }} onDismiss={() => {}}>
        <AgentChangeTarget name="Alerts" before={false} after>
          {(value) => <Control label="Alerts" checked={value} onCheckedChange={(next: boolean) => pressed(next)} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    const control = host.querySelector<HTMLElement>("[aria-checked]")!;
    expect(control.getAttribute("aria-checked")).toBe("false");
    await act(async () => control.click());
    expect(pressed.mock.calls).toEqual([[false]]);
  });

  it("does not report a selected radio as changed when it is pressed during the replay", async () => {
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const onDismiss = vi.fn();
    const onChange = vi.fn();
    const Radios = () => {
      const [choice, setChoice] = useState("on");
      return (
        <AgentChange change={textSize} onDismiss={onDismiss}>
          {scroller(
            <>
              {spacer}
              <AgentChangeTarget name="Reduce motion" before="off" after={choice}>
                {(value) => (
                  <fieldset>
                    {["off", "on"].map((option) => (
                      <label key={option}>
                        <input
                          type="radio"
                          name="motion"
                          value={option}
                          checked={value === option}
                          onChange={() => {
                            onChange(option);
                            setChoice(option);
                          }}
                        />
                        {option}
                      </label>
                    ))}
                  </fieldset>
                )}
              </AgentChangeTarget>
            </>,
          )}
        </AgentChange>
      );
    };
    await render(<Radios />);
    const scrolled = document.querySelector<HTMLElement>("[data-testid=scroller]")!;
    scrolled.scrollTop = scrolled.scrollHeight;
    const on = document.querySelector<HTMLInputElement>('input[value="on"]')!;
    expect(on.checked).toBe(false);
    await userEvent.click(on);
    expect(on.checked).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("announces the summary exactly once per receipt, however often the page re-renders around it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const heard = watchAnnouncements();
    try {
      const view = await render(<AgentChange change={{ ...textSize, id: "r1" }} onDismiss={() => {}} />);
      await act(async () => vi.advanceTimersByTime(2000));
      await view.rerender(<AgentChange change={{ ...textSize, id: "r1" }} onDismiss={() => {}} onUndo={() => {}} showingLabel="Showing" />);
      await view.rerender(<AgentChange change={{ ...textSize, id: "r1" }} onDismiss={() => {}} />);
      await act(async () => vi.advanceTimersByTime(2000));
      const spoken = heard.changes.filter((announcement) => announcement.text !== "");
      expect(spoken.map((announcement) => announcement.text)).toEqual(["Text size set to Large. Your agent"]);
    } finally {
      heard.stop();
    }
  });

  it("folds the receipt's height away when it is dismissed, and removes it at once under reduced motion", async () => {
    // Hold removal while the browser folds the receipt, even if the click takes longer than the exit.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await render(<Pane />);
    const below = () => row("Text size").getBoundingClientRect().top;
    const resting = below();
    await userEvent.click(button("Dismiss")!);
    const fold = document.querySelector<HTMLElement>('[data-slot="agent-change-fold"]')!;
    expect(fold).not.toBeNull();
    expect(fold.hasAttribute("data-leaving")).toBe(true);
    expect(fold.inert).toBe(true);
    expect(getComputedStyle(fold).transitionProperty).toContain("grid-template-rows");
    await Promise.all(fold.getAnimations().map((animation) => animation.finished));
    expect(below()).toBeLessThan(resting);
    await act(() => vi.runOnlyPendingTimers());
    expect(receipt()).toBeNull();
    const done = below();
    expect(done).toBeLessThan(resting);
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    await render(
      <OuroProvider motion="reduced">
        <Pane />
      </OuroProvider>,
    );
    await userEvent.click(button("Dismiss")!);
    expect(receipt()).toBeNull();
    expect(document.querySelector('[data-slot="agent-change-fold"]')).toBeNull();
  });

  it("leaves clear space between the receipt and a highlight, and between the highlights of settings that are 12px apart", async () => {
    await render(
      <AgentChange change={{ summary: "Text size and Reduce motion changed", by: "Your agent", targets: ["A", "B"] }} onDismiss={() => {}}>
        <div style={{ display: "grid", gap: 12 }}>
          {["A", "B"].map((name) => (
            <AgentChangeTarget key={name} name={name} before="old" after="new">
              {(value) => <Field label={name} value={value} />}
            </AgentChangeTarget>
          ))}
        </div>
      </AgentChange>,
    );
    await expect.poll(() => row("A").hasAttribute("data-highlighted") && row("B").hasAttribute("data-highlighted")).toBe(true);
    const card = receipt()!.getBoundingClientRect();
    const first = row("A").getBoundingClientRect();
    const second = row("B").getBoundingClientRect();
    expect(first.top - card.bottom).toBeGreaterThanOrEqual(4);
    expect(second.top - first.bottom).toBeGreaterThanOrEqual(4);
  });

  it("rounds the highlight to its 4px top and bottom inset, which keeps its corner clear of the control's, in the control's corner shape", async () => {
    await render(
      <AgentChange change={textSize} onDismiss={() => {}}>
        <AgentChangeTarget name="Text size" before="old" after="new">
          {(value) => (
            <div className="rounded-ouro-control" data-testid="control" style={{ border: "1px solid gray", height: 40 }}>
              {value}
            </div>
          )}
        </AgentChangeTarget>
      </AgentChange>,
    );
    const control = document.querySelector<HTMLElement>('[data-testid="control"]')!;
    const radius = (element: Element) => parseFloat(getComputedStyle(element).borderTopLeftRadius);
    expect(radius(control)).toBeGreaterThan(0);
    expect(radius(row("Text size"))).toBeCloseTo(4);
    expect(getComputedStyle(row("Text size")).getPropertyValue("corner-shape")).toBe(getComputedStyle(control).getPropertyValue("corner-shape"));
  });

  it.each(["light", "dark"] as const)("keeps the %s highlight clear of the row's content and readable under description text", async (scheme) => {
    document.documentElement.classList.toggle("dark", scheme === "dark");
    try {
      const view = await render(
        <div style={{ background: "var(--background)", color: "var(--foreground)", padding: 24 }}>
          <AgentChange change={textSize} onDismiss={() => {}}>
            <AgentChangeTarget name="Text size" before="medium" after="large">
              {(value) => (
                <div>
                  <label>
                    Text size
                    <input value={value} readOnly />
                  </label>
                  <p data-testid="description" className="text-muted-foreground">
                    Changes the base text size.
                  </p>
                </div>
              )}
            </AgentChangeTarget>
          </AgentChange>
        </div>,
      );
      await expect.poll(() => row("Text size").hasAttribute("data-highlighted")).toBe(true);
      const target = row("Text size");
      const content = target.firstElementChild!.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      expect(content.left - box.left).toBeGreaterThanOrEqual(7.5);
      expect(box.right - content.right).toBeGreaterThanOrEqual(7.5);
      expect(content.top - box.top).toBeGreaterThanOrEqual(3.5);
      const rgba = (css: string): number[] => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = css;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data];
      };
      const luminance = (c: number[]) => {
        const [r, g, b] = c.map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const ratio = (a: number[], b: number[]) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi! + 0.05) / (lo! + 0.05);
      };
      const checkSurface = (host: HTMLElement) => {
        const surface = rgba(getComputedStyle(host).backgroundColor);
        target.getAnimations().forEach((animation) => {
          animation.pause();
          animation.currentTime = 0;
        });
        const wash = rgba(getComputedStyle(target).backgroundColor);
        const alpha = wash[3]! / 255;
        const washed = [0, 1, 2].map((i) => wash[i]! * alpha + surface[i]! * (1 - alpha));
        const description = rgba(getComputedStyle(target.querySelector('[data-testid="description"]')!).color);
        expect(ratio(description, washed)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(washed, surface)).toBeGreaterThanOrEqual(1.15);
      };
      const wrapper = view.host.firstElementChild as HTMLElement;
      checkSurface(wrapper);
      // Also verify shadcn's stock neutral tokens (near-black/near-white --primary and 4.74:1 --muted-foreground).
      wrapper.style.setProperty("--background", scheme === "dark" ? "oklch(0.145 0 0)" : "oklch(1 0 0)");
      wrapper.style.setProperty("--foreground", scheme === "dark" ? "oklch(0.985 0 0)" : "oklch(0.145 0 0)");
      wrapper.style.setProperty("--primary", scheme === "dark" ? "oklch(0.922 0 0)" : "oklch(0.205 0 0)");
      wrapper.style.setProperty("--muted-foreground", scheme === "dark" ? "oklch(0.708 0 0)" : "oklch(0.556 0 0)");
      checkSurface(wrapper);
      const expectedDesc = document.createElement("span");
      expectedDesc.style.color = "color-mix(in oklab, var(--muted-foreground) 80%, var(--foreground))";
      wrapper.append(expectedDesc);
      expect(getComputedStyle(target.querySelector('[data-testid="description"]')!).color).toBe(getComputedStyle(expectedDesc).color);
      expectedDesc.remove();
    } finally {
      document.documentElement.classList.remove("dark");
    }
  });
});
