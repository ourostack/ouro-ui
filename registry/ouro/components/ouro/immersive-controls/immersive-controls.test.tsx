import { useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ImmersiveControls, type ImmersiveControlsProps } from "@/registry/ouro/components/ouro/immersive-controls/immersive-controls";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { expectMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";
import { pageCss } from "@/registry/ouro/lib/ouro/testing/page-css";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    draw: (next: ReactNode) => act(async () => root.render(next)),
    /** Draws at once, without `act`, so a test sees the motion from its first frame. */
    flush: (next: ReactNode) => flushSync(() => root.render(next)),
    root: host.querySelector<HTMLElement>('[data-ouro="immersive-controls"]')!,
    content: host.querySelector<HTMLElement>('[data-slot="immersive-controls-content"]')!,
    bar: (part: "top" | "bottom") => host.querySelector<HTMLElement>(`[data-ouro-part="${part}"]`)!,
  };
}

const bars = {
  topLabel: "Photo",
  top: (
    <>
      <Button variant="glass" tone="secondary">Close</Button>
      <Button variant="glass" tone="secondary">Share</Button>
    </>
  ),
  bottomLabel: "Edit photo",
  bottom: (
    <>
      <Button variant="glass" tone="secondary">Edit</Button>
      <Button variant="glass" tone="secondary">Favourite</Button>
    </>
  ),
};
const photo = <div data-testid="photo" style={{ height: 400, background: "var(--muted)" }} />;
const shown = (presented: boolean) => (
  <ImmersiveControls presented={presented} {...bars}>
    {photo}
  </ImmersiveControls>
);

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await page.viewport(390, 844);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  await commands.emulateMedia({ reducedMotion: "no-preference", contrast: "no-preference" });
});

