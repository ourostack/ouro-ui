import { Activity, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Lightbox, type LightboxImage, type LightboxProps, type LightboxWithThumbnailsProps } from "@/registry/ouro/components/ouro/lightbox/lightbox";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

// Runs in Chromium and WebKit.

const roots: Root[] = [];
let mounted: Element[] = [];

/** A flat picture of the given size, drawn inline so the tests need no network. */
const picture = (width: number, height: number, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`)}`;

const kitchen: LightboxImage[] = [
  { src: picture(1600, 1000, "#335"), alt: "The old kitchen, with dark cabinets", title: "Before", caption: "Before: dark cabinets and a narrow counter." },
  { src: picture(900, 1200, "#cba"), alt: "The new kitchen, with white cabinets", title: "After" },
  { src: picture(1800, 800, "#7a9"), alt: "The new pantry shelves", caption: "Oak shelves, floor to ceiling." },
  { src: picture(1000, 1000, "#a75"), alt: "The breakfast nook", thumbnail: picture(200, 200, "#a75") },
];

/** Eight pictures, for a viewer that opens on a late one. */
const eight: LightboxImage[] = Array.from({ length: 8 }, (_, index) => ({ src: picture(900, 600, `hsl(${index * 40} 40% 50%)`), alt: `Photo ${index + 1}` }));

async function render(node: ReactNode, width = 600) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

const lightbox = (props: Partial<LightboxWithThumbnailsProps> = {}) => <Lightbox label="Kitchen photos" images={kitchen} {...props} />;

const thumbnails = (host: Element) => [...host.querySelectorAll<HTMLButtonElement>('[data-ouro-part="thumbnail"]')];
const popup = () => document.querySelector<HTMLElement>('[data-ouro="dialog"]');
const viewport = () => popup()!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
const slides = () => [...popup()!.querySelectorAll<HTMLElement>("[data-ouro-carousel-slide]")];
// The position once the image has arrived: while the scroll is on its way the position already
// names the image chosen, marked as pending.
const position = () => {
  const counter = popup()!.querySelector("[data-ouro-lightbox-position]")!;
  return counter.hasAttribute("data-pending") ? `${counter.textContent} (on its way)` : counter.textContent;
};
const button = (name: string) => [...popup()!.querySelectorAll<HTMLElement>("button, a")].find((element) => element.getAttribute("aria-label") === name || element.textContent === name)!;

/**
 * Watches the open viewer's position counter and timestamps every DOM change to it, so a race
 * between a press and the app's own move explains itself without a rerun. `note` timestamps an
 * input the DOM alone would not show, such as a click or a rerender the app chose to do.
 */
function watchPosition() {
  const counter = popup()!.querySelector("[data-ouro-lightbox-position]")!;
  const start = performance.now();
  const elapsed = () => `+${(performance.now() - start).toFixed(0)}ms`;
  const timeline: string[] = [`${elapsed()} start: ${position()}`];
  const observer = new MutationObserver(() => timeline.push(`${elapsed()} dom: ${position()}`));
  observer.observe(counter, { attributes: true, attributeFilter: ["data-pending"], characterData: true, childList: true, subtree: true });
  return {
    note: (event: string) => timeline.push(`${elapsed()} ${event}`),
    /** Stops watching and returns the recorded timeline, oldest first. */
    stop: () => {
      observer.disconnect();
      return timeline.join("\n");
    },
  };
}

/** Runs `fn`, and on failure rethrows with the viewer's position now and `watch`'s timeline appended. */
async function withPositionEvidence<T>(watch: ReturnType<typeof watchPosition>, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const state = popup() ? `position now: ${position()}` : "viewer now: closed";
    throw new Error(`${(error as Error).message}\n\n${state}\nTimeline:\n${watch.stop()}`, { cause: error });
  }
}

/** The slide whose start edge lines up with the scroller's start edge. */
function slideInView(): number {
  const edge = viewport().getBoundingClientRect();
  return slides().findIndex((slide) => {
    const rect = slide.getBoundingClientRect();
    return getComputedStyle(viewport()).direction === "rtl" ? Math.abs(rect.right - edge.right) < 1 : Math.abs(rect.left - edge.left) < 1;
  });
}

/** Waits until the open viewer has finished its entrance. */
async function settled() {
  await expect
    .poll(() => {
      const element = popup();
      return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
    })
    .toBe(true);
}

