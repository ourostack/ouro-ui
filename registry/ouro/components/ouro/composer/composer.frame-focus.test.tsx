import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { TextArea } from "@/registry/ouro/components/ouro/text-field/text-area";
import { lastPress } from "@/registry/ouro/lib/ouro/last-input";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pageCss } from "@/registry/ouro/lib/ouro/testing/page-css";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

async function render(invalid?: boolean | "true", autoFocus = false, format: "plain" | "rich" = "plain") {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Composer label="Message" format={format} aria-invalid={invalid} autoFocus={autoFocus} onSend={() => {}} />));
  return {
    frame: host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!,
    box: host.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]")!,
  };
}

describe("Composer frame focus", () => {
  it("marks its frame while the text box has focus, so the frame's styles need no :has() on the focused element", async () => {
    const { frame, box } = await render();
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
    await act(async () => box.focus());
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
    await act(async () => box.blur());
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
  });

  it("marks its frame at once when it mounts with focus already in its box", async () => {
    const { frame, box } = await render(undefined, true);
    await expect.poll(() => document.activeElement === box).toBe(true);
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
  });

  it("unmarks its frame when focus moves to another composer's box", async () => {
    const first = await render();
    const second = await render();
    await act(async () => first.box.focus());
    await act(async () => second.box.focus());
    expect(first.frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
    expect(second.frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
  });

  it("marks its frame invalid while the box is marked invalid, and only then", async () => {
    const valid = await render();
    await act(async () => valid.box.focus());
    expect(valid.frame.hasAttribute("data-ouro-composer-invalid")).toBe(false);
    const invalid = await render(true);
    await act(async () => invalid.box.focus());
    expect(invalid.frame.hasAttribute("data-ouro-composer-invalid")).toBe(true);
    expect(invalid.frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
    // The string form too, as an app passing a form library's aria-invalid does.
    const written = await render("true");
    expect(written.frame.hasAttribute("data-ouro-composer-invalid")).toBe(true);
  });
});

describe("Composer frame focus ring", () => {
  it("draws the frame's ring from its focus mark for either box, with no :has() on the focused box", async () => {
    const root = document.documentElement;
    const seen = root.hasAttribute("data-ouro-input-seen");
    try {
      root.setAttribute("data-ouro-input-seen", "");
      for (const format of ["plain", "rich"] as const) {
        const { frame, box } = await render(undefined, false, format);
        expect(getComputedStyle(frame).outlineStyle, `${format} at rest`).toBe("none");
        await act(async () => box.focus());
        expect(getComputedStyle(frame).outlineStyle, `${format} with focus`).toBe("solid");
        // The box keeps its focus: only the frame's mark goes, and the ring goes with it.
        const mark = frame.getAttribute("data-ouro-composer-focused")!;
        frame.removeAttribute("data-ouro-composer-focused");
        expect(document.activeElement).toBe(box);
        expect(getComputedStyle(frame).outlineStyle, `${format} without the mark`).toBe("none");
        frame.setAttribute("data-ouro-composer-focused", mark);
        expect(frame.className).not.toContain("has-[");
      }
    } finally {
      if (!seen) root.removeAttribute("data-ouro-input-seen");
    }
    expect(pageCss()).not.toMatch(/:has\([^{]*(?:textarea|\[data-ouro-composer-editor\]):focus-visible/);
  });

  it.each([
    { format: "plain", invalid: false, input: "tracked" },
    { format: "plain", invalid: false, input: "none" },
    { format: "plain", invalid: true, input: "none" },
    { format: "plain", invalid: false, input: "press" },
    { format: "rich", invalid: false, input: "tracked" },
    { format: "rich", invalid: false, input: "none" },
    { format: "rich", invalid: true, input: "none" },
    { format: "rich", invalid: false, input: "press" },
    { format: "rich", invalid: true, input: "press" },
  ] as const)("draws one ring, in the app's colour, on a server-rendered text box before it hydrates and on its frame after: %o", async ({ format, invalid, input }) => {
    const root = document.documentElement;
    const was = root.hasAttribute("data-ouro-input-seen");
    try {
      // Without the attribute, focus came by a key or press before the scripts that track them had loaded.
      root.toggleAttribute("data-ouro-input-seen", input === "tracked");
      const composer = <Composer label="Message" format={format} aria-invalid={invalid || undefined} onSend={() => {}} />;
      const host = document.createElement("div");
      host.style.setProperty("--ouro-composer-focus-stroke", "rgb(7, 8, 9)");
      host.innerHTML = renderToString(composer);
      document.body.append(host);
      hosts.push(host);
      const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
      const served = host.querySelector("textarea")!;
      expect(getComputedStyle(served).outlineStyle, "at rest").toBe("none");
      served.focus();
      if (input === "press") {
        // The scripts have loaded and this composer has yet to hydrate when the person presses the box again.
        served.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
        expect(lastPress()).toBe("mouse");
        expect(root.hasAttribute("data-ouro-input-seen")).toBe(true);
        expect(frame.hasAttribute("data-ouro-pressed-within")).toBe(true);
      }
      expect(getComputedStyle(served).outlineStyle, "before hydration").toBe("solid");
      expect(getComputedStyle(served).outlineWidth, "before hydration").toBe("2px");
      expect(getComputedStyle(served).outlineColor, "before hydration").toBe("rgb(7, 8, 9)");
      expect(getComputedStyle(frame).outlineStyle, "the frame before hydration").toBe("none");
      // React says once that the press's marks were not in the server's HTML; anything else printed fails the test.
      const error = input === "press" ? vi.spyOn(console, "error").mockImplementation(() => {}) : undefined;
      try {
        await act(async () => void roots.push(hydrateRoot(host, composer)));
        if (error) expect(error.mock.calls.map(([message]) => message)).toEqual([expect.stringContaining("A tree hydrated but some attributes of the server rendered HTML didn't match the client properties")]);
      } finally {
        error?.mockRestore();
      }
      const box = host.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]")!;
      expect(box.matches("textarea")).toBe(format === "plain");
      await expect.poll(() => document.activeElement === box, { message: "keeps focus" }).toBe(true);
      expect(frame.getAttribute("data-ouro-composer-focused"), "the box focus started in").toBe("text");
      expect(getComputedStyle(frame).outlineStyle, "the frame once hydrated").toBe("solid");
      expect(getComputedStyle(frame).outlineWidth, "the frame once hydrated").toBe("2px");
      expect(getComputedStyle(frame).outlineColor, "the frame once hydrated").toBe("rgb(7, 8, 9)");
      expect(getComputedStyle(box).outlineWidth, "once hydrated").toBe("0px");
      // Once input is tracked, focus that comes back is named by the box it is in.
      if (format === "rich") {
        await act(async () => box.blur());
        expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
        root.toggleAttribute("data-ouro-input-seen", true);
        await act(async () => box.focus());
        expect(frame.getAttribute("data-ouro-composer-focused")).toBe("editor");
      }
    } finally {
      // An arrow key puts the keyboard back in charge, as it was before the press.
      if (input === "press") document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
      root.toggleAttribute("data-ouro-input-seen", was);
    }
  });

  it("leaves a text area an app puts in its frame looking as it does alone until it hydrates, and draws one ring for it after", async () => {
    const root = document.documentElement;
    const seen = root.hasAttribute("data-ouro-input-seen");
    try {
      root.setAttribute("data-ouro-input-seen", "");
      const app = (
        <>
          <TextArea label="Alone" />
          <Composer label="Message" context={<TextArea label="Note" />} onSend={() => {}} />
        </>
      );
      const host = document.createElement("div");
      host.innerHTML = renderToString(app);
      document.body.append(host);
      hosts.push(host);
      const [alone, note] = [...host.querySelectorAll("textarea")] as [HTMLTextAreaElement, HTMLTextAreaElement];
      const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
      const look = (box: HTMLElement) => {
        const { borderRadius, outlineStyle, outlineWidth, outlineOffset, outlineColor } = getComputedStyle(box);
        return { borderRadius, outlineStyle, outlineWidth, outlineOffset, outlineColor };
      };
      const rings = () => [note, frame].filter((box) => getComputedStyle(box).outlineStyle !== "none" && getComputedStyle(box).outlineWidth !== "0px");
      expect(look(note), "at rest").toEqual(look(alone));
      alone.focus();
      const focused = look(alone);
      expect(focused).toMatchObject({ outlineStyle: "solid", outlineWidth: "2px" });
      note.focus();
      expect(look(note), "with focus").toEqual(focused);
      expect(rings(), "before it hydrates").toEqual([note]);
      note.blur();
      await act(async () => void roots.push(hydrateRoot(host, app)));
      await act(async () => note.focus());
      expect(document.activeElement).toBe(note);
      expect(rings(), "once hydrated").toEqual([frame]);
      expect(getComputedStyle(note).borderRadius, "once hydrated").toBe(focused.borderRadius);
    } finally {
      root.toggleAttribute("data-ouro-input-seen", seen);
    }
  });

  it("names the focused box on its frame, and hides the rich frame's ring after a press by that name, with no :has() on the editor", async () => {
    const plain = await render();
    await act(async () => plain.box.focus());
    expect(plain.frame.getAttribute("data-ouro-composer-focused")).toBe("text");
    const rich = await render(undefined, false, "rich");
    expect(rich.box.hasAttribute("data-ouro-composer-editor")).toBe(true);
    await act(async () => rich.box.focus());
    expect(rich.frame.getAttribute("data-ouro-composer-focused")).toBe("editor");
    const root = document.documentElement;
    const seen = root.hasAttribute("data-ouro-input-seen");
    try {
      root.setAttribute("data-ouro-input-seen", "");
      expect(getComputedStyle(rich.frame).outlineStyle, "the keyboard's ring").toBe("solid");
      rich.frame.setAttribute("data-ouro-pressed-within", "");
      expect(getComputedStyle(rich.frame).outlineStyle, "after a press").toBe("none");
      // The editor keeps its focus: only the frame's name for the box changes, and the ring follows the name.
      rich.frame.setAttribute("data-ouro-composer-focused", "text");
      expect(getComputedStyle(rich.frame).outlineStyle, "the rule reads the frame's mark").toBe("solid");
    } finally {
      if (!seen) root.removeAttribute("data-ouro-input-seen");
    }
    // A button in the frame is neither box, so focus there takes the mark off.
    const button = rich.frame.querySelector<HTMLButtonElement>("button:not(:disabled)")!;
    await act(async () => button.focus());
    expect(document.activeElement).toBe(button);
    expect(rich.frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
    expect(pageCss()).not.toMatch(/\[data-ouro-composer-frame\][^{},]*:has\(\[data-ouro-composer-editor\]/);
  });
});

describe("Composer frame focus rules", () => {
  it("leaves the frame out of the rules that look for a focused input as its child or grandchild, which its text box never is", async () => {
    for (const format of ["plain", "rich"] as const) {
      const { frame } = await render(undefined, false, format);
      expect(frame.querySelector(":scope > :is(input, textarea), :scope > * > :is(input, textarea)"), format).toBeNull();
    }
    expect(pageCss()).not.toMatch(/:is\([^)]*\[data-ouro-composer-frame\][^)]*\)[^,{]*:has\(> (?:\* > )?:is\(input, textarea\):focus-visible\)/);
  });
});

describe("Composer shortcuts", () => {
  it("do not look up the platform while a plain key is typed, only for a key held with Meta or Control", async () => {
    const { box } = await render();
    let asked = 0;
    Object.defineProperty(navigator, "userAgentData", { configurable: true, get: () => ((asked += Number(/isApple/.test(new Error().stack ?? ""))), { platform: "macOS" }) });
    try {
      await act(async () => box.focus());
      asked = 0;
      await userEvent.keyboard("ab");
      expect(asked).toBe(0);
      await userEvent.keyboard("{Meta>}e{/Meta}");
      expect(asked).toBeGreaterThan(0);
    } finally {
      // @ts-expect-error removes the own property so the browser's own one shows again
      delete navigator.userAgentData;
    }
  });
});
