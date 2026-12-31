import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Lightbox, type LightboxImage } from "@/registry/ouro/components/ouro/lightbox/lightbox";
import { fitFrom } from "@/registry/ouro/components/ouro/lightbox/lightbox-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit: the fitted viewer.

const roots: Root[] = [];
const mounted: Element[] = [];

const picture = (width: number, height: number, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`)}`;

const images: LightboxImage[] = [
  { src: picture(900, 600, "#68a"), alt: "Two mugs on a dock", width: 900, height: 600, caption: "On the dock" },
  { src: picture(800, 600, "#ec7"), alt: "The retro board", width: 800, height: 600 },
];

async function render(fit: boolean, imgs: LightboxImage[] = images) {
  const host = document.createElement("div");
  host.style.width = "400px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Lightbox label="Photos" images={imgs} layout="mosaic" fit={fit} />));
  return host;
}

/**
 * Reports focus as Chromium 150 does: none on a control from the moment it is disabled, where later versions
 * still name it until the next frame. Returns how to undo it.
 */
function dropFocusOnDisable(): () => void {
  const read = Object.getOwnPropertyDescriptor(Document.prototype, "activeElement")!.get!;
  Object.defineProperty(document, "activeElement", {
    configurable: true,
    get() {
      const active = read.call(document) as Element | null;
      return active?.matches(":disabled") ? document.body : active;
    },
  });
  return () => void Reflect.deleteProperty(document, "activeElement");
}

/** Holds every animation frame, so what the page puts off to the next one waits. Returns how to let them run. */
function holdFrames(): () => void {
  const held = new Map<number, FrameRequestCallback>();
  let last = 1_000_000_000;
  const cancel = window.cancelAnimationFrame.bind(window);
  const request = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    held.set(++last, callback);
    return last;
  });
  const cancelled = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => void (held.delete(id) || cancel(id)));
  return () => {
    request.mockRestore();
    cancelled.mockRestore();
    for (const callback of held.values()) requestAnimationFrame(callback);
  };
}

/** Resolves once the dialog has given the viewer focus and the viewer's own turn to take it is over, two frames after it opens. */
const openingOver = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
/** A caption that moves the app's index in the frame after it is drawn, before the dialog's own callback in that frame. */
function MovingCaption({ move }: { move: () => void }) {
  useEffect(() => void requestAnimationFrame(() => flushSync(move)), [move]);
  return "On the dock";
}

const popup = () => document.querySelector<HTMLElement>('[data-ouro="dialog"]');
const headerButton = (part: string) => popup()!.querySelector<HTMLButtonElement>(`[data-ouro-lightbox-header] [data-ouro-part="${part}"]`)!;
type ArrowPart = "previous" | "next";
type View = [total: number, index: number, loop: boolean];
/** Runs the app's own code in every change, before the viewer's. */
function InEveryChange({ run }: { run: () => void }) {
  useLayoutEffect(run);
  return null;
}
/** A page the test draws again and again, as an app does. */
function appPage() {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  return (ui: ReactNode) => act(async () => root.render(ui));
}
/** An open viewer whose images, index and loop the app sets, and what the app does in each change. */
async function controlledViewer(run: () => void = () => {}) {
  const three = [...images, { ...images[0]!, alt: "The dock again" }];
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  return (...[total, index, loop]: View) =>
    act(async () =>
      root.render(
        <>
          <InEveryChange run={run} />
          <Lightbox label="Photos" images={three.slice(0, total)} open index={index} loop={loop} onOpenChange={() => {}} fit />
        </>,
      ),
    );
}
const thumbnail = (host: Element) => host.querySelector<HTMLButtonElement>('[data-ouro-part="thumbnail"]')!;
async function settled() {
  await expect
    .poll(() => Boolean(popup() && !popup()!.hasAttribute("data-starting-style") && popup()!.getAnimations().length === 0))
    .toBe(true);
}

/** Whether the controls sit 12px in from the shown picture's top and end edges, to the pixel: its edges fall between pixels. */
function onCorner(dialog: HTMLElement) {
  const shownPic = [...dialog.querySelectorAll<HTMLImageElement>("[data-ouro-lightbox-figure] > img")]
    .find((p) => {
      const r = p.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth;
    })!
    .getBoundingClientRect();
  const group = dialog.querySelector('[data-ouro-lightbox-header] [data-ouro="button-group"]')!.getBoundingClientRect();
  const end = getComputedStyle(dialog).direction === "rtl" ? group.left - shownPic.left - 12 : shownPic.right - group.right - 12;
  return { right: Math.abs(end) <= 1, top: Math.abs(group.top - shownPic.top - 12) <= 1 };
}