async function openAt(host: Element, index: number) {
  await userEvent.click(thumbnails(host)[index]!);
  await settled();
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  await page.viewport(1280, 800);
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await commands.emulateMedia({ reducedMotion: "reduce" });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  document.documentElement.removeAttribute("dir");
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("Lightbox development messages", () => {
  it("names a missing label, missing images and a missing alt, each with the fix", async () => {
    await render(<Lightbox label="" images={[]} />);
    // Inline pictures: a path such as "/a.jpg" would ask an app's dev server for its index page.
    const blank = picture(1, 1, "#fff");
    await render(<Lightbox label="Photos" images={[{ src: blank, alt: "" }, { src: blank, alt: "B" }]} />);
    const messages: string[] = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(messages).toContain(
      '[ouro-ui] Lightbox: label is required; it names the thumbnails and the viewer for screen readers. Fix: <Lightbox label="Kitchen photos" images={images}>.',
    );
    expect(messages).toContain('[ouro-ui] Lightbox: there are no images. Fix: <Lightbox label="Kitchen photos" images={[{ src: "/photos/a.jpg", alt: "…" }]}>.');
    expect(messages).toContain(
      `[ouro-ui] Lightbox: images[0] has no alt; describe the image for screen readers. Fix: { src: "${blank}", alt: "The new kitchen, with white cabinets" }.`,
    );
    expect(messages.filter((message) => message.includes("has no alt"))).toHaveLength(1);
  });

  it("names slides, shadcn-style, as not a prop", async () => {
    const props = { label: "Photos", images: kitchen, slides: kitchen } as unknown as LightboxProps;
    const { host } = await render(<Lightbox {...props} />);
    expect(warn).toHaveBeenCalledWith('[ouro-ui] Lightbox: slides is not a prop. Fix: <Lightbox label="Kitchen photos" images={[{ src, alt }]}>.');
    expect(host.querySelector("[slides]")).toBeNull();
  });

  it("names an appearance class with the fix", async () => {
    await render(lightbox({ className: "bg-red-500" }));
    expect(warn).toHaveBeenCalledWith(
      '[ouro-ui] Lightbox: "bg-red-500" sets appearance, and className is for layout only. Fix: remove "bg-red-500"; Lightbox draws its own thumbnails.',
    );
  });
});

describe("Lightbox thumbnails", () => {
  it("is a named list of thumbnail buttons, each named by its image and opening a dialog, fetched as they are drawn", async () => {
    const { host } = await render(lightbox());
    const root = host.querySelector('[data-ouro="lightbox"]')!;
    const list = root.querySelector("ul")!;
    expect(list.getAttribute("role")).toBe("list");
    expect(list.getAttribute("aria-label")).toBe("Kitchen photos");
    const buttons = thumbnails(host);
    expect(buttons).toHaveLength(4);
    for (const thumbnail of buttons) {
      expect(thumbnail.type).toBe("button");
      expect(thumbnail.getAttribute("aria-haspopup")).toBe("dialog");
      expect(thumbnail.getAttribute("data-ouro-control")).toBe("lightbox");
    }
    const images = buttons.map((thumbnail) => thumbnail.querySelector("img")!);
    expect(images.map((image) => image.alt)).toEqual(kitchen.map((image) => image.alt));
    // The thumbnail file when there is one, else the image itself.
    expect(images[0]!.getAttribute("src")).toBe(kitchen[0]!.src);
    expect(images[3]!.getAttribute("src")).toBe(kitchen[3]!.thumbnail);
    // Fetched as they are drawn, not as they near the screen.
    for (const image of images) expect(image.hasAttribute("loading")).toBe(false);
    expect(popup()).toBeNull();
  });

  it("zooms a thumbnail's picture on hover over the fast duration, as a grid people hover again and again should", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host } = await render(lightbox());
    const fast = getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast");
    for (const thumbnail of thumbnails(host)) expect(getComputedStyle(thumbnail.querySelector("img")!).transitionDuration).toBe(`${parseFloat(fast) / 1000}s`);
  });

  it("lays the thumbnails out in as many columns of at least 8rem as fit", async () => {
    const wide = await render(lightbox(), 600);
    const narrow = await render(lightbox(), 300);
    const columns = (host: Element) => getComputedStyle(host.querySelector("ul")!).gridTemplateColumns.split(" ").length;
    // 600px holds four columns of 128px with three 12px gaps; 300px holds two.
    expect(columns(wide.host)).toBe(4);
    expect(columns(narrow.host)).toBe(2);
    const thumbnail = thumbnails(narrow.host)[0]!.getBoundingClientRect();
    expect(thumbnail.width).toBeGreaterThanOrEqual(128);
    expect(thumbnail.width / thumbnail.height).toBeCloseTo(4 / 3, 1);
  });

  it("draws thumbnails edge to edge, with no hairline, when framed is false", async () => {
    const framed = await render(lightbox());
    const frameless = await render(lightbox({ framed: false }));
    const framedThumbnail = thumbnails(framed.host)[0]!;
    const framelessThumbnail = thumbnails(frameless.host)[0]!;
    expect(framedThumbnail.className).toContain("border-border");
    expect(framedThumbnail.className).toContain("rounded-ouro-lg");
    expect(framelessThumbnail.className).not.toContain("border-border");
    expect(framelessThumbnail.className).not.toContain("rounded-ouro-lg");
    expect(framelessThumbnail.className).toContain("rounded-ouro-inner");
    expect(framelessThumbnail.className).toContain("forced-colors:border");
  });

  it("takes layout classes from className", async () => {
    const { host } = await render(lightbox({ className: "mt-6 max-w-2xl" }));
    const root = host.querySelector<HTMLElement>('[data-ouro="lightbox"]')!;
    expect(root.classList.contains("mt-6")).toBe(true);
    expect(root.classList.contains("max-w-2xl")).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("renders the thumbnails on the server, and the viewer only once it opens", () => {
    const html = renderToString(lightbox());
    expect(html).toContain('data-ouro="lightbox"');
    expect(html).toContain('alt="The new pantry shelves"');
    expect(html).not.toContain("Previous image");
  });
});

describe("Lightbox thumbnails while their page is hidden", () => {
  it("frees each picture's address while hidden and puts it back when shown", async () => {
    const still = picture(10, 10, "#000");
    const stilled: LightboxImage[] = [{ ...kitchen[0]!, still }, kitchen[1]!];
    const shown = (mode: "visible" | "hidden") => (
      <OuroProvider motion="reduced">
        <Activity mode={mode}>{lightbox({ images: stilled })}</Activity>
      </OuroProvider>
    );
    const { host, rerender } = await render(shown("visible"));
    const pictures = () => [...host.querySelectorAll<HTMLImageElement>('[data-ouro-part="thumbnail"] img')];
    const addresses = pictures().map((img) => img.getAttribute("src"));
    expect(addresses.every(Boolean)).toBe(true);
    const sources = () => [...host.querySelectorAll("picture source")].map((source) => source.getAttribute("srcset"));
    const stills = sources();
    expect(stills).toContain(still);
    await rerender(shown("hidden"));
    expect(pictures().map((img) => img.hasAttribute("src"))).toEqual([false, false]);
    expect(sources().every((srcset) => srcset === null)).toBe(true);
    await rerender(shown("visible"));
    expect(pictures().map((img) => img.getAttribute("src"))).toEqual(addresses);
    expect(sources()).toEqual(stills);
  });
});

describe("Lightbox opening and closing", () => {
  it("opens on the image pressed, named by the label and the position", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 2);
    const dialog = popup()!;
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(page.getByRole("dialog", { name: "Kitchen photos, 3 of 4", exact: true }).element()).toBe(dialog);
    expect(dialog.querySelector("h2")!.textContent).toBe("Kitchen photos");
    expect(position()).toBe("3 of 4");
    expect(slideInView()).toBe(2);
    expect(slides()[2]!.querySelector("img")!.alt).toBe("The new pantry shelves");
    expect(slides()[2]!.getAttribute("aria-label")).toBe("3 of 4");
    // Focus starts on the images, so the arrow keys and a screen reader start there.
    expect(document.activeElement).toBe(viewport());
  });

  it("closes with Escape and gives focus to the thumbnail of the image last shown", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 1);
    await userEvent.click(button("Next image"));
    await expect.poll(position).toBe("3 of 4");
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(thumbnails(host)[2]);
    // Opened and closed again without a move: the thumbnail pressed.
    await openAt(host, 0);
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(thumbnails(host)[0]);
  });

  it("gives focus to the thumbnail pressed, and grows from it, even when focus was elsewhere as it opened", async () => {
    const { host } = await render(
      <>
        <button type="button">Elsewhere</button>
        {lightbox()}
      </>,
    );
    host.querySelector<HTMLButtonElement>("button")!.focus();
    // As Safari presses a button: without focusing it.
    await act(async () => thumbnails(host)[2]!.click());
    await settled();
    const rect = thumbnails(host)[2]!.getBoundingClientRect();
    const [x] = popup()!.style.transformOrigin.split(" ").map(parseFloat);
    expect(x).toBeCloseTo(rect.left + rect.width / 2 - popup()!.offsetLeft, -1);
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(thumbnails(host)[2]);
  });

  it("mounts no viewer until a thumbnail is hovered or focused, and opens with its entrance from a press with neither first", async () => {
    const { host } = await render(lightbox());
    expect(document.querySelector('[data-ouro="dialog-portal"], [role="dialog"]')).toBeNull();
    // The popup as it goes into the page: an opening viewer starts from its entrance's first style.
    const entering = new Promise<boolean>((resolve) => {
      const watch = new MutationObserver(() => {
        const element = popup();
        if (!element) return;
        watch.disconnect();
        resolve(element.hasAttribute("data-starting-style"));
      });
      watch.observe(document.body, { childList: true, subtree: true });
    });
    // As Safari presses a button: no hover, no focus.
    await act(async () => thumbnails(host)[1]!.click());
    expect(await entering).toBe(true);
    await settled();
    expect(position()).toBe("2 of 4");
  });

  it.each(["hover", "focus"] as const)("mounts the viewer closed on a thumbnail's first %s, so a press opens it in the press's own commit", async (way) => {
    const { host } = await render(lightbox());
    const thumbnail = thumbnails(host)[0]!;
    if (way === "hover") await userEvent.hover(thumbnail);
    else await act(async () => thumbnail.focus());
    // The viewer mounts closed in the commit the hover or focus makes, and is ready to open once its effects have run.
    await act(async () => {});
    expect(popup()).toBeNull();
    flushSync(() => thumbnail.click());
    expect(popup()).not.toBeNull();
    await settled();
  });

  it("closes with the close button, which sits in the viewer's frame beside the position", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 0);
    const close = button("Close");
    const header = popup()!.querySelector("[data-ouro-lightbox-header]")!;
    expect(header.contains(close)).toBe(true);
    expect(close.getAttribute("data-ouro-control")).toBe("lightbox");
    expect(close.getAttribute("data-ouro-part")).toBe("close");
    expect(close.querySelector('svg[aria-hidden="true"] path')).not.toBeNull();
    const frame = popup()!.getBoundingClientRect();
    const box = close.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(frame.top);
    expect(box.right).toBeLessThanOrEqual(frame.right);
    expect(box.top - frame.top).toBeLessThan(24);
    expect(frame.right - box.right).toBeLessThan(24);
    await userEvent.click(close);
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(thumbnails(host)[0]);
  });

  it("closes with a press outside the viewer", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 0);
    await userEvent.click(document.body, { position: { x: 6, y: 6 } });
    await expect.poll(popup).toBeNull();
  });

  it("uses the labels it is given", async () => {
    const { host } = await render(
      lightbox({
        label: "Fotos de la cocina",
        images: kitchen.map((image) => ({ ...image, href: "https://example.com/original.jpg" })),
        closeLabel: "Cerrar",
        previousLabel: "Foto anterior",
        nextLabel: "Foto siguiente",
        positionLabel: "Foto {n} de {total}",
        originalLabel: "Ver original",
      }),
    );
    await openAt(host, 1);
    expect(position()).toBe("Foto 2 de 4");
    expect(slides()[0]!.getAttribute("aria-label")).toBe("Foto 1 de 4");
    expect(button("Cerrar")).toBeTruthy();
    expect(button("Foto anterior")).toBeTruthy();
    expect(button("Foto siguiente")).toBeTruthy();
    expect(button("Ver original")).toBeTruthy();
    expect(popup()!.querySelector("[data-ouro-carousel-viewport]")!.closest("section")!.getAttribute("aria-label")).toBe("Fotos de la cocina");
  });
});