describe("ImmersiveControls", () => {
  it("is a group of the content, then a named toolbar at the top and one at the foot", async () => {
    const { root, content, bar } = await render(shown(true));
    expect(root.getAttribute("role")).toBe("group");
    expect(getComputedStyle(root).position).toBe("relative");
    expect([...root.children]).toEqual([content, bar("top"), bar("bottom")]);
    await expect.element(page.getByRole("toolbar", { name: "Photo", exact: true })).toBeVisible();
    await expect.element(page.getByRole("toolbar", { name: "Edit photo", exact: true })).toBeVisible();
    expect(warn).not.toHaveBeenCalled();
  });

  it("stands the bars at the screen's top and foot, spread to its sides, 16px in", async () => {
    const { bar } = await render(shown(true));
    const box = (name: string) => page.getByRole("button", { name }).element().getBoundingClientRect();
    expect(box("Close").left).toBe(16);
    expect(box("Close").top).toBe(16);
    expect(box("Share").right).toBe(document.documentElement.clientWidth - 16);
    expect(box("Edit").bottom).toBe(innerHeight - 16);
    expect(box("Favourite").right).toBe(document.documentElement.clientWidth - 16);
    for (const part of ["top", "bottom"] as const) expect(getComputedStyle(bar(part)).position).toBe("fixed");
  });

  it("never moves, scales or dims the content", async () => {
    const { content, draw } = await render(shown(true));
    const picture = content.firstElementChild!;
    const before = JSON.stringify(picture.getBoundingClientRect());
    await draw(shown(false));
    expect(JSON.stringify(picture.getBoundingClientRect())).toBe(before);
    for (let element: Element | null = picture; element !== null; element = element.parentElement) expect(getComputedStyle(element).opacity).toBe("1");
  });

  it.each(["ltr", "rtl"])("keeps physical safe-area padding with an asymmetric notch in %s", async (direction) => {
    const safeArea = document.createElement("style");
    // Test browsers have no notch; substitute its physical insets in the compiled rules.
    safeArea.textContent = pageCss()
      .replaceAll(/env\(safe-area-inset-left,\s*0px\)/g, "64px")
      .replaceAll(/env\(safe-area-inset-right,\s*0px\)/g, "32px");
    document.head.append(safeArea);
    mounted.push(safeArea);
    const { bar } = await render(<div dir={direction}>{shown(true)}</div>);
    for (const part of ["top", "bottom"] as const) {
      const style = getComputedStyle(bar(part));
      expect(style.paddingLeft).toBe("64px");
      expect(style.paddingRight).toBe("32px");
    }
  });

  it("lets a press between the controls reach the content", async () => {
    const { content } = await render(shown(true));
    expect(document.elementFromPoint(195, 32)).toBe(content.firstElementChild);
    const close = page.getByRole("button", { name: "Close" }).element();
    expect(close.contains(document.elementFromPoint(40, 36))).toBe(true);
  });

  it("lets a control turn off its own pointer events", async () => {
    const { content } = await render(
      <ImmersiveControls presented topLabel="Photo" top={<button type="button" className="pointer-events-none">Unavailable</button>}>
        {photo}
      </ImmersiveControls>,
    );
    const control = page.getByRole("button", { name: "Unavailable" }).element();
    const box = control.getBoundingClientRect();
    expect(getComputedStyle(control).pointerEvents).toBe("none");
    expect(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)).toBe(content.firstElementChild);
  });

  it("brings each control in on its own Tab stop, after the content", async () => {
    const { host } = await render(
      <ImmersiveControls presented {...bars}>
        <button type="button">Hide controls</button>
      </ImmersiveControls>,
    );
    const before = document.createElement("button");
    host.before(before);
    mounted.push(before);
    before.focus();
    for (const name of ["Hide controls", "Close", "Share", "Edit", "Favourite"]) {
      await pressTab();
      expect(document.activeElement?.textContent).toBe(name);
    }
  });

  it("takes hidden bars out of the tab order, the accessibility tree and the page's drawing", async () => {
    const { host, bar } = await render(shown(false));
    for (const part of ["top", "bottom"] as const) {
      expect(bar(part).inert).toBe(true);
      expect(bar(part).getAttribute("data-closed")).toBe("");
      expect(bar(part).hasAttribute("data-open")).toBe(false);
      expect(getComputedStyle(bar(part).firstElementChild!).visibility).toBe("hidden");
    }
    expect(page.getByRole("button").elements()).toEqual([]);
    const before = document.createElement("button");
    const after = document.createElement("button");
    host.before(before);
    host.after(after);
    mounted.push(before, after);
    before.focus();
    await pressTab();
    expect(document.activeElement).toBe(after);
  });

  it("moves focus to the content when the bar that holds it hides, and leaves focus elsewhere alone", async () => {
    for (const name of ["Share", "Edit"]) {
      const { content, draw } = await render(shown(true));
      const control = page.getByRole("button", { name }).last().element() as HTMLElement;
      control.focus();
      await draw(shown(false));
      expect(document.activeElement).toBe(content);
    }
    const outside = document.createElement("button");
    document.body.append(outside);
    mounted.push(outside);
    const { draw } = await render(shown(true));
    outside.focus();
    await draw(shown(false));
    expect(document.activeElement).toBe(outside);
  });

  const controlled = (presented: boolean, top: ReactNode) => (
    <ImmersiveControls presented={presented} top={top} topLabel="Photo">
      <button type="button" style={{ display: "none" }}>
        Not drawn
      </button>
      <button type="button" style={{ visibility: "hidden" }}>
        Not visible
      </button>
      <fieldset disabled>
        <button type="button">Not ready</button>
      </fieldset>
      <button type="button">Show controls</button>
      <button type="button">Next photo</button>
    </ImmersiveControls>
  );
  it.each([
    ["hides", () => controlled(false, bars.top)],
    ["is taken away", () => controlled(true, null)],
    ["hides and is taken away at once", () => controlled(false, null)],
  ])("moves focus to the first control in the content that takes it when the bar that holds it %s", async (_how, gone) => {
    const { draw } = await render(controlled(true, bars.top));
    (page.getByRole("button", { name: "Share" }).element() as HTMLElement).focus();
    await draw(gone());
    await expect.poll(() => document.activeElement).toBe(page.getByRole("button", { name: "Show controls" }).element());
  });

  it("moves focus to a disclosure in the content, which a keyboard reaches though it is no button", async () => {
    const view = (presented: boolean) => (
      <ImmersiveControls presented={presented} {...bars}>
        <details>
          <summary>About this photo</summary>
        </details>
      </ImmersiveControls>
    );
    const { content, draw } = await render(view(true));
    (page.getByRole("button", { name: "Share" }).element() as HTMLElement).focus();
    await draw(view(false));
    expect(document.activeElement).toBe(content.querySelector("summary"));
  });

  it("hands focus to content without scrolling, including when it has no control", async () => {
    const { draw } = await render(controlled(true, bars.top));
    const target = page.getByRole("button", { name: "Show controls" }).element() as HTMLButtonElement;
    const focus = vi.spyOn(target, "focus");
    (page.getByRole("button", { name: "Share" }).element() as HTMLElement).focus();
    await draw(controlled(false, bars.top));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });

    const empty = await render(shown(true));
    const focusContent = vi.spyOn(empty.content, "focus");
    (page.getByRole("button", { name: "Share" }).last().element() as HTMLElement).focus();
    await empty.draw(shown(false));
    expect(focusContent).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("moves focus to the content when a bar that holds it is taken away, and leaves focus elsewhere alone", async () => {
    const view = (bottom: ReactNode) => (
      <ImmersiveControls presented {...bars} bottom={bottom}>
        {photo}
      </ImmersiveControls>
    );
    const { content, draw } = await render(view(bars.bottom));
    const button = (name: string) => page.getByRole("button", { name }).element() as HTMLElement;
    button("Close").focus();
    await draw(view(null));
    expect(document.activeElement).toBe(button("Close"));
    await draw(view(bars.bottom));
    button("Edit").focus();
    await draw(view(null));
    await expect.poll(() => document.activeElement).toBe(content);
  });

  it("leaves focus where the app puts it when the app takes a bar away", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    mounted.push(outside);
    const { flush } = await render(controlled(true, bars.top));
    (page.getByRole("button", { name: "Share" }).element() as HTMLElement).focus();
    flush(controlled(true, null));
    outside.focus();
    await Promise.resolve();
    expect(document.activeElement).toBe(outside);
  });

  it("does not claim focus when an unrelated control leaves after an unfocused bar", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    const { flush } = await render(controlled(true, bars.top));
    outside.focus();
    flush(controlled(true, null));
    outside.remove();
    await Promise.resolve();
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps autofocus in a bar when it is presented", async () => {
    await render(
      <ImmersiveControls presented top={<button autoFocus>Close</button>} topLabel="Photo">
        {photo}
      </ImmersiveControls>,
    );
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Close" }).element());
  });

  it("does not take focus when it first renders hidden", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    mounted.push(outside);
    outside.focus();
    await render(shown(false));
    expect(document.activeElement).toBe(outside);
  });

  it("hides and shows from a control in the content, which keeps focus", async () => {
    function Photo() {
      const [open, setOpen] = useState(true);
      return (
        <ImmersiveControls presented={open} {...bars}>
          <button type="button" onClick={() => setOpen(!open)} style={{ display: "block", width: "100%", height: 400 }}>
            {open ? "Hide controls" : "Show controls"}
          </button>
        </ImmersiveControls>
      );
    }
    const { bar } = await render(<Photo />);
    const toggle = page.getByRole("button", { name: "Hide controls" }).element() as HTMLElement;
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(bar("top").inert).toBe(true);
    expect(document.activeElement).toBe(toggle);
    await userEvent.keyboard("{Enter}");
    expect(bar("top").inert).toBe(false);
  });

  it("renders only the bars it is given, and passes on className and ref", async () => {
    const ref = vi.fn();
    const { root, bar } = await render(
      <ImmersiveControls presented top={<Button variant="glass" tone="secondary">Close</Button>} topLabel="Photo" className="h-96" ref={ref}>
        {photo}
      </ImmersiveControls>,
    );
    expect(bar("top")).not.toBeNull();
    expect(bar("bottom")).toBeNull();
    expect(root.classList.contains("h-96")).toBe(true);
    expect(ref).toHaveBeenCalledWith(root);
  });

  it.each([null, false])("draws no bar for %s", async (nothing) => {
    const { root, content } = await render(
      <ImmersiveControls presented top={nothing} topLabel="Photo" bottom={nothing} bottomLabel="Edit photo">
        {photo}
      </ImmersiveControls>,
    );
    expect([...root.children]).toEqual([content]);
  });

  it("keeps a glass button's text at 4.5:1 over a white and a black picture, light and dark, with more contrast too", async () => {
    const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    /** The luminance of a colour drawn over a picture of one colour. */
    const luminance = (color: string, picture: string) => {
      for (const fill of [picture, color]) {
        paint.fillStyle = fill;
        paint.fillRect(0, 0, 1, 1);
      }
      const [red, green, blue] = [...paint.getImageData(0, 0, 1, 1).data].map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    };
    for (const [theme, contrast] of [["", "no-preference"], ["dark", "no-preference"], ["", "more"], ["dark", "more"]] as const) {
      await commands.emulateMedia({ contrast });
      for (const missingCard of [false, true]) {
        const { bar } = await render(<div className={theme} style={missingCard ? { "--card": "initial" } as CSSProperties : undefined}>{shown(true)}</div>);
        for (const part of ["top", "bottom"] as const) {
          const style = getComputedStyle(bar(part).querySelector("button")!);
          for (const picture of ["#ffffff", "#000000"]) {
            const [low, high] = [luminance(style.color, picture), luminance(style.backgroundColor, picture)].sort((a, b) => a - b);
            expect((high! + 0.05) / (low! + 0.05), `${theme || "light"}, contrast ${contrast}, card ${missingCard ? "missing" : "set"}, ${part} over ${picture}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  });

  it("uses the card surface, or the background fallback, when more contrast is requested", async () => {
    await commands.emulateMedia({ contrast: "more" });
    for (const missingCard of [false, true]) {
      const { root, bar } = await render(
        <div style={{ "--card": missingCard ? "initial" : "rgb(80, 80, 80)", "--background": "rgb(20, 20, 20)" } as CSSProperties}>
          {shown(true)}
        </div>,
      );
      const reference = document.createElement("div");
      reference.style.backgroundColor = "var(--card,var(--background))";
      root.append(reference);
      for (const part of ["top", "bottom"] as const) {
        expect(getComputedStyle(bar(part).querySelector("button")!).backgroundColor).toBe(getComputedStyle(reference).backgroundColor);
      }
    }
  });

  it("renders on the server in either state", () => {
    const open = renderToString(shown(true));
    expect(open).toMatch(/data-open=""/);
    expect(open).not.toMatch(/inert|data-closed=/);
    const closed = renderToString(shown(false));
    expect(closed.match(/inert=""/g)).toHaveLength(2);
    expect(closed.match(/data-closed=""/g)).toHaveLength(2);
    expect(open).toContain('data-slot="immersive-controls"');
    expect(open).toContain('tabindex="-1"');
  });
});

describe("ImmersiveControls motion", () => {
  it("slides each bar out past its own edge and back; with reduced motion it only fades", async () => {
    const { bar, flush } = await render(shown(true));
    const token = (name: string) => parseDuration(getComputedStyle(document.documentElement).getPropertyValue(name));
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const duration = token(reduced ? "--ouro-duration-fast" : "--ouro-duration-base");
      const properties: Record<string, number> = reduced ? { opacity: duration } : { opacity: duration, translate: duration };
      const both = (state: string) => Promise.all((["top", "bottom"] as const).map((part) => expectMotion(bar(part), { stem: "immersive-controls", state, properties, reduced })));
      flush(shown(false));
      await both("data-closed");
      for (const part of ["top", "bottom"] as const) {
        expect(getComputedStyle(bar(part)).opacity).toBe("0");
        await expect.poll(() => getComputedStyle(bar(part).firstElementChild!).visibility).toBe("hidden");
      }
      if (reduced) {
        expect(bar("top").getBoundingClientRect().top).toBe(0);
        expect(bar("bottom").getBoundingClientRect().bottom).toBe(innerHeight);
      } else {
        expect(bar("top").getBoundingClientRect().bottom).toBeLessThanOrEqual(0);
        expect(bar("bottom").getBoundingClientRect().top).toBeGreaterThanOrEqual(innerHeight);
      }
      flush(shown(true));
      expect(getComputedStyle(bar("top").firstElementChild!).visibility).toBe("visible");
      await both("data-open");
      for (const part of ["top", "bottom"] as const) expect(getComputedStyle(bar(part)).opacity).toBe("1");
    }
  });
});

describe("ImmersiveControls development messages", () => {
  const top = '<ImmersiveControls top={...} topLabel="Photo">';
  const bottom = '<ImmersiveControls bottom={...} bottomLabel="Edit photo">';
  it.each([
    ["topLabel", { topLabel: "" }, "topLabel is required with top; it names the bar for screen readers", top],
    ["bottomLabel", { bottomLabel: "" }, "bottomLabel is required with bottom; it names the bar for screen readers", bottom],
    ["open", { open: true }, "open is not a prop", "<ImmersiveControls presented={shown}>"],
    ["visible", { visible: true }, "visible is not a prop", "<ImmersiveControls presented={shown}>"],
    ["header", { header: "Photo" }, "header is not a prop", top],
    ["footer", { footer: "Edit" }, "footer is not a prop", bottom],
    ["an appearance class", { className: "bg-red-500" }, 'className "bg-red-500" sets appearance', null],
  ])("names the fix for %s", async (_name, extra, problem, fix) => {
    const props = { presented: true, ...bars, children: photo, ...extra } as unknown as ImmersiveControlsProps;
    const { root } = await render(<ImmersiveControls {...props} />);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]![0]);
    if (fix === null) expect(message).toBe('[ouro-ui] ImmersiveControls: "bg-red-500" sets appearance, and className is for layout only. Fix: remove "bg-red-500"; style the content you pass as children.');
    else expect(message).toBe(`[ouro-ui] ImmersiveControls: ${problem}. Fix: ${fix}.`);
    for (const attribute of ["open", "visible", "header", "footer"]) expect(root.hasAttribute(attribute)).toBe(false);
  });
});