beforeEach(async () => {
  await page.viewport(1280, 800);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await commands.emulateMedia({ reducedMotion: "reduce" });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted.splice(0)) node.remove();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("Lightbox fit", () => {
  it.each([["removed", false], ["disabled", false], ["disabled", true]] as const)("hands independently %s caption controls to the scroller without pulling focus back (early focus drop: %s)", async (change, earlyDrop) => {
    let update: (value: boolean) => void = () => {};
    function Caption() {
      const [changed, setChanged] = useState(false);
      useLayoutEffect(() => { update = setChanged; }, []);
      return change === "removed" && changed ? null : <button disabled={changed}>Caption action</button>;
    }
    const draw = appPage();
    await draw(<Lightbox label="Photos" images={[{ ...images[0]!, caption: <Caption /> }, images[1]!]} open onOpenChange={() => {}} fit />);
    await settled();
    await openingOver();
    const button = popup()!.querySelector<HTMLButtonElement>("figcaption button")!;
    button.focus();
    const restore = earlyDrop ? dropFocusOnDisable() : () => {};
    try {
      await act(async () => update(true));
    } finally {
      restore();
    }
    expect(document.activeElement).toBe(popup()!.querySelector("[data-ouro-carousel-viewport]"));
    await act(async () => update(false));
    const close = headerButton("close");
    close.focus();
    await act(async () => update(true));
    expect(document.activeElement).toBe(close);
    await act(async () => update(false));
    const outside = document.createElement("button");
    document.body.append(outside);
    mounted.push(outside);
    outside.focus();
    await act(async () => update(true));
    expect(document.activeElement).toBe(outside);
  });

  it("keeps the focused caption control through a focusout notification before it actually blurs", async () => {
    const draw = appPage();
    await draw(<Lightbox label="Photos" images={[{ ...images[0]!, caption: <button>Caption action</button> }, images[1]!]} open onOpenChange={() => {}} fit />);
    await settled();
    await openingOver();
    const button = popup()!.querySelector<HTMLButtonElement>("figcaption button")!;
    button.focus();
    button.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await Promise.resolve();
    button.remove();
    await expect.poll(() => document.activeElement).toBe(popup()!.querySelector("[data-ouro-carousel-viewport]"));
  });

  it("disconnects the focus observer when the viewer unmounts", async () => {
    const observe = vi.spyOn(MutationObserver.prototype, "observe");
    const draw = appPage();
    await draw(<Lightbox label="Photos" images={images} open onOpenChange={() => {}} fit />);
    const dialog = popup()!;
    const index = observe.mock.calls.findIndex(
      ([target, options]) => target === dialog && options?.attributeFilter?.length === 1 && options.attributeFilter[0] === "disabled",
    );
    expect(index).toBeGreaterThanOrEqual(0);
    const focusObserver = observe.mock.contexts[index] as MutationObserver;
    const disconnect = vi.spyOn(focusObserver, "disconnect");
    const root = roots.at(-1)!;
    await act(async () => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it.each([["button", 0], ["keyboard", 0], ["button", 1], ["keyboard", 1]] as const)(
    "reverses an in-flight fitted move by %s from image %i",
    async (input, start) => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const draw = appPage();
    await draw(<Lightbox label="Photos" images={images} open index={start} onOpenChange={() => {}} fit />);
    await settled();
    const dialog = popup()!;
    const viewport = dialog.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
    const position = () => dialog.querySelector("[data-ouro-lightbox-position]")!.textContent;
    const originalScrollTo = viewport.scrollTo.bind(viewport);
    const requests: ScrollToOptions[] = [];
    viewport.scrollTo = ((options: ScrollToOptions) => requests.push(options)) as typeof viewport.scrollTo;
    const outward = start === 0 ? "next" : "previous";
    const reverse = start === 0 ? "previous" : "next";
    const key = start === 0 ? "ArrowLeft" : "ArrowRight";
    const underway = start === 0 ? "2 of 2" : "1 of 2";
    const home = start === 0 ? "1 of 2" : "2 of 2";
    try {
      await act(async () => headerButton(outward).click());
      await expect.poll(position).toBe(underway);
      expect(requests).toHaveLength(1);
      await act(async () => {
        if (input === "button") headerButton(reverse).click();
        else viewport.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
      await expect.poll(position).toBe(home);
      expect(requests).toHaveLength(2);
    } finally {
      viewport.scrollTo = originalScrollTo;
    }
  });

  it.each([["button", 0], ["keyboard", 0], ["button", 1], ["keyboard", 1]] as const)(
    "reverses a real fitted scroll by %s from image %i",
    async (input, start) => {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
      const draw = appPage();
      await draw(<Lightbox label="Photos" images={images} open index={start} onOpenChange={() => {}} fit />);
      await settled();
      const dialog = popup()!;
      const viewport = dialog.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
      const outward = start === 0 ? "next" : "previous";
      const back = start === 0 ? "previous" : "next";
      const key = start === 0 ? "ArrowLeft" : "ArrowRight";
      const reversed = new Promise<void>((resolve) => {
        viewport.addEventListener("scroll", () => {
          flushSync(() => {
            if (input === "button") headerButton(back).click();
            else viewport.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
          });
          resolve();
        }, { once: true });
      });
      await act(async () => headerButton(outward).click());
      await reversed;
      await expect.poll(() => dialog.querySelector("[data-ouro-lightbox-position]")!.textContent).toBe(start === 0 ? "1 of 2" : "2 of 2");
      await expect.poll(() => Math.abs(viewport.scrollLeft - (start === 0 ? 0 : viewport.scrollWidth - viewport.clientWidth))).toBeLessThan(1);
    },
  );

  it.each([0, 1])("ignores arrow keys in a looping fitted viewer with %s images", async (count) => {
    const changed = vi.fn();
    const draw = appPage();
    await draw(<Lightbox label="Photos" images={images.slice(0, count)} open onOpenChange={() => {}} onIndexChange={changed} fit loop />);
    await settled();
    const viewport = popup()!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
    viewport.focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowRight}");
    expect(changed).not.toHaveBeenCalled();
    expect(viewport.scrollLeft).toBe(0);
  });

  it("draws no panel, and a press beside the image dismisses it, but not one on the image, the caption or a button", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const style = getComputedStyle(popup()!);
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.boxShadow.match(/-?[1-9]\d*(\.\d+)?px/g)).toBeNull();
    expect(popup()!.hasAttribute("data-fit")).toBe(true);
    await userEvent.click(popup()!.querySelector("img")!);
    await userEvent.click(popup()!.querySelector("figcaption")!);
    expect(popup()).not.toBeNull();
    await userEvent.click(popup()!, { position: { x: 20, y: 400 } });
    await expect.poll(popup).toBeNull();
    // The file's first viewer: it also waits for the browser to load the dialog's and carousel's code (8.7 s in WebKit on a loaded shard).
  }, 30_000);

  it("grows from the thumbnail's size, not from 0.9, and only fades with reduced motion", async () => {
    const host = await render(true);
    const small = thumbnail(host).getBoundingClientRect().width;
    await userEvent.click(thumbnail(host));
    // The dialog's code loads on the first press, so the popup mounts after the click returns.
    await expect.poll(popup).not.toBeNull();
    const scale = Number(popup()!.style.getPropertyValue("--ouro-lightbox-from-scale"));
    expect(scale).toBeGreaterThan(0.05);
    expect(scale).toBeLessThan(0.5);
    expect(scale).not.toBe(0.9);
    expect(small).toBeGreaterThan(0);
    expect(popup()!.style.transformOrigin).toBe("50% 50%");
    expect(popup()!.style.getPropertyValue("--ouro-lightbox-from-x")).toMatch(/^-?\d+px$/);
    expect(popup()!.style.getPropertyValue("--ouro-lightbox-from-y")).toMatch(/^-?\d+px$/);
    expect(popup()!.getAttribute("data-fit")).toBe("");
  });

  it("starts its entrance at the thumbnail's place, with no move from the middle of the screen before it", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const host = await render(true);
    const from = thumbnail(host).getBoundingClientRect();
    // Every frame from the press: the first motion that moves the popup, frozen at its start.
    const first = new Promise<DOMRect>((resolve) => {
      const look = () => {
        const shown = popup();
        const motion = shown?.getAnimations().filter((animation) => animation instanceof CSSTransition && animation.transitionProperty === "transform") ?? [];
        if (!shown || motion.length === 0) return void requestAnimationFrame(look);
        for (const animation of motion) {
          animation.pause();
          animation.currentTime = 0;
        }
        const box = shown.getBoundingClientRect();
        for (const animation of motion) animation.finish();
        resolve(box);
      };
      look();
    });
    await userEvent.click(thumbnail(host));
    const start = await first;
    expect(Math.abs(start.left + start.width / 2 - (from.left + from.width / 2))).toBeLessThan(4);
    expect(Math.abs(start.top + start.height / 2 - (from.top + from.height / 2))).toBeLessThan(4);
  });

  it("uses the image shown's own shape for the growth, not always the first image's", async () => {
    const wide: LightboxImage = { src: picture(2000, 100, "#111"), alt: "Wide", width: 2000, height: 100 };
    const square: LightboxImage = { src: picture(100, 100, "#222"), alt: "Square", width: 100, height: 100 };
    const opener = document.createElement("button");
    opener.type = "button";
    opener.style.position = "fixed";
    opener.style.left = "0px";
    opener.style.top = "0px";
    opener.style.width = "120px";
    opener.style.height = "80px";
    document.body.append(opener);
    mounted.push(opener);
    opener.focus();
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const onOpenChange = vi.fn();
    await act(async () => root.render(<Lightbox label="Photos" images={[square, wide]} open={false} index={1} onOpenChange={onOpenChange} fit />));
    await act(async () => root.render(<Lightbox label="Photos" images={[square, wide]} open index={1} onOpenChange={onOpenChange} fit />));
    await settled();
    const dialog = popup()!;
    const forWide = fitFrom(opener, dialog, wide);
    const forSquare = fitFrom(opener, dialog, square);
    expect(forWide.scale).not.toBe(forSquare.scale);
    expect(Number(dialog.style.getPropertyValue("--ouro-lightbox-from-scale"))).toBe(forWide.scale);
  });

  it("does not dismiss a click that was not preceded by a press beside the image", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const dialog = popup()!;
    // A click with no prior pointerdown on this popup (a programmatic click, or one whose press
    // landed elsewhere) must not read a stale or wrongly-defaulted "pressed beside" flag.
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(popup()).not.toBeNull();
    // A press beside the image, released on the image itself, is not a dismissal either.
    dialog.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    dialog.querySelector("img")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(popup()).not.toBeNull();
    // That click must have reset the "pressed beside" flag: a further click with no new press
    // beside the image must not read it as still armed from the earlier pointerdown.
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(popup()).not.toBeNull();
    // Only a click whose own press and whose own release both land beside the image closes it.
    await userEvent.click(dialog, { position: { x: 20, y: 400 } });
    await expect.poll(popup).toBeNull();
  });

  it("fits a controlled viewer from what had focus, on the first image or the index given, and wins over fullScreen", async () => {
    const opener = document.createElement("button");
    opener.textContent = "Open";
    opener.style.cssText = "width:60px;height:40px";
    document.body.append(opener);
    mounted.push(opener);
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const show = (index?: number) =>
      act(async () => root.render(<Lightbox label="Photos" images={images} open onOpenChange={() => {}} fullScreen fit {...(index === undefined ? {} : { index })} />));
    await act(async () => root.render(<Lightbox label="Photos" images={images} open={false} onOpenChange={() => {}} fit />));
    opener.focus();
    await show();
    await settled();
    expect(popup()!.hasAttribute("data-fit")).toBe(true);
    expect(popup()!.hasAttribute("data-full-screen")).toBe(false);
    expect(popup()!.style.getPropertyValue("--ouro-lightbox-from-scale")).not.toBe("");
    await act(async () => root.render(<Lightbox label="Photos" images={images} open={false} onOpenChange={() => {}} fit />));
    await expect.poll(popup).toBeNull();
    opener.focus();
    await show(1);
    await settled();
    expect(popup()!.style.getPropertyValue("--ouro-lightbox-from-scale")).not.toBe("");
  });

  it("keeps the panel and the 0.9 growth without fit", async () => {
    const host = await render(false);
    await userEvent.click(thumbnail(host));
    await settled();
    expect(popup()!.hasAttribute("data-fit")).toBe(false);
    expect(popup()!.style.getPropertyValue("--ouro-lightbox-from-scale")).toBe("");
    expect(getComputedStyle(popup()!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("hides the title from sight and puts the header buttons in one glass group, only with fit", async () => {
    // Large enough that the dialog draws it smaller than its own size, so the zoom button renders too.
    const bigImage: LightboxImage = { src: picture(2400, 1600, "#59a"), alt: "A big picture", href: "https://example.com/full.jpg" };
    const withHref = [bigImage, images[1]!];
    for (const fit of [true, false] as const) {
      const host = await render(fit, withHref);
      await userEvent.click(thumbnail(host));
      await settled();
      const dialog = popup()!;
      const fittedImg = dialog.querySelector<HTMLImageElement>("[data-ouro-lightbox-figure] > img")!;
      // The zoom button only renders once the image is measured and found larger than its fitted size.
      await expect.poll(() => fittedImg.complete && fittedImg.naturalWidth > 0).toBe(true);
      await expect.poll(() => dialog.querySelector('[data-ouro-part="zoom"]')).not.toBeNull();
      const title = dialog.querySelector<HTMLElement>("[data-ouro-dialog-title]")!;
      const original = dialog.querySelector<HTMLElement>('[data-ouro-part="original"]')!;
      const zoom = dialog.querySelector<HTMLElement>('[data-ouro-part="zoom"]')!;
      const close = dialog.querySelector<HTMLElement>('[data-ouro-part="close"]')!;
      if (fit) {
        // Named for screen readers, not drawn: the picture is the viewer.
        expect(title.closest("[data-ouro-lightbox-header] > div")!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
        expect(getComputedStyle(title).fontWeight).toBe("400");
        // One glass group holds them all, each button plain inside it.
        const group = dialog.querySelector<HTMLElement>('[data-ouro-lightbox-header] [data-ouro="button-group"]')!;
        const glass = getComputedStyle(group);
        expect(glass.backdropFilter || glass.getPropertyValue("-webkit-backdrop-filter")).toMatch(/blur/);
        for (const button of [original, zoom, close]) {
          expect(button.parentElement).toBe(group);
          expect(button.getAttribute("data-variant")).toBe("plain");
          expect(getComputedStyle(button).backgroundColor).toBe("rgba(0, 0, 0, 0)");
        }
        expect(group.lastElementChild).toBe(close);
      } else {
        expect(getComputedStyle(title).fontWeight).toBe("600");
        for (const button of [original, zoom, close]) {
          expect(button.getAttribute("data-variant")).toBe("outline");
          expect(getComputedStyle(button).borderColor).not.toBe("rgba(0, 0, 0, 0)");
        }
      }
      await userEvent.click(close);
      await expect.poll(popup).toBeNull();
    }
  });
  it("draws a picture smaller than the screen as large as fits, at its own shape, with its caption under it", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const img = popup()!.querySelector<HTMLImageElement>("[data-ouro-lightbox-figure] > img")!;
    await expect.poll(() => img.getBoundingClientRect().width).toBeGreaterThan(900);
    const pic = img.getBoundingClientRect();
    expect(pic.width / pic.height).toBeCloseTo(900 / 600, 2);
    const figure = img.parentElement!.getBoundingClientRect();
    const caption = popup()!.querySelector("figcaption")!.getBoundingClientRect();
    // Height-bound at 1280 by 800: the picture and its caption take the figure's whole height.
    expect(caption.bottom).toBeGreaterThan(figure.bottom - 2);
    expect(caption.top).toBeGreaterThan(pic.bottom);
    // With no panel behind it the caption is over the scrim, so it is the foreground colour, not the muted one.
    const probe = document.createElement("span");
    probe.className = "text-foreground";
    popup()!.append(probe);
    expect(getComputedStyle(popup()!.querySelector("figcaption")!).color).toBe(getComputedStyle(probe).color);
    probe.remove();
    expect(pic.top).toBeLessThan(figure.top + 2);
    // A picture drawn past its own size has nothing more to zoom into.
    expect(popup()!.querySelector('[data-ouro-part="zoom"]')).toBeNull();
  });

  it("draws a wide picture as wide as its figure, and again when the window narrows", async () => {
    const host = await render(true, [{ src: picture(1800, 500, "#68a"), alt: "A long shore", width: 1800, height: 500 }]);
    await userEvent.click(thumbnail(host));
    await settled();
    const img = popup()!.querySelector<HTMLImageElement>("[data-ouro-lightbox-figure] > img")!;
    // As wide as the figure, at the picture's own shape.
    const fills = () => {
      const { width, height } = img.getBoundingClientRect();
      return Math.abs(width - img.parentElement!.clientWidth) <= 1 && Math.abs(width / height - 1800 / 500) < 0.02;
    };
    await expect.poll(fills).toBe(true);
    const before = img.getBoundingClientRect().width;
    await page.viewport(900, 800);
    await expect.poll(() => img.getBoundingClientRect().width).toBeLessThan(before);
    await expect.poll(fills).toBe(true);
  });

  it("shows the position in the foreground colour on dark glass with fit, in either theme, and muted without", async () => {
    for (const fit of [true, false]) {
      const host = await render(fit);
      await userEvent.click(thumbnail(host));
      await settled();
      const probe = document.createElement("span");
      probe.className = fit ? "dark text-foreground" : "text-muted-foreground";
      popup()!.append(probe);
      if (fit) {
        const glass = getComputedStyle(popup()!.querySelector('[data-ouro-lightbox-header] [data-ouro="button-group"]')!).backgroundColor;
        expect(glass).toMatch(/^(oklab|rgba)\(0,? 0,? 0 ?[/,] ?0\.55\)$/);
      }
      expect(getComputedStyle(popup()!.querySelector("[data-ouro-lightbox-position]")!).color).toBe(getComputedStyle(probe).color);
      probe.remove();
      await userEvent.keyboard("{Escape}");
      await expect.poll(popup).toBeNull();
    }
  });

  it("keeps the controls on the shown picture's top-end corner, set in from it, after the picture changes", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const dialog = popup()!;
    const corner = () => onCorner(dialog);
    await expect.poll(corner).toEqual({ right: true, top: true });
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => dialog.querySelector("[data-ouro-lightbox-position]")!.textContent).toBe("2 of 2");
    await expect.poll(corner).toEqual({ right: true, top: true });
  });

  it("stays open for a press on the buttons' cluster that misses a button, as on the picture", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const header = popup()!.querySelector<HTMLElement>("[data-ouro-lightbox-header]")!;
    await userEvent.click(header.querySelector("[data-ouro-lightbox-position]")!);
    header.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    header.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(popup()).not.toBeNull();
  });
  it("groups Previous, the position, Next and Close as one glass control, and hides the carousel's own", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const dialog = popup()!;
    const group = dialog.querySelector<HTMLElement>('[data-ouro-lightbox-header] [data-ouro="button-group"]')!;
    const style = getComputedStyle(group);
    expect(style.backdropFilter || style.getPropertyValue("-webkit-backdrop-filter")).toMatch(/blur/);
    expect([...group.children].map((c) => c.getAttribute("data-ouro-part") ?? (c.hasAttribute("data-ouro-lightbox-position") ? "position" : "?"))).toEqual(["previous", "position", "next", "close"]);
    for (const part of ["previous", "next"]) expect(dialog.querySelector<HTMLElement>(`[data-ouro-control="carousel"][data-ouro-part="${part}"]`)!.getClientRects().length).toBe(0);
    const previous = group.querySelector<HTMLButtonElement>('[data-ouro-part="previous"]')!;
    const next = group.querySelector<HTMLButtonElement>('[data-ouro-part="next"]')!;
    // The carousel's own buttons give way, so these two stand as the scroll affordance.
    for (const control of [previous, next]) expect(control.hasAttribute("data-ouro-scroll-affordance-in-dialog")).toBe(true);
    expect(previous.disabled).toBe(true);
    await userEvent.click(next);
    await expect.poll(() => group.querySelector("[data-ouro-lightbox-position]")!.textContent).toBe("2 of 2");
    await expect.poll(() => next.disabled).toBe(true);
    // A button disabled under focus at an end hands focus to the other, never to the page.
    expect(document.activeElement).toBe(previous);
    await userEvent.click(previous);
    await expect.poll(() => group.querySelector("[data-ouro-lightbox-position]")!.textContent).toBe("1 of 2");
    expect(document.activeElement).toBe(next);
    // Focus elsewhere stays where it is.
    group.querySelector<HTMLButtonElement>('[data-ouro-part="close"]')!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(popup()).not.toBeNull();
  });

  it("hands focus on where the browser drops it as Next is disabled, and not once the person has left", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const button = headerButton;
    // The header's buttons change as a move starts and press the carousel's own, which change once it has settled.
    const arrived = (end: string) => expect.poll(() => popup()!.querySelector<HTMLButtonElement>(`[data-ouro-control="carousel"][data-ouro-part="${end}"]`)!.disabled).toBe(true);
    const restore = dropFocusOnDisable();
    try {
      await userEvent.click(button("next"));
      await expect.poll(() => button("next").disabled).toBe(true);
      expect(document.activeElement).toBe(button("previous"));
      await arrived("next");
      button("previous").blur();
      await act(async () => button("previous").click());
      await expect.poll(() => button("previous").disabled).toBe(true);
      expect(document.activeElement).not.toBe(button("next"));
      await arrived("previous");
      // A window sent to the background: the button hears a blur and stays the page's focused element.
      button("next").focus();
      await act(async () => void button("next").dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
      await act(async () => button("next").click());
      await expect.poll(() => button("next").disabled).toBe(true);
      expect(document.activeElement).toBe(button("previous"));
    } finally {
      restore();
    }
  });

  it.each<[string, ArrowPart, ArrowPart, View, View]>([
    ["the app's index reaches the end", "next", "previous", [2, 0, false], [2, 1, false]],
    ["the app removes the images after it", "next", "previous", [3, 1, false], [2, 1, false]],
    ["the app stops looping on the last image", "next", "previous", [2, 1, true], [2, 1, false]],
    ["the app stops looping on the first image", "previous", "next", [2, 0, true], [2, 0, false]],
  ])("hands focus to the header's other button when %s, and leaves it alone elsewhere", async (_, from, to, before, after) => {
    const show = await controlledViewer();
    const restore = dropFocusOnDisable();
    try {
      await show(...before);
      await settled();
      headerButton(from).focus();
      await show(...after);
      expect(headerButton(from).disabled).toBe(true);
      expect(document.activeElement).toBe(headerButton(to));
      await show(...before);
      const close = popup()!.querySelector<HTMLElement>('[data-ouro-part="close"]')!;
      close.focus();
      await show(...after);
      expect(headerButton(from).disabled).toBe(true);
      expect(document.activeElement).toBe(close);
    } finally {
      restore();
    }
  });

  it("leaves focus where the app put it in the same change that disables a header button", async () => {
    const target: { to?: HTMLElement } = {};
    const show = await controlledViewer(() => target.to?.focus());
    await show(2, 1, true);
    await settled();
    headerButton("next").focus();
    const to = headerButton("close");
    target.to = to;
    await show(2, 1, false);
    expect(headerButton("next").disabled).toBe(true);
    expect(document.activeElement).toBe(to);
  });

  it("keeps focus in the viewer when the app leaves one image and the focused button goes", async () => {
    const show = await controlledViewer();
    await show(2, 0, false);
    await settled();
    headerButton("next").focus();
    await show(1, 0, false);
    expect(headerButton("next")).toBeNull();
    // The first button left, at once: the dialog itself takes focus only where the browser reports the removal.
    expect(document.activeElement).toBe(popup()!.querySelector("[data-ouro-lightbox-header] button:enabled"));
  });

  it.each<["disables" | "removes", ReactNode]>([
    ["disables", <button key="delete" disabled>Delete</button>],
    ["removes", undefined],
  ])("gives focus to the scroller when the app %s the caption's button that had it, and leaves Close alone", async (_, after) => {
    const draw = appPage();
    const show = (caption: ReactNode) => draw(<Lightbox label="Photos" images={[{ ...images[0]!, caption }, images[1]!]} open onOpenChange={() => {}} />);
    const before = <button key="delete">Delete</button>;
    const button = () => [...popup()!.querySelectorAll("button")].find((control) => control.textContent === "Delete")!;
    const restore = dropFocusOnDisable();
    try {
      await show(before);
      await settled();
      button().focus();
      expect(document.activeElement).toBe(button());
      await show(after);
      expect(document.activeElement).toBe(popup()!.querySelector("[data-ouro-carousel-viewport]"));
      await show(before);
      headerButton("close").focus();
      await show(after);
      expect(document.activeElement).toBe(headerButton("close"));
    } finally {
      restore();
    }
  });

  it.each([false, true])("keeps focus in the header when fit changes from %s and draws the focused button again", async (fit) => {
    const draw = appPage();
    const show = (value: boolean) => draw(<Lightbox label="Photos" images={images} open onOpenChange={() => {}} fit={value} />);
    await show(fit);
    await settled();
    headerButton("close").focus();
    await show(!fit);
    expect(document.activeElement).toBe(popup()!.querySelector("[data-ouro-lightbox-header] button:enabled"));
  });

  it("leaves focus outside the viewer when the app's index moves it, and gives the new scroller what the old one had", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    mounted.push(outside);
    const target: { to?: HTMLElement } = {};
    const show = await controlledViewer(() => target.to?.focus());
    const scroller = () => popup()!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
    await show(3, 0, false);
    await settled();
    await openingOver();
    const first = scroller();
    first.focus();
    await show(3, 2, false);
    expect(first.isConnected).toBe(false);
    expect(document.activeElement).toBe(scroller());
    target.to = outside;
    await show(3, 0, false);
    expect(document.activeElement).toBe(outside);
    delete target.to;
    await show(3, 2, false);
    expect(document.activeElement).toBe(outside);
    outside.blur();
    await show(3, 0, false);
    expect(document.activeElement).toBe(document.body);
  });

  it.each<["keeps focus" | "is removed" | "loses focus to another control"]>([["keeps focus"], ["is removed"], ["loses focus to another control"]])(
    "gives focus to the scroller drawn when the app's index moves in the frame the viewer opens in, unless the person has moved on: its opener %s",
    async (then) => {
      const [opener, other] = [0, 1].map(() => {
        const button = document.createElement("button");
        document.body.append(button);
        mounted.push(button);
        return button;
      }) as [HTMLButtonElement, HTMLButtonElement];
      const show = await controlledViewer();
      const scroller = () => popup()!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
      opener.focus();
      const release = holdFrames();
      try {
        await show(3, 0, false);
        const first = scroller();
        expect(document.activeElement).toBe(opener);
        if (then === "is removed") opener.remove();
        if (then === "loses focus to another control") other.focus();
        await show(3, 2, false);
        expect(first.isConnected).toBe(false);
        expect(document.activeElement).toBe(then === "loses focus to another control" ? other : scroller());
      } finally {
        release();
      }
      await settled();
      await openingOver();
      expect(document.activeElement).toBe(then === "loses focus to another control" ? other : scroller());
      if (then !== "loses focus to another control") return;
      // The viewer's turn to take focus is over, so even its opener and the page keep it.
      opener.focus();
      await show(3, 1, false);
      expect(document.activeElement).toBe(opener);
      opener.blur();
      await show(3, 0, false);
      expect(document.activeElement).toBe(document.body);
    },
  );

  it("gives focus to the scroller drawn when the app's index moves earlier in the frame that gives the viewer focus", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    mounted.push(opener);
    function App() {
      const [index, setIndex] = useState(0);
      const move = useCallback(() => setIndex(1), []);
      return <Lightbox label="Photos" images={[{ ...images[0]!, caption: <MovingCaption move={move} /> }, images[1]!]} open index={index} onOpenChange={() => {}} fit />;
    }
    const scroller = () => popup()!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
    const draw = appPage();
    opener.focus();
    const release = holdFrames();
    let first: HTMLElement;
    try {
      await draw(<App />);
      first = scroller();
      expect(document.activeElement).toBe(opener);
    } finally {
      release();
    }
    await openingOver();
    expect(first.isConnected).toBe(false);
    expect(document.activeElement).toBe(scroller());
  });

  it("leaves focus on the button that opened two viewers when the index of the one that never had focus changes", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    mounted.push(opener);
    const draw = appPage();
    const show = (first: number) =>
      draw([first, 0].map((index, viewer) => <Lightbox key={viewer} label={`Photos ${viewer}`} images={images} open index={index} onOpenChange={() => {}} fit />));
    const scrollers = () => [...document.querySelectorAll<HTMLElement>("[data-ouro-carousel-viewport]")];
    opener.focus();
    await show(0);
    await settled();
    await expect.poll(() => document.activeElement === scrollers()[1]).toBe(true);
    await openingOver();
    const before = scrollers()[0]!;
    opener.focus();
    await show(1);
    expect(before.isConnected).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it.each([0, 1])("keeps focus in the viewer that lost it when two are open and viewer %i's Next is disabled", async (losing) => {
    const draw = appPage();
    const show = (loop: boolean) =>
      draw([0, 1].map((viewer) => <Lightbox key={viewer} label={`Photos ${viewer}`} images={images} open index={1} loop={viewer !== losing || loop} onOpenChange={() => {}} fit />));
    const part = (name: ArrowPart) => document.querySelectorAll<HTMLElement>('[data-ouro="dialog"]')[losing]!.querySelector<HTMLButtonElement>(`[data-ouro-lightbox-header] [data-ouro-part="${name}"]`)!;
    const restore = dropFocusOnDisable();
    try {
      await show(true);
      await settled();
      // The page focuses one scroller a frame after the viewers open, whichever opened last.
      await expect.poll(() => document.activeElement?.matches("[data-ouro-carousel-viewport]")).toBe(true);
      part("next").focus();
      expect(document.activeElement).toBe(part("next"));
      await show(false);
      expect(part("next").disabled).toBe(true);
      expect(document.activeElement).toBe(part("previous"));
    } finally {
      restore();
    }
  });

  it("rounds the picture with the large squircle, not the thumbnail's small one", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const img = popup()!.querySelector<HTMLElement>("[data-ouro-lightbox-figure] > img")!;
    const probe = document.createElement("div");
    probe.style.borderRadius = "var(--radius-ouro-2xl)";
    document.body.append(probe);
    mounted.push(probe);
    expect(getComputedStyle(img).borderTopLeftRadius).toBe(getComputedStyle(probe).borderTopLeftRadius);
    expect(Number.parseFloat(getComputedStyle(img).borderTopLeftRadius)).toBeGreaterThan(Number.parseFloat(getComputedStyle(thumbnail(host)).borderTopLeftRadius || "0"));
  });
  it("sizes the picture as the viewer opens, before the browser draws it, and not until its shape is known", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    // Pictures that never load, given only a width or only a height: their shape is not known.
    const broken = "data:image/png;base64,AAAA";
    const unknown: LightboxImage[] = [
      { src: broken, alt: "Wide only", width: 900 },
      { src: broken, alt: "Tall only", height: 600 },
    ];
    for (const list of [images, unknown]) {
      await act(async () => root.render(<Lightbox label="Photos" images={list} open={false} onOpenChange={() => {}} fit />));
      await act(async () => root.render(<Lightbox label="Photos" images={list} open onOpenChange={() => {}} fit />));
      const pics = [...popup()!.querySelectorAll<HTMLImageElement>("[data-ouro-lightbox-figure] > img")];
      if (list === images) {
        // In the same task as the viewer opened: the controls are placed before any observer runs.
        expect(onCorner(popup()!)).toEqual({ right: true, top: true });
      } else {
        await settled();
        for (const pic of pics) expect([pic.style.width, pic.style.height]).toEqual(["", ""]);
        // Given its whole shape while open, the picture is sized from it.
        const known = unknown.map((image) => ({ ...image, width: 900, height: 600 }));
        await act(async () => root.render(<Lightbox label="Photos" images={known} open onOpenChange={() => {}} fit />));
        await expect.poll(() => pics[0]!.style.width).not.toBe("");
      }
      await act(async () => root.render(<Lightbox label="Photos" images={list} open={false} onOpenChange={() => {}} fit />));
      await expect.poll(popup).toBeNull();
    }
  });

  it("fills a picture given without its size once it loads, with the controls on its corner", async () => {
    const host = await render(true, images.map(({ src, alt }) => ({ src, alt })));
    await userEvent.click(thumbnail(host));
    await settled();
    const dialog = popup()!;
    const img = dialog.querySelector<HTMLImageElement>("[data-ouro-lightbox-figure] > img")!;
    await expect.poll(() => img.getBoundingClientRect().width).toBeGreaterThan(900);
    const pic = img.getBoundingClientRect();
    expect(pic.width / pic.height).toBeCloseTo(900 / 600, 2);
    await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
    // A shape that arrives after the viewer opened, as a picture over the network does: it fits again, and the controls follow.
    img.src = picture(600, 900, "#abc");
    await expect.poll(() => img.getBoundingClientRect().width / img.getBoundingClientRect().height).toBeCloseTo(600 / 900, 2);
    await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
  });

  it("keeps the controls on the picture's corner as the viewer grows from the thumbnail and as the window changes size", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const dialog = popup()!;
    await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
    // Wider, at the same height: the picture keeps its size and moves, and the controls with it, placed in the viewer's
    // own pixels while it is drawn at half its size, as it is partway through growing from the thumbnail.
    const header = dialog.querySelector<HTMLElement>("[data-ouro-lightbox-header]")!;
    const before = getComputedStyle(header).insetInlineEnd;
    dialog.style.scale = "0.5";
    await page.viewport(1500, 800);
    await expect.poll(() => getComputedStyle(header).insetInlineEnd).not.toBe(before);
    dialog.style.scale = "";
    expect(onCorner(dialog)).toEqual({ right: true, top: true });
  });

  it.skipIf(!CSS.supports("(anchor-scope: --ouro-lightbox-viewport) and (position-anchor: --ouro-lightbox-viewport) and (top: anchor(--ouro-lightbox-picture top)) and (inset-inline-end: calc(anchor(end) + (anchor-size(width) - anchor-size(--ouro-lightbox-picture width)) / 2 + 12px))"))(
    "keeps the controls on a picture as it grows within a frame",
    async () => {
      const host = await render(true);
      await userEvent.click(thumbnail(host));
      await settled();
      const dialog = popup()!;
      const img = dialog.querySelector<HTMLImageElement>("[data-ouro-lightbox-figure] > img")!;
      const width = parseFloat(img.style.width);
      expect(width).toBeGreaterThan(16);
      img.style.width = `${width - 16}px`;
      await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
      img.style.width = `${width}px`;
      expect(onCorner(dialog)).toEqual({ right: true, top: true });
    },
  );

  it.each(["ltr", "rtl"])("keeps the controls centered when a resized picture moves back into its slide, %s", async (direction) => {
    document.documentElement.dir = direction;
    try {
      const host = await render(true);
      await userEvent.click(thumbnail(host));
      await settled();
      const dialog = popup()!;
      const viewport = dialog.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
      const img = dialog.querySelector<HTMLImageElement>("[data-ouro-lightbox-figure] > img")!;
      const header = dialog.querySelector<HTMLElement>("[data-ouro-lightbox-header]")!;
      await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });

      viewport.style.scrollSnapType = "none";
      viewport.scrollLeft = direction === "rtl" ? -32 : 32;
      expect(Math.abs(viewport.scrollLeft)).toBe(32);
      const width = img.style.width;
      expect(parseFloat(width)).toBeGreaterThan(2);
      const before = getComputedStyle(header).insetInlineEnd;
      img.style.width = `${parseFloat(width) - 2}px`;
      await expect.poll(() => getComputedStyle(header).insetInlineEnd).not.toBe(before);
      const during = getComputedStyle(header).insetInlineEnd;
      img.style.width = width;
      await expect.poll(() => getComputedStyle(header).insetInlineEnd).not.toBe(during);
      viewport.scrollLeft = 0;
      await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
    } finally {
      document.documentElement.dir = "";
    }
  });

  it.each(["ltr", "rtl"])("keeps the controls on a picture whose stage is off centre, %s", async (direction) => {
    document.documentElement.dir = direction;
    try {
      const host = await render(true);
      await userEvent.click(thumbnail(host));
      await settled();
      const dialog = popup()!;
      const viewport = dialog.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
      const stage = viewport.closest<HTMLElement>('[data-ouro="carousel"]')!;
      const img = dialog.querySelector<HTMLImageElement>("[data-ouro-lightbox-figure] > img")!;
      const header = dialog.querySelector<HTMLElement>("[data-ouro-lightbox-header]")!;
      stage.style.paddingInlineStart = "48px";
      stage.style.paddingInlineEnd = "8px";
      await expect.poll(() => {
        const pic = img.getBoundingClientRect();
        const box = dialog.getBoundingClientRect();
        return Math.abs((pic.left + pic.right - box.left - box.right) / 2);
      }).toBeGreaterThan(10);
      await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
      const before = getComputedStyle(header).insetInlineEnd;
      img.style.width = `${parseFloat(img.style.width) - 2}px`;
      await expect.poll(() => getComputedStyle(header).insetInlineEnd).not.toBe(before);
      await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
    } finally {
      document.documentElement.dir = "";
    }
  });

  it("keeps the controls on the picture where CSS has no supports method", async () => {
    const supports = Object.getOwnPropertyDescriptor(CSS, "supports")!;
    Object.defineProperty(CSS, "supports", { value: undefined, configurable: true });
    try {
      const host = await render(true);
      await userEvent.click(thumbnail(host));
      await settled();
      expect(popup()!.querySelector<HTMLElement>("[data-ouro-lightbox-header]")!.style.top).not.toBe("");
    } finally {
      Object.defineProperty(CSS, "supports", supports);
    }
  });

  it("keeps the controls on the picture without CSS anchor positioning", async () => {
    const supports = CSS.supports.bind(CSS);
    vi.spyOn(CSS, "supports").mockImplementation(((condition: string, value?: string) =>
      condition.includes("anchor-scope: --ouro-lightbox-viewport") ? false :
        value === undefined ? supports(condition) : supports(condition, value)) as typeof CSS.supports);
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const dialog = popup()!;
    expect(dialog.querySelector<HTMLElement>("[data-ouro-lightbox-header]")!.style.top).not.toBe("");
    await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
  });

  it("keeps the fitted viewer usable when its last image is removed without CSS anchors", async () => {
    const supports = CSS.supports.bind(CSS);
    vi.spyOn(CSS, "supports").mockImplementation(((condition: string, value?: string) =>
      condition.includes("anchor-scope: --ouro-lightbox-viewport") ? false :
        value === undefined ? supports(condition) : supports(condition, value)) as typeof CSS.supports);
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const root = roots.at(-1)!;
    await act(async () => root.render(<Lightbox label="Photos" images={[]} layout="mosaic" fit />));
    expect(popup()!.querySelector("[data-ouro-lightbox-figure]")).toBeNull();
    await act(async () => root.render(<Lightbox label="Photos" images={images} layout="mosaic" fit />));
    await expect.poll(() => onCorner(popup()!)).toEqual({ right: true, top: true });
  });

  it("follows the displayed picture when navigating without CSS anchor positioning", async () => {
    const supports = CSS.supports.bind(CSS);
    vi.spyOn(CSS, "supports").mockImplementation(((condition: string, value?: string) =>
      condition.includes("anchor-scope: --ouro-lightbox-viewport") ? false :
        value === undefined ? supports(condition) : supports(condition, value)) as typeof CSS.supports);
    const wide: LightboxImage = { src: picture(1600, 600, "#68a"), alt: "Wide", width: 1600, height: 600 };
    const tall: LightboxImage = { src: picture(600, 1600, "#ec7"), alt: "Tall", width: 600, height: 1600 };
    const host = await render(true, [wide, tall]);
    await userEvent.click(thumbnail(host));
    await settled();
    const dialog = popup()!;
    await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => dialog.querySelector("[data-ouro-lightbox-position]")!.textContent).toBe("2 of 2");
    await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
  });

  it("puts the controls on the picture's top-left corner right to left", async () => {
    document.documentElement.dir = "rtl";
    try {
      const host = await render(true);
      await userEvent.click(thumbnail(host));
      await settled();
      const dialog = popup()!;
      expect(getComputedStyle(dialog).direction).toBe("rtl");
      await expect.poll(() => onCorner(dialog)).toEqual({ right: true, top: true });
    } finally {
      document.documentElement.dir = "";
    }
  });

  it("points Previous's chevron back and Next's forward", async () => {
    const host = await render(true);
    await userEvent.click(thumbnail(host));
    await settled();
    const flip = (part: string) => getComputedStyle(popup()!.querySelector(`[data-ouro-control="lightbox"][data-ouro-part="${part}"] svg`)!).scale;
    expect(flip("previous")).toBe("-1 1");
    expect(flip("next")).toBe("none");
  });

  it("shows one picture with no Previous, Next or position, and opens with no pictures at all", async () => {
    const host = await render(true, images.slice(0, 1));
    await userEvent.click(thumbnail(host));
    await settled();
    const group = popup()!.querySelector<HTMLElement>('[data-ouro-lightbox-header] [data-ouro="button-group"]')!;
    expect([...group.children].map((child) => child.getAttribute("data-ouro-part"))).toEqual(["close"]);
    const empty = document.createElement("div");
    document.body.append(empty);
    mounted.push(empty);
    const root = createRoot(empty);
    roots.push(root);
    await act(async () => root.render(<Lightbox label="Photos" images={[]} open onOpenChange={() => {}} fit />));
    expect(document.querySelectorAll('[data-ouro="dialog"]').length).toBe(2);
  });
});