describe("Lightbox fetching", () => {
  const priorities = () => [...popup()!.querySelectorAll("[data-ouro-lightbox-image]")].map((image) => image.getAttribute("fetchpriority"));

  it("requests only the selected image and its neighbours in a large album", async () => {
    const prefix = `${location.origin}/?lightbox-fetch=`;
    const images = Array.from({ length: 40 }, (_, index) => ({
      src: `${prefix}${index}`,
      thumbnail: picture(10, 10, "#123"),
      alt: `Photo ${index + 1}`,
    }));
    const requests = () => performance.getEntriesByType("resource").filter((entry) => entry.name.startsWith(prefix));
    const requestedImages = () => [...new Set(requests().map((entry) => entry.name))];
    const { host } = await render(lightbox({ images, layout: "mosaic" }));
    await openAt(host, 3);
    expect(slides().map((slide) => slide.querySelector("img")!.getAttribute("src"))).toEqual(
      images.map((image, index) => (index >= 2 && index <= 4 ? image.src : null)),
    );
    await expect.poll(() => requestedImages().length).toBeGreaterThanOrEqual(3);
    expect(requests()[0]!.name).toBe(images[3]!.src);
    expect(requestedImages().sort()).toEqual([images[2]!.src, images[3]!.src, images[4]!.src].sort());
    expect(position()).toBe("4 of 40");
    await userEvent.click(button("Next image"));
    await expect.poll(position).toBe("5 of 40");
    await expect.poll(() => requests().some((entry) => entry.name === images[5]!.src)).toBe(true);
    expect(requestedImages()).toHaveLength(4);
  });

  it("starts a distant target's request before adding that target's neighbours", async () => {
    const prefix = `${location.origin}/?lightbox-prefetch=`;
    const images = Array.from({ length: 40 }, (_, index) => ({
      src: `${prefix}${index}`,
      thumbnail: picture(10, 10, "#123"),
      alt: `Photo ${index + 1}`,
    }));
    const requests = () => performance.getEntriesByType("resource").filter((entry) => entry.name.startsWith(prefix));
    const requestedImages = () => [...new Set(requests().map((entry) => entry.name))];
    const { host } = await render(lightbox({ images, layout: "mosaic" }));
    await openAt(host, 0);
    await expect.poll(requestedImages).toEqual([images[0]!.src, images[1]!.src]);
    vi.spyOn(viewport(), "scrollTo").mockImplementation(() => {});
    await userEvent.keyboard("{End}");
    await expect.poll(position).toBe("40 of 40 (on its way)");
    await expect.poll(() => requestedImages().slice(2)).toEqual([images[39]!.src, images[38]!.src]);
  });

  it("starts fetching the full image as its thumbnail is pressed, before the viewer opens", async () => {
    const { host } = await render(lightbox());
    const sources = vi.spyOn(HTMLImageElement.prototype, "src", "set");
    await act(async () => thumbnails(host)[3]!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" })));
    expect(sources.mock.calls).toEqual([[kitchen[3]!.src]]);
    expect(popup()).toBeNull();
    sources.mockRestore();
  });

  it("waits for a finger or pen to lift without moving, so a scroll that starts on a thumbnail fetches nothing", async () => {
    const { host } = await render(lightbox());
    const sources = vi.spyOn(HTMLImageElement.prototype, "src", "set");
    const press = (thumbnail: Element, type: string, x: number, y: number, pointerType: string) =>
      act(async () => void thumbnail.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerType, clientX: x, clientY: y })));
    const [first, second, third] = thumbnails(host);
    // A finger that comes down and lifts where it was, give or take a little, is a tap.
    await press(first!, "pointerdown", 20, 20, "touch");
    expect(sources).not.toHaveBeenCalled();
    await press(first!, "pointerup", 26, 28, "touch");
    expect(sources.mock.calls).toEqual([[kitchen[0]!.src]]);
    // One that moves further is a scroll; one the browser cancels was taken by a scroll; a lift with no press before it is neither.
    await press(second!, "pointerdown", 20, 20, "pen");
    await press(second!, "pointerup", 20, 40, "pen");
    await press(third!, "pointerdown", 20, 20, "touch");
    await act(async () => void third!.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerType: "touch" })));
    await press(third!, "pointerup", 20, 20, "touch");
    expect(sources.mock.calls).toEqual([[kitchen[0]!.src]]);
    sources.mockRestore();
  });

  it("assigns the shown image high priority and its neighbours default priority", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 1);
    expect(priorities()).toEqual([null, "high", null, "low"]);
  });

  it("counts no step around the ends without loop", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 0);
    expect(priorities()).toEqual(["high", null, "low", "low"]);
  });

  it("counts a step around the ends as a step either side with loop", async () => {
    const { host } = await render(lightbox({ loop: true }));
    await openAt(host, 0);
    expect(priorities()).toEqual(["high", null, "low", null]);
  });

  it("prefetches around the ends only with loop and follows an app-driven jump", async () => {
    const sources = () => slides().map((slide) => slide.querySelector("img")!.getAttribute("src"));
    const viewer = (index: number, loop: boolean) => <Lightbox label="Photos" images={eight} open index={index} loop={loop} onOpenChange={() => {}} />;
    const { rerender } = await render(viewer(0, false));
    await settled();
    expect(sources()).toEqual(eight.map((image, index) => index <= 1 ? image.src : null));
    await rerender(viewer(0, true));
    expect(sources()).toEqual(eight.map((image, index) => index <= 1 || index === 7 ? image.src : null));
    await rerender(viewer(5, true));
    await expect.poll(() => sources()).toEqual(eight.map((image, index) => index >= 4 && index <= 6 ? image.src : null));
    expect(position()).toBe("6 of 8");
  });
});

