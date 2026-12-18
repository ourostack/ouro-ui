import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server, userEvent } from "vitest/browser";
import { Lightbox, type LightboxImage, type LightboxProps, type LightboxWithThumbnailsProps } from "@/registry/ouro/components/ouro/lightbox/lightbox";
import { mosaicLayout } from "@/registry/ouro/components/ouro/lightbox/lightbox-styles";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { measureTextContrast } from "@/registry/ouro/lib/ouro/testing/axe";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// Runs in Chromium and WebKit: the mosaic layout, the still frame and the full-screen viewer.

const roots: Root[] = [];
let mounted: Element[] = [];

/** A flat picture of the given size, drawn inline so the tests need no network. */
const picture = (width: number, height: number, fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`)}`;

const offsite: LightboxImage[] = [
  { src: picture(900, 600, "#68a"), alt: "Two mugs on a dock by a lake", width: 900, height: 600 },
  { src: picture(800, 600, "#ec7"), alt: "The retro board, covered in sticky notes" },
  { src: picture(900, 600, "#435"), alt: "A trail through the pines at dusk" },
  { src: picture(600, 900, "#7a6"), alt: "The team on the summit" },
  { src: picture(900, 900, "#a64"), alt: "Dinner by the fire" },
  { src: picture(900, 600, "#579"), alt: "The lake at night" },
];

async function render(node: ReactNode, width = 400) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

const mosaic = (images: readonly LightboxImage[], props: Partial<LightboxWithThumbnailsProps> = {}) => (
  <Lightbox label="Offsite photos" images={images} layout="mosaic" {...props} />
);
const thumbnails = (host: Element) => [...host.querySelectorAll<HTMLButtonElement>('[data-ouro-part="thumbnail"]')];
const list = (host: Element) => host.querySelector<HTMLElement>("ul")!;
const ratio = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return rect.width / rect.height;
};
const popup = () => document.querySelector<HTMLElement>('[data-ouro="dialog"]');
// The position once the image has arrived: while the scroll is on its way the position already
// names the image chosen, marked as pending.
const position = () => {
  const counter = popup()!.querySelector("[data-ouro-lightbox-position]")!;
  return counter.hasAttribute("data-pending") ? `${counter.textContent} (on its way)` : counter.textContent;
};

async function settled() {
  await expect
    .poll(() => {
      const element = popup();
      return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
    })
    .toBe(true);
}