describe("Lightbox navigation", () => {
  it("opens on a late image of a run with its entrance running, and shows that image", async () => {
    // Motion allowed, so the viewer grows from 90% as a reader sees it.
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host } = await render(lightbox({ images: eight }));
    await openAt(host, 6);
    expect(position()).toBe("7 of 8");
    expect(slideInView()).toBe(6);
  });

  it("steps with the arrow keys from anywhere in the viewer, in reading order", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 1);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("3 of 4");
    expect(slideInView()).toBe(2);
    // From the close button too: the key steps, and focus stays where it was.
    button("Close").focus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect.poll(position).toBe("2 of 4");
    expect(slideInView()).toBe(1);
    expect(document.activeElement).toBe(button("Close"));
    await userEvent.keyboard("{ArrowLeft}");
    await expect.poll(position).toBe("1 of 4");
  });

  it("steps the other way with the arrow keys in a right-to-left page", async () => {
    document.documentElement.dir = "rtl";
    const { host } = await render(lightbox());
    await openAt(host, 1);
    await userEvent.keyboard("{ArrowLeft}");
    await expect.poll(position).toBe("3 of 4");
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("2 of 4");
    // Home and End keep their meaning: the first image and the last.
    await userEvent.keyboard("{End}");
    await expect.poll(position).toBe("4 of 4");
    expect(slideInView()).toBe(3);
    await userEvent.keyboard("{Home}");
    await expect.poll(position).toBe("1 of 4");
    expect(slideInView()).toBe(0);
  });

  it("jumps to the last image with End under OuroProvider's motion=\"reduced\", whatever the device says", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host } = await render(<OuroProvider motion="reduced">{lightbox()}</OuroProvider>);
    await openAt(host, 1);
    const scrollTo = vi.spyOn(viewport(), "scrollTo");
    await userEvent.keyboard("{End}");
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "instant" }));
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
  });

  it("glides to the last image with End under OuroProvider's motion=\"full\", whatever the device says", async () => {
    const { host } = await render(<OuroProvider motion="full">{lightbox()}</OuroProvider>);
    await openAt(host, 1);
    const scrollTo = vi.spyOn(viewport(), "scrollTo");
    await userEvent.keyboard("{End}");
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
  });

  it("goes to the first and the last image with Home and End", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 1);
    const announced = watchAnnouncements();
    // Each press asks for an instant scroll, read from the request as the glide test reads its own.
    const requested: (ScrollBehavior | undefined)[] = [];
    const scrollTo = viewport().scrollTo.bind(viewport());
    viewport().scrollTo = ((options: ScrollToOptions) => {
      requested.push(options.behavior);
      scrollTo(options);
    }) as typeof Element.prototype.scrollTo;
    await userEvent.keyboard("{End}");
    expect(requested).toEqual(["instant"]);
    // With reduced motion it jumps there at once, past the images between.
    expect(slideInView()).toBe(3);
    await expect.poll(position).toBe("4 of 4");
    await expect.poll(() => announced.count("4 of 4")).toBe(1);
    // From the close button too, and focus stays where it was.
    button("Close").focus();
    await userEvent.keyboard("{Home}");
    expect(requested).toEqual(["instant", "instant"]);
    expect(slideInView()).toBe(0);
    await expect.poll(position).toBe("1 of 4");
    expect(document.activeElement).toBe(button("Close"));
    // Each move is announced once, and the images passed on the way are not.
    await expect.poll(() => announced.count("1 of 4")).toBe(1);
    expect([announced.count("4 of 4"), announced.count("3 of 4"), announced.count("2 of 4")]).toEqual([1, 0, 0]);
    announced.stop();
  });

  it("glides to the last image with End, unless motion is reduced", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host } = await render(lightbox());
    await openAt(host, 0);
    // The glide is the browser's smooth scroll, asked for by the press: a busy runner can draw its
    // first frame after the glide's whole length, so the test reads the request, not the frames.
    const requested: (ScrollBehavior | undefined)[] = [];
    const scrollTo = viewport().scrollTo.bind(viewport());
    viewport().scrollTo = ((options: ScrollToOptions) => {
      requested.push(options.behavior);
      scrollTo(options);
    }) as typeof Element.prototype.scrollTo;
    await userEvent.keyboard("{End}");
    expect(requested).toEqual(["smooth"]);
    await expect.poll(position).toBe("4 of 4");
    expect(slideInView()).toBe(3);
  });

  it("leaves other keys, keys with a modifier and keys typed into a field alone", async () => {
    const images = [kitchen[0]!, { ...kitchen[1]!, caption: <input aria-label="Note" defaultValue="Cabinets" /> }, ...kitchen.slice(2)];
    const { host } = await render(lightbox({ images }));
    // On the second image, so a key taken for either arrow would move.
    await openAt(host, 1);
    const before = viewport().scrollLeft;
    button("Close").focus();
    await userEvent.keyboard("{ArrowUp}");
    // Dispatched rather than typed: Alt or Command with an arrow is the browser's Back and Forward.
    for (const key of ["ArrowRight", "End"]) {
      for (const modifier of ["shiftKey", "altKey", "ctrlKey", "metaKey"]) {
        const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, [modifier]: true });
        button("Close").dispatchEvent(event);
        expect(event.defaultPrevented, `${modifier} ${key}`).toBe(false);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(position()).toBe("2 of 4");
    expect(viewport().scrollLeft).toBe(before);
    // In a field in a caption, the key moves the caret.
    const field = popup()!.querySelector<HTMLInputElement>('input[aria-label="Note"]')!;
    field.focus();
    field.setSelectionRange(2, 2);
    await userEvent.keyboard("{ArrowRight}");
    expect(field.selectionStart).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(position()).toBe("2 of 4");
    expect(viewport().scrollLeft).toBe(before);
    // Home and End are the field's too, left to the browser.
    const keys: KeyboardEvent[] = [];
    const record = (event: KeyboardEvent) => keys.push(event);
    addEventListener("keydown", record, true);
    try {
      await userEvent.keyboard("{Home}{End}");
    } finally {
      removeEventListener("keydown", record, true);
    }
    expect(keys.map((event) => [event.key, event.defaultPrevented])).toEqual([
      ["Home", false],
      ["End", false],
    ]);
  });

  it("moves with Previous and Next, and stops at the ends", async () => {
    const { host } = await render(lightbox({ images: kitchen.slice(0, 2) }));
    await openAt(host, 0);
    const previous = button("Previous image") as HTMLButtonElement;
    const next = button("Next image") as HTMLButtonElement;
    expect(previous.disabled).toBe(true);
    await userEvent.click(next);
    await expect.poll(position).toBe("2 of 2");
    await expect.poll(() => next.disabled).toBe(true);
    await userEvent.keyboard("{ArrowRight}");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(position()).toBe("2 of 2");
  });

  it("goes round from the last image to the first with loop", async () => {
    const { host } = await render(lightbox({ loop: true }));
    await openAt(host, 3);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("1 of 4");
    expect(slideInView()).toBe(0);
    await userEvent.keyboard("{ArrowLeft}");
    await expect.poll(position).toBe("4 of 4");
  });
});

describe("Lightbox viewer", () => {
  it("keeps its zoom and close icons 16px at a compact --spacing", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 0);
    const icons = () => [popup()!.querySelector<SVGElement>('button[aria-label="Zoom"] svg')!, button("Close")!.querySelector<SVGElement>("svg")!].map((svg) => getComputedStyle(svg).width);
    expect(icons()).toEqual(["16px", "16px"]);
    document.documentElement.style.setProperty("--spacing", "0.2rem");
    try {
      expect(icons()).toEqual(["16px", "16px"]);
    } finally {
      document.documentElement.style.removeProperty("--spacing");
    }
  });

  it("shows the title and caption with the image, exactly as given", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 0);
    const caption = (index: number) => slides()[index]!.querySelector("figcaption");
    // The caption keeps its own prefix: nothing is added in front of it.
    expect([...caption(0)!.children].map((part) => part.textContent)).toEqual(["Before", "Before: dark cabinets and a narrow counter."]);
    expect(caption(0)!.textContent).toBe("BeforeBefore: dark cabinets and a narrow counter.");
    expect([...caption(1)!.children].map((part) => part.textContent)).toEqual(["After"]);
    expect([...caption(2)!.children].map((part) => part.textContent)).toEqual(["Oak shelves, floor to ceiling."]);
    expect(caption(3)).toBeNull();
    expect(slides()[0]!.querySelector("figure")!.contains(caption(0))).toBe(true);
  });

  it("reports each move with onIndexChange", async () => {
    const onIndexChange = vi.fn();
    const { host } = await render(lightbox({ onIndexChange }));
    await openAt(host, 1);
    expect(onIndexChange).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => onIndexChange.mock.calls).toEqual([[2]]);
  });

  it("shows the position and announces it once when it changes", async () => {
    const { host } = await render(lightbox());
    await openAt(host, 0);
    const announcements = watchAnnouncements();
    await userEvent.click(button("Next image"));
    await expect.poll(position).toBe("2 of 4");
    expect(page.getByRole("dialog", { name: "Kitchen photos, 2 of 4", exact: true }).element()).toBe(popup());
    await expect.poll(() => announcements.count("2 of 4")).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(announcements.count("2 of 4")).toBe(1);
    // The position at the top is not a live region of its own.
    expect(popup()!.querySelector("[data-ouro-lightbox-position]")!.closest("[aria-live]")).toBeNull();
    announcements.stop();
  });

  it("shows the position a key or button chose before the scroll gets there, and announces it once it does", async () => {
    const onIndexChange = vi.fn();
    const { host } = await render(lightbox({ onIndexChange }));
    await openAt(host, 0);
    const announcements = watchAnnouncements();
    const counter = popup()!.querySelector("[data-ouro-lightbox-position]")!;
    // Hold the scroll each press asks for, so the image is still on its way.
    const scroller = viewport();
    const scrollTo = scroller.scrollTo.bind(scroller);
    let held: ScrollToOptions | undefined;
    scroller.scrollTo = ((options: ScrollToOptions) => {
      held = options;
    }) as typeof scroller.scrollTo;
    await userEvent.keyboard("{ArrowRight}");
    expect(held).toBeDefined();
    // A busy runner can read the DOM before React commits the press: wait for it, not a fixed pause.
    await expect.poll(() => counter.textContent).toBe("2 of 4");
    expect(counter.getAttribute("data-pending")).toBe("");
    expect(page.getByRole("dialog", { name: "Kitchen photos, 2 of 4", exact: true }).element()).toBe(popup());
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(announcements.count("2 of 4")).toBe(0);
    // Once the image arrives: reported and announced once, and no longer pending.
    scroller.scrollTo = scrollTo;
    scroller.scrollTo(held!);
    await expect.poll(() => onIndexChange.mock.calls).toEqual([[1]]);
    await expect.poll(() => announcements.count("2 of 4")).toBe(1);
    expect(counter.textContent).toBe("2 of 4");
    expect(counter.hasAttribute("data-pending")).toBe(false);
    // The Next button and End too, and Home back to where it already is shows no pending position.
    held = undefined;
    scroller.scrollTo = ((options: ScrollToOptions) => {
      held = options;
    }) as typeof scroller.scrollTo;
    await userEvent.click(button("Next image"));
    // Same wait: a busy runner can still be behind the click when the next line runs.
    await expect.poll(() => counter.textContent).toBe("3 of 4");
    await userEvent.keyboard("{End}");
    await expect.poll(() => counter.textContent).toBe("4 of 4");
    expect(counter.hasAttribute("data-pending")).toBe(true);
    scroller.scrollTo = scrollTo;
    scroller.scrollTo(held!);
    await expect.poll(position).toBe("4 of 4");
    // Home too: the first image at once.
    scroller.scrollTo = ((options: ScrollToOptions) => {
      held = options;
    }) as typeof scroller.scrollTo;
    await userEvent.keyboard("{Home}");
    await expect.poll(() => counter.textContent).toBe("1 of 4");
    expect(counter.hasAttribute("data-pending")).toBe(true);
    scroller.scrollTo = scrollTo;
    scroller.scrollTo(held!);
    await expect.poll(position).toBe("1 of 4");
    announcements.stop();
  });

  it("keeps a chosen position within the images left when the app removes some", async () => {
    const { host, rerender } = await render(lightbox());
    await openAt(host, 0);
    const scroller = viewport();
    scroller.scrollTo = (() => {}) as typeof scroller.scrollTo;
    await userEvent.keyboard("{End}");
    const counter = popup()!.querySelector("[data-ouro-lightbox-position]")!;
    expect(counter.textContent).toBe("4 of 4");
    await rerender(lightbox({ images: kitchen.slice(0, 2) }));
    expect(counter.textContent).toBe("2 of 2");
  });

  it("links to the image's original in a new tab, only when it has one", async () => {
    const images = kitchen.map((image, index) => (index === 1 ? { ...image, href: "https://example.com/after.jpg" } : image));
    const { host } = await render(lightbox({ images }));
    await openAt(host, 0);
    expect(button("Open original")).toBeUndefined();
    await userEvent.click(button("Next image"));
    await expect.poll(position).toBe("2 of 4");
    const link = button("Open original") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.href).toBe("https://example.com/after.jpg");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    expect(link.getAttribute("data-ouro-control")).toBe("lightbox");
    expect(link.getAttribute("data-ouro-part")).toBe("original");
    // An icon says it opens elsewhere; below 640px it shows alone, and the text still names the link.
    expect(link.querySelector('svg[aria-hidden="true"] path')).not.toBeNull();
    expect(link.querySelector("span.max-sm\\:sr-only")!.textContent).toBe("Open original");
  });

  it("keeps working when the app removes images while the viewer is open", async () => {
    const { host, rerender } = await render(lightbox({ images: kitchen.map((image) => ({ ...image, href: image.src })) }));
    await openAt(host, 3);
    expect(position()).toBe("4 of 4");
    await rerender(lightbox({ images: kitchen.slice(0, 2).map((image) => ({ ...image, href: image.src })) }));
    expect(position()).toBe("2 of 2");
    expect(button("Open original")).toBeTruthy();
    await rerender(lightbox({ images: [] }));
    expect(popup()!.querySelector("[data-ouro-lightbox-position]")).toBeNull();
    expect(button("Open original")).toBeUndefined();
    // Home and End with no image to go to change nothing.
    for (const key of ["Home", "End"]) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      await act(async () => button("Close").dispatchEvent(event));
      expect(event.defaultPrevented).toBe(true);
    }
    expect(popup()!.querySelector("[data-ouro-lightbox-position]")).toBeNull();
  });

  it("shows no position, Previous or Next for one image", async () => {
    const onIndexChange = vi.fn();
    const { host, rerender } = await render(lightbox({ images: kitchen.slice(0, 1), onIndexChange }));
    await openAt(host, 0);
    expect(popup()!.querySelector("[data-ouro-lightbox-position]")).toBeNull();
    expect(page.getByRole("dialog", { name: "Kitchen photos", exact: true }).element()).toBe(popup());
    for (const name of ["Previous image", "Next image"]) expect(button(name).getClientRects()).toHaveLength(0);
    // The arrow keys still go nowhere, quietly.
    viewport().focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("{ArrowLeft}");
    expect(slideInView()).toBe(0);
    expect(onIndexChange).not.toHaveBeenCalled();
    // A second image brings them back.
    await rerender(lightbox({ images: kitchen.slice(0, 2), onIndexChange }));
    expect(position()).toBe("1 of 2");
    expect(page.getByRole("dialog", { name: "Kitchen photos, 1 of 2", exact: true }).element()).toBe(popup());
    expect(button("Next image").getClientRects()).toHaveLength(1);
  });

  it("fits the image to the screen, uncropped, with the caption right under it, on a phone and on a desktop", async () => {
    for (const [width, height] of [
      [390, 844],
      [1280, 800],
    ] as const) {
      await page.viewport(width, height);
      const { host } = await render(lightbox({ images: [{ src: picture(900, 1600, "#335"), alt: "A tall photo", caption: "Tall" }, ...kitchen] }), width - 32);
        // A tall picture and a wide one.
      for (const index of [0, 3]) {
        await openAt(host, index);
        const frame = popup()!.getBoundingClientRect();
        expect(frame.width).toBeLessThanOrEqual(width);
        expect(frame.height).toBeLessThanOrEqual(height);
        const image = slides()[index]!.querySelector("img")!;
        await expect.poll(() => image.complete && image.naturalWidth > 0).toBe(true);
        const box = image.getBoundingClientRect();
        // Inside the viewer, and at the picture's own shape: nothing is cropped or stretched.
        expect(box.top).toBeGreaterThanOrEqual(frame.top);
        expect(box.bottom).toBeLessThanOrEqual(frame.bottom);
        expect(box.width).toBeLessThanOrEqual(frame.width);
        expect(box.width / box.height).toBeCloseTo(image.naturalWidth / image.naturalHeight, 1);
        // Large: it fills the stage's width or its height.
        const stage = slides()[index]!.getBoundingClientRect();
        expect(Math.max(box.width / stage.width, box.height / stage.height)).toBeGreaterThan(0.6);
        const caption = slides()[index]!.querySelector("figcaption");
        if (caption) expect(caption.getBoundingClientRect().top - box.bottom).toBeLessThanOrEqual(13);
        await userEvent.keyboard("{Escape}");
        await expect.poll(popup).toBeNull();
      }
    }
  });
});