// Only Chromium emulates forced colours.
const chromiumOnly = it.skipIf(server.browser !== "chromium");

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
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("Lightbox mosaic", () => {
  it("zooms a tile's picture on hover over the fast duration, as a mosaic people hover again and again should", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host } = await render(mosaic(offsite));
    const fast = getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast");
    const pictures = [...host.querySelectorAll("img")];
    expect(pictures.length).toBeGreaterThan(0);
    for (const picture of pictures) expect(getComputedStyle(picture).transitionDuration).toBe(`${parseFloat(fast) / 1000}s`);
  });

  it("draws a focused tile's ring above the count scrim", async () => {
    const { host } = await render(mosaic(offsite));
    host.style.setProperty("--ring", "rgb(255, 0, 0)");
    const tile = thumbnails(host).at(-1)!;
    await tile.querySelector("img")!.decode();
    for (const thumbnail of thumbnails(host)) {
      await pressTab();
      expect(document.activeElement).toBe(thumbnail);
    }
    const image = new Image();
    image.src = `data:image/png;base64,${await page.screenshot({ save: false, element: tile, animations: "disabled" })}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const scale = image.width / tile.getBoundingClientRect().width;
    const pixel = context.getImageData(Math.floor(scale), Math.floor(image.height / 2), 1, 1).data;
    expect([...pixel.slice(0, 3)]).toEqual([255, 0, 0]);
    expect(getComputedStyle(tile, "::after").pointerEvents).toBe("none");
    if (server.browser === "chromium") {
      await commands.emulateMedia({ forcedColors: "active" });
      try {
        const ring = getComputedStyle(tile, "::after");
        expect(ring.outlineStyle).toBe("solid");
        expect(parseFloat(ring.outlineWidth)).toBeGreaterThan(0);
      } finally {
        await commands.emulateMedia({ forcedColors: "none" });
      }
    }
  });

  it("draws edge to edge, with no hairline, when framed is false", async () => {
    const framed = await render(mosaic([offsite[0]!]));
    const frameless = await render(mosaic([offsite[0]!], { framed: false }));
    expect(list(framed.host).className).toContain("border-border");
    expect(list(framed.host).className).toContain("rounded-ouro-lg");
    expect(list(frameless.host).className).not.toContain("border-border");
    expect(list(frameless.host).className).not.toContain("rounded-ouro-lg");
    expect(list(frameless.host).className).toContain("rounded-ouro-inner");
    expect(list(frameless.host).className).toContain("forced-colors:border");
    // The card colour still fills the gaps between pictures either way.
    expect(list(frameless.host).className).toContain("bg-card");
  });

  it("is at most 25rem wide and 17.5rem tall at its shape, never wider than its column, unless the app gives it another width", async () => {
    const size = (host: Element) => {
      const rect = list(host).getBoundingClientRect();
      return [Math.round(rect.width), Math.round(rect.height)];
    };
    const shot = (width: number, height: number) => ({ src: picture(width, height, "#68a"), alt: "A screenshot", width, height });
    // A wide screenshot is 400px wide; a square and a tall picture are 280px tall; two side by side, 400 by 200.
    expect(size((await render(mosaic([shot(1600, 1000)]), 800)).host)).toEqual([400, 250]);
    expect(size((await render(mosaic([shot(900, 900)]), 800)).host)).toEqual([280, 280]);
    expect(size((await render(mosaic([shot(600, 800)]), 800)).host)).toEqual([210, 280]);
    expect(size((await render(mosaic(offsite.slice(0, 2)), 800)).host)).toEqual([400, 200]);
    // A narrow column holds it to its width, at its shape.
    expect(size((await render(mosaic([shot(1600, 1000)]), 300)).host)).toEqual([300, 188]);
    // The app's own width wins.
    expect(size((await render(mosaic([shot(1600, 1000)], { className: "max-w-none" }), 800)).host)).toEqual([800, 500]);
  });

  it("draws one picture at its own shape, whole, and 4:3 when its size is unknown", async () => {
    const own = await render(mosaic([offsite[0]!]));
    expect(ratio(list(own.host))).toBeCloseTo(3 / 2, 1);
    const tall = await render(mosaic([{ ...offsite[0]!, width: 400, height: 2000 }]));
    expect(ratio(list(tall.host))).toBeCloseTo(1 / 5, 1);
    const wide = await render(mosaic([{ ...offsite[0]!, width: 4000, height: 400 }]));
    expect(ratio(list(wide.host))).toBeCloseTo(10, 0);
    const unknown = await render(mosaic([offsite[1]!]));
    expect(ratio(list(unknown.host))).toBeCloseTo(4 / 3, 1);
    // The picture fills its frame, cropped to it, and keeps the frame's shape before it loads.
    expect(thumbnails(own.host)[0]!.getBoundingClientRect().width).toBeCloseTo(list(own.host).getBoundingClientRect().width - 2, 0);
    expect(mosaicLayout(1, 0, 600)).toEqual(mosaicLayout(1));
    expect(mosaicLayout(1, 600, 0)).toEqual(mosaicLayout(1));
    expect(mosaicLayout(1, 600)).toEqual(mosaicLayout(1));
    // A mosaic is a layout, so it says nothing in development.
    expect(warn).not.toHaveBeenCalled();
  });

  it("draws two side by side, three as one large and two small, and four or more as a 2 by 2 grid", async () => {
    const two = await render(mosaic(offsite.slice(0, 2)));
    expect(ratio(list(two.host))).toBeCloseTo(2, 1);
    const [a, b] = thumbnails(two.host).map((thumbnail) => thumbnail.getBoundingClientRect());
    expect(a!.top).toBeCloseTo(b!.top, 0);
    expect(a!.width).toBeCloseTo(b!.width, 0);

    const three = await render(mosaic(offsite.slice(0, 3)));
    expect(ratio(list(three.host))).toBeCloseTo(3 / 2, 1);
    const [large, top, bottom] = thumbnails(three.host).map((thumbnail) => thumbnail.getBoundingClientRect());
    // The first spans both rows, wider than the two stacked beside it.
    expect(large!.height).toBeCloseTo(top!.height + bottom!.height + 2, 0);
    expect(large!.width).toBeGreaterThan(top!.width);
    expect(top!.left).toBeCloseTo(bottom!.left, 0);

    const four = await render(mosaic(offsite.slice(0, 4)));
    expect(ratio(list(four.host))).toBeCloseTo(4 / 3, 1);
    expect(thumbnails(four.host)).toHaveLength(4);
    expect(four.host.querySelector("[data-ouro-lightbox-more]")).toBeNull();
    // A 2 by 2 grid: two columns and two rows of equal pictures, read in rows.
    const grid = getComputedStyle(list(four.host));
    expect(grid.gridTemplateColumns.split(" ")).toHaveLength(2);
    expect(grid.gridTemplateRows.split(" ")).toHaveLength(2);
    const [topStart, topEnd, bottomStart, bottomEnd] = thumbnails(four.host).map((thumbnail) => thumbnail.getBoundingClientRect());
    expect(topStart!.top).toBeCloseTo(topEnd!.top, 0);
    expect(bottomStart!.top).toBeCloseTo(bottomEnd!.top, 0);
    expect(bottomStart!.top).toBeGreaterThan(topStart!.bottom);
    expect(topStart!.left).toBeCloseTo(bottomStart!.left, 0);
    expect(topEnd!.left).toBeGreaterThan(topStart!.right);
    expect(topStart!.width).toBeCloseTo(topEnd!.width, 0);
    expect(topStart!.height).toBeCloseTo(bottomStart!.height, 0);
  });

  it("pins each picture to its cell's corners, with no percentage height to resolve, and fills it exactly", async () => {
    for (const count of [1, 2, 3, 4]) {
      const shown = await render(mosaic(offsite.slice(0, count)));
      for (const thumbnail of thumbnails(shown.host)) {
        const style = getComputedStyle(thumbnail);
        expect([style.position, style.top, style.left, style.right, style.bottom]).toEqual(["absolute", "0px", "0px", "0px", "0px"]);
        const cell = thumbnail.parentElement!.getBoundingClientRect();
        const box = thumbnail.getBoundingClientRect();
        expect([box.top, box.left, box.width, box.height].map((n) => Math.round(n))).toEqual([cell.top, cell.left, cell.width, cell.height].map((n) => Math.round(n)));
        // The picture covers its button, stretched over the button's one grid cell rather than sized by a percentage.
        const picture = thumbnail.querySelector("img")!;
        const drawn = picture.getBoundingClientRect();
        expect([drawn.top, drawn.left, drawn.width, drawn.height].map((n) => Math.round(n))).toEqual([box.top, box.left, box.width, box.height].map((n) => Math.round(n)));
        expect(`${thumbnail.className} ${picture.className}`).not.toMatch(/(^|\s)(size|h|w)-full(\s|$)/);
      }
    }
  });

  it("marks its thumbnail's hairline as a deliberate near-miss, on the button and its picture, with why", async () => {
    const { host } = await render(mosaic(offsite.slice(0, 2)));
    for (const element of [thumbnails(host)[0]!, thumbnails(host)[0]!.querySelector("img")!]) {
      expect(element.getAttribute("data-ouro-allow")).toBe("near-miss");
      expect(element.getAttribute("data-ouro-allow-why")).toBe(
        "A chat mosaic is one picture cut into tiles with a hairline between them, so the tiles sit close by design.",
      );
    }
  });

  it("shows four of more pictures, the last saying how many more follow, to sight and to screen readers", async () => {
    const { host } = await render(mosaic(offsite));
    const buttons = thumbnails(host);
    expect(buttons).toHaveLength(4);
    const more = host.querySelector("[data-ouro-lightbox-more]")!;
    expect(more.textContent).toBe("+2");
    expect(more.getAttribute("aria-hidden")).toBe("true");
    expect(buttons[3]!.contains(more)).toBe(true);
    await expect.element(page.getByRole("button", { name: /^The team on the summit\s*, and 2 more$/ })).toBeInTheDocument();
    expect(list(host).getAttribute("aria-label")).toBe("Offsite photos");
    expect(host.querySelector('[data-ouro="lightbox"]')!.getAttribute("data-layout")).toBe("mosaic");
  });

  it("opens the viewer on the picture pressed, steps on past the four shown, and gives focus back to the last one shown", async () => {
    const { host } = await render(mosaic(offsite));
    await userEvent.click(thumbnails(host)[3]!);
    await settled();
    expect(position()).toBe("4 of 6");
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("5 of 6");
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(thumbnails(host)[3]);
  });

  it("gives focus back to a picture the mosaic shows when the viewer closes on it", async () => {
    const { host } = await render(mosaic(offsite.slice(0, 3)));
    await userEvent.click(thumbnails(host)[0]!);
    await settled();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(position).toBe("2 of 3");
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(document.activeElement).toBe(thumbnails(host)[1]);
  });

  it("draws an empty frame, and names the missing images, when there are none", async () => {
    const { host } = await render(mosaic([]));
    expect(thumbnails(host)).toHaveLength(0);
    expect(ratio(list(host))).toBeCloseTo(4 / 3, 1);
    expect(warn).toHaveBeenCalledWith('[ouro-ui] Lightbox: there are no images. Fix: <Lightbox label="Kitchen photos" images={[{ src: "/photos/a.jpg", alt: "…" }]}>.');
  });

  it("names a layout that is not one, and draws the grid", async () => {
    const props = { label: "Photos", images: offsite, layout: "masonry" } as unknown as LightboxProps;
    const { host } = await render(<Lightbox {...props} />);
    expect(warn).toHaveBeenCalledWith('[ouro-ui] Lightbox: layout="masonry" is not a layout; use "grid", "mosaic". Fix: <Lightbox layout="mosaic">.');
    expect(thumbnails(host)).toHaveLength(6);
    expect(host.querySelector("[data-layout]")).toBeNull();
  });

  it("renders the mosaic on the server", () => {
    const html = renderToString(mosaic(offsite));
    expect(html).toContain('data-layout="mosaic"');
    expect(html).toContain("aspect-ratio:1.3333333333333333");
    expect(html).toContain(">+2<");
  });
});

describe("Lightbox mosaic in a chat message", () => {
  /** A chat message as Message lays one out: an avatar's column, then the bubble's column, as wide as what is in it, at most 85%. */
  const message = (node: ReactNode, words = "Hi") => (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
      <span style={{ width: 32, flexShrink: 0 }} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, minWidth: 0, maxWidth: "min(85%, 36rem)" }}>
        <p style={{ margin: 0 }}>{words}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, width: "100%", maxWidth: "100%", minWidth: 0 }}>{node}</div>
      </div>
    </div>
  );
  const box = (host: Element) => {
    const rect = host.querySelector('[data-ouro="lightbox"]')!.getBoundingClientRect();
    return [Math.round(rect.width), Math.round(rect.height)];
  };
  /** Waits until every picture has loaded or failed, and two frames have drawn it. */
  const drawn = async (host: Element) => {
    const images = [...host.querySelectorAll("img")];
    await expect.poll(() => images.every((image) => image.complete)).toBe(true);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  };
  const shot = (width: number, height: number) => ({ src: picture(width, height, "#68a"), alt: "A photo", width, height });

  /** A conversation of `count` messages, each in nested flex columns as a message list's are, each holding `draw(index)`. */
  const conversation = (count: number, draw: (index: number) => ReactNode) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>{message(draw(index))}</div>
          </div>
        </div>
      ))}
    </div>
  );
  /** The time, in ms, of a layout of `host` forced after its width changes. */
  const layoutTime = (host: HTMLElement, run: number) => {
    host.style.width = `${400 - (run % 2) * 20}px`;
    const start = performance.now();
    void host.offsetHeight;
    return performance.now() - start;
  };
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  // A busy machine only ever adds time, so the fastest of the layouts is the cost of the layout itself.
  const fastest = (times: number[]) => Math.min(...times);

  // Each mosaic's size once its pictures had loaded, before they were pinned to their cells: in a 400px conversation the
  // bubble's column holds it to 340px, and in an 800px one it is as big as a chat shows pictures.
  const before: [number, string, readonly LightboxImage[], number[]][] = [
    [400, "one wide", [shot(1600, 1000)], [340, 213]],
    [400, "one tall", [shot(600, 800)], [210, 280]],
    [400, "two", offsite.slice(0, 2), [340, 170]],
    [400, "three", offsite.slice(0, 3), [340, 227]],
    [400, "four", offsite.slice(0, 4), [340, 255]],
    [800, "one wide", [shot(1600, 1000)], [400, 250]],
    [800, "one tall", [shot(600, 800)], [210, 280]],
    [800, "two", offsite.slice(0, 2), [400, 200]],
    [800, "three", offsite.slice(0, 3), [400, 267]],
    [800, "four", offsite.slice(0, 4), [373, 280]],
  ];

  it.each(before)("is as big as before its pictures were pinned, in a column as wide as what is in it (%ipx, %s)", async (width, _, images, size) => {
    const { host } = await render(message(mosaic(images)), width);
    await drawn(host);
    expect(box(host)).toEqual(size);
  });

  it.each(before.filter(([width]) => width === 400).map(([, name, images, size]) => [name, images, size] as const))(
    "holds %s at its final box from the first frame, before its pictures load and when they fail",
    async (_, images, size) => {
      const loading = await render(message(mosaic(images)));
      expect(box(loading.host)).toEqual(size);
      await drawn(loading.host);
      expect(box(loading.host)).toEqual(size);
      const failing = await render(message(mosaic(images.map((image, index) => ({ ...image, src: `/__ouro-missing-picture-${index}.png` })))));
      expect(box(failing.host)).toEqual(size);
      await drawn(failing.host);
      expect(box(failing.host)).toEqual(size);
    },
  );

  // WebKit resolves a percentage height inside a grid cell slowly when the grid sits in nested flex columns; Chromium does not.
  it.skipIf(server.browser !== "webkit")("lays out a conversation of many mosaics quickly in WebKit", async ({ annotate }) => {
    // The same conversation with a plain grid of the mosaic's shape in each message, which resolves no percentage: what
    // the layout costs on this machine without the mosaics.
    const plain = await render(
      conversation(60, () => (
        <div style={{ display: "grid", gridTemplateColumns: "3fr 2fr", gridTemplateRows: "1fr 1fr", aspectRatio: 1.5, width: 340, maxWidth: "100%" }}>
          <span style={{ gridRow: "span 2" }} />
          <span />
          <span />
        </div>
      )),
      400,
    );
    const mosaics = await render(conversation(60, (index) => mosaic(offsite.slice(index % 3, (index % 3) + 3).map((image) => ({ ...image, alt: `${image.alt} ${index}` })))), 400);
    // Turn about, each alone in the page, so a busy machine slows both alike.
    const control: number[] = [];
    const pictures: number[] = [];
    for (let run = 1; run <= 9; run++) {
      for (const [host, times] of [[plain.host, control], [mosaics.host, pictures]] as const) {
        host.style.display = "";
        await frame();
        times.push(layoutTime(host, run));
        host.style.display = "none";
      }
      await frame();
    }
    const [mosaicMs, plainMs] = [fastest(pictures), fastest(control)];
    await annotate(`a layout of 60 mosaics took ${mosaicMs.toFixed(1)} ms; of 60 plain grids, ${plainMs.toFixed(1)} ms (fastest of 9)`);
    // With each picture sized by a percentage height it took ten times the plain grids' (44 ms against 4 ms); pinned, under two.
    expect(mosaicMs, `mosaics ${pictures.map((ms) => ms.toFixed(0)).join(" ")} ms; plain grids ${control.map((ms) => ms.toFixed(0)).join(" ")} ms`).toBeLessThanOrEqual(3 * plainMs + 4);
  });
});

describe("Lightbox still frames", () => {
  const gif: LightboxImage = { src: picture(300, 200, "#a3c"), alt: "Shipped! A rocket in confetti", still: picture(300, 200, "#333") };

  it("shows an animated image's still frame in its thumbnail when the user asks for reduced motion", async () => {
    const { host } = await render(mosaic([gif]));
    const image = thumbnails(host)[0]!.querySelector("img")!;
    expect(host.querySelector("source")!.getAttribute("media")).toBe("(prefers-reduced-motion: reduce)");
    await expect.poll(() => image.currentSrc).toBe(gif.still);
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => image.currentSrc).toBe(gif.src);
  });

  it("follows OuroProvider's motion over the device: the still frame always under reduced, never under full", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const still = await render(<OuroProvider motion="reduced">{mosaic([gif])}</OuroProvider>);
    expect(still.host.querySelector("source")!.getAttribute("media")).toBe("all");
    await expect.poll(() => thumbnails(still.host)[0]!.querySelector("img")!.currentSrc).toBe(gif.still);
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const moving = await render(<OuroProvider motion="full">{mosaic([gif])}</OuroProvider>);
    expect(moving.host.querySelector("source")).toBeNull();
    await expect.poll(() => thumbnails(moving.host)[0]!.querySelector("img")!.currentSrc).toBe(gif.src);
  });

  it("plays the image itself in the viewer", async () => {
    const { host } = await render(mosaic([gif]));
    await userEvent.click(thumbnails(host)[0]!);
    await settled();
    expect(popup()!.querySelector<HTMLImageElement>("img")!.getAttribute("src")).toBe(gif.src);
    expect(popup()!.querySelector("source")).toBeNull();
  });

  it("adds no source for an image with no still frame", async () => {
    const { host } = await render(mosaic([offsite[0]!]));
    expect(host.querySelector("source")).toBeNull();
  });
});

describe("Lightbox full screen", () => {
  it("starts below --ouro-inset-top and fills the rest of the window", async () => {
    document.documentElement.style.setProperty("--ouro-inset-top", "40px");
    try {
      const { host } = await render(mosaic(offsite.slice(0, 2), { fullScreen: true }));
      await userEvent.click(thumbnails(host)[0]!);
      await settled();
      const rect = popup()!.getBoundingClientRect();
      expect(rect.top).toBe(40);
      expect(Math.round(rect.bottom)).toBe(innerHeight);
      expect(rect.left).toBe(0);
      expect(rect.width).toBe(innerWidth);
    } finally {
      document.documentElement.style.removeProperty("--ouro-inset-top");
    }
  });

  it("covers the whole screen with no frame, from the thumbnails or controlled", async () => {
    const { host } = await render(mosaic(offsite.slice(0, 2), { fullScreen: true }));
    await userEvent.click(thumbnails(host)[0]!);
    await settled();
    const rect = popup()!.getBoundingClientRect();
    expect([rect.left, rect.top, rect.width, rect.height]).toEqual([0, 0, 1280, 800]);
    const style = getComputedStyle(popup()!);
    expect(style.borderTopLeftRadius).toBe("0px");
    // No hairline and no shadow: every layer Tailwind composes has zero size.
    expect(style.boxShadow.replace(/[a-z]+\([^)]*\)/g, "").match(/[1-9]/)).toBeNull();
    expect(popup()!.getAttribute("data-full-screen")).toBe("");
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();

    await render(<Lightbox label="Offsite photos" images={offsite} open index={1} onOpenChange={() => {}} fullScreen />);
    await settled();
    expect(popup()!.getBoundingClientRect().width).toBe(1280);
  });

  it("hides the page behind one solid field in the light theme too, with readable controls", async () => {
    const { host } = await render(mosaic(offsite.slice(0, 2), { fullScreen: true }));
    await userEvent.click(thumbnails(host)[0]!);
    await settled();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    // A near-black field, fully opaque: nothing of the page shows through.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = getComputedStyle(popup()!).backgroundColor;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    expect(Math.max(r!, g!, b!)).toBeLessThan(40);
    expect(a!).toBe(255);
    // The title, the position and Close read on it.
    for (const text of [popup()!.querySelector("[data-ouro-dialog-title]")!, popup()!.querySelector("[data-ouro-lightbox-position]")!]) {
      expect(await measureTextContrast(text, 4.5), text.textContent!).toEqual({ pass: true });
    }
    const close = popup()!.querySelector<HTMLElement>('[data-ouro-part="close"]')!;
    expect(getComputedStyle(close).color).not.toBe(getComputedStyle(popup()!).backgroundColor);
    expect(popup()!.classList.contains("dark")).toBe(true);
  });

  it("rings the image shown, not the stage, when the images have keyboard focus", async () => {
    const { host } = await render(mosaic(offsite.slice(0, 2), { fullScreen: true }));
    // The page is in keyboard modality, as after any key that moves focus; a press earlier in the run would leave it on pointer.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    thumbnails(host)[0]!.focus();
    await userEvent.keyboard("{Enter}");
    await settled();
    const scroller = popup()!.querySelector<HTMLElement>("[data-ouro-carousel-viewport]")!;
    expect(document.activeElement).toBe(scroller);
    expect(scroller.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(scroller).outlineStyle).toBe("none");
    const [first, second] = [...popup()!.querySelectorAll<HTMLElement>("[data-ouro-lightbox-image]")];
    expect(getComputedStyle(first!).outlineStyle).toBe("solid");
    expect(getComputedStyle(first!).outlineWidth).toBe("2px");
    // Without keyboard focus on the images, no ring.
    popup()!.querySelector<HTMLElement>('[data-ouro-part="close"]')!.focus();
    expect(getComputedStyle(first!).outlineStyle).toBe("none");
    expect(getComputedStyle(second!).outlineStyle).toBe("none");
  });

  chromiumOnly("leaves forced colours to the system", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      const { host } = await render(mosaic(offsite.slice(0, 2), { fullScreen: true }));
      await userEvent.click(thumbnails(host)[0]!);
      await settled();
      const probe = document.createElement("div");
      probe.style.backgroundColor = "Canvas";
      probe.style.color = "CanvasText";
      document.body.append(probe);
      mounted.push(probe);
      expect(getComputedStyle(popup()!).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
      expect(getComputedStyle(popup()!.querySelector("[data-ouro-dialog-title]")!).color).toBe(getComputedStyle(probe).color);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("keeps the dialog's frame without it", async () => {
    const { host } = await render(mosaic(offsite.slice(0, 2)));
    await userEvent.click(thumbnails(host)[0]!);
    await settled();
    expect(popup()!.getBoundingClientRect().width).toBeLessThan(1280);
    expect(popup()!.hasAttribute("data-full-screen")).toBe(false);
  });

  it("names fullscreen, in lower case, as not a prop", async () => {
    const props = { label: "Photos", images: offsite, fullscreen: true } as unknown as LightboxProps;
    const { host } = await render(<Lightbox {...props} />);
    expect(warn).toHaveBeenCalledWith('[ouro-ui] Lightbox: fullscreen is not a prop. Fix: <Lightbox label="Kitchen photos" images={images} fullScreen>.');
    expect(host.querySelector("[fullscreen]")).toBeNull();
  });
});