/** An app that lays out its own thumbnails and opens the viewer from them. */
function Controlled({
  onIndexChange,
  initial = 0,
  follow = true,
  returnFocus,
}: {
  onIndexChange?: (index: number) => void;
  initial?: number;
  follow?: boolean;
  returnFocus?: (index: number) => HTMLElement | null | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(initial);
  return (
    <>
      {kitchen.slice(0, 2).map((image, position) => (
        <button
          key={position}
          type="button"
          onClick={() => {
            setIndex(position);
            setOpen(true);
          }}
        >
          {image.alt}
        </button>
      ))}
      <button type="button" data-testid="first" onClick={() => setIndex(0)}>
        First
      </button>
      <Lightbox
        label="Kitchen photos"
        images={kitchen}
        open={open}
        index={index}
        onOpenChange={setOpen}
        onIndexChange={(next) => {
          onIndexChange?.(next);
          if (follow) setIndex(next);
        }}
        returnFocus={returnFocus}
      />
    </>
  );
}

describe("Lightbox controlled", () => {
  it("draws no thumbnails, and opens on index when open", async () => {
    const onOpenChange = vi.fn();
    const { host, rerender } = await render(<Lightbox label="Kitchen photos" images={kitchen} open={false} index={2} onOpenChange={onOpenChange} />);
    expect(host.children).toHaveLength(0);
    expect(popup()).toBeNull();
    await rerender(<Lightbox label="Kitchen photos" images={kitchen} open index={2} onOpenChange={onOpenChange} />);
    await settled();
    expect(position()).toBe("3 of 4");
    expect(slideInView()).toBe(2);
    expect(page.getByRole("dialog", { name: "Kitchen photos, 3 of 4", exact: true }).element()).toBe(popup());
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // The app owns open: the viewer stays until it changes.
    expect(popup()).not.toBeNull();
  });

  it("drops a position chosen before the app moves the viewer to another image", async () => {
    const images = kitchen;
    const { rerender } = await render(<Lightbox label="Kitchen photos" images={images} open index={0} onOpenChange={() => {}} />);
    await settled();
    const scroller = viewport();
    scroller.scrollTo = (() => {}) as typeof scroller.scrollTo;
    const watch = watchPosition();
    await withPositionEvidence(watch, async () => {
      await userEvent.click(button("Next image"));
      watch.note("clicked Next image");
      // A busy runner can read the DOM before React commits the press: wait for it, not a fixed pause.
      await expect.poll(() => popup()!.querySelector("[data-ouro-lightbox-position]")!.hasAttribute("data-pending")).toBe(true);
      watch.note("pending now true");
      await rerender(<Lightbox label="Kitchen photos" images={images} open index={3} onOpenChange={() => {}} />);
      watch.note("app rerendered at index 3");
      // At once, before the new carousel's own scroll settles: the old choice is gone with the old carousel.
      expect(popup()!.querySelector("[data-ouro-lightbox-position]")!.textContent).toBe("4 of 4");
      await settled();
      expect(position()).toBe("4 of 4");
    });
  });

  it("keeps a chosen position pending as long as its scroll has not actually arrived, however long that takes", async () => {
    const images = kitchen;
    await render(<Lightbox label="Kitchen photos" images={images} open index={0} onOpenChange={() => {}} />);
    await settled();
    const scroller = viewport();
    // A no-op: the scroll never starts, so the only honest position is "still pending", for as long
    // as we keep watching. Regression for ourostack/ouro-ui#3377: the carousel's settle check used to
    // give up on a press after a stable ~300ms mismatch and report it arrived anyway, even though
    // nothing had moved, dropping the pending position to a guess before the viewer had actually got
    // there.
    scroller.scrollTo = (() => {}) as typeof scroller.scrollTo;
    const watch = watchPosition();
    await withPositionEvidence(watch, async () => {
      await userEvent.click(button("Next image"));
      watch.note("clicked Next image");
      // A busy runner can read the DOM before React commits the press: wait for it, not a fixed pause.
      await expect.poll(() => popup()!.querySelector("[data-ouro-lightbox-position]")!.hasAttribute("data-pending")).toBe(true);
      watch.note("pending now true");
      // Real time, not a poll: staying pending is what passes, and long enough past the old ~300ms
      // settle guess that a reintroduced bug would have cleared it by now.
      await new Promise((resolve) => setTimeout(resolve, 500));
      watch.note("waited 500ms with the scroll still never having moved");
      expect(popup()!.querySelector("[data-ouro-lightbox-position]")!.hasAttribute("data-pending")).toBe(true);
    });
  });

  it("opens on the first image without index", async () => {
    await render(<Lightbox label="Kitchen photos" images={kitchen} open onOpenChange={() => {}} />);
    await settled();
    expect(position()).toBe("1 of 4");
  });

  it("gives focus back to what had it when the viewer opened, and grows from it", async () => {
    const onIndexChange = vi.fn();
    const { host } = await render(<Controlled onIndexChange={onIndexChange} />);
    const opener = host.querySelectorAll("button")[1]!;
    opener.focus();
    await userEvent.keyboard("{Enter}");
    await settled();
    expect(position()).toBe("2 of 4");
    const dialog = popup()!;
    const rect = opener.getBoundingClientRect();
    const [x, y] = dialog.style.transformOrigin.split(" ").map(parseFloat);
    expect(x).toBeCloseTo(rect.left + rect.width / 2 - dialog.offsetLeft, -1);
    expect(y).toBeCloseTo(rect.top + rect.height / 2 - dialog.offsetTop, -1);
    const scroller = viewport();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("3 of 4");
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    // Following the user with index moves nothing: the same carousel stays.
    expect(viewport()).toBe(scroller);
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("gives focus to what returnFocus gives for the image last shown, or else back to what had it", async () => {
    const shown: number[] = [];
    let buttons: HTMLButtonElement[] = [];
    const { host } = await render(
      <Controlled
        returnFocus={(index) => {
          shown.push(index);
          return buttons[index];
        }}
      />,
    );
    buttons = [...host.querySelectorAll("button")].slice(0, 2);
    await userEvent.click(buttons[0]!);
    await settled();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("2 of 4");
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(buttons[1]);
    // The last image has no button here: focus goes back to what had it as the viewer opened.
    buttons[0]!.focus();
    await userEvent.keyboard("{Enter}");
    await settled();
    await userEvent.keyboard("{End}");
    await expect.poll(position).toBe("4 of 4");
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(buttons[0]);
    expect(shown).toEqual([1, 3]);
  });

  it("grows from the middle when it is open from the start", async () => {
    await render(<Lightbox label="Kitchen photos" images={kitchen} open index={1} onOpenChange={() => {}} />);
    await settled();
    expect(popup()!.style.transformOrigin).toBe("");
  });

  it("grows from the middle when nothing had focus as it opened", async () => {
    const { rerender } = await render(<Lightbox label="Kitchen photos" images={kitchen} open={false} index={1} onOpenChange={() => {}} />);
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    await rerender(<Lightbox label="Kitchen photos" images={kitchen} open index={1} onOpenChange={() => {}} />);
    await settled();
    expect(popup()!.style.transformOrigin).toBe("");
  });

  it("moves to an index the app sets while the viewer is open", async () => {
    const { host } = await render(<Controlled initial={1} />);
    await userEvent.click(host.querySelectorAll("button")[1]!);
    await settled();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("3 of 4");
    // The app moves it back to the first image, as a list beside the viewer might.
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="first"]')!.click());
    await expect.poll(position).toBe("1 of 4");
    expect(slideInView()).toBe(0);
    // Focus stays in the viewer, on the images, and the keys go on stepping.
    expect(document.activeElement).toBe(viewport());
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("2 of 4");
  });

  it("stays where the user went when the app does not follow onIndexChange", async () => {
    const { host } = await render(<Controlled follow={false} />);
    await userEvent.click(host.querySelectorAll("button")[0]!);
    await settled();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("2 of 4");
    // A render of the app with the old index changes nothing.
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="first"]')!.click());
    expect(position()).toBe("2 of 4");
    expect(slideInView()).toBe(1);
  });

  it("stays where the user went after the app moved it, when the app does not follow", async () => {
    const { host } = await render(<Controlled follow={false} />);
    await userEvent.click(host.querySelectorAll("button")[1]!);
    await settled();
    // The app moves the viewer to the first image, then lets the user go on alone.
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="first"]')!.click());
    await expect.poll(position).toBe("1 of 4");
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("2 of 4");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(position()).toBe("2 of 4");
    expect(slideInView()).toBe(1);
  });

  it.each([
    ["open without onOpenChange", { open: false }, "open needs onOpenChange, which closes the viewer"],
    ["index without open", { index: 1 }, "index, onOpenChange and returnFocus need open; without it Lightbox draws its own thumbnails"],
    ["onOpenChange without open", { onOpenChange: () => {} }, "index, onOpenChange and returnFocus need open; without it Lightbox draws its own thumbnails"],
    ["returnFocus without open", { returnFocus: () => null }, "index, onOpenChange and returnFocus need open; without it Lightbox draws its own thumbnails"],
    ["className with open", { open: false, onOpenChange: () => {}, className: "mt-4" }, "className lays out the thumbnails, and a Lightbox with open draws none"],
  ])("names %s, and only that, with the fix", async (_case, props, message) => {
    await render(<Lightbox {...({ label: "Photos", images: kitchen, ...props } as unknown as LightboxProps)} />);
    const messages: string[] = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    const fix =
      "className" in props
        ? '<div className="…"><Lightbox open={open} … /></div>'
        : '<Lightbox label="Kitchen photos" images={images} open={open} index={index} onOpenChange={setOpen}>';
    expect(messages).toEqual([`[ouro-ui] Lightbox: ${message}. Fix: ${fix}.`]);
  });

  it("gives correct controlled props no message, and closes nothing without onOpenChange", async () => {
    await render(<Lightbox label="Photos" images={kitchen} open={false} index={1} onOpenChange={() => {}} />);
    expect(warn).not.toHaveBeenCalled();
    await render(<Lightbox {...({ label: "Photos", images: kitchen, open: true } as unknown as LightboxProps)} />);
    await settled();
    // Without onOpenChange, Escape closes nothing and throws nothing.
    await userEvent.keyboard("{Escape}");
    expect(popup()).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(
      '[ouro-ui] Lightbox: open needs onOpenChange, which closes the viewer. Fix: <Lightbox label="Kitchen photos" images={images} open={open} index={index} onOpenChange={setOpen}>.',
    );
  });

  it("says once in development that a viewer mounted already open runs no transitions", async () => {
    // The app mounts the Lightbox on the press that opens it, as `{viewing && <Lightbox open … />}` does.
    document.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" }));
    const { rerender } = await render(<Lightbox label="Photos" images={kitchen} open index={1} onOpenChange={() => {}} />);
    await settled();
    await rerender(<Lightbox label="Photos" images={kitchen} open index={2} onOpenChange={() => {}} />);
    expect(warn.mock.calls.map((call: unknown[]) => String(call[0]))).toEqual([
      "[ouro-ui] Lightbox: mounted already open, so the viewer's open and close transitions don't run; mount it closed and change open. Fix: <Lightbox label=\"Kitchen photos\" images={images} open={open} index={index} onOpenChange={setOpen}>.",
    ]);
  });
});

describe("Lightbox motion", () => {
  it("grows from the thumbnail that opened it, and only fades with reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host } = await render(lightbox());
    const thumbnail = thumbnails(host)[2]!;
    await userEvent.click(thumbnail);
    const dialog = popup()!;
    const rect = thumbnail.getBoundingClientRect();
    const [x, y] = dialog.style.transformOrigin.split(" ").map(parseFloat);
    expect(x).toBeCloseTo(rect.left + rect.width / 2 - dialog.offsetLeft, -1);
    expect(y).toBeCloseTo(rect.top + rect.height / 2 - dialog.offsetTop, -1);
    expect(getComputedStyle(dialog).transitionProperty).toContain("transform");
    await settled();
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    // It starts at 0.9 of its size.
    const starting = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText).join("\n");
    expect(starting).toContain("scale(0.9)");

    await commands.emulateMedia({ reducedMotion: "reduce" });
    await userEvent.click(thumbnail);
    expect(getComputedStyle(popup()!).transitionProperty).toBe("opacity");
    await settled();
    await userEvent.click(button("Next image"));
    // Reduced motion jumps to the next image.
    expect(slideInView()).toBe(3);
  });
});

describe("Lightbox's thumbnails and a page scroll at the press", () => {
  // A smooth scroll begins as the press goes down, ahead of the trigger's own handlers: the press
  // stops it where it is, the release (or the key) clicks the trigger, and the dialog opens there.
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  afterEach(() => {
    document.documentElement.removeAttribute("style");
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  for (const input of ["pointer", "Enter"] as const) {
    it(`stops a smooth scroll where ${input === "pointer" ? "a press" : "Enter"} on a thumbnail found it, and opens`, async () => {
      await render(
        <div style={{ height: 5000 }}>
          <header style={{ position: "sticky", top: 0, height: 100 }}>
            {lightbox()}
          </header>
        </div>,
      );
      window.scrollTo({ top: 2000, behavior: "instant" });
      document.documentElement.style.scrollBehavior = "smooth";
      document.addEventListener(input === "pointer" ? "pointerdown" : "keydown", () => window.scrollTo({ top: 4000 }), { capture: true, once: true });
      const opener = document.querySelector<HTMLElement>('li:first-child [data-ouro-part="thumbnail"]')!;
      if (input === "pointer") {
        await commands.pointerPress({ selector: 'li:first-child [data-ouro-part="thumbnail"]', action: "down" });
        for (let index = 0; index < 10; index++) await frame();
        await commands.pointerPress({ action: "up" });
      } else {
        opener.focus({ preventScroll: true });
        await userEvent.keyboard("{Enter}");
      }
      await expect.poll(() => Boolean(popup()?.hasAttribute("data-open"))).toBe(true);
      await frame();
      await frame();
      expect(window.scrollY).toBe(2000);
    });
  }
});
