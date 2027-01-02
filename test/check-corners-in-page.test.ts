import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { composeStories } from "@storybook/react";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { findCornerIssues, findFocusRingIssues } from "@/registry/ouro/check/corner-check";
import { findDesignIssues } from "@/registry/ouro/check/design-check";
import { findHardCornerIssues } from "@/registry/ouro/check/rounded-check";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import * as messageStories from "@/registry/ouro/components/ouro/message/message.stories";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { findSquirclePaint, type PaintClip } from "@/registry/ouro/check/squircle-paint";
import { forceSquircleFallback as createSquircleFallback } from "./squircle-fallback";

const state = window as unknown as { __ouroPaintCapture?: (clip: PaintClip) => Promise<string>; __ouroCheckRef?: number };
const paintTimeout = 30_000;
const fallbackCleanups = new Set<() => void>();
let host: HTMLDivElement;

beforeAll(() => {
  state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
});

afterEach(() => {
  restoreFallbacks();
  host?.remove();
  state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
});

afterAll(() => {
  delete state.__ouroPaintCapture;
  delete state.__ouroCheckRef;
});

function forceSquircleFallback(): () => void {
  const cleanup = createSquircleFallback();
  fallbackCleanups.add(cleanup);
  return () => {
    cleanup();
    fallbackCleanups.delete(cleanup);
  };
}

function restoreFallbacks(): void {
  for (const cleanup of fallbackCleanups) cleanup();
  fallbackCleanups.clear();
}

function render(content: string): HTMLDivElement {
  host = document.createElement("div");
  host.style.cssText = "position:fixed;left:40px;top:40px";
  host.innerHTML = content;
  document.body.append(host);
  return host;
}

it("checks the reply action's corners with its tooltip open", async () => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(1280, 800);
  const dark = document.documentElement.classList.contains("dark");
  document.documentElement.classList.add("dark");
  const container = render("");
  container.style.width = "640px";
  const root = createRoot(container);
  try {
    const { ReplyActions } = composeStories(messageStories);
    await act(async () => root.render(createElement(ReplyActions)));
    const message = container.querySelector<HTMLElement>('[data-ouro="message"]')!;
    await userEvent.hover(message);
    await expect.poll(() => message.querySelector('[data-ouro-message-action="reply"]')).not.toBeNull();
    const button = message.querySelector<HTMLElement>('[data-ouro-message-action="reply"]')!;
    await userEvent.hover(button);
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Reply");
    expect(button.matches(":hover")).toBe(true);
    const onReply = (issues: Awaited<ReturnType<typeof findSquirclePaint>>) =>
      issues.filter(({ ref }) => button.getAttribute("data-ouro-check-ref")?.split(" ").includes(ref));
    expect(onReply(await findSquirclePaint())).toEqual([]);
    // Still hovered, with its tooltip, once the scan has ended: the clean result is about that state.
    expect(button.matches(":hover")).toBe(true);
    expect(document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Reply");
    const leak = document.createElement("span");
    leak.style.cssText = "position:absolute;inset:0;background:#f40;pointer-events:none";
    button.append(leak);
    try {
      expect(onReply(await findSquirclePaint())).not.toEqual([]);
    } finally {
      leak.remove();
    }
  } finally {
    try {
      await commands.parkPointer();
    } finally {
      try {
        await act(async () => root.unmount());
      } finally {
        document.documentElement.classList.toggle("dark", dark);
        await page.viewport(...size);
      }
    }
  }
}, paintTimeout);

it("keeps a later forced fallback when an earlier cleanup runs again", () => {
  const root = render(`<style>
    @supports (corner-shape: squircle) { .fallback-probe { opacity: .1; } }
    @supports not (corner-shape: squircle) { .fallback-probe { opacity: .2; } }
  </style><div class="fallback-probe"></div>`);
  const surface = root.querySelector(".fallback-probe")!;
  const first = forceSquircleFallback();
  restoreFallbacks();
  const second = forceSquircleFallback();
  try {
    first();
    expect(getComputedStyle(surface).opacity).toBe("0.2");
  } finally {
    second();
  }
});

it("numbers a finding's elements from one when no earlier check has set the counter", () => {
  delete state.__ouroCheckRef;
  render('<div id="outer" style="width:160px;height:120px;padding:4px;box-sizing:border-box;background:#345;border-radius:24px;corner-shape:squircle"><div id="inner" style="width:100%;height:100%;background:#789;border-radius:6px;corner-shape:squircle"></div></div>');
  const issues = findCornerIssues();
  expect(issues.length).toBeGreaterThan(0);
  expect(issues[0]!.ref).toBe("n1");
  expect(state.__ouroCheckRef).toBeGreaterThanOrEqual(1);
});

it("finds mismatched nested corners in the browser", () => {
  render('<div id="outer" style="width:160px;height:120px;padding:4px;box-sizing:border-box;background:#345;border-radius:24px;corner-shape:squircle"><div id="inner" style="width:100%;height:100%;background:#789;border-radius:6px;corner-shape:squircle"></div></div>');
  expect(findCornerIssues().map((issue) => issue.element)).toContain("div#inner in div#outer");
});

it("distinguishes an independent round action from a geometrically nested surface", () => {
  const root = render(`<div style="position:relative;width:160px;height:120px">
    <div id="outer" style="position:absolute;inset:0;background:#345;border-radius:24px;corner-shape:squircle"></div>
    <button id="action" style="position:absolute;right:2px;top:2px;width:28px;height:28px;padding:0;border:0;border-radius:50%;corner-shape:round;background:#789"></button>
  </div>`);
  expect(findCornerIssues().map((issue) => issue.element)).not.toContain("button#action in div#outer");
  root.querySelector("#action")!.remove();
  root.firstElementChild!.insertAdjacentHTML("beforeend", '<div id="panel" style="position:absolute;inset:4px;background:#789;border-radius:6px;corner-shape:squircle"></div>');
  expect(findCornerIssues().map((issue) => issue.element)).toContain("div#panel in div#outer");
  root.querySelector("#panel")!.remove();
  root.querySelector("#outer")!.innerHTML = '<button id="nested" style="position:absolute;right:2px;top:2px;width:28px;height:28px;padding:0;border:0;border-radius:50%;corner-shape:round;background:#789"></button>';
  expect(findCornerIssues().map((issue) => issue.element)).toContain("button#nested in div#outer");
});

it("replaces the legacy corner finding without removing other frame checks", () => {
  render('<div id="outer" style="width:160px;height:120px;padding:4px;box-sizing:border-box;background:#345;border-radius:24px;corner-shape:squircle"><div id="inner" style="width:100%;height:100%;box-sizing:border-box;border:1px solid #789;border-radius:6px;corner-shape:squircle"></div></div><div style="border:1px solid #888;padding:4px"><div id="frame" style="border:1px solid #888;height:40px"></div></div>');
  const legacy = findDesignIssues().filter((issue) => issue.rule === "nested-frame");
  const current = findDesignIssues({ legacyCorners: false }).filter((issue) => issue.rule === "nested-frame");
  expect(legacy.map((issue) => issue.element)).toContain("div#inner in div#outer");
  expect(current.map((issue) => issue.element)).not.toContain("div#inner in div#outer");
  expect(current.map((issue) => issue.element)).toContain("div#frame in div");
  expect(findCornerIssues().map((issue) => issue.element)).toContain("div#inner in div#outer");
});

it("checks a marked surface when it is inset from its parent", () => {
  for (const marker of ["data-ouro-surface", "data-ouro-avatar-surface"]) {
    const root = render(`<div id="outer" style="position:relative;width:160px;height:120px;background:#345;border-radius:24px;corner-shape:squircle"><div id="inner" ${marker} style="position:absolute;inset:4px;background:#789;border-radius:6px;corner-shape:squircle"></div></div>`);
    const inner = root.querySelector<HTMLElement>("#inner")!;
    expect(findCornerIssues().map((issue) => issue.element)).toContain("div#inner in div#outer");
    inner.style.borderRadius = "20px";
    expect(findCornerIssues()).toEqual([]);
    root.remove();
  }
});

it("distinguishes a clipped table row fill from an exposed painted corner", () => {
  const root = render('<div style="width:160px;height:120px;background:#eef4fa;border-radius:24px;corner-shape:squircle;overflow:hidden"><table style="border-collapse:collapse;width:100%"><tbody><tr style="border-bottom:1px solid #789"><td style="height:28px">Example</td></tr></tbody></table></div>');
  const row = root.querySelector<HTMLElement>("tr")!;
  const outer = root.querySelector<HTMLElement>("div")!;
  expect(findCornerIssues().map((issue) => issue.element)).not.toContain("tr in div");
  row.style.background = "#789";
  expect(findCornerIssues().map((issue) => issue.element)).not.toContain("tr in div");
  outer.style.overflow = "visible";
  expect(findCornerIssues().map((issue) => issue.element)).toContain("tr in div");
});

it.each([
  "0 0 0 1.4px transparent",
  "0 0 0 0 #123",
  "0 0 0 1.4px transparent, 0 0 0 0 #123",
])("ignores an unpainted shadow envelope around a clipped fill: %s", (shadow) => {
  const root = render(`<div id="envelope" style="position:relative;width:32px;height:32px;border-radius:8px;box-shadow:${shadow}">
    <div id="clip" style="position:absolute;inset:0;overflow:hidden;background:#789;border-radius:14px;corner-shape:squircle">
      <div id="fill" style="position:absolute;inset:0;background:#456"></div>
    </div>
  </div>`);
  expect(findCornerIssues()).toEqual([]);
  root.querySelector<HTMLElement>("#envelope")!.style.boxShadow = `${shadow}, 0 0 0 2px #123`;
  expect(findCornerIssues().map((issue) => issue.element)).toContain("div#clip in div#envelope");
});

it("keeps a nonpainting child shadow inside its clipping surface", () => {
  const root = render('<div id="outer" style="position:relative;width:160px;height:120px;overflow:hidden;background:#345;border-radius:24px;corner-shape:squircle"><div id="fill" style="position:absolute;inset:0;background:linear-gradient(#789,#789);box-shadow:0 0 0 2px transparent"></div></div>');
  expect(findCornerIssues()).toEqual([]);
  root.querySelector<HTMLElement>("#outer")!.style.overflow = "visible";
  expect(findCornerIssues().map((issue) => issue.element)).toContain("div#fill in div#outer");
});

it("judges a one-sided border only at its adjacent corners", () => {
  const root = render('<div id="outer" style="position:relative;width:160px;height:120px;background:#eef4fa;border-radius:24px;corner-shape:squircle"><div id="inner" style="position:absolute;inset:4px;border-radius:8px;corner-shape:squircle"></div></div>');
  const inner = root.querySelector<HTMLElement>("#inner")!;
  for (const [side, expected] of [
    ["top", ["top left", "top right"]],
    ["right", ["top right", "bottom right"]],
    ["bottom", ["bottom right", "bottom left"]],
    ["left", ["bottom left", "top left"]],
  ] as const) {
    inner.style.setProperty(`border-${side}`, "1px solid #789");
    const detail = findCornerIssues().find((issue) => issue.element === "div#inner in div#outer")?.detail ?? "";
    const expectedCorners: readonly string[] = expected;
    for (const corner of ["top left", "top right", "bottom right", "bottom left"]) {
      expect(detail.includes(corner)).toBe(expectedCorners.includes(corner));
    }
    inner.style.removeProperty(`border-${side}`);
  }
});

it.each(["success", "context", "draw", "read"] as const)("releases decoded PNG resources after %s", async (stage) => {
  render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
  const canvases = new Set<HTMLCanvasElement>();
  const images = new Set<ImageBitmap>();
  const pending: Promise<ImageBitmap>[] = [];
  const failure = new Error(`PNG ${stage} failed`);
  const decode = window.createImageBitmap;
  const getContext = HTMLCanvasElement.prototype.getContext;
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  const getImageData = CanvasRenderingContext2D.prototype.getImageData;
  const decoding = vi.spyOn(window, "createImageBitmap").mockImplementation((...args) => {
    const result = decode.apply(window, args).then((image) => {
      images.add(image);
      return image;
    });
    pending.push(result);
    return result;
  });
  const contexts = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement, ...args) {
    if (args[0] === "2d" && images.size > 0 && this.width > 1 && this.height > 1) {
      canvases.add(this);
      if (stage === "context") return null;
    }
    return getContext.apply(this, args);
  });
  const drawing = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage").mockImplementation(function (this: CanvasRenderingContext2D, ...args) {
    if (stage === "draw" && args[0] instanceof ImageBitmap) throw failure;
    return drawImage.apply(this, args);
  });
  const reading = vi.spyOn(CanvasRenderingContext2D.prototype, "getImageData").mockImplementation(function (this: CanvasRenderingContext2D, ...args) {
    if (stage === "read" && canvases.has(this.canvas)) throw failure;
    return getImageData.apply(this, args);
  });
  try {
    if (stage === "success") expect(await findSquirclePaint()).toEqual([]);
    else await expect(findSquirclePaint()).rejects.toThrow(stage === "context"
      ? "squircle-paint needs a 2D context to decode its PNG captures"
      : failure);
    expect(images.size).toBeGreaterThanOrEqual(1);
    expect(canvases.size).toBeLessThanOrEqual(images.size);
    for (const canvas of canvases) expect(canvas.width * canvas.height).toBe(0);
    for (const image of images) expect(image.width * image.height).toBe(0);
  } finally {
    await Promise.allSettled(pending);
    reading.mockRestore();
    drawing.mockRestore();
    contexts.mockRestore();
    decoding.mockRestore();
  }
}, paintTimeout);

it("compares painted corners against the actual browser pixels", async () => {
  delete state.__ouroCheckRef;
  render('<div id="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const issues = await findSquirclePaint();
  expect(issues.map((issue) => issue.element)).toContain("div#surface");
  expect(issues.find((issue) => issue.element === "div#surface")?.detail).toContain("top left");
  expect(state.__ouroCheckRef).toBeGreaterThan(0);
}, paintTimeout);

it("counts the painted surfaces, and a slice judges only its share of them", async () => {
  const surface = (id: string) => `<div id="${id}" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#f40"></div></div>`;
  render(`${surface("one")}${surface("two")}`);
  expect((await findSquirclePaint({ count: true }))[0]).toMatchObject({ element: "count", detail: "2" });
  const first = (await findSquirclePaint({ slice: [0, 2] })).map((issue) => issue.element);
  const second = (await findSquirclePaint({ slice: [1, 2] })).map((issue) => issue.element);
  expect(first).toContain("div#one");
  expect(first).not.toContain("div#two");
  expect(second).toContain("div#two");
  expect(second).not.toContain("div#one");
}, paintTimeout);

it("finds inset descendant paint outside a transparent squircle", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"><div style="position:absolute;inset:1px;background:#f40"></div></div>');
  const child = root.querySelector<HTMLElement>("#surface > div")!;
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  child.style.inset = "28px";
  expect(await findSquirclePaint()).toEqual([]);
  for (const [width, height] of [[48, 12], [12, 48]]) {
    child.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;background:#f40`;
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  }
}, paintTimeout);

it("judges a squircle on the box the browser snaps, at a fractional offset", async () => {
  const root = render('<div id="surface" style="position:relative;isolation:isolate;overflow:hidden;width:435px;height:193px;background:#fff;border-radius:25.2px;corner-shape:squircle;--sq-tl:25.2px;--sq-tr:25.2px;--sq-br:25.2px;--sq-bl:25.2px"><div style="position:absolute;inset:0;background:linear-gradient(#724,#412)"></div><span id="ring" style="position:absolute;inset:0;z-index:1;border-radius:inherit;corner-shape:squircle;box-shadow:inset 0 0 0 3px #44c,inset 0 0 0 4px #fff"></span></div>');
  root.style.left = "40px";
  root.style.top = "40.65625px";
  expect(await findSquirclePaint()).toEqual([]);
  if (CSS.supports("corner-shape: squircle")) {
    root.querySelector<HTMLElement>("#surface")!.style.overflow = "visible";
    root.querySelector<HTMLElement>("#ring")!.style.borderRadius = "12px";
    expect((await findSquirclePaint()).length).toBeGreaterThan(0);
  }
}, paintTimeout);

it("distinguishes a small clipped fill from paint that escapes the clip", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<div style="position:relative;width:178px;height:120px">
    <div id="surface" style="position:relative;width:178px;height:120px;border-radius:18px;corner-shape:squircle;overflow:hidden;background:#def">
      <div style="width:100%;height:100%"><div id="fill" style="position:absolute;inset:1px;background:#c43"></div></div>
    </div>
  </div>`);
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const fill = root.querySelector<HTMLElement>("#fill")!;
  expect(await findSquirclePaint()).toEqual([]);
  surface.style.overflow = "visible";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  surface.style.overflow = "hidden";
  surface.style.position = "static";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  const bounds = surface.getBoundingClientRect();
  fill.style.cssText = `position:fixed;left:${bounds.left + 1}px;top:${bounds.top + 1}px;width:176px;height:118px;background:#c43`;
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  fill.remove();
  expect(await findSquirclePaint()).toEqual([]);
  surface.insertAdjacentHTML("afterend", '<div style="position:absolute;inset:1px;background:#c43"></div>');
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
}, paintTimeout);

it("checks a square border image even when a native surface clips its contents", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render('<div id="surface" style="width:160px;height:120px;box-sizing:border-box;overflow:hidden;border:8px solid transparent;border-image:linear-gradient(red, red) 8;border-radius:18px;corner-shape:squircle"></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  surface.style.borderImage = "none";
  surface.style.borderColor = "red";
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it("keeps a scaled fill inside its native clip", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<div id="surface" style="position:relative;width:120px;height:80px;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:25.2px;corner-shape:squircle;background:rgba(245,245,247,.5)">
    <div style="position:relative;width:360px;height:240px;flex:none;scale:.3333">
      <div style="position:absolute;left:15px;bottom:0;width:90px;height:4.5px;background:#f1f1f5"></div>
    </div>
  </div>`);
  root.style.top = "80.5px";
  root.style.background = "#f8f8fc";
  const surface = root.querySelector<HTMLElement>("#surface")!;
  expect(await findSquirclePaint()).toEqual([]);
  surface.style.overflow = "visible";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
}, paintTimeout);

it("keeps fixed paint inside its containing block's clipped surface", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<div id="surface" style="position:relative;width:160px;height:120px;background:#def;border-radius:28px;corner-shape:squircle;overflow:hidden">
    <div id="container" style="width:100%;height:100%"><div style="position:fixed;inset:0;background:#c43"></div></div>
  </div>`);
  const container = root.querySelector<HTMLElement>("#container")!;
  for (const declaration of ["scale:1", "transform:translateX(0)", "filter:opacity(1)", "contain:layout", "content-visibility:auto", "will-change:transform"]) {
    container.style.cssText = `width:100%;height:100%;${declaration}`;
    expect(await findSquirclePaint(), declaration).toEqual([]);
  }
}, paintTimeout);

it("distinguishes a clipped fixed pseudo-element from an escaping one", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<style>#fixed-surface::after { content:""; position:fixed; inset:0; background:#c43; }</style>
    <div id="fixed-surface" style="position:relative;width:160px;height:120px;background:#def;border-radius:28px;corner-shape:squircle;overflow:hidden;transform:translateX(0)"></div>`);
  const surface = root.querySelector<HTMLElement>("#fixed-surface")!;
  expect(await findSquirclePaint()).toEqual([]);
  surface.style.transform = "none";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#fixed-surface");
}, paintTimeout);

it("keeps an independently zoomed sibling out of a surface's paint", async () => {
  const root = render(`<div style="position:relative;width:160px;height:120px">
    <div class="surface" style="position:absolute;inset:0;background:#eef4fa;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"></div>
    <div class="other" style="position:absolute;left:0;top:0;width:12px;height:12px;zoom:2;background:#b44939"></div>
  </div>`);
  const other = root.querySelector<HTMLElement>(".other")!;
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    return capture(clip);
  };
  expect(parseFloat(getComputedStyle(other).width)).toBe(12);
  expect(other.getBoundingClientRect().width).toBe(24);
  expect(await findSquirclePaint()).toEqual([]);
  expect(captures).toBeGreaterThan(0);
}, paintTimeout);

it("finds a square layer when the first capture still shows the previous frame", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const child = root.querySelector<HTMLElement>("#surface > div")!;
  const capture = state.__ouroPaintCapture!;
  let first = true;
  state.__ouroPaintCapture = async (clip) => {
    if (!first) return capture(clip);
    first = false;
    child.style.visibility = "hidden";
    try {
      return await capture(clip);
    } finally {
      child.style.removeProperty("visibility");
    }
  };
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
}, paintTimeout);

it("reports a corner that cannot be captured consistently", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const child = surface.firstElementChild as HTMLElement;
  const capture = state.__ouroPaintCapture!;
  let unmasked = 0;
  state.__ouroPaintCapture = async (clip) => {
    if (surface.style.clipPath || surface.style.opacity === "0" || surface.hasAttribute("data-ouro-paint-solo") || ++unmasked % 2 === 0) return capture(clip);
    child.style.visibility = "hidden";
    try {
      return await capture(clip);
    } finally {
      child.style.removeProperty("visibility");
    }
  };
  await expect(findSquirclePaint()).rejects.toThrow("squircle-paint could not capture a stable corner on div#surface");
}, paintTimeout);

it.each([
  ["the surface's own antialiasing", true],
  ["a genuinely changing corner", false],
] as const)("compares a restored frame against %s", async (_description, ownPaint) => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:#030303;border-radius:28px;corner-shape:squircle"></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  root.style.background = "#000";
  let frames = 0;
  state.__ouroPaintCapture = async (clip) => {
    const solo = surface.hasAttribute("data-ouro-paint-solo");
    const masked = Boolean(surface.style.clipPath) || surface.style.opacity === "0";
    const pair = solo || (!masked && ++frames % 2 === 0);
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!masked && (!solo || ownPaint)) {
      const bounds = surface.getBoundingClientRect();
      context.fillStyle = "#030303";
      context.fillRect(bounds.left + 1 - clip.x, bounds.top + 1 - clip.y, pair ? 2 : 1, 1);
    }
    return canvas.toDataURL("image/png");
  };
  if (ownPaint) expect(await findSquirclePaint()).toEqual([]);
  else await expect(findSquirclePaint()).rejects.toThrow("squircle-paint could not capture a stable corner");
}, paintTimeout);

it.each([
  ["a clean glass surface", false],
  ["a glass surface with a square child", true],
] as const)("waits for the compositor's current frame on %s", async (_description, leaking) => {
  const root = render(`<div id="surface" style="position:relative;width:160px;height:120px;background:#ffffff80;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px;backdrop-filter:blur(4px)">${leaking ? '<div style="position:absolute;inset:0;background:#f40"></div>' : ""}</div>`);
  root.style.background = "repeating-linear-gradient(90deg, #123 0 8px, #789 8px 16px)";
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const capture = state.__ouroPaintCapture!;
  let previousState = "";
  let previousImage = "";
  state.__ouroPaintCapture = async (clip) => {
    const currentState = `${surface.style.clipPath}|${surface.style.opacity}`;
    const currentImage = await capture(clip);
    const image = previousImage && currentState !== previousState ? previousImage : currentImage;
    previousState = currentState;
    previousImage = currentImage;
    return image;
  };
  const issues = await findSquirclePaint();
  if (leaking) expect(issues.map((issue) => issue.element)).toContain("div#surface");
  else expect(issues).toEqual([]);
}, paintTimeout);

it("reports a glass surface whose compositor never settles", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:#ffffff80;border-radius:28px;corner-shape:squircle;--sq-tl:28px;backdrop-filter:blur(4px)"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const child = root.querySelector<HTMLElement>("#surface > div")!;
  const capture = state.__ouroPaintCapture!;
  let visible = false;
  state.__ouroPaintCapture = async (clip) => {
    visible = !visible;
    child.style.visibility = visible ? "visible" : "hidden";
    try {
      return await capture(clip);
    } finally {
      child.style.removeProperty("visibility");
    }
  };
  await expect(findSquirclePaint()).rejects.toThrow("squircle-paint could not capture a stable corner on div#surface");
  expect(child.style.visibility).toBe("");
}, paintTimeout);

it.each([
  ["four corners", "border-radius:28px;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"],
  ["one corner", "border-radius:28px 0 0 0;--sq-tl:28px"],
] as const)("ignores changing pixels away from a glass surface's %s", async (_description, corners) => {
  render(`<div id="surface" style="position:relative;width:160px;height:120px;background:#ffffff80;${corners};corner-shape:squircle;backdrop-filter:blur(4px)"></div>`);
  const capture = state.__ouroPaintCapture!;
  let frame = false;
  state.__ouroPaintCapture = async (clip) => {
    const image = new Image();
    image.src = await capture(clip);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    frame = !frame;
    context.fillStyle = frame ? "#c30" : "#09c";
    context.fillRect(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1);
    return canvas.toDataURL();
  };
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it("reports a changing glass screenshot size and restores the surface", async () => {
  const root = render('<div id="surface" style="width:160px;height:120px;background:#ffffff80;border-radius:28px;corner-shape:squircle;--sq-tl:28px;backdrop-filter:blur(4px)"></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const original = surface.getAttribute("style");
  let captures = 0;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width + (captures++ ? 1 : 0);
    canvas.height = clip.height;
    return canvas.toDataURL();
  };
  await expect(findSquirclePaint()).rejects.toThrow("squircle-paint screenshots changed size during measurement");
  expect(surface.getAttribute("style")).toBe(original);
}, paintTimeout);

it("keeps overlapping rounded faces and their rings separate", async () => {
  const root = render(`<div style="display:flex;background:#f5f6f7">
    <span class="face" style="position:relative;width:50px;height:50px;border-radius:44%;corner-shape:squircle;box-shadow:0 0 0 2px #fff"><span style="position:absolute;inset:0;border-radius:44%;corner-shape:squircle;background:#efb"></span></span>
    <span class="face" style="position:relative;width:50px;height:50px;margin-left:-10px;border-radius:44%;corner-shape:squircle;box-shadow:0 0 0 2px #fff"><span style="position:absolute;inset:0;border-radius:44%;corner-shape:squircle;background:#ace"></span></span>
    <span class="face" style="position:relative;width:50px;height:50px;margin-left:-10px;border-radius:44%;corner-shape:squircle;box-shadow:0 0 0 2px #fff"><span style="position:absolute;inset:0;border-radius:44%;corner-shape:squircle;background:#fed"></span></span>
  </div>`);
  root.style.left = "40.5px";
  root.style.top = "40.828125px";
  expect(await findSquirclePaint()).toEqual([]);
  const fill = root.querySelectorAll<HTMLElement>(".face > span")[1]!;
  fill.style.borderRadius = "0";
  if (CSS.supports("corner-shape: squircle")) {
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("span.face");
  }
}, paintTimeout);

it.each([
  ["a clean corner", false],
  ["a square child", true],
] as const)("waits for %s to repaint before judging it", async (_description, leaking) => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:white;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  if (leaking) surface.insertAdjacentHTML("beforeend", '<div style="position:absolute;inset:0;background:#f40"></div>');
  const capture = state.__ouroPaintCapture!;
  const requestFrame = window.requestAnimationFrame.bind(window);
  let pendingPaint = false;
  let painted = false;
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) =>
    requestFrame((time) => {
      if (pendingPaint && surface.style.opacity !== "0" && !surface.style.clipPath) painted = true;
      callback(time);
    }),
  );
  state.__ouroPaintCapture = async (clip) => {
    const data = await capture(clip);
    if (surface.style.opacity === "0") {
      pendingPaint = true;
      painted = false;
    } else if (pendingPaint && !surface.style.clipPath) {
      pendingPaint = false;
      if (!painted) {
        const image = new Image();
        image.src = data;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const bounds = surface.getBoundingClientRect();
        const x = canvas.width / clip.width;
        const y = canvas.height / clip.height;
        context.fillStyle = "#f40";
        context.fillRect((bounds.left - clip.x) * x, (bounds.top - clip.y) * y, 12 * x, 12 * y);
        return canvas.toDataURL("image/png");
      }
    }
    return data;
  };
  try {
    const issues = await findSquirclePaint();
    if (leaking) expect(issues.map((issue) => issue.element)).toContain("div#surface");
    else expect(issues).toEqual([]);
  } finally {
    frame.mockRestore();
  }
}, paintTimeout);

it("keeps explicitly declared fallback corners equal to a parent's tokens", async () => {
  const root = render('<div id="parent" style="--sq-tl: 28px !important; color: red"><div id="surface" style="position:relative;width:160px;height:120px;background:white;border-radius:15.4px;--sq-tl:28px"><div style="position:absolute;inset:0;background:#f40"></div></div></div>');
  const parent = root.querySelector("#parent")!;
  const original = parent.getAttribute("style");
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  expect(parent.getAttribute("style")).toBe(original);
}, paintTimeout);

it("distinguishes inherited from declared nested corner tokens without changing the parent", () => {
  const root = render(`<style>
    @property --sq-tl { syntax:"<length-percentage>"; inherits:true; initial-value:0px; }
    @property --sq-tr { syntax:"<length-percentage>"; inherits:true; initial-value:0px; }
    @property --sq-br { syntax:"<length-percentage>"; inherits:true; initial-value:0px; }
    @property --sq-bl { syntax:"<length-percentage>"; inherits:true; initial-value:0px; }
    .outer { position:relative; width:200px; height:160px; background:#ddd;
      border-radius:17.6px; clip-path:inset(0); --sq-tl:32px; --sq-tr:32px; --sq-br:32px; --sq-bl:32px; }
    .wrapper { position:absolute; left:8px; top:8px; width:100px; height:100px;
      --sq-tl:24px; --sq-tr:24px; --sq-br:24px; --sq-bl:24px; }
    .inner { position:absolute; inset:0; background:#579; clip-path:inset(0); }
  </style><div class="outer"><div class="wrapper"><div class="inner"></div></div></div>`);
  const wrapper = root.querySelector<HTMLElement>(".wrapper")!;
  const inner = root.querySelector<HTMLElement>(".inner")!;
  expect(findCornerIssues()[0]?.detail).toContain("0px, expected 24px");
  expect(wrapper.hasAttribute("style")).toBe(false);
  wrapper.setAttribute("style", "color: red;");
  expect(findCornerIssues()[0]?.detail).toContain("0px, expected 24px");
  expect(wrapper.getAttribute("style")).toBe("color: red;");
  wrapper.setAttribute("style", "color : red ; --sq-tl:24px !important;");
  const original = wrapper.getAttribute("style");
  expect(findCornerIssues()[0]?.detail).toContain("0px, expected 24px");
  expect(wrapper.getAttribute("style")).toBe(original);
  inner.style.borderRadius = "13.032px";
  for (const corner of ["tl", "tr", "br", "bl"]) inner.style.setProperty(`--sq-${corner}`, "24px");
  expect(findCornerIssues()).toEqual([]);
  expect(wrapper.getAttribute("style")).toBe(original);
});

it("ignores an inherited paint token on a square descendant", async () => {
  const root = render(`<style>
    @property --sq-tl { syntax:"<length-percentage>"; inherits:true; initial-value:0px; }
    .parent { position:relative; width:160px; height:120px; --sq-tl:28px; }
    .child { position:absolute; inset:0; background:#c65; }
  </style><div class="parent"><div class="child"></div></div>`);
  const parent = root.querySelector(".parent")!;
  expect((await findSquirclePaint()).map((issue) => issue.element)).toEqual(["div.parent"]);
  expect(parent.hasAttribute("style")).toBe(false);
}, paintTimeout);

it.each([
  ["the gap between fragments", false],
  ["a fragment's corner", true],
] as const)("checks a neighbor in %s", async (_description, overlaps) => {
  const root = render(`<style>
    .line { position:relative; width:350px; font:16px/21px sans-serif; }
    .neighbor { position:absolute; left:0; top:0; width:30px; height:18px; background:#b44939; }
    .prefix { display:inline-block; width:39px; }
    code { font:14px/20px monospace; background:#f5f5f7; border-radius:16px; corner-shape:squircle;
      --sq-tl:16px; --sq-tr:16px; --sq-br:16px; --sq-bl:16px; padding:.1em .3em; }
  </style><div class="line"><span class="neighbor"></span><span class="prefix"></span><code>one two three four five six seven eight nine ten eleven twelve</code></div>`);
  const line = root.querySelector(".line")!;
  const code = root.querySelector<HTMLElement>("code")!;
  const neighbor = root.querySelector<HTMLElement>(".neighbor")!;
  const fragments = code.getClientRects();
  expect(fragments.length).toBe(2);
  if (overlaps) {
    const height = code.getBoundingClientRect().height;
    const lower = Math.floor(height);
    Object.defineProperty(code, "offsetHeight", {
      configurable: true,
      value: height - lower > lower + 1 - height ? lower : lower + 1,
    });
    const bounds = line.getBoundingClientRect();
    neighbor.style.cssText = `left:${fragments[0]!.left - bounds.left}px;top:${fragments[0]!.top - bounds.top}px;width:8px;height:8px`;
    expect(document.elementFromPoint(fragments[0]!.left + 1, fragments[0]!.top + 1)).toBe(neighbor);
  }
  const issues = await findSquirclePaint();
  if (overlaps) expect(issues.map((issue) => issue.element)).toContain("code");
  else expect(issues).toEqual([]);
}, paintTimeout);

it("leaves a wrapped link beside wrapped code alone, but finds paint in a code corner", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<style>
    .line { width:358px; font:16px/24px sans-serif; }
    .prefix { display:inline-block; width:129px; }
    code { font:14px/21px monospace; background:#f5f5f7; border-radius:4.806px; corner-shape:squircle; padding:.1em .3em; }
    a { color:#7b69d0; white-space:nowrap; }
  </style><p class="line"><span class="prefix"></span><code>alpha/bravo/charlie/delta<br>echo</code> text words and a <a href="#">violet<br>link</a> more words</p>`);
  const code = root.querySelector<HTMLElement>("code")!;
  expect(code.getClientRects().length).toBe(2);
  expect([...root.querySelector("a")!.getClientRects()].filter((rect) => rect.width > 0).length).toBe(2);
  expect(await findSquirclePaint()).toEqual([]);
  const rect = code.getClientRects()[0]!;
  code.insertAdjacentHTML("beforeend", `<span style="position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;background:#c43;border-radius:4.806px;corner-shape:squircle"></span>`);
  expect(await findSquirclePaint()).toEqual([]);
  code.querySelector<HTMLElement>("span")!.style.borderRadius = "0";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("code");
}, paintTimeout);

it("judges paint beside a wrapped fragment by that fragment's own corners", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  // The negative letter spacing makes the second line's last glyph lean past its box, as an italic one does.
  const root = render(`<style>
    p { width:358px; font:16px/32px sans-serif; } i { display:inline-block; width:240px; }
    code { font:14px/32px monospace; background:#f5f5f7; border-radius:4px; corner-shape:squircle; padding:.15em .4em; }
  </style><p><i></i><code>grep<br>two words<span style="letter-spacing:-5px">M</span><br>the last line</code></p>`);
  const code = root.querySelector("code")!;
  expect(code.getClientRects().length).toBe(3);
  expect(await findSquirclePaint()).toEqual([]);
  const first = code.getClientRects()[0]!;
  code.insertAdjacentHTML("beforeend", `<b style="position:fixed;left:${first.left - 4}px;top:${first.bottom - 2}px;width:6px;height:6px;background:#c43"></b>`);
  expect((await findSquirclePaint()).map((issue) => issue.detail)).toEqual([expect.stringContaining("bottom left")]);
}, paintTimeout);

it.each([
  ["the line above, which is nearer by half a pixel", 5.25, "bottom left"],
  ["the line below, which is nearer by half a pixel", 4.75, "top left"],
  ["the line above, when both are as near", 5, "bottom left"],
] as const)("finds a mark between two wrapped lines at the corner of %s", async (_description, gap, corner) => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<style>
    code { font:inherit; background:#f5f5f7; border-radius:4px; corner-shape:squircle; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
  </style><div style="font:14px/${20 + gap}px monospace"><code>grep<br>two words</code></div>`);
  const code = root.querySelector("code")!;
  code.style.paddingBlock = `${(20 - code.getClientRects()[0]!.height) / 2}px`;
  root.style.top = `${40 + Math.ceil(code.getClientRects()[0]!.top) - code.getClientRects()[0]!.top}px`;
  const [first, second] = code.getClientRects();
  expect([first!.top % 1, first!.height, second!.top - first!.bottom, second!.left - first!.left]).toEqual([0, 20, gap, 0]);
  expect(await findSquirclePaint()).toEqual([]);
  code.insertAdjacentHTML("beforeend", `<b style="position:fixed;left:${first!.left}px;top:${first!.bottom + 2}px;width:2px;height:1px;background:#c43"></b>`);
  expect((await findSquirclePaint()).map((issue) => issue.detail)).toEqual([expect.stringContaining(corner)]);
}, paintTimeout);

function renderDivider() {
  const root = render(`<style>
    .divider-surface { position:absolute; left:5px; top:29.25px; width:300px; height:200px; }
    .divider-body { position:relative; margin:4px 0 0 44px; width:256px; height:180px; }
    .divider-body::before { content:""; position:absolute; left:0; right:0; top:var(--divider-top, -12px); border-top:1px solid #789; }
    .divider-body.square::after { content:""; position:absolute; left:-56px; top:-16px; width:8px; height:8px; background:#b44939; }
  </style><article class="divider-surface rounded-ouro-xl" style="--radius-ouro-xl:18px;background:#eef1f4"><div class="divider-body" data-ouro-paint-line="existing">Example</div></article>`);
  return {
    body: root.querySelector<HTMLElement>(".divider-body")!,
    surface: root.querySelector<HTMLElement>(".divider-surface")!,
  };
}

it.each([
  ["a detached divider", false],
  ["square paint beside a detached divider", true],
] as const)("separates %s", async (_description, square) => {
  const restore = forceSquircleFallback();
  const { body } = renderDivider();
  const capture = state.__ouroPaintCapture!;
  let hidden = 0;
  state.__ouroPaintCapture = (clip) => {
    if (getComputedStyle(body, "::before").visibility === "hidden") hidden++;
    return capture(clip);
  };
  if (square) body.classList.add("square");
  const issues = await findSquirclePaint();
  if (square) {
    expect(issues.map((issue) => issue.element)).toContain("article.divider-surface.rounded-ouro-xl");
    expect(hidden).toBeGreaterThan(0);
  } else {
    expect(issues).toEqual([]);
  }
  expect(body.getAttribute("data-ouro-paint-line")).toBe("existing");
  restore();
}, paintTimeout);

it("detects a divider that crosses a rounded surface", async () => {
  const restore = forceSquircleFallback();
  const { body, surface } = renderDivider();
  surface.style.removeProperty("background");
  surface.style.clipPath = "none";
  body.style.setProperty("--divider-top", "-4px");
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("article.divider-surface.rounded-ouro-xl");
  restore();
}, paintTimeout);

it.each([
  ["horizontal", "left:0;top:-12px;width:256px;height:0;padding:0 0 1px"],
  ["vertical on the left", "left:-50px;top:0;width:0;height:180px;padding:0 0 0 1px"],
  ["vertical on the right", "left:270px;top:0;width:0;height:180px;padding:0 0 0 1px"],
] as const)("separates a content-box %s divider from square paint", async (_direction, geometry) => {
  const restore = forceSquircleFallback();
  const { body } = renderDivider();
  body.classList.add("square");
  body.removeAttribute("data-ouro-paint-line");
  body.insertAdjacentHTML("beforeend", `<style>.divider-body::before {
    ${geometry}; right:auto; box-sizing:content-box; border:0; background:#789;
  }</style>`);
  const capture = state.__ouroPaintCapture!;
  let hidden = 0;
  state.__ouroPaintCapture = (clip) => {
    if (getComputedStyle(body, "::before").visibility === "hidden") hidden++;
    return capture(clip);
  };
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("article.divider-surface.rounded-ouro-xl");
  expect(hidden).toBeGreaterThan(0);
  expect(body.hasAttribute("data-ouro-paint-line")).toBe(false);
  restore();
}, paintTimeout);

it.each([
  ["a static container", "position:static"],
  ["a transformed container", "transform:translateX(1px)"],
  ["a zero-size container", "width:0;height:0"],
] as const)("does not treat a divider in %s as a detached line", async (_description, style) => {
  const restore = forceSquircleFallback();
  const { body, surface } = renderDivider();
  // The square paint is the surface's own child, at the spot .square::after takes: WebKit paints nothing a positioned
  // descendant of a transformed element draws outside an ancestor with opacity below 1, and the fallback's host has 0.9999.
  surface.insertAdjacentHTML("beforeend", '<i style="position:absolute;left:-12px;top:-12px;width:8px;height:8px;background:#b44939"></i>');
  body.style.cssText = style;
  body.insertAdjacentHTML("beforeend", '<style>.divider-body::before { width:200px; right:auto; }</style>');
  const capture = state.__ouroPaintCapture!;
  let hidden = 0;
  state.__ouroPaintCapture = (clip) => {
    if (getComputedStyle(body, "::before").visibility === "hidden") hidden++;
    return capture(clip);
  };
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("article.divider-surface.rounded-ouro-xl");
  expect(hidden).toBe(0);
  restore();
}, paintTimeout);

function renderUnderlinedMark() {
  const root = render(`<style>
    .underlined-line { width:238.03125px; font:16px/24px Arial, sans-serif; transform:scale(3); transform-origin:top left; }
    .underlined-mark { box-decoration-break:clone; border-radius:1.086px; color:#333; -webkit-text-fill-color:transparent;
      background:rgba(0,102,204,.1); --sq-tl:2px; --sq-tr:2px; --sq-br:2px; --sq-bl:2px; }
  </style><div class="underlined-line"><span class="underlined-ancestor" data-ouro-paint-line="existing"
    style="text-decoration:underline dotted #0066cc 2px !important; text-underline-offset:4px"><span class="underlined-mark">Blue bird follows a winding path past the garden gate today.</span></span></div>`);
  return {
    ancestor: root.querySelector<HTMLElement>(".underlined-ancestor")!,
    mark: root.querySelector<HTMLElement>(".underlined-mark")!,
  };
}

it("separates an ancestor's detached underline without hiding square paint", async () => {
  const { ancestor, mark } = renderUnderlinedMark();
  const original = ancestor.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  let hidden = 0;
  state.__ouroPaintCapture = (clip) => {
    if (getComputedStyle(ancestor).textDecorationColor === "rgba(0, 0, 0, 0)") hidden++;
    return capture(clip);
  };
  expect(mark.getClientRects().length).toBe(2);
  expect(await findSquirclePaint()).toEqual([]);
  expect(hidden).toBeGreaterThan(0);
  expect(ancestor.getAttribute("style")).toBe(original);
  expect(ancestor.getAttribute("data-ouro-paint-line")).toBe("existing");
}, paintTimeout);

it("restores an ordinary detached underline without leaving a marker", async () => {
  const { ancestor } = renderUnderlinedMark();
  ancestor.style.cssText = "text-decoration:underline dotted #0066cc 2px;text-underline-offset:4px";
  ancestor.removeAttribute("data-ouro-paint-line");
  const original = ancestor.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  let hidden = 0;
  state.__ouroPaintCapture = (clip) => {
    if (getComputedStyle(ancestor).textDecorationColor === "rgba(0, 0, 0, 0)") hidden++;
    return capture(clip);
  };
  expect(await findSquirclePaint()).toEqual([]);
  expect(hidden).toBeGreaterThan(0);
  expect(ancestor.getAttribute("style")).toBe(original);
  expect(ancestor.hasAttribute("data-ouro-paint-line")).toBe(false);
}, paintTimeout);

it("restores a detached underline when a capture changes another style", async () => {
  const { ancestor } = renderUnderlinedMark();
  const capture = state.__ouroPaintCapture!;
  const color = ancestor.style.getPropertyValue("text-decoration-color");
  state.__ouroPaintCapture = (clip) => {
    if (getComputedStyle(ancestor).textDecorationColor === "rgba(0, 0, 0, 0)") {
      ancestor.style.color = "#123456";
      throw new Error("capture interrupted");
    }
    return capture(clip);
  };
  await expect(findSquirclePaint()).rejects.toThrow("capture interrupted");
  expect(ancestor.style.getPropertyValue("text-decoration-color")).toBe(color);
  expect(ancestor.style.getPropertyPriority("text-decoration-color")).toBe("important");
  expect(ancestor.style.color).toBe("rgb(18, 52, 86)");
  expect(ancestor.getAttribute("data-ouro-paint-line")).toBe("existing");
}, paintTimeout);

it("keeps a concurrent detached-underline change when a capture fails", async () => {
  const { ancestor } = renderUnderlinedMark();
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = (clip) => {
    if (getComputedStyle(ancestor).textDecorationColor === "rgba(0, 0, 0, 0)") {
      ancestor.style.setProperty("text-decoration-color", "#ff4400", "important");
      throw new Error("capture interrupted");
    }
    return capture(clip);
  };
  await expect(findSquirclePaint()).rejects.toThrow("capture interrupted");
  expect(ancestor.style.getPropertyValue("text-decoration-color")).toBe("rgb(255, 68, 0)");
  expect(ancestor.style.getPropertyPriority("text-decoration-color")).toBe("important");
  expect(ancestor.getAttribute("data-ouro-paint-line")).toBe("existing");
}, paintTimeout);

it("finds square paint beneath a detached underline", async () => {
  const { ancestor, mark } = renderUnderlinedMark();
  ancestor.style.textUnderlineOffset = "0px";
  mark.style.background = "#b44939";
  mark.style.borderRadius = "0px";
  for (const corner of ["tl", "tr", "br", "bl"]) mark.style.setProperty(`--sq-${corner}`, "8px");
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("span.underlined-mark");
}, paintTimeout);

it("keeps a wrapped surface clear when its underline is removed", async () => {
  const { ancestor } = renderUnderlinedMark();
  ancestor.style.setProperty("text-decoration-line", "none", "important");
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it("keeps an independent pill and a hairline inside an unpainted squircle", async () => {
  render(`<div style="position:relative;width:160px;height:120px;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px">
    <div style="position:absolute;left:30px;top:40px;width:100px;height:20px;border-radius:50%"><div style="width:100%;height:100%;border-radius:inherit;background:#c65"></div></div>
    <div style="position:absolute;left:30px;top:70px;width:40px;height:0;border-top:1px solid #c65"></div>
  </div>`);
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

function nestedLayers(layer: string, radius = "9.6px"): string {
  return `<style>
    .nest-stage { position: relative; width: 220px; height: 80px; background: rgb(245, 239, 224); }
    .nest-stage button { position: absolute; left: 40px; top: 20px; width: 133.55px; height: 40px; margin: 0; padding: 0; border: 0;
      background: transparent; border-radius: ${radius}; corner-shape: squircle; isolation: isolate; }
    .nest-stage button::before { content: ""; position: absolute; inset: -2px; z-index: -10; border-radius: 11.6px; corner-shape: squircle;
      background: rgb(245, 239, 224); }
    .nest-stage .layer { position: absolute; pointer-events: none; border: 2px solid rgb(31, 36, 28); corner-shape: squircle; }
    .nest-stage .tile { position: relative; box-sizing: border-box; display: block; width: 100%; height: 100%; border: 1px solid rgb(203, 214, 196);
      border-radius: ${radius}; corner-shape: squircle; background: rgb(245, 239, 224); }
  </style><div class="nest-stage"><button>${layer}<span class="tile"><span>Ouroboros</span></span>
    <span style="display:none"></span><svg width="1" height="1"></svg></button></div>`;
}

it.each([
  ["a ring that nests outside", '<span class="layer" style="inset:-4px;border-radius:13.6px"></span>', "9.6px", ["layer", "tile"]],
  ["no ring", "", "9.6px", ["tile"]],
  ["a ring with square corners on a partly square surface", '<span class="layer" style="inset:-4px;border-radius:13.6px 13.6px 0 0"></span>', "9.6px 9.6px 0 0", ["layer", "tile"]],
  ["a ring rounder than the surface's corners allow", '<span class="layer" style="inset:-4px;border-radius:20px"></span>', "9.6px", ["tile"]],
  ["a ring whose vertical radius does not nest", '<span class="layer" style="inset:-4px;border-radius:13.6px / 20px"></span>', "9.6px", ["tile"]],
  ["a ring that rounds the surface's square corners", '<span class="layer" style="inset:-4px;border-radius:13.6px"></span>', "9.6px 9.6px 0 0", ["tile"]],
  ["a ring inside the surface", '<span class="layer" style="inset:4px;border-radius:5.6px"></span>', "9.6px", ["tile"]],
] as const)("judges a native squircle's nested layers as their own surfaces: %s", async (_name, layer, radius, own) => {
  const root = render(nestedLayers(layer, radius));
  const seen = new Set<string>();
  state.__ouroPaintCapture = (clip) => {
    if (root.querySelector("button")!.matches(":has([data-ouro-paint-own])")) {
      for (const el of root.querySelectorAll("[data-ouro-paint-own]")) seen.add(el.className);
    }
    return commands.squircleCapture(clip);
  };
  await findSquirclePaint();
  expect([...seen].sort()).toEqual(own);
  expect(root.querySelector("[data-ouro-paint-own]")).toBeNull();
  expect(document.adoptedStyleSheets.some((sheet) => [...sheet.cssRules].some((rule) => rule.cssText.includes("data-ouro-paint-own")))).toBe(false);
}, paintTimeout);

it("keeps native squircles with nested layers out of shared batches so each clears its nested surfaces", async () => {
  const root = render(`<style>
    .nest-pair { position: relative; width: 320px; height: 80px; background: rgb(245, 239, 224); }
    .nest-pair button { position: absolute; top: 20px; width: 120px; height: 40px; margin: 0; padding: 0; border: 0;
      background: transparent; border-radius: 9.6px; corner-shape: squircle; }
    .nest-pair .tile { position: relative; box-sizing: border-box; display: block; width: 100%; height: 100%;
      border: 1px solid rgb(203, 214, 196); border-radius: 9.6px; corner-shape: squircle; background: rgb(245, 239, 224); }
    .nest-pair .fill { display: block; width: 100%; height: 100%; background: rgb(220, 210, 190); }
  </style><div class="nest-pair">
    <button style="left:16px"><span class="tile"><span class="fill"></span></span></button>
    <button style="left:164px"><span class="tile"><span class="fill"></span></span></button>
  </div>`);
  let markedCaptures = 0;
  state.__ouroPaintCapture = (clip) => {
    if (root.querySelectorAll("[data-ouro-paint-own]").length === 1) markedCaptures++;
    return commands.squircleCapture(clip);
  };
  await findSquirclePaint();
  expect(markedCaptures).toBeGreaterThanOrEqual(2);
  expect(root.querySelector("[data-ouro-paint-own]")).toBeNull();
}, paintTimeout);

it.each([
  ["light", "clipped", false], ["dark", "clipped", false],
  ["light", "fill", true], ["dark", "fill", true],
  ["light", "shadow", true], ["dark", "shadow", true],
  ["light", "child", true], ["dark", "child", true],
  ["light", "descendant", false], ["dark", "descendant", false],
  ["light", "descendant-fill", true], ["dark", "descendant-fill", true],
  ["light", "descendant-shadow", true], ["dark", "descendant-shadow", true],
  ["light", "interior", false], ["dark", "interior", false],
  ["light", "interior-fill", true], ["dark", "interior-fill", true],
] as const)("separates a fallback glass shadow from square paint: %s, %s", async (theme, paint, broken) => {
  const background = theme === "light" ? "#fff" : "#1f1f1f";
  const fill = theme === "light" ? "rgb(255 255 255 / .9)" : "rgb(37 37 37 / .9)";
  const root = render(`<style>
    .glass-stage { width:186px; padding:32px; background:${background}; }
    .glass-surface { position:relative; isolation:isolate; width:186px; height:60px;
      border-top-left-radius:12.1px; corner-shape:round; --sq-tl:22px;
      box-shadow:0 0 2px #0000001f, 0 4px 8px #00000024; }
    .glass-surface::before { content:""; position:absolute; inset:0; z-index:-1;
      border-radius:inherit; background:${fill}; backdrop-filter:blur(20px) saturate(1.8);
      clip-path:path("M 0 22 C 0 13.486 -.2024 7.2028 3.5002 3.5002 C 7.2028 -.2024 13.486 0 22 0 H 186 V 60 H 0 Z"); }
    .glass-surface.fill::before { clip-path:none; border-radius:0; background:#c31; }
    .glass-surface.shadow { border-radius:0; box-shadow:0 0 2px #c31, 0 4px 8px #c31; }
    .glass-surface:is(.descendant, .descendant-fill, .descendant-shadow) { box-shadow:none; }
    .glass-surface > .shadow { position:absolute; inset:0; border-radius:inherit; corner-shape:round;
      box-shadow:0 0 2px #0000001f, 0 4px 8px #00000024; }
    .glass-surface.descendant-shadow > .shadow { border-radius:0; box-shadow:0 0 2px #c31, 0 4px 8px #c31; }
    .glass-surface > .interior { position:absolute; left:64px; top:20px; width:24px; height:24px;
      border-radius:4px; background:#888; box-shadow:0 1px 2px #0005; }
    .glass-surface:is(.child, .descendant-fill, .interior-fill) > div { position:absolute; inset:0; background:#c31; }
  </style><div class="glass-stage"><div class="glass-surface ${paint}">${paint.startsWith("descendant") ? '<i class="shadow"></i>' : ""}${paint.startsWith("interior") ? '<i class="interior"></i>' : ""}${paint === "child" || paint.endsWith("-fill") ? "<div></div>" : ""}</div></div>`);
  const nodes = [root, ...root.querySelectorAll("*")];
  const styles = nodes.map((node) => node.getAttribute("style"));
  expect((await findSquirclePaint()).map((issue) => issue.element)).toEqual(broken ? [`div.glass-surface.${paint}`] : []);
  expect(nodes.map((node) => node.getAttribute("style"))).toEqual(styles);
}, paintTimeout);

it.each([
  ["a same-size shadow", false, false],
  ["a smaller shadow", true, false],
  ["a same-size descendant shadow", false, true],
  ["a smaller descendant shadow", true, true],
] as const)("finds a square child beside %s", async (_description, smaller, descendant) => {
  const root = render(`<div style="position:relative;width:160px;height:120px">
    <div class="surface" style="position:absolute;inset:0;background:#fff;border-radius:15.4px;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px">
      <div style="position:absolute;left:0;top:0;width:12px;height:12px;background:#c65"></div>
    </div>
    <div class="ring" style="position:absolute;inset:0;border-radius:15.4px;corner-shape:round;box-shadow:0 2px 6px #0005"></div>
  </div>`);
  const ring = root.querySelector<HTMLElement>(".ring")!;
  if (descendant) root.querySelector(".surface")!.append(ring);
  if (smaller) {
    ring.style.right = "auto";
    ring.style.bottom = "auto";
    ring.style.width = "80px";
    ring.style.height = "60px";
  }
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
}, paintTimeout);

it.each(["plain", "shadow", "unresolved shadow", "blur"] as const)("attributes protruding pseudo-elements without changing hit-test styles: %s", async (effect) => {
  const root = render(`<style>
    .surface::before { content:""; position:absolute; left:-12px; top:-12px; width:8px; height:8px; background:#c65; }
    .shadow::before { box-shadow:0 0 3px #000; }
  </style><div class="surface" data-ouro-paint-hit="existing" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px;pointer-events:none !important"></div>`);
  const surface = root.querySelector<HTMLElement>(".surface")!;
  if (effect !== "plain") surface.classList.add("shadow");
  if (effect === "blur") surface.style.filter = "blur(1px)";
  const original = surface.getAttribute("style");
  const computed = window.getComputedStyle.bind(window);
  const styles = effect === "unresolved shadow" ? vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo);
    return element !== surface || pseudo ? style : new Proxy(style, {
      get(target, property) {
        if (property === "filter" || property === "textShadow" || property === "outlineWidth") return "";
        if (property === "boxShadow") return "unresolved";
        if (property === "outlineStyle") return "solid";
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }) : undefined;
  try {
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain(effect === "plain" ? "div.surface" : "div.surface.shadow");
    expect(surface.getAttribute("style")).toBe(original);
    expect(surface.getAttribute("data-ouro-paint-hit")).toBe("existing");
  } finally {
    styles?.mockRestore();
  }
}, paintTimeout);

it.each([
  ["a stable SVG shadow", false],
  ["an SVG shadow whose width changes during capture", true],
] as const)("detects protruding pseudo paint beside %s", async (_description, changing) => {
  const root = render(`<style>.surface::before { content:""; position:absolute; left:-12px; top:-12px; width:8px; height:8px; background:#c65; }</style>
    <div style="position:relative;width:160px;height:120px">
      <div class="surface" style="position:absolute;inset:0;background:#fff;border-radius:15.4px;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"></div>
      <svg class="shadow" style="position:absolute;inset:0;width:160px;height:120px;border-radius:15.4px;box-shadow:0 2px 6px #0005"></svg>
    </div>`);
  const svg = root.querySelector("svg")!;
  const original = svg.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  const computed = window.getComputedStyle.bind(window);
  let captures = 0;
  state.__ouroPaintCapture = async (clip) => {
    const image = await capture(clip);
    captures++;
    return image;
  };
  const styles = changing ? vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo);
    return element !== svg || captures < 3 ? style : new Proxy(style, {
      get(target, property) {
        if (property === "width") return "0px";
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }) : undefined;
  try {
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
    expect(svg.getAttribute("style")).toBe(original);
  } finally {
    styles?.mockRestore();
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("separates an unrelated changing overlay from a surface with a pseudo-element", async () => {
  const root = render(`<style>
    .stage { position:relative; left:20px; top:20px; width:160px; height:120px; }
    .surface { position:absolute; inset:0; background:#cdd7df; border-radius:18px; clip-path:inset(0 round 18px);
      --sq-tl:18px; --sq-tr:18px; --sq-br:18px; --sq-bl:18px; }
    .surface::before { content:""; position:absolute; left:80px; top:50px; width:8px; height:8px; background:#c65; }
    .overlay { position:absolute; left:10px; top:10px; width:20px; height:20px; background:#1d1d1f; }
    .stage:has(.surface[style*="clip-path"]) + .overlay, .stage:has(.surface[data-ouro-paint-solo]) + .overlay { background:#2e2e30; }
    .stage:has(.surface[style*="opacity: 0"]) + .overlay { background:#272729; }
  </style><div class="stage"><div class="surface"></div></div><div class="overlay"></div>`);
  const surface = root.querySelector(".surface")!;
  expect(await findSquirclePaint()).toEqual([]);
  expect(surface.hasAttribute("data-ouro-paint-hit")).toBe(false);
  expect(surface.hasAttribute("style")).toBe(false);
}, paintTimeout);

it("ignores a neighboring raster change while finding real paint beyond the box", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:white;border-radius:28px;corner-shape:squircle;box-shadow:0 4px 12px #0008"></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const capture = state.__ouroPaintCapture!;
  let leaking = false;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "rgb(120,130,140)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const hidden = getComputedStyle(surface).opacity === "0" || surface.hasAttribute("data-ouro-paint-solo");
    const masked = surface.style.getPropertyValue("clip-path") !== "";
    if ((!leaking && hidden) || (leaking && !hidden && !masked)) {
      const rect = surface.getBoundingClientRect();
      context.fillStyle = leaking ? "#c20" : "rgb(126,136,146)";
      context.fillRect(rect.left - clip.x - 10, rect.top - clip.y - 10, 5, 5);
    }
    return canvas.toDataURL();
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    leaking = true;
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("detects visible paint outside a low-opacity surface", async () => {
  render('<div id="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;opacity:.04"><div style="position:absolute;inset:0;background:#000"></div></div>');
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
}, paintTimeout);

it("detects important paint on a MathML descendant outside a shadowed surface", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;box-shadow:0 4px 12px #0008"><math style="position:absolute;left:-12px;top:-12px;width:8px;height:8px;background:#f40;opacity:1 !important"></math></div>');
  const math = root.querySelector("math")!;
  const foreign = document.createElementNS("urn:example", "foreign");
  foreign.setAttribute("style", "color:red");
  root.querySelector("#surface")!.append(foreign);
  const original = math.getAttribute("style");
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  expect(math.getAttribute("style")).toBe(original);
}, paintTimeout);

it("isolates a surface holding a video, whose sources never take the probe's style", async () => {
  // ouroboros-website's workshop clip (ouro-ui#5565): a shadowed squircle around a <video> with <source> children.
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;box-shadow:0 4px 12px #0008;overflow:hidden"><video muted playsinline preload="none" width="160" height="120" style="display:block;width:100%;height:100%"><source src="clip.webm" type="video/x-ouro-none"><source src="clip.mp4" type="video/x-ouro-none"></video></div>');
  // Chromium gives a source no style from the probe's rule ("" or "1"); WebKit does. In both it has no box.
  expect(root.querySelector("source")!.getClientRects()).toHaveLength(0);
  expect(await findSquirclePaint()).toEqual([]);
  // The scan still sees real paint beyond the corner beside the video.
  const surface = root.querySelector<HTMLElement>("#surface")!;
  surface.style.overflow = "visible";
  surface.insertAdjacentHTML("beforeend", '<div style="position:absolute;left:-10px;top:-10px;width:24px;height:24px;background:#f40"></div>');
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
}, paintTimeout);

it("accepts a percent-encoded PNG capture as well as base64", async () => {
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = async (clip) => {
    const data = await capture(clip);
    const binary = atob(data.slice(data.indexOf(",") + 1));
    return `data:image/png,${[...binary].map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")}`;
  };
  try {
    render('<div id="surface" style="position:relative;width:120px;height:80px;background:#fff;border-radius:20px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#f40"></div></div>');
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("judges each nested corner and honors explained allowances", () => {
  const root = render('<div id="outer" style="position:relative;width:160px;height:120px;background:#345;border-radius:24px;corner-shape:squircle"><div id="inner" style="position:absolute;inset:4px;background:#789;border-radius:20px;corner-shape:squircle"></div></div>');
  const outer = root.querySelector<HTMLElement>("#outer")!;
  const inner = root.querySelector<HTMLElement>("#inner")!;
  expect(findCornerIssues()).toEqual([]);
  for (const [property, name] of [
    ["border-top-left-radius", "top left"],
    ["border-top-right-radius", "top right"],
    ["border-bottom-right-radius", "bottom right"],
    ["border-bottom-left-radius", "bottom left"],
  ]) {
    inner.style.setProperty(property!, "8px");
    expect(findCornerIssues()[0]?.detail).toContain(name);
    inner.style.removeProperty(property!);
  }
  inner.style.setProperty("corner-shape", "round");
  expect(findCornerIssues()[0]?.detail).toContain("both corners must be squircles");
  inner.setAttribute("data-ouro-allow", "corners-nest");
  expect(findCornerIssues()).toHaveLength(1);
  inner.setAttribute("data-ouro-allow-why", "a deliberate inset");
  expect(findCornerIssues()).toEqual([]);
  inner.removeAttribute("data-ouro-allow");
  outer.hidden = true;
  expect(findCornerIssues()).toEqual([]);
  outer.hidden = false;
  outer.style.opacity = "0.01";
  expect(findCornerIssues()).toEqual([]);
});

it("compares a wrapped surface only at the corners its lines paint", () => {
  const root = render(`<style>
    p { width:320px; margin:0; font:14px/24px monospace; }
    code { padding:3px 4px; background:#ddd; border-radius:8px; corner-shape:squircle; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
  </style><p><code id="separate" style="border-radius:4px">@/*</code> <code id="wrapped">npx shadcn add<br>button</code></p>`);
  const separate = root.querySelector("#separate")!.getBoundingClientRect();
  const wrapped = root.querySelector<HTMLElement>("#wrapped")!;
  const bounds = wrapped.getBoundingClientRect();
  expect(wrapped.getClientRects()).toHaveLength(2);
  expect([separate.left, separate.top]).toEqual([bounds.left, bounds.top]);
  expect(findCornerIssues()).toEqual([]);
  wrapped.insertAdjacentHTML("beforeend", '<b style="position:fixed;width:12px;height:12px;background:#579;border-radius:2px;corner-shape:squircle"></b>');
  const chip = wrapped.querySelector("b")!;
  const intoFirstLine = () => {
    const line = wrapped.getClientRects()[0]!;
    chip.style.left = `${line.right - 14}px`;
    chip.style.top = `${line.top + 2}px`;
  };
  intoFirstLine();
  expect(findCornerIssues().map((issue) => issue.detail)).toEqual([expect.stringMatching(/^top right: 2px/)]);
  wrapped.style.setProperty("-webkit-box-decoration-break", "slice");
  intoFirstLine();
  expect(findCornerIssues()).toEqual([]);
});

it("measures a wrapped surface's corner from the line that paints it", () => {
  const root = render(`<style>
    #card { box-sizing:content-box; width:200px; padding:4px; background:#ddd; border-radius:24px; corner-shape:squircle; font:14px/20px monospace; text-align:center; }
    #mark { padding:1px 6px; background:#579; border-radius:8px; corner-shape:squircle; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
    #mark i { display:inline-block; height:8px; }
  </style><div id="card">Notes<br><span id="mark"><i style="width:188px"></i><br><i style="width:182px"></i></span></div>`);
  expect(findCornerIssues().map((issue) => issue.detail)).toEqual([
    expect.stringMatching(/^bottom right: 8px, expected 17x\d+px; bottom left: 8px, expected 17x\d+px:/),
  ]);
  const mark = root.querySelector<HTMLElement>("#mark")!;
  mark.style.borderRadius = "40px";
  const drawn = /^bottom right: (\d+)px/.exec(findCornerIssues()[0]!.detail)![1];
  expect(Math.abs(Number(drawn) - mark.getClientRects()[1]!.height / 2)).toBeLessThan(1);
  mark.style.borderRadius = "";
  mark.style.setProperty("-webkit-box-decoration-break", "slice");
  root.querySelectorAll<HTMLElement>("i")[1]!.style.width = "188px";
  expect(findCornerIssues().map((issue) => issue.detail)).toEqual([
    expect.stringMatching(/^bottom right: 8px, expected 17x\d+px; bottom left: 0px, expected 17x\d+px:/),
  ]);
});

it("limits a surface split across columns by its joined height", () => {
  const root = render(`<div style="width:200px;height:100px;columns:2;column-gap:20px;column-fill:auto">
    <div id="split" style="height:140px;background:#ddd;border-radius:24px;corner-shape:squircle"></div></div>`);
  const split = root.querySelector<HTMLElement>("#split")!;
  expect([...split.getClientRects()].map(({ height }) => height)).toEqual([100, 40]);
  const last = split.getClientRects()[1]!;
  root.insertAdjacentHTML("beforeend", `<b style="position:fixed;left:${last.right - 24}px;top:${last.bottom - 24}px;width:20px;height:20px;background:#579;border-radius:4px;corner-shape:squircle"></b>`);
  expect(findCornerIssues().map((issue) => issue.detail)).toEqual([expect.stringMatching(/^bottom right: 4px, expected 20px/)]);
});

it("scales a surface split across columns with the card around it", () => {
  const root = render(`<div style="transform:scale(1.5);transform-origin:0 0;width:200px;height:100px;columns:2;column-gap:20px;column-fill:auto"><div style="display:contents">
    <div id="split" style="height:140px;background:#ddd;border-radius:24px;corner-shape:squircle"></div></div></div>`);
  const split = root.querySelector<HTMLElement>("#split")!;
  expect([...split.getClientRects()].map(({ height }) => height)).toEqual([150, 60]);
  const last = split.getClientRects()[1]!;
  root.insertAdjacentHTML("beforeend", `<b style="position:fixed;left:${last.right - 24}px;top:${last.bottom - 24}px;width:20px;height:20px;background:#579;border-radius:4px;corner-shape:squircle"></b>`);
  expect(findCornerIssues().map((issue) => issue.detail)).toEqual([expect.stringMatching(/^bottom right: 4px, expected 32px/)]);
});

it("does not take a wrapped surface's short last line for one its card clips", () => {
  const root = render(`<style>
    #card { box-sizing:content-box; width:200px; overflow:hidden; background:#ddd; border-radius:24px; corner-shape:squircle; font:14px/20px monospace; }
    #mark { padding:1px 6px; background:#579; border-radius:8px; corner-shape:squircle; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
    #mark i { display:inline-block; height:8px; }
  </style><div id="card">Notes<br><span id="mark"><i style="width:188px"></i><br><i style="width:184px"></i></span></div>`);
  const mark = root.querySelector<HTMLElement>("#mark")!;
  const below = root.querySelector("#card")!.getBoundingClientRect().bottom - mark.getBoundingClientRect().bottom;
  mark.style.paddingBottom = `${1 + below}px`;
  expect(findCornerIssues().map((issue) => issue.detail)).toEqual([expect.stringMatching(/^bottom right: 8px, expected 20x24px/)]);
});

it("treats a clipped full-size fill as the outer paint and checks a native window edge", () => {
  const root = render('<div id="outer" style="position:relative;width:160px;height:120px;overflow:hidden;background:#345;border-radius:24px;corner-shape:squircle"><div id="fill" style="position:absolute;inset:0;background:#789"></div></div>');
  expect(findCornerIssues()).toEqual([]);
  root.innerHTML = '<div id="window-panel" style="position:fixed;inset:4px;background:#789;border-radius:8px;corner-shape:squircle"></div>';
  expect(findCornerIssues()).toEqual([]);
  expect(findCornerIssues({ windowRadius: 32 })[0]?.element).toContain("native window");
});

it("uses the clipping corner when a divider is on the opposite edge", () => {
  const root = render('<div id="outer" style="position:relative;width:160px;height:120px;overflow:hidden;background:#345;border-radius:24px;corner-shape:squircle"><div id="bar" style="position:absolute;inset:0 0 auto;height:40px;background:#789;border-bottom:1px solid #123"></div></div>');
  const bar = root.querySelector<HTMLElement>("#bar")!;
  expect(findCornerIssues()).toEqual([]);
  bar.style.borderTop = "1px solid #123";
  expect(findCornerIssues().find((issue) => issue.element === "div#bar in div#outer")?.detail).toContain("top left");
  bar.style.borderTop = "";
  bar.style.boxShadow = "inset 0 0 0 2px #123";
  expect(findCornerIssues().find((issue) => issue.element === "div#bar in div#outer")?.detail).toContain("top left");
  bar.style.boxShadow = "0 10px 14px -12px #123";
  expect(findCornerIssues()).toEqual([]);
});

it("checks a larger painted corner even when its outer frame clips", () => {
  const root = render('<div id="outer" style="position:relative;width:160px;height:120px;overflow:hidden;background:#345;border-radius:24px;corner-shape:squircle"><div id="inner" style="position:absolute;inset:0;background:#789;border-radius:32px;corner-shape:squircle"></div></div>');
  const inner = root.querySelector<HTMLElement>("#inner")!;
  expect(findCornerIssues().find((issue) => issue.element === "div#inner in div#outer")?.detail).toContain("32px, expected 24px");
  inner.style.borderRadius = "8px";
  expect(findCornerIssues()).toEqual([]);
});

it("compares the visible curves through an unpainted clipping layer", () => {
  const root = render(`<div id="outer" style="position:relative;width:200px;height:160px;box-shadow:0 2px 6px #0002;border-radius:17.6px;--sq-tl:32px;--sq-tr:32px;--sq-br:32px;--sq-bl:32px">
    <div id="clip" style="position:absolute;left:8px;top:8px;width:100px;height:100px;overflow:hidden"><div id="tile" style="position:absolute;inset:0;background:#789"></div></div>
  </div>`);
  const clip = root.querySelector<HTMLElement>("#clip")!;
  const tile = root.querySelector<HTMLElement>("#tile")!;
  const shape = (element: HTMLElement, radius: number, round = false) => {
    element.style.borderRadius = `${radius * (round ? 1 : .55)}px`;
    element.style.clipPath = round ? "none" : "inset(0)";
    element.style.setProperty("corner-shape", "round");
    for (const corner of ["tl", "tr", "br", "bl"]) element.style.setProperty(`--sq-${corner}`, round ? "0px" : `${radius}px`);
  };
  shape(clip, 24);
  shape(tile, 0);
  expect(findCornerIssues()).toEqual([]);
  shape(clip, 12);
  expect(findCornerIssues()[0]?.detail).toContain("12px, expected 24px");
  shape(clip, 24, true);
  expect(findCornerIssues()[0]?.detail).toContain("both corners must be squircles");
  shape(clip, 24);
  shape(tile, 32);
  expect(findCornerIssues()[0]?.detail).toContain("32px, expected 24px");
  shape(tile, 5, true);
  expect(findCornerIssues()).toEqual([]);
  shape(tile, 14, true);
  expect(findCornerIssues()[0]?.detail).toContain("incompatible clipping curves");
  if (CSS.supports("corner-shape", "bevel")) {
    shape(clip, 24, true);
    clip.style.setProperty("corner-shape", "bevel");
    shape(tile, 32);
    expect(findCornerIssues()[0]?.detail).toContain("incompatible clipping curves");
    shape(clip, 24);
    shape(tile, 32, true);
    tile.style.setProperty("corner-shape", "bevel");
    expect(findCornerIssues()[0]?.detail).toContain("incompatible clipping curves");
  }
  if (CSS.supports("corner-shape", "squircle")) {
    shape(clip, 24, true);
    shape(tile, 24, true);
    clip.style.borderRadius = "12px / 24px";
    tile.style.borderRadius = "24px / 12px";
    clip.style.setProperty("corner-shape", "squircle");
    tile.style.setProperty("corner-shape", "squircle");
    expect(findCornerIssues()[0]?.detail).toContain("incompatible clipping curves");
    tile.style.borderRadius = "32px / 12px";
    expect(findCornerIssues()[0]?.detail).toContain("incompatible clipping curves");
  }
});

it("treats a picture clipped at the top corners as the frame's paint", async () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  canvas.getContext("2d")!.fillRect(0, 0, 1, 1);
  const root = render(`<div style="position:relative;width:180px;height:160px;overflow:hidden;background:#345;border-radius:24px;corner-shape:squircle"><img alt="" src="${canvas.toDataURL()}" style="position:absolute;top:0;left:0;width:180px;height:80px"></div>`);
  await root.querySelector("img")!.decode();
  expect(findCornerIssues()).toEqual([]);
});

it("judges only the corners an image actually paints", async () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 40;
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#789";
  pen.fillRect(10, 10, 20, 20);
  const transparent = canvas.toDataURL();
  pen.fillRect(0, 0, 40, 40);
  const opaque = canvas.toDataURL();
  const root = render(`<div id="frame" style="position:relative;width:160px;height:120px;background:#345;border-radius:24px;corner-shape:squircle"><img id="image" alt="" src="${transparent}" style="position:absolute;inset:4px;width:152px;height:112px"></div>`);
  const image = root.querySelector<HTMLImageElement>("#image")!;
  await image.decode();
  expect(findCornerIssues()).toEqual([]);
  image.src = opaque;
  await image.decode();
  expect(findCornerIssues()[0]?.detail).toContain("top left");
  image.style.objectFit = "contain";
  expect(findCornerIssues()).toEqual([]);
  image.style.objectPosition = "left top";
  expect(findCornerIssues()[0]?.detail).toContain("top left");
  expect(findCornerIssues()[0]?.detail).not.toContain("top right");
  image.style.objectPosition = "right top";
  expect(findCornerIssues()[0]?.detail).toContain("top right");
  expect(findCornerIssues()[0]?.detail).not.toContain("top left");
  image.style.objectPosition = "calc(100% - 5px) center";
  expect(findCornerIssues()).toEqual([]);
  image.style.objectPosition = "right 5px bottom 5px";
  expect(findCornerIssues()).toEqual([]);
  image.style.objectFit = "none";
  image.style.objectPosition = "left top";
  expect(findCornerIssues()[0]?.detail).toContain("top left");
  expect(findCornerIssues()[0]?.detail).not.toContain("bottom right");
  image.style.objectFit = "scale-down";
  expect(findCornerIssues()[0]?.detail).toContain("top left");
  image.style.objectFit = "cover";
  expect(findCornerIssues()[0]?.detail).toContain("top left");
  canvas.width = 80;
  canvas.height = 40;
  canvas.getContext("2d")!.fillRect(0, 0, 80, 40);
  image.src = canvas.toDataURL();
  await image.decode();
  image.style.objectFit = "contain";
  image.style.objectPosition = "center top";
  expect(findCornerIssues()[0]?.detail).toContain("top left");
  expect(findCornerIssues()[0]?.detail).not.toContain("bottom left");
  image.style.objectPosition = "center bottom";
  expect(findCornerIssues()[0]?.detail).toContain("bottom left");
  expect(findCornerIssues()[0]?.detail).not.toContain("top left");
  image.src = opaque;
  await image.decode();
  image.style.objectFit = "cover";
  image.style.padding = "2px";
  expect(findCornerIssues()).toEqual([]);
  image.style.padding = "";
  const drawing = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage").mockImplementation(() => { throw new Error("image decode failed"); });
  try {
    expect(() => findCornerIssues()).toThrow("image decode failed");
  } finally {
    drawing.mockRestore();
  }
  image.src = transparent;
  await image.decode();
  image.style.border = "1px solid red";
  expect(findCornerIssues()[0]?.detail).toContain("top right");
  const imageUrl = await commands.cornerImageServer({ data: opaque });
  if (imageUrl === null) throw new Error("The corner image server did not start.");
  try {
    image.style.border = "";
    image.style.objectFit = "fill";
    image.src = imageUrl;
    await image.decode();
    expect(findCornerIssues()[0]?.detail).toContain("cannot inspect");
    image.style.border = "1px solid red";
    expect(findCornerIssues()[0]?.detail).toContain("expected 20px");
    root.innerHTML = `<div style="position:relative;width:160px;height:120px">
      <img alt="" src="${imageUrl}" style="position:absolute;inset:0;width:160px;height:120px;border-radius:24px;corner-shape:squircle">
      <div style="position:absolute;inset:4px;background:#789;border-radius:6px;corner-shape:squircle"></div>
    </div>`;
    await root.querySelector("img")!.decode();
    expect(findCornerIssues()[0]?.detail).toContain("cannot inspect");
  } finally {
    await commands.cornerImageServer({ data: null });
  }
});

it("reports an image position the browser cannot resolve", async () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 20;
  canvas.getContext("2d")!.fillRect(0, 0, 20, 20);
  const root = render(`<div style="position:relative;width:160px;height:120px;background:#345;border-radius:24px;corner-shape:squircle"><img alt="" src="${canvas.toDataURL()}" style="position:absolute;inset:4px;width:152px;height:112px;object-fit:contain"></div>`);
  const image = root.querySelector("img")!;
  await image.decode();
  const computed = window.getComputedStyle.bind(window);
  let position = "left top";
  const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo);
    return element === image ? new Proxy(style, {
      get(target, property) {
        if (property === "objectPosition") return position;
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) : style;
  });
  try {
    image.style.objectPosition = position;
    expect(findCornerIssues()[0]?.detail).toContain("top left");
    position = "right bottom";
    image.style.objectPosition = position;
    expect(findCornerIssues()[0]?.detail).toContain("bottom right");
    position = "center center";
    image.style.objectPosition = position;
    expect(findCornerIssues()).toEqual([]);
    position = "right 5px bottom 5px";
    image.style.objectPosition = position;
    expect(findCornerIssues()).toEqual([]);
    position = "left 5px top 5px";
    image.style.objectPosition = position;
    expect(findCornerIssues()).toEqual([]);
    position = "left 1em top 5px";
    expect(findCornerIssues()[0]?.detail).toContain("cannot resolve the image's object-position");
    position = "unresolved-position";
    expect(findCornerIssues()[0]?.detail).toContain("cannot resolve the image's object-position");
  } finally {
    spy.mockRestore();
  }
});

it("does not nest against a transparent corner of an outer picture", async () => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 40;
  canvas.getContext("2d")!.fillRect(10, 10, 20, 20);
  const root = render(`<div style="position:relative;width:160px;height:120px">
    <img alt="" src="${canvas.toDataURL()}" style="position:absolute;inset:0;width:160px;height:120px;border-radius:24px;corner-shape:squircle">
    <div style="position:absolute;inset:4px;background:#789;border-radius:6px;corner-shape:squircle"></div>
  </div>`);
  const image = root.querySelector("img")!;
  await image.decode();
  expect(findCornerIssues()).toEqual([]);
  image.style.background = "#345";
  expect(findCornerIssues().map((issue) => issue.detail)).toContainEqual(expect.stringContaining("expected 20px"));
});

it("reads elliptical, percentage, scaled and fallback radii on painted geometric siblings", () => {
  const root = render('<div id="area" style="position:relative;width:200px;height:160px;transform:scale(.8);transform-origin:top left"><div class="shell" style="position:absolute;inset:0;background:linear-gradient(red,blue);border-radius:32px / 24px;corner-shape:squircle"></div><div class="panel" style="position:absolute;inset:4px;background:rgba(255,255,255,.5);border-radius:28px / 20px;corner-shape:squircle"></div></div>');
  const panel = root.querySelector<HTMLElement>(".panel")!;
  expect(findCornerIssues()).toEqual([]);
  panel.style.borderTopLeftRadius = "20% 10%";
  expect(findCornerIssues()[0]?.detail).toContain("top left");
  panel.style.borderTopLeftRadius = "28px 20px";
  const shell = root.querySelector<HTMLElement>(".shell")!;
  for (const element of [shell, panel]) {
    element.style.setProperty("corner-shape", "round");
    element.style.borderRadius = element === shell ? "32px" : "28px";
    element.style.clipPath = "inset(0 round 2px)";
    for (const corner of ["tl", "tr", "br", "bl"]) {
      element.style.setProperty(`--sq-${corner}`, element === shell ? "32px" : "28px");
    }
  }
  expect(findCornerIssues()).toEqual([]);
});

it("recognizes visible fills and edges without treating hidden or identical surfaces as corners", () => {
  const root = render('<div style="width:160px;height:120px;position:relative;background:#345;border-radius:24px;corner-shape:squircle"><div id="inner" style="position:absolute;inset:4px;border-radius:8px;corner-shape:squircle"></div></div>');
  const inner = root.querySelector<HTMLElement>("#inner")!;
  expect(findCornerIssues()).toEqual([]);
  for (const style of [
    "background-image:linear-gradient(red,blue)",
    "background-color:rgba(255,255,255,.5)",
    "border:1px solid red",
    "outline:1px solid red",
    "box-shadow:0 0 1px red",
  ]) {
    inner.style.cssText = `position:absolute;inset:4px;border-radius:8px;corner-shape:squircle;${style}`;
    expect(findCornerIssues()).toHaveLength(1);
  }
  inner.style.cssText = "position:absolute;inset:4px;border-radius:8px;corner-shape:squircle;background:#345";
  expect(findCornerIssues()).toEqual([]);
  inner.style.background = "red";
  inner.className = "sr-only";
  expect(findCornerIssues()).toEqual([]);
});

it("handles filled ancestors, unclipped overlays, pills and very small scaled boxes", () => {
  const root = render('<div style="width:160px;height:120px;position:relative;background:linear-gradient(red,blue);border-radius:24px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#fff"></div></div>');
  expect(findCornerIssues()).toHaveLength(1);
  const outer = root.firstElementChild as HTMLElement;
  const inner = outer.firstElementChild as HTMLElement;
  outer.style.overflow = "hidden";
  inner.style.outline = "0px solid red";
  expect(findCornerIssues()).toEqual([]);
  root.innerHTML = '<div style="width:120px;height:120px;position:relative;background:#345;border-radius:50%;corner-shape:squircle"><div style="position:absolute;inset:4px;background:red"></div></div>';
  expect(findCornerIssues()).toEqual([]);
  root.innerHTML = '<div style="width:160px;height:120px;position:relative;background:#345;border-radius:80px / 20px;corner-shape:squircle"><div style="position:absolute;left:40px;top:40px;width:40px;height:40px;background:red"></div></div><div style="width:.4px;height:.4px;transform:scale(10);background:red"></div>';
  expect(findCornerIssues()).toEqual([]);
});

it("validates and resolves native window geometry at the current viewport size", () => {
  render('<div class="panel" style="position:fixed;inset:8px;background:#789;border-radius:12px;corner-shape:squircle"></div>');
  const insets = { top: 13, right: 7, bottom: 5, left: 3 };
  const bounds = { x: -insets.left, y: -insets.top, width: innerWidth + insets.left + insets.right, height: innerHeight + insets.top + insets.bottom };
  const describe = ({ element, detail }: { element: string; detail: string }) => ({ element, detail });
  expect(findCornerIssues({ windowRadius: 48, windowInsets: insets }).map(describe)).toEqual(findCornerIssues({ windowRadius: 48, windowBounds: bounds }).map(describe));
  expect(() => findCornerIssues({ windowRadius: -1 })).toThrow("windowRadius takes a non-negative number");
  expect(() => findCornerIssues({ windowInsets: insets })).toThrow("require windowRadius");
  expect(() => findCornerIssues({ windowRadius: 48, windowBounds: bounds, windowInsets: insets })).toThrow("not both");
  expect(() => findCornerIssues({ windowRadius: 48, windowBounds: { ...bounds, width: 0 } })).toThrow("positive width and height");
  expect(() => findCornerIssues({ windowRadius: 48, windowInsets: { ...insets, right: -1 } })).toThrow("non-negative top, right, bottom and left");
  expect(() => findCornerIssues({ windowRadius: 48, windowBounds: { ...bounds, width: 20 } })).toThrow("must contain the viewport");
});

it("reads the visible corner of an independently painted inverse cutout", () => {
  const root = render(`<div style="position:relative;width:160px;height:120px;background:#eef4fa;border-radius:17.6px 0 0 0;--sq-tl:32px;clip-path:inset(0 round 17.376px 0 0 0)">
    <div style="position:absolute;inset:4px;background:#789">
      <div class="cutout" style="position:absolute;inset:0;background:#eef4fa;pointer-events:none;--sq-tl:28px"></div>
    </div>
  </div>`);
  const cutout = root.querySelector<HTMLElement>(".cutout")!;
  const box = "M 0 0 H 152 V 112 H 0 Z";
  const squircle = "M 0 28 C 0 17.164 -.2576 9.1672 4.4548 4.4548 C 9.1672 -.2576 17.164 0 28 0 H 152 V 112 H 0 Z";
  cutout.style.clipPath = `path(evenodd, "${box} ${squircle}")`;
  expect(findCornerIssues()).toEqual([]);
  const cover = document.createElement("div");
  cover.style.cssText = "position:fixed;inset:0;pointer-events:auto";
  root.append(cover);
  expect(findCornerIssues()).toEqual([]);
  cutout.style.clipPath = `path(evenodd, "${box} M 0 28 A 28 28 0 0 1 28 0 H 152 V 112 H 0 Z")`;
  expect(findCornerIssues().map((issue) => issue.detail)).toContainEqual(expect.stringContaining("cutout does not match"));
});

it("does not discard a mismatched cutout behind a smaller transparent clip", () => {
  render(`<div style="position:relative;width:160px;height:120px;background:#eef4fa;border-radius:17.6px 0 0 0;--sq-tl:32px;clip-path:inset(0)">
    <div style="position:absolute;inset:4px;overflow:hidden;border-radius:2.172px 0 0 0;--sq-tl:4px;clip-path:inset(0)">
      <div style="position:absolute;inset:0;background:#789">
        <div class="cutout" style='position:absolute;inset:0;background:#eef4fa;--sq-tl:28px;clip-path:path(evenodd, "M 0 0 H 152 V 112 H 0 Z M 0 28 A 28 28 0 0 1 28 0 H 152 V 112 H 0 Z")'></div>
      </div>
    </div>
  </div>`);
  expect(findCornerIssues().map((issue) => issue.detail)).toContainEqual(expect.stringContaining("incompatible clipping curves"));
});

it("reads an inverse cutout at each physical corner", () => {
  for (const [key, side, left, top] of [
    ["tl", "top-left", true, true], ["tr", "top-right", false, true],
    ["br", "bottom-right", false, false], ["bl", "bottom-left", true, false],
  ] as const) {
    const root = render(`<div style="position:relative;width:160px;height:120px;background:#eef4fa;border-${side}-radius:17.376px;--sq-${key}:32px;clip-path:inset(0)">
      <div style="position:absolute;inset:4px;background:#789">
        <div class="cutout" style="position:absolute;inset:0;background:#eef4fa;--sq-${key}:28px"></div>
      </div>
    </div>`);
    const x = (n: number) => left ? n : 152 - n;
    const y = (n: number) => top ? n : 112 - n;
    root.querySelector<HTMLElement>(".cutout")!.style.clipPath = `path("M ${x(0)} ${y(0)} L ${x(0)} ${y(28)} C ${x(0)} ${y(17.164)} ${x(-0.2576)} ${y(9.1672)} ${x(4.4548)} ${y(4.4548)} C ${x(9.1672)} ${y(-0.2576)} ${x(17.164)} ${y(0)} ${x(28)} ${y(0)} Z")`;
    expect(findCornerIssues(), side).toEqual([]);
    root.remove();
  }
});

it("does not mistake an inverse corner cover for a rounded painted surface", async () => {
  const root = render(`<div class="cover" style='position:relative;width:160px;height:120px;background:#eef4fa;--sq-tl:28px;clip-path:path(evenodd, "M 0 0 H 160 V 120 H 0 Z M 0 28 C 0 17.164 -.2576 9.1672 4.4548 4.4548 C 9.1672 -.2576 17.164 0 28 0 H 160 V 120 H 0 Z")'></div>`);
  const cover = root.querySelector(".cover")!;
  const original = cover.getAttribute("style");
  expect(await findSquirclePaint()).toEqual([]);
  expect(cover.getAttribute("style")).toBe(original);
}, paintTimeout);

it("keeps paint inside an inverse cutout while detecting paint above its edge", () => {
  const root = render(`<style>
    .cut-outer { position:relative; width:160px; height:120px; background:#eef4fa; border-top-left-radius:17.376px; --sq-tl:32px; clip-path:inset(0); }
    .cut-inner { position:absolute; inset:4px; background:#789; }
    .cut-layer { position:absolute; inset:0; background:#eef4fa; --sq-tl:28px; clip-path:path(evenodd, "M 0 0 H 152 V 112 H 0 Z M 0 28 C 0 17.164 -.2576 9.1672 4.4548 4.4548 C 9.1672 -.2576 17.164 0 28 0 H 152 V 112 H 0 Z"); }
    .cut-cover { display:none; position:absolute; left:12px; top:12px; width:5px; height:5px; background:#c65; }
    .cut-cover.shown { display:block; }
  </style><div class="cut-outer"><div class="cut-inner"><div class="cut-layer"></div><div class="cut-cover"></div></div></div>`);
  const inner = root.querySelector(".cut-inner")!;
  const layer = root.querySelector(".cut-layer")!;
  expect(findCornerIssues()).toEqual([]);
  expect(inner.hasAttribute("style")).toBe(false);
  expect(layer.hasAttribute("style")).toBe(false);
  root.querySelector(".cut-cover")!.classList.add("shown");
  expect(findCornerIssues()).toEqual([]);
  const cover = root.querySelector<HTMLElement>(".cut-cover")!;
  cover.style.left = "0";
  cover.style.top = "0";
  expect(findCornerIssues().map((issue) => issue.element)).toContain("div.cut-inner in div.cut-outer");
  expect(inner.hasAttribute("style")).toBe(false);
  expect(layer.hasAttribute("style")).toBe(false);
});

it("recognizes panes whose corners are covered by an ancestor's inverse cutout", () => {
  const root = render(`<div style="display:flow-root;width:160px;height:120px;background:#eef4fa;border-top-left-radius:17.376px;--sq-tl:32px;clip-path:inset(0)">
    <div style="position:relative;margin:4px;width:152px;height:112px;background:#789">
      <div style="position:absolute;inset:0;display:flex;background:#567">
        <div style="width:50%;height:100%;background:#345"></div><div style="width:50%;height:100%;background:#678"></div>
      </div>
      <div style='position:absolute;inset:0;background:#eef4fa;--sq-tl:28px;clip-path:path(evenodd, "M 0 0 H 152 V 112 H 0 Z M 0 28 C 0 17.164 -.2576 9.1672 4.4548 4.4548 C 9.1672 -.2576 17.164 0 28 0 H 152 V 112 H 0 Z")'></div>
    </div>
  </div>`);
  expect(findCornerIssues()).toEqual([]);
  root.append(root.firstElementChild!.cloneNode(true));
  expect(findCornerIssues()).toEqual([]);
});

it("reports an inverse cutout whose curve is partly covered by paint", () => {
  render(`<div style="width:160px;height:120px;background:#eef4fa;border-top-left-radius:17.376px;--sq-tl:32px;clip-path:inset(0)">
    <div style="position:relative;margin:4px;width:152px;height:112px;background:#789">
      <div style='position:absolute;inset:0;background:#eef4fa;--sq-tl:28px;clip-path:path(evenodd, "M 0 0 H 152 V 112 H 0 Z M 0 28 C 0 17.164 -.2576 9.1672 4.4548 4.4548 C 9.1672 -.2576 17.164 0 28 0 H 152 V 112 H 0 Z")'></div>
      <div style="position:absolute;left:1px;top:8px;width:3px;height:4px;background:#b44939"></div>
    </div>
  </div>`);
  expect(findCornerIssues().map((issue) => issue.detail)).toContainEqual(expect.stringContaining("cutout does not match"));
}, paintTimeout);

/** A capsule 36px tall, 2px inside the bottom corners of a track two rows tall. */
const wrappedCapsule = (outer: string, inner: string) =>
  render(`<div id="track" style="position:relative;width:238px;height:84px;background:#345;${outer}"><div id="thumb" style="position:absolute;inset:46px 2px 2px;background:#eee;${inner}"></div></div>`);

it("passes a capsule's end concentric with a corner of the same continuous curve", () => {
  wrappedCapsule("border-radius:20px;corner-shape:superellipse(1.05)", "border-radius:20px;corner-shape:superellipse(1.05)");
  expect(findCornerIssues()).toEqual([]);
});

it.each([
  ["a squircle round the capsule", "border-radius:20px;corner-shape:squircle", "border-radius:20px;corner-shape:superellipse(1.05)", "both corners must be squircles"],
  ["a squircle inside the curve", "border-radius:20px;corner-shape:superellipse(1.05)", "border-radius:20px;corner-shape:squircle", "both corners must be squircles"],
  ["two different curves", "border-radius:20px;corner-shape:superellipse(1.05)", "border-radius:20px;corner-shape:superellipse(1.5)", "both corners must be squircles"],
  ["plain round corners", "border-radius:20px;corner-shape:round", "border-radius:20px;corner-shape:round", "both corners must be squircles"],
  ["a curve boxier than a squircle", "border-radius:20px;corner-shape:superellipse(3)", "border-radius:20px;corner-shape:superellipse(3)", "both corners must be squircles"],
  ["a panel that is no capsule", "border-radius:16px;corner-shape:superellipse(1.05)", "border-radius:14px;corner-shape:superellipse(1.05)", "both corners must be squircles"],
  ["a track rounder than the capsule's end allows", "border-radius:30px;corner-shape:superellipse(1.05)", "border-radius:20px;corner-shape:superellipse(1.05)", "bottom right: 18px, expected 28px; bottom left: 18px, expected 28px: use"],
])("finds %s", (_name, outer, inner, detail) => {
  wrappedCapsule(outer, inner);
  expect(findCornerIssues().map((issue) => issue.detail)).toEqual([expect.stringContaining(detail)]);
});

it("passes a SegmentedControl wrapped onto two rows in a theme of continuous capsules", async () => {
  const root = render('<div style="width:238px;--ouro-control-radius:9999px;--ouro-control-corner-shape:superellipse(1.05)"></div>');
  const app = createRoot(root.firstElementChild!);
  const items = ["Session", "Bearer token", "Anonymous reader"].map((label) => ({ value: label, label }));
  await act(() => app.render(createElement(SegmentedControl, { label: "Sign in", hideLabel: true, fullWidth: true, items, defaultValue: "Anonymous reader" })));
  try {
    const track = root.querySelector<HTMLElement>('[role="radiogroup"]')!;
    const thumb = root.querySelector<HTMLElement>("[data-ouro-segment-thumb]")!;
    // The control wraps, then takes its rows' height a moment later, and its corners with it: a 20px track, 2px round the thumb.
    await expect.poll(() => getComputedStyle(thumb).borderRadius).toBe("18px");
    expect(thumb.offsetTop).toBeGreaterThan(thumb.offsetHeight);
    expect(findCornerIssues()).toEqual([]);
    track.style.setProperty("corner-shape", "squircle");
    expect(findCornerIssues()[0]?.detail).toContain("both corners must be squircles");
  } finally {
    await act(() => app.unmount());
  }
});

it.each([
  ["the first segment", "Grid", {}, ""],
  ["the last segment", "Map", {}, ""],
  ["a glass track", "Grid", { glass: true }, ""],
  ["a theme with a heavier shadow", "Grid", {}, "0 2px 6px rgb(0 0 0 / 0.8)"],
] as const)("keeps a SegmentedControl's raised thumb and its shadow inside the track's corners: %s", async (_name, defaultValue, look, shadow) => {
  const root = render('<div style="width:300px"></div>');
  if (shadow) (root.firstElementChild as HTMLElement).style.setProperty("--shadow-sm", shadow);
  const app = createRoot(root.firstElementChild!);
  const items = ["Grid", "List", "Map"].map((label) => ({ value: label, label }));
  await act(() => app.render(createElement(SegmentedControl, { label: "View", hideLabel: true, fullWidth: true, items, defaultValue, ...look })));
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(findCornerIssues()).toEqual([]);
    const thumb = root.querySelector<HTMLElement>("[data-ouro-segment-thumb]")!;
    expect(getComputedStyle(thumb).boxShadow).not.toBe("none");
    if ("glass" in look) return;
    // A tighter corner than that is found.
    thumb.style.borderRadius = "2px";
    expect(findCornerIssues()[0]?.detail).toContain("expected");
  } finally {
    await act(() => app.unmount());
  }
}, paintTimeout);

it("does not mistake a switch's round thumb inside a capsule for nested frames", () => {
  render('<div style="position:relative;width:36px;height:20px;background:#345;border-radius:9999px"><div style="position:absolute;left:2px;top:2px;width:16px;height:16px;background:white;border-radius:50%"></div></div><div style="position:relative;width:20px;height:36px;background:#345;border-radius:9999px"><div style="position:absolute;left:2px;top:2px;width:16px;height:16px;background:white;border-radius:50%"></div></div>');
  expect(findCornerIssues()).toEqual([]);
});



it.each(["clipped", "explained allowance", "opaque cover"] as const)("passes %s", async (kind) => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;overflow:hidden;background:#fff;border-radius:28px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  if (kind !== "clipped") surface.style.overflow = "visible";
  if (kind === "explained allowance") {
    surface.setAttribute("data-ouro-allow", "squircle-paint");
    surface.setAttribute("data-ouro-allow-why", "a deliberate layer");
  }
  if (kind === "opaque cover") root.insertAdjacentHTML("beforeend", '<div style="position:absolute;inset:0;background:#eee"></div>');
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it.each(["in a notch", "without a notch"] as const)("tells a badge drawn by an SVG %s from the surface's own paint", async (kind) => {
  const restore = forceSquircleFallback();
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    return capture(clip);
  };
  try {
    // As in Avatar: the root leaves its dot unclipped, and a surface inside it is cut round the dot.
    const notch = kind === "in a notch" ? "clip-path:path('M 0 0 H 80 V 60 H 60 V 80 H 0 Z')" : "";
    render(`<div id="root" class="rounded-ouro-xl" style="position:relative;width:80px;height:80px;clip-path:none"><div class="rounded-ouro-xl" style="position:absolute;inset:0;${notch}"></div><span style="position:absolute;right:-2px;bottom:-2px;width:18px;height:18px;display:flex"><svg viewBox="0 0 18 18" width="18" height="18" style="display:block"><rect width="18" height="18" rx="6" fill="#b44939"/></svg></span></div>`);
    const issues = await findSquirclePaint();
    if (kind === "in a notch") {
      expect(issues).toEqual([]);
      expect(captures).toBeLessThanOrEqual(8);
    }
    else expect(issues.map((issue) => issue.element)).toContain("div#root.rounded-ouro-xl");
  } finally {
    state.__ouroPaintCapture = capture;
    restore();
  }
}, paintTimeout);

it.each(["badge", "protruding badge paint", "protruding sibling", "full-size fill"] as const)("distinguishes a transparent hit area with %s", async (kind) => {
  const restore = forceSquircleFallback();
  try {
    const root = render('<div id="hit" class="rounded-ouro-xl" style="position:relative;width:160px;height:120px"><div class="badge" style="position:absolute;left:-4px;top:-4px;width:10px;height:10px;border-radius:50%;background:#b44939"><span style="position:absolute;inset:3px;background:white"></span></div></div>');
    const badge = root.querySelector<HTMLElement>(".badge")!;
    const hit = root.querySelector<HTMLElement>("#hit")!;
    if (kind === "protruding badge paint") badge.insertAdjacentHTML("beforeend", '<span style="position:absolute;left:-4px;top:-4px;width:6px;height:6px;background:#b44939"></span>');
    if (kind === "protruding sibling") hit.insertAdjacentHTML("beforeend", '<div style="position:absolute;right:-4px;top:-4px;width:10px;height:10px;background:#b44939"></div>');
    if (kind === "full-size fill") {
      hit.innerHTML = '<div style="position:absolute;inset:0;background:#b44939"></div>';
      hit.style.clipPath = "none";
    }
    const issues = await findSquirclePaint();
    if (kind === "badge") expect(issues).toEqual([]);
    else expect(issues.map((issue) => issue.element)).toContain("div#hit.rounded-ouro-xl");
  } finally {
    restore();
  }
}, paintTimeout);

it.each([
  ["a transparent border", "transparent", false],
  ["a painted border", "border", true],
  ["an outline", "outline", true],
  ["a backdrop filter", "backdrop", true],
  ["a pseudo-element", "pseudo", true],
  ["a canvas", "canvas", true],
  ["an empty backdrop property", "empty", false],
] as const)("checks %s on an otherwise empty hit area", async (_description, effect, expected) => {
  const restore = forceSquircleFallback();
  try {
    const root = render(`<style>.painted-hit::before { content:""; position:absolute; inset:0; background:#ddd; }</style>
      <div id="hit" class="rounded-ouro-xl" style="position:relative;width:160px;height:120px">
        <div style="position:absolute;left:-4px;top:-4px;width:10px;height:10px;border-radius:50%;background:#b44939"></div>
      </div>`);
    const hit = root.querySelector<HTMLElement>("#hit")!;
    const found = async () => (await findSquirclePaint()).some((issue) => issue.element.startsWith("div#hit.rounded-ouro-xl"));
    if (effect === "transparent" || effect === "border") hit.style.border = `2px solid ${effect === "border" ? "#345" : "transparent"}`;
    // Important, as an app's own outline must be to beat the fallback's transparent one, which its focus ring layer replaces.
    if (effect === "outline") hit.style.setProperty("outline", "2px solid #345", "important");
    if (effect === "backdrop" || effect === "pseudo" || effect === "canvas" || effect === "empty") {
      root.style.background = "repeating-linear-gradient(90deg, #000 0 2px, #fff 2px 4px)";
    }
    if (effect === "backdrop" || effect === "pseudo" || effect === "canvas") hit.style.clipPath = "none";
    if (effect === "backdrop") hit.style.backdropFilter = "blur(2px)";
    if (effect === "pseudo") hit.classList.add("painted-hit");
    if (effect === "canvas") {
      hit.insertAdjacentHTML("beforeend", '<canvas width="160" height="120" style="position:absolute;inset:0"></canvas>');
      hit.querySelector("canvas")!.getContext("2d")!.fillRect(0, 0, 160, 120);
    }
    const computed = window.getComputedStyle.bind(window);
    const spy = effect === "empty" ? vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      const style = computed(element, pseudo);
      return element === hit && !pseudo ? new Proxy(style, {
        get(target, property) {
          if (property === "backdropFilter") return "";
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : style;
    }) : undefined;
    try {
      expect(await found()).toBe(expected);
    } finally {
      spy?.mockRestore();
    }
  } finally {
    restore();
  }
}, paintTimeout);

it("keeps absent inline styles absent when an opaque sibling hides the surface", async () => {
  const root = render(`<style>
    .cover-stage { position:relative; width:160px; height:120px; }
    .covered-surface, .opaque-cover { position:absolute; inset:0; }
    .covered-surface { background:white; border-radius:28px; corner-shape:squircle; }
    .opaque-cover { background:#eee; pointer-events:none; }
  </style><div class="cover-stage"><div class="covered-surface"><div style="position:absolute;inset:0;background:#f40"></div></div><div class="opaque-cover"></div></div>`);
  const surface = root.querySelector(".covered-surface")!;
  const cover = root.querySelector(".opaque-cover")!;
  expect(await findSquirclePaint()).toEqual([]);
  expect(surface.getAttribute("style")).toBeNull();
  expect(cover.getAttribute("style")).toBeNull();
}, paintTimeout);

it("ignores unrelated sibling geometry and passes a clipped single corner", async () => {
  render(`<div style="position:relative;width:160px;height:120px">
    <svg width="10" height="10"></svg>
    <div style="position:absolute;inset:0;overflow:hidden;background:white;border-radius:28px 0 0 0;corner-shape:squircle"><div style="position:absolute;inset:0;background:#f40"></div></div>
    <div hidden></div>
    <div style="position:absolute;width:0;height:10px"></div>
    <div style="position:absolute;width:10px;height:0"></div>
    <div style="position:absolute;width:20px;height:20px;transform:translateX(1px)"></div>
    <div style="position:absolute;width:20.3px;height:20px"></div>
    <div style="position:absolute;width:20px;height:20.3px"></div>
    <div style="position:absolute;width:300px;height:200px"></div>
    <div style="position:absolute;left:80px;top:50px;width:20px;height:20px"></div>
  </div>`);
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it.each(["visible", "unexplained allowance", "explained allowance", "hidden"] as const)("checks a class-only surface with %s", async (kind) => {
  const root = render('<div class="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:20%;corner-shape:squircle"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const surface = root.querySelector<HTMLElement>(".surface")!;
  if (kind.includes("allowance")) surface.setAttribute("data-ouro-allow", "all");
  if (kind === "explained allowance") surface.setAttribute("data-ouro-allow-why", "a deliberate layer");
  if (kind === "hidden") surface.style.visibility = "hidden";
  const issues = await findSquirclePaint();
  if (kind === "visible") expect(issues.map((issue) => issue.element)).toContain("div.surface");
  else if (kind === "unexplained allowance") expect(issues).toHaveLength(1);
  else expect(issues).toEqual([]);
}, paintTimeout);

it.each(["low-contrast square", "descendant outline"] as const)("detects a %s beyond the surface", async (kind) => {
  const root = render('<div class="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"><div class="layer" style="position:absolute;inset:0;background:#fdfdfd"></div></div>');
  root.style.background = "#fff";
  const layer = root.querySelector<HTMLElement>(".layer")!;
  if (kind === "descendant outline") {
    layer.style.background = "transparent";
    layer.style.outline = "6px solid #222";
  }
  expect(await findSquirclePaint()).toHaveLength(1);
}, paintTimeout);

it("distinguishes a clipped low-contrast fractional corner from a square fill", async () => {
  const root = render(`<div class="surface" style="position:absolute;left:32px;top:32px;width:160px;height:120.65625px;border-radius:25.2px;corner-shape:squircle;overflow:clip">
    <div style="position:absolute;inset:0;background:#030303"></div>
  </div>`);
  root.style.cssText = "position:fixed;left:8.375px;top:8.375px;width:224px;height:185px;background:#000";
  const surface = root.querySelector<HTMLElement>(".surface")!;
  if (!CSS.supports("corner-shape", "squircle")) {
    for (const corner of ["tl", "tr", "br", "bl"]) surface.style.setProperty(`--sq-${corner}`, "25.2px");
    surface.style.clipPath = "inset(0 round 25.2px)";
  }
  expect(await findSquirclePaint()).toEqual([]);
  surface.style.overflow = "visible";
  surface.style.clipPath = "none";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
  surface.style.background = "#000";
  surface.innerHTML = '<div style="position:absolute;left:0;top:0;width:1px;height:1px;background:#fff"></div>';
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
}, paintTimeout);

it.each(["clean", "leaking", "still changing"] as const)("rereads a surface that resizes during capture and is %s afterward", async (kind) => {
  forceSquircleFallback();
  const root = render('<style>.leaking { clip-path:none !important }</style><div id="surface" class="rounded-ouro-2xl" style="position:relative;width:220px;height:48px;background:#579;box-shadow:0 2px 4px #0003"></div>');
  root.style.cssText += ";display:flex;align-items:center;height:300px";
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const capture = state.__ouroPaintCapture!;
  let resized = false;
  state.__ouroPaintCapture = async (clip) => {
    if (!resized || kind === "still changing") {
      surface.style.height = `${resized ? parseFloat(surface.style.height) + 1 : 228}px`;
      if (kind === "leaking") {
        surface.classList.add("leaking");
        surface.innerHTML = '<div style="position:absolute;inset:0;background:#f40"></div>';
      }
      resized = true;
    }
    return capture(clip);
  };
  try {
    if (kind === "still changing") await expect(findSquirclePaint()).rejects.toThrow("could not capture a stable corner on div#surface");
    else expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(kind === "leaking" ? ["div#surface.rounded-ouro-2xl.leaking"] : []);
    expect(resized).toBe(true);
    expect(surface.hasAttribute("data-ouro-paint-solo")).toBe(false);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it.each(["clean", "leaking"] as const)("rereads a %s surface whose return restores its placeholder size", async (kind) => {
  forceSquircleFallback();
  const root = render(`<style>.leaking { clip-path:none !important }</style><div class="rounded-ouro-xl" style="position:absolute;top:${innerHeight * 3}px;width:100px;height:60px;background:#579"></div><div id="surface" class="rounded-ouro-2xl" style="position:fixed;left:20px;top:20px;width:220px;height:48px;background:#579;box-shadow:0 2px 4px #0003"></div>`);
  root.style.position = "absolute";
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const capture = state.__ouroPaintCapture!;
  let returned = false;
  let away = false;
  const follow = () => {
    const next = scrollY > 10;
    if (next === away) return;
    away = next;
    surface.style.height = "48px";
    surface.style.transform = away ? `translateY(${innerHeight}px)` : "";
    returned ||= !away;
  };
  addEventListener("scroll", follow);
  state.__ouroPaintCapture = (clip) => {
    if (surface.style.height === "48px" && !away) {
      surface.style.height = "228px";
      if (kind === "leaking") {
        surface.classList.add("leaking");
        surface.innerHTML = '<div style="position:absolute;inset:0;background:#f40"></div>';
      }
    }
    return capture(clip);
  };
  try {
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(kind === "leaking" ? ["div#surface.rounded-ouro-2xl.leaking"] : []);
    expect(returned).toBe(true);
  } finally {
    removeEventListener("scroll", follow);
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("reuses parsed paint colours across a dense page without retaining them across scans", async () => {
  forceSquircleFallback();
  const root = render(`<div style="display:flex;gap:12px">${["a", "b", "c", "d"].map((id) =>
    `<div id="${id}" class="rounded-ouro-xl" style="position:relative;width:60px;height:60px;background:transparent"></div>`,
  ).join("")}</div>`);
  const read = CanvasRenderingContext2D.prototype.getImageData;
  let colourReads = 0;
  const spy = vi.spyOn(CanvasRenderingContext2D.prototype, "getImageData").mockImplementation(function (this: CanvasRenderingContext2D, ...args) {
    if (args[2] === 1 && args[3] === 1) colourReads++;
    return read.apply(this, args);
  });
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(colourReads).toBeLessThan(20);
    const before = colourReads;
    const surface = root.querySelector<HTMLElement>("#a")!;
    surface.style.background = "#579";
    surface.style.clipPath = "none";
    surface.innerHTML = '<div style="position:absolute;inset:0;background:#f40"></div>';
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(["div#a.rounded-ouro-xl"]);
    expect(colourReads).toBeGreaterThan(before);
  } finally {
    spy.mockRestore();
  }
}, paintTimeout);

it.each(["marker", "custom element", "shadow root", "plain element"] as const)("keeps a list card's %s out of a shared capture", async (kind) => {
  const shape = "border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px;clip-path:inset(0 round 16px)";
  const labelTag = kind === "custom element" ? "x-label" : "div";
  const root = render(`<ul style="margin:0;padding:12px;list-style:${kind === "marker" ? "outside disc" : "none"}">
    <li id="a" style="display:list-item;position:relative;width:100px;height:60px;margin-bottom:12px;background:#eef4fa;${shape}">${kind === "marker" ? "" : `<${labelTag} id="label" style="display:block;width:100px"></${labelTag}>`}</li>
    <li id="b" style="display:list-item;position:relative;width:100px;height:60px;background:#eef4fa;${shape}"></li>
  </ul>`);
  const surface = root.querySelector<HTMLElement>("#a")!;
  const label = surface.querySelector("#label");
  if (label) {
    const parent = kind === "shadow root" ? label.attachShadow({ mode: "open" }) : label;
    parent.innerHTML = '<div style="white-space:nowrap;color:#000;font:16px/16px monospace">A label past it</div>';
    surface.style.clipPath = "none";
  }
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    return capture(clip);
  };
  try {
    const found = (await findSquirclePaint()).map(({ element }) => element);
    expect(found).toEqual(kind === "marker" ? [] : ["li#a"]);
    if (kind !== "plain element") expect(captures).toBeGreaterThan(3);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("reads a returning peer after a shared round reveals it", async () => {
  const shape = "border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  const root = render(`<div style="position:absolute;top:${innerHeight * 3}px;width:100px;height:60px;background:#579;${shape}"></div>
    <div id="a" style="position:fixed;left:40px;top:20px;width:100px;height:60px;background:#579;${shape}"></div>
    <div id="b" style="position:fixed;left:200px;top:20px;width:100px;height:60px;background:#579;${shape}"></div>`);
  root.style.position = "absolute";
  const first = root.querySelector<HTMLElement>("#a")!;
  const peer = root.querySelector<HTMLElement>("#b")!;
  const capture = state.__ouroPaintCapture!;
  let away = false;
  let returned = false;
  let revealed = false;
  const follow = () => {
    if (scrollY > 10) {
      away = true;
      first.style.opacity = peer.style.opacity = "0";
      peer.innerHTML = '<div style="position:absolute;inset:0;background:#f40"></div>';
    } else if (away) {
      returned = true;
      first.style.opacity = "1";
    }
  };
  addEventListener("scroll", follow);
  state.__ouroPaintCapture = (clip) => {
    if (returned && !revealed) {
      revealed = true;
      peer.style.opacity = "1";
    }
    return capture(clip);
  };
  try {
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(["div#b"]);
    expect(revealed).toBe(true);
  } finally {
    removeEventListener("scroll", follow);
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("does not capture a returning surface still moving at its settle deadline", async () => {
  const shape = "border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  const root = render(`<div style="position:absolute;top:${innerHeight * 3}px;width:100px;height:60px;background:#579;${shape}"></div>
    <div id="surface" style="position:fixed;left:200px;top:20px;width:100px;height:60px;background:#579;${shape}"></div>`);
  root.style.position = "absolute";
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const capture = state.__ouroPaintCapture!;
  const rect = surface.getBoundingClientRect.bind(surface);
  let now = Date.now();
  let away = false;
  let returned = false;
  let moves = 0;
  let finalCaptures = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  const bounds = vi.spyOn(surface, "getBoundingClientRect").mockImplementation(() => {
    if (returned) {
      surface.style.transform = `translateY(${++moves}px)`;
      now += 3100;
    }
    return rect();
  });
  const follow = () => {
    if (scrollY > 10) {
      away = true;
      surface.style.opacity = "0";
    } else if (away) {
      returned = true;
      surface.style.opacity = "1";
    }
  };
  addEventListener("scroll", follow);
  state.__ouroPaintCapture = (clip) => {
    if (returned) finalCaptures++;
    return capture(clip);
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(returned).toBe(true);
    expect(moves).toBeGreaterThan(1);
    expect(finalCaptures).toBe(0);
  } finally {
    removeEventListener("scroll", follow);
    state.__ouroPaintCapture = capture;
    bounds.mockRestore();
    clock.mockRestore();
  }
}, paintTimeout);

it("does not report a surface removed while its final probes are restored", async () => {
  const root = render('<div id="surface" style="position:relative;width:100px;height:60px;background:#579;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    return capture(clip);
  };
  const remove = surface.style.removeProperty.bind(surface.style);
  const restore = vi.spyOn(surface.style, "removeProperty").mockImplementation((property) => {
    const value = remove(property);
    if (property === "transition" && captures >= 3) surface.remove();
    return value;
  });
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(surface.isConnected).toBe(false);
  } finally {
    restore.mockRestore();
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("separates a clipped curve's neighboring edge pixels from an exposed fill", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;border-top-left-radius:15.4px;--sq-tl:28px;clip-path:inset(0)"><div style="position:absolute;inset:0;background:#111"></div></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const capture = state.__ouroPaintCapture!;
  let neighboringEdge = true;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    const rect = surface.getBoundingClientRect();
    const x = rect.left - clip.x;
    const y = rect.top - clip.y;
    const masked = surface.style.clipPath.startsWith("path(");
    if (surface.style.opacity !== "0" && !masked && !surface.hasAttribute("data-ouro-paint-solo")) {
      pen.fillStyle = "#101010";
      pen.fillRect(x + 2, y + 4, 1, 2);
    }
    if (surface.style.opacity !== "0" && masked && neighboringEdge) {
      pen.fillStyle = "#fff";
      pen.fillRect(x + 3, y + 5, 1, 1);
    }
    return canvas.toDataURL();
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    neighboringEdge = false;
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("checks an overflow clip when the engine has no overflow-clip-margin property", async () => {
  render('<div style="position:relative;width:160px;height:120px;border-radius:28px;corner-shape:squircle;overflow:clip"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const computed = window.getComputedStyle.bind(window);
  const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo);
    return new Proxy(style, {
      get(target, property) {
        if (property === "overflowClipMargin") return undefined;
        if (property === "getPropertyValue") return (name: string) => name === "overflow-clip-margin" ? "" : target.getPropertyValue(name);
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  });
  try {
    expect(await findSquirclePaint()).toEqual([]);
  } finally {
    spy.mockRestore();
  }
}, paintTimeout);

it("detects alpha-only paint against a transparent background", async () => {
  render('<div style="position:relative;width:160px;height:120px;border-radius:28px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#000"></div></div>');
  const image = (painted: boolean, clip: PaintClip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    if (painted) canvas.getContext("2d")!.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  };
  const captures = [true, false, false, false, true];
  state.__ouroPaintCapture = async (clip) => image(captures.shift()!, clip);
  try {
    expect(await findSquirclePaint()).toHaveLength(1);
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

it("samples a leaking layer at each of the four corners", async () => {
  const root = render('<div class="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"><div class="layer" style="position:absolute;width:16px;height:16px;background:#f40"></div></div>');
  const layer = root.querySelector<HTMLElement>(".layer")!;
  for (const [horizontal, vertical] of [["left", "top"], ["right", "top"], ["right", "bottom"], ["left", "bottom"]]) {
    layer.style.cssText = `position:absolute;width:16px;height:16px;background:#f40;${horizontal}:0;${vertical}:0`;
    expect(await findSquirclePaint(), `${vertical} ${horizontal}`).toHaveLength(1);
  }
}, paintTimeout);

it("ignores hidden and distant round decorations while finding a one-corner leak", async () => {
  render(`<div id="surface" style="position:relative;width:160px;height:120px;background:white;border-top-left-radius:15px;--sq-tl:28px">
    <div style="position:absolute;left:0;top:0;width:10px;height:10px;border-radius:50%;background:#c65;visibility:hidden"></div>
    <div style="position:absolute;right:0;bottom:0;width:10px;height:10px;border-radius:50%;background:#c65"></div>
    <svg style="position:absolute;right:0;bottom:0;width:10px;height:10px"></svg>
    <div style="position:absolute;left:-4px;top:-4px;width:8px;height:8px;background:#b44939"></div>
  </div>`);
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
}, paintTimeout);

it.each([
  ["inset", 24, false],
  ["protruding", -6, true],
] as const)("checks an %s sibling at a rounded corner", async (_description, inset, protrudes) => {
  render(`<div style="position:relative;width:160px;height:120px"><div class="surface" style="position:absolute;inset:0;background:#fff;border-radius:28px;corner-shape:squircle"></div><div class="control" style="position:absolute;top:${inset}px;right:${inset}px;width:24px;height:24px;background:#f40"></div></div>`);
  const issues = await findSquirclePaint();
  if (protrudes) expect(issues.map((issue) => issue.element)).toContain("div.surface");
  else expect(issues).toEqual([]);
}, paintTimeout);

it("keeps a detached rounded indicator distinct from square corner paint", async () => {
  const restore = forceSquircleFallback();
  try {
    const root = render('<div class="surface rounded-ouro-xl" style="position:relative;width:160px;height:120px;background:#eee"><span class="indicator" style="position:absolute;left:-4px;top:10px;width:3px;height:20px;border-radius:50%;background:#06c"></span></div>');
    const indicator = root.querySelector<HTMLElement>(".indicator")!;
    expect(await findSquirclePaint()).toEqual([]);
    indicator.insertAdjacentHTML("afterend", '<span style="position:absolute;left:-6px;top:7px;width:1px;height:2px;background:#c30"></span>');
    indicator.style.cssText = "position:absolute;left:-8px;top:0;width:8px;height:8px;background:#c30";
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface.rounded-ouro-xl");
  } finally {
    restore();
  }
}, paintTimeout);

it.each([null, "saved"])("measures detached divider paint and restores its marker %s", async (saved) => {
  const restore = forceSquircleFallback();
  const capture = state.__ouroPaintCapture!;
  const sheets = [...document.adoptedStyleSheets];
  try {
    const root = render(`<style>
      .divider-surface::after { content:""; position:absolute; left:-4px; top:0; width:1px; height:120px; background:#06c; }
    </style><div class="divider-surface rounded-ouro-xl" style="position:relative;width:160px;height:120px;background:#eee"></div>`);
    const surface = root.querySelector<HTMLElement>(".divider-surface")!;
    if (saved !== null) surface.setAttribute("data-ouro-paint-divider", saved);
    let hiddenCaptures = 0;
    state.__ouroPaintCapture = async (clip) => {
      if (getComputedStyle(surface, "::after").visibility === "hidden") hiddenCaptures++;
      return capture(clip);
    };
    expect(await findSquirclePaint()).toEqual([]);
    expect(hiddenCaptures).toBeGreaterThan(0);
    expect(surface.getAttribute("data-ouro-paint-divider")).toBe(saved);
    expect(document.adoptedStyleSheets).toEqual(sheets);
    // The fallback clip otherwise keeps the added fill inside the curve.
    surface.style.clipPath = "none";
    surface.insertAdjacentHTML("beforeend", '<span style="position:absolute;inset:0;background:#c30"></span>');
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.divider-surface.rounded-ouro-xl");
    expect(surface.getAttribute("data-ouro-paint-divider")).toBe(saved);
    expect(document.adoptedStyleSheets).toEqual(sheets);
  } finally {
    state.__ouroPaintCapture = capture;
    restore();
  }
}, paintTimeout);

const badgedShape = "M 0 32 C 0 19.616 -.2944 10.4768 5.0912 5.0912 C 10.4768 -.2944 19.616 0 32 0 H 48 C 60.384 0 69.5232 -.2944 74.9088 5.0912 C 80.2944 10.4768 80 19.616 80 32 V 48 C 80 60.384 80.2944 69.5232 74.9088 74.9088 C 69.5232 80.2944 60.384 80 48 80 H 32 C 19.616 80 10.4768 80.2944 5.0912 74.9088 C -.2944 69.5232 0 60.384 0 48 Z";
const badgedNotch = "M 88 75 A 13 13 0 1 1 62 75 A 13 13 0 1 1 88 75 Z";
const badgedRadius = "border-radius:17.6px;--sq-tl:32px;--sq-tr:32px;--sq-br:32px;--sq-bl:32px";
const badgedSurface = `<div class="frame" style="position:relative;width:80px;height:80px;${badgedRadius}">
    <div class="surface" style='position:absolute;inset:0;background:#dce5ef;${badgedRadius};clip-path:path(evenodd, "${badgedShape} ${badgedNotch}")'></div>
    <div class="badge" style="position:absolute;right:-5px;bottom:-5px;width:20px;height:20px;border-radius:50%;corner-shape:round;background:#149b55"></div>
  </div>`;
it.each([
  ["the painted cutout", "cutout"],
  ["a square top-left corner", "square"],
  ["an uncovered corner", "leak"],
  ["a distant badge beside an uncovered corner", "distant"],
  ["a square beside the badge", "adjacent"],
  ["square paint through a translucent badge", "translucent"],
  ["an unnotched surface", "unnotched"],
  ["the painted cutout under an ancestor's blur", "blurred"],
  ["an uncovered corner under an ancestor's blur", "blurred leak"],
  ["the painted cutout in a frame with a blur of its own", "blurred frame"],
  ["an uncovered corner in a frame with a blur of its own", "blurred frame leak"],
  ["a masked surface's cutout under an ancestor's blur", "blurred masked"],
  ["a half-transparent masked surface's cutout under an ancestor's blur", "blurred masked half"],
  ["a dark surface's cutout under an ancestor's 1px blur", "blurred dark 1"],
  ["a dark surface's cutout under an ancestor's 2px blur", "blurred dark 2"],
  ["a dark surface's cutout under an ancestor's 4px blur", "blurred dark 4"],
  ["an uncovered corner of a masked surface under an ancestor's blur", "blurred masked leak"],
  ["a thin strip crossing the badge's edge under an ancestor's blur", "blurred strip 2"],
  ["the painted cutout inside a blurred wrapper", "wrapped"],
  ["the painted cutout inside two blurred wrappers", "wrapped twice"],
  ["an uncovered corner inside a blurred wrapper", "wrapped leak"],
  ["an unnotched surface inside a blurred wrapper", "wrapped unnotched"],
  ["the glow of a blurred wrapper round a sharp surface", "wrapped halo leak"],
  ["the glow of a blurred wrapper round a sharp frame", "wrapped painted leak"],
  ["the glow of a blurred wrapper with no surface in it", "wrapped alone leak"],
  ["the glow of a blurred wrapper with an empty surface in it", "wrapped empty leak"],
  ["the glow of a blurred wrapper with a small clipped shape in it", "wrapped small leak"],
  ["the glow of a blurred wrapper with a square clipped layer in it", "wrapped square leak"],
  ["the glow of a blurred wrapper under a sharp sibling", "wrapped sibling leak"],
  ["the glow of a blurred wrapper under a drawn outline", "wrapped outline leak"],
  ["the painted cutout inside a blurred wrapper beside hidden paint", "wrapped beside hidden"],
  ["the glow of a blurred child beside it", "glow leak"],
] as const)("checks a round badge against %s", async (_description, scenario) => {
  const root = render(badgedSurface);
  const frame = root.querySelector<HTMLElement>(".frame")!;
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const badge = root.querySelector<HTMLElement>(".badge")!;
  frame.insertAdjacentHTML("afterbegin", '<div style="position:absolute;inset:0;clip-path:inset(0);pointer-events:none"></div>');
  if (scenario === "square") {
    for (const element of [frame, surface]) {
      element.style.setProperty("--sq-tl", "0px");
      element.style.borderTopLeftRadius = "0";
    }
  }
  if (scenario.startsWith("blurred")) (scenario.startsWith("blurred frame") ? frame : root).style.filter = `blur(${/\d$/.exec(scenario)?.[0] ?? 4}px)`;
  if (scenario.startsWith("wrapped")) {
    const wrapper = document.createElement("div");
    wrapper.style.cssText = "position:absolute;inset:0;filter:blur(4px)";
    frame.append(wrapper);
    wrapper.append(surface, badge);
    if (scenario === "wrapped twice") {
      const inner = wrapper.cloneNode() as HTMLElement;
      inner.append(surface, badge);
      wrapper.append(inner);
    }
    if (scenario === "wrapped leak") wrapper.insertAdjacentHTML("beforeend", '<div style="position:absolute;left:-6px;top:-6px;width:8px;height:8px;background:#b44939"></div>');
    if (scenario === "wrapped halo leak") wrapper.before(surface.cloneNode());
    if (scenario === "wrapped alone leak") {
      wrapper.style.filter = "blur(8px)";
      wrapper.innerHTML = '<div style="position:absolute;inset:10px;background:#b44939"></div><i style="position:absolute;left:14px;top:14px;width:8px;height:8px;border-radius:50%;corner-shape:round;background:#149b55"></i>';
    }
    if (scenario === "wrapped empty leak" || scenario === "wrapped small leak" || scenario === "wrapped square leak") {
      wrapper.style.filter = "blur(8px)";
      surface.style.clipPath = scenario === "wrapped square leak" ? "inset(0)" : `path("${badgedShape}")`;
      if (scenario === "wrapped square leak") surface.style.cssText = "position:absolute;inset:0;clip-path:inset(0)";
      if (scenario === "wrapped small leak") surface.style.transform = "scale(.2)";
      else surface.style.background = "none";
      badge.remove();
      wrapper.insertAdjacentHTML("afterbegin", '<div style="position:absolute;inset:10px;background:#b44939"></div>');
      if (scenario === "wrapped square leak") surface.innerHTML = '<div style="position:absolute;inset:20px;background:#b44939"></div>';
    }
    if (scenario === "wrapped sibling leak" || scenario === "wrapped outline leak") {
      wrapper.style.filter = "blur(8px)";
      surface.style.clipPath = `path("${badgedShape}")`;
      badge.remove();
      frame.insertAdjacentHTML("afterend", scenario === "wrapped sibling leak"
        ? `<div style='position:absolute;left:0;top:0;width:80px;height:80px;background:#dce5ef;clip-path:path("${badgedShape}")'></div>`
        : `<svg style="position:absolute;left:0;top:0;width:80px;height:80px;overflow:visible" viewBox="0 0 80 80"><path d="${badgedShape}" fill="none" stroke="#111" stroke-width="2"/></svg>`);
    }
    if (scenario === "wrapped painted leak") {
      frame.style.background = "#dce5ef";
      surface.style.clipPath = `path("${badgedShape}")`;
      badge.remove();
    }
    if (scenario === "wrapped beside hidden") frame.insertAdjacentHTML("beforeend", '<div style="position:absolute;inset:0;background:#fff;visibility:hidden"></div>');
  }
  if (scenario === "glow leak") frame.insertAdjacentHTML("beforeend", '<div style="position:absolute;left:4px;top:4px;width:20px;height:20px;background:#b44939;filter:blur(8px)"></div>');
  if (scenario === "leak" || scenario === "distant" || scenario === "blurred leak" || scenario === "blurred frame leak" || scenario === "blurred masked leak") {
    frame.insertAdjacentHTML("beforeend", '<div style="position:absolute;left:-6px;top:-6px;width:8px;height:8px;background:#b44939"></div>');
  }
  if (scenario === "distant") {
    badge.style.right = "-19px";
    badge.style.bottom = "-19px";
  }
  if (scenario === "adjacent") {
    frame.insertAdjacentHTML("beforeend", '<div style="position:absolute;right:-4px;bottom:14px;width:6px;height:6px;background:#b44939"></div>');
  }
  if (scenario === "translucent") {
    badge.style.background = "rgba(20,155,85,.5)";
    badge.insertAdjacentHTML("beforebegin", '<div style="position:absolute;right:-4px;bottom:0;width:8px;height:8px;background:#b44939"></div>');
  }
  if (scenario.endsWith("unnotched")) surface.style.clipPath = `path("${badgedShape}")`;
  if (scenario === "blurred strip 2") {
    badge.style.background = "rgba(20,155,85,.5)";
    badge.insertAdjacentHTML("beforebegin", '<div style="position:absolute;left:73.4px;top:74.8px;width:4px;height:1.2px;transform:rotate(-45deg);background:#b44939"></div>');
  } else if (scenario.startsWith("blurred dark")) {
    surface.style.background = "#111";
  } else if (scenario.startsWith("blurred masked")) {
    const alpha = scenario === "blurred masked half" ? 0.5 : 1;
    if (alpha < 1) surface.style.background = "#111";
    surface.style.maskImage = `linear-gradient(rgb(0 0 0 / ${alpha}), rgb(0 0 0 / ${alpha}))`;
    surface.style.setProperty("mask-size", "100% 100%", "important");
  }
  const styles = () => [root, ...root.querySelectorAll("*")].map((element) => element.getAttribute("style"));
  const original = styles();
  const findings = await findSquirclePaint();
  expect(styles()).toEqual(original);
  if (scenario.endsWith("leak") || scenario === "blurred strip 2" || scenario === "distant" || scenario === "adjacent" || scenario === "translucent") expect(findings.map((issue) => issue.element)).toContain("div.frame");
  else if (scenario.endsWith("unnotched")) expect(findings).not.toEqual([]);
  else expect(findings).toEqual([]);
}, paintTimeout);

it.each([
  ["puts them back exactly", undefined, {}],
  ["keeps another style the page sets meanwhile", (scene: HTMLElement) => { scene.style.color = "red"; }, { color: "rgb(255, 0, 0)" }],
  ["keeps a blur the page removes meanwhile", (scene: HTMLElement) => { scene.style.filter = "none"; }, { filter: "none" }],
  ["keeps a style attribute the page replaces meanwhile", (scene: HTMLElement) => { scene.setAttribute("style", "color:red"); }, { color: "rgb(255, 0, 0)", filter: "none", transitionDuration: "0s" }],
] as const)("holds the blurs above a surface at zero while it is measured, and %s", async (_description, change, changed) => {
  const root = render(`<style>.softened { filter: blur(3px); transition: filter 5s; }</style>
    <div class="softened"><div class="inherits" style="filter:inherit;transition:filter 5s"><div class="scene" style="transition-duration:5s;filter:brightness(.9) blur(4px)">${badgedSurface}</div></div></div>`);
  const [softened, inherits, scene] = [".softened", ".inherits", ".scene"].map((name) => root.querySelector<HTMLElement>(name)!) as [HTMLElement, HTMLElement, HTMLElement];
  const original = [inherits, scene].map((element) => element.getAttribute("style"));
  // A page's own animation on a blurred ancestor carries on.
  const fade = softened.animate({ opacity: [0.99, 1] }, { duration: 1000, iterations: Infinity });
  const seen = new Set<string>();
  const observer = new MutationObserver(() => {
    seen.add([softened, inherits, scene].map((element) => getComputedStyle(element).filter).join(" / "));
    if (seen.size > 1) return;
    change?.(scene);
  });
  observer.observe(scene, { attributeFilter: ["style"] });
  try {
    const findings = await findSquirclePaint();
    if (!change) expect(findings).toEqual([]);
  } finally {
    observer.disconnect();
  }
  expect([...seen][0]).toBe("blur(0px) / blur(0px) / brightness(0.9) blur(0px)");
  // Read at once: a blur that animated back would still be near zero.
  expect(getComputedStyle(softened).filter).toBe("blur(3px)");
  expect(getComputedStyle(inherits).filter).toBe("blur(3px)");
  expect(getComputedStyle(scene)).toMatchObject({ filter: "brightness(0.9) blur(4px)", transitionDuration: "5s", ...changed });
  expect(fade.playState).toBe("running");
  fade.cancel();
  expect(softened.getAttribute("style")).toBe(null);
  expect(inherits.getAttribute("style")).toBe(original[0]);
  if (!change) expect(scene.getAttribute("style")).toBe(original[1]);
}, paintTimeout);

it("holds a blur around the slot a surface is shown in", async () => {
  const root = render(`<div class="host">${badgedSurface}</div>`);
  const shadow = root.querySelector(".host")!.attachShadow({ mode: "open" });
  shadow.innerHTML = '<div style="filter:blur(4px);transition:filter 5s"><slot></slot></div>';
  expect(await findSquirclePaint()).toEqual([]);
  // Read at once: a blur that animated back would still be running.
  expect(getComputedStyle(shadow.firstElementChild!).filter).toBe("blur(4px)");
  expect(shadow.getAnimations()).toEqual([]);
}, paintTimeout);

function renderNativeShadow() {
  const root = render('<div style="position:relative;width:160px;height:120px"><div style="position:absolute;inset:0"></div><div class="surface" data-ouro-paint-solo="original" style="position:absolute;inset:0;background:#fff;border-radius:28px;corner-shape:squircle;box-shadow:0 4px 12px #0008"></div></div>');
  return root.querySelector<HTMLElement>(".surface")!;
}

it("isolates matching native pseudo shadows without hiding square paint", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<style>
    #pseudo-surface::before { content:""; position:absolute; inset:0; border-radius:inherit; corner-shape:inherit;
      background:#e8eef3; box-shadow:0 1px 2px #0006, 0 2px 6px #0004; }
    #pseudo-surface.square::before { border-radius:0; }
    #pseudo-surface.fill::after { content:""; position:absolute; inset:0; background:#c43; opacity:1 !important; }
    #pseudo-surface#pseudo-surface#pseudo-surface#pseudo-surface.locked::after {
      content:""; position:absolute; inset:0; background:#c43; opacity:1 !important;
    }
  </style><div id="pseudo-surface" style="position:absolute;left:56px;top:61.609375px;width:78px;height:40px;
    background:white;border-radius:16px;corner-shape:squircle"><span></span></div>`);
  root.style.cssText = "position:fixed;left:40px;top:40px;width:240px;height:180px;background:#f5f5f7";
  const surface = root.querySelector<HTMLElement>("#pseudo-surface")!;
  const child = surface.querySelector<HTMLElement>("span")!;
  expect(await findSquirclePaint()).toEqual([]);
  for (const kind of ["square", "fill"]) {
    surface.className = kind;
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain(`div#pseudo-surface.${kind}`);
  }
  surface.className = "locked";
  await expect(findSquirclePaint()).rejects.toThrow("could not isolate a surface's descendant paint: div#pseudo-surface.locked::before or ::after");
  expect(surface.hasAttribute("data-ouro-paint-solo")).toBe(false);
  surface.className = "fill";
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = async (clip) => {
    const image = await capture(clip);
    if (surface.hasAttribute("data-ouro-paint-solo")) child.style.setProperty("opacity", "1", "important");
    return image;
  };
  try {
    await expect(findSquirclePaint()).rejects.toThrow("could not isolate a surface's descendant paint: span in div#pseudo-surface.fill");
    expect(child.style.getPropertyPriority("opacity")).toBe("important");
    expect(surface.hasAttribute("data-ouro-paint-solo")).toBe(false);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("keeps a shadowed surface's pseudo-element steady while measuring its corner", async () => {
  const root = render(`<style>
    .surface::before { content:""; position:absolute; inset:4px; border-radius:inherit; background:#c65; opacity:.6; transition:opacity 5s linear; }
  </style><div class="surface" style="position:relative;width:160px;height:120px;overflow:hidden;background:#fff;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px;box-shadow:0 4px 12px #0008">
    <span class="plain" style="opacity:.6;transition:opacity 5s linear">A</span>
    <span class="important" style="opacity:.6 !important;transition:opacity 5s linear !important">B</span>
  </div>`);
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const plain = root.querySelector<HTMLElement>(".plain")!;
  const important = root.querySelector<HTMLElement>(".important")!;
  const importantStyle = important.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  const opacities: number[] = [];
  state.__ouroPaintCapture = async (clip) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!surface.hasAttribute("data-ouro-paint-solo") && surface.style.opacity !== "0") {
      opacities.push(
        Number(getComputedStyle(surface, "::before").opacity),
        Number(getComputedStyle(plain).opacity),
        Number(getComputedStyle(important).opacity),
      );
    }
    return capture(clip);
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(opacities.length).toBeGreaterThan(3);
    expect(opacities.every((opacity) => opacity === 0.6)).toBe(true);
    expect(important.getAttribute("style")).toBe(importantStyle);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("keeps a native shadow separate from a descendant's external paint", async () => {
  const surface = renderNativeShadow();
  expect(await findSquirclePaint()).toEqual([]);
  expect(surface.getAttribute("data-ouro-paint-solo")).toBe("original");
  surface.innerHTML = '<div style="position:absolute;left:-12px;top:-12px;width:8px;height:8px;background:#f40"></div>';
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
  expect(surface.getAttribute("data-ouro-paint-solo")).toBe("original");
}, paintTimeout);

it("separates matching native paint from a shadow without hiding inherited square paint", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<style>
    #native-fill.leaking::before { content:""; position:absolute; inset:0; background:inherit; }
  </style><div id="native-surface" style="position:absolute;left:20px;top:359.546875px;width:72.921875px;height:44px;border-radius:14.4px;corner-shape:squircle;box-shadow:0 0 0 2px #f8f8fc,0 0 0 4px #1d1d1f">
    <div id="native-fill" style="position:absolute;inset:0;box-sizing:border-box;border:1px solid #e3e3e8;border-radius:inherit;corner-shape:inherit;background-color:#fffaf3 !important"></div>
  </div>`);
  root.style.cssText = "position:fixed;left:0;top:40px;width:390px;height:500px;background:#f8f8fc";
  const surface = root.querySelector<HTMLElement>("#native-surface")!;
  const fill = root.querySelector<HTMLElement>("#native-fill")!;
  const original = fill.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  let isolated = 0;
  let changeDuringIsolation = false;
  state.__ouroPaintCapture = async (clip) => {
    const hiddenFill = fill.style.getPropertyValue("background-color") === "transparent";
    if (hiddenFill) {
      isolated++;
      if (changeDuringIsolation) {
        changeDuringIsolation = false;
        fill.firstElementChild!.setAttribute("style", "position:absolute;inset:0;background:#f8f8fc;color:#345");
        fill.style.setProperty("background-color", "#356", "important");
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    if (!surface.hasAttribute("data-ouro-paint-solo") && !surface.style.clipPath &&
      surface.style.opacity !== "0" && (!hiddenFill || fill.firstElementChild)) {
      const rect = surface.getBoundingClientRect();
      pen.fillStyle = "#f00";
      pen.fillRect(Math.floor(rect.left + 1 - clip.x), Math.floor(rect.top + 1 - clip.y), 2, 2);
    }
    return canvas.toDataURL();
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(isolated).toBeGreaterThan(0);
    expect(fill.getAttribute("style")).toBe(original);
    fill.insertAdjacentHTML("beforeend", '<span style="position:absolute;inset:0;background:#f8f8fc"></span>');
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#native-surface");
    fill.firstElementChild!.setAttribute("style", "position:absolute;inset:0;background:inherit");
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#native-surface");
    fill.firstElementChild!.remove();
    fill.classList.add("leaking");
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#native-surface");
    fill.classList.remove("leaking");
    fill.style.borderRadius = "0";
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#native-surface");
    fill.style.borderRadius = "inherit";
    fill.innerHTML = '<span style="position:absolute;inset:0;background:#f8f8fc;color:#123"></span>';
    changeDuringIsolation = true;
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#native-surface");
    expect(changeDuringIsolation).toBe(false);
    expect(fill.style.backgroundColor).toBe("rgb(51, 85, 102)");
    expect((fill.firstElementChild as HTMLElement).style.color).toBe("rgb(51, 68, 85)");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

function renderImportantShadowChild() {
  const surface = renderNativeShadow();
  surface.innerHTML = '<div style="position:absolute;left:-12px;top:-12px;width:8px;height:8px;background:#f40;opacity:1 !important;transition:opacity 1s !important"></div><span style="transition:opacity 1s !important"></span>';
  return {
    surface,
    child: surface.firstElementChild as HTMLElement,
    transitionOnly: surface.querySelector<HTMLElement>("span")!,
  };
}

it("restores important descendant styles after a native-shadow probe", async () => {
  const { surface, child, transitionOnly } = renderImportantShadowChild();
  const childStyle = child.getAttribute("style");
  const transitionStyle = transitionOnly.getAttribute("style");
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
  expect(child.getAttribute("style")).toBe(childStyle);
  expect(transitionOnly.getAttribute("style")).toBe(transitionStyle);
  expect(surface.getAttribute("data-ouro-paint-solo")).toBe("original");
}, paintTimeout);

it.each([
  ["a later color", "color"],
  ["a reapplied style", "same"],
  ["a normalized style", "normalized"],
] as const)("preserves %s during a native-shadow probe", async (_description, change) => {
  const { child, transitionOnly } = renderImportantShadowChild();
  if (change !== "color") {
    child.style.color = "red";
    child.style.removeProperty("opacity");
    child.style.removeProperty("transition");
    child.style.setProperty("opacity", "1", "important");
    child.style.setProperty("transition", "opacity 1s", "important");
  }
  const updatedStyle = child.getAttribute("style")!;
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = async (clip) => {
    const image = await capture(clip);
    if (++captures === 2) {
      if (change === "color") child.style.color = "red";
      else if (change === "same") child.setAttribute("style", updatedStyle);
      else {
        child.setAttribute("style", updatedStyle.replaceAll(";", " ;"));
        transitionOnly.style.color = "blue";
      }
    }
    return image;
  };
  try {
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
    expect(child.style.color).toBe("red");
    expect(child.style.getPropertyValue("opacity")).toBe("1");
    expect(child.style.getPropertyPriority("opacity")).toBe("important");
    expect(child.style.getPropertyValue("transition-property")).toBe("opacity");
    if (change !== "color") expect(child.getAttribute("style")).toBe(updatedStyle);
    if (change === "normalized") {
      expect(transitionOnly.style.color).toBe("blue");
      expect(transitionOnly.style.getPropertyPriority("transition-property")).toBe("important");
    }
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);



function outlinedSurface() {
  const root = render(`<div style="position:relative;width:160px;height:120px">
    <div class="surface rounded-ouro-xl" style="position:absolute;inset:0;background:white"></div>
    <svg style="position:absolute;inset:0;width:100%;height:100%;overflow:visible">
      <path fill="none" stroke="#b44939" stroke-width="6"></path>
    </svg>
  </div>`);
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const path = root.querySelector("path")!;
  const radius = parseFloat(getComputedStyle(surface).getPropertyValue("--sq-tl"));
  path.setAttribute("d", `M 0 ${radius} C 0 ${.613 * radius} ${-.0092 * radius} ${.3274 * radius} ${.1591 * radius} ${.1591 * radius} C ${.3274 * radius} ${-.0092 * radius} ${.613 * radius} 0 ${radius} 0`);
  return { surface, path, radius };
}

it.each([
  ["curved", null],
  ["top left", 0],
  ["top right", 1],
  ["bottom right", 2],
  ["bottom left", 3],
] as const)("checks an independent SVG stroke at %s", async (corner, square) => {
  const restore = forceSquircleFallback();
  try {
    const { path, radius } = outlinedSurface();
    path.setAttribute("style", "vector-effect: non-scaling-stroke ;");
    const original = path.getAttribute("style");
    const paths = [
      `M 0 ${radius} V 0 H ${radius}`,
      `M ${160 - radius} 0 H 160 V ${radius}`,
      `M 160 ${120 - radius} V 120 H ${160 - radius}`,
      `M ${radius} 120 H 0 V ${120 - radius}`,
    ];
    if (square !== null) path.setAttribute("d", paths[square]!);
    const issues = await findSquirclePaint();
    if (square === null) expect(issues).toEqual([]);
    else if (square === 0) expect(issues.map((issue) => issue.element)).toContain("div.surface.rounded-ouro-xl");
    else {
      expect(issues.map((issue) => issue.detail)).toEqual(expect.arrayContaining([expect.stringContaining(corner)]));
    }
    expect(path.getAttribute("style")).toBe(original);
  } finally {
    restore();
  }
}, paintTimeout);

it.each(["curved", "square", "marked"] as const)("checks a %s focus ring that the fallback draws", async (ring) => {
  const restore = forceSquircleFallback();
  try {
    const root = render(`<style>.square-ring::after { clip-path: polygon(evenodd, 12px 12px, calc(100% - 12px) 12px, calc(100% - 12px) calc(100% - 12px), 12px calc(100% - 12px), 12px 12px, 14px 14px, calc(100% - 14px) 14px, calc(100% - 14px) calc(100% - 14px), 14px calc(100% - 14px), 14px 14px) !important; }</style>
      <button id="ringed" class="rounded-ouro-xl border-0 border-s-3 border-solid border-black outline-2 outline-solid outline-offset-2 outline-ring" style="position:relative;width:160px;height:120px;background:white"></button>`);
    const button = root.querySelector<HTMLElement>("#ringed")!;
    const drawn = getComputedStyle(button, "::after");
    expect([drawn.content, drawn.clipPath.slice(0, 5)]).toEqual(['""', "shape"]);
    if (ring !== "curved") button.classList.add("square-ring");
    // The page's own value under the check's attribute comes back.
    if (ring === "marked") button.setAttribute("data-ouro-paint-ringless", "existing");
    const html = button.outerHTML;
    const found = (await findSquirclePaint()).some((issue) => issue.element.startsWith("button#ringed"));
    expect(found).toBe(ring !== "curved");
    // A reported element keeps the check's own reference.
    button.removeAttribute("data-ouro-check-ref");
    expect(button.outerHTML).toBe(html);
  } finally {
    restore();
  }
}, paintTimeout);

// The lines reach past the surface, so they are what lies behind and not a layer painted with it.
it("does not mistake lines behind the fallback's focus ring for paint outside the corner", async () => {
  const lines = [21, 23, 25, 27].map((y) => `<span style="position:absolute;left:0;top:${y}px;width:220px;height:1px;background:#777"></span>`).join("");
  const restore = forceSquircleFallback();
  try {
    render(`<div style="position:relative;width:220px;height:180px">
      ${lines}
      <button id="lined" class="rounded-ouro-xl border-0 border-s-3 border-solid border-black outline-2 outline-solid outline-offset-2 outline-ring" style="position:absolute;left:30px;top:24px;width:160px;height:120px;background:white"></button>
    </div>`);
    expect((await findSquirclePaint()).filter((issue) => issue.element.startsWith("button#lined"))).toEqual([]);
  } finally {
    restore();
  }
}, paintTimeout);

it("places ::after text from the page when no box around it holds it", async () => {
  const restore = forceSquircleFallback();
  const flow = document.createElement("div");
  flow.style.cssText = "width:80px;height:44px;margin:20px";
  flow.innerHTML = `<style>.written::after { content: "99+"; position: absolute; left: -500px; top: 0; width: 30px; }</style>
    <div id="hover" class="rounded-ouro-md" style="height:44px;background:#ddd"></div>
    <div class="written" style="width:30px;height:16px;margin:-48px -5px 0 auto;border-radius:999px;background:#b44939"></div>`;
  document.body.append(flow);
  try {
    expect((await findSquirclePaint()).some((issue) => issue.element.startsWith("div#hover"))).toBe(true);
  } finally {
    flow.remove();
    restore();
  }
}, paintTimeout);

it.each([["alone", "", true], ["with a dot on its corner", "dot", true], ["with a dot on its corner, once, when it stays", "dot", false]] as const)("reads a surface in view before a scroll to another can take it away: %s", async (_, dot, leaves) => {
  const restore = forceSquircleFallback();
  const surface = (id: string, clip: string) => `<div id="${id}" class="rounded-ouro-xl" style="flex:none;width:120px;height:80px;background:white;${clip}"><div style="height:100%;background:rgb(200 0 0)"></div></div>`;
  const flow = document.createElement("div");
  flow.innerHTML = `<div class="scroller" style="display:flex;flex-direction:column;gap:200px;width:160px;height:100px;overflow:auto">${surface("above", "")}<div style="position:relative;flex:none;width:120px">${surface("last", "clip-path:none")}${dot && '<span style="position:absolute;right:-4px;top:-4px;width:16px;height:16px;background:rgb(0 120 200)"></span>'}</div></div>`;
  document.body.append(flow);
  try {
    const scroller = flow.querySelector(".scroller")!;
    scroller.scrollTop = 270;
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
    // The scroll above has been heard before this listens.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    let scrolled = false;
    scroller.addEventListener("scroll", () => {
      scrolled = true;
      if (leaves) flow.querySelector("#last")?.remove();
    });
    expect((await findSquirclePaint()).map(({ element }) => element.split(".")[0])).toEqual(["div#last"]);
    expect(scrolled).toBe(true);
    expect(flow.querySelector("#last") === null).toBe(leaves);
  } finally {
    flow.remove();
    restore();
  }
}, paintTimeout);

const counts = [["round", "16px", "999px", "3", false], ["wide", "30px", "999px", "99+", false], ["narrow", "13px", "999px", "1", false], ["very narrow", "10px", "999px", "1", false], ["wrapped", "30px", "999px", '<span style="display:contents">99+</span>', false], ["square", "16px", "0", "3", true]] as const;
const countOf = (place: string, width: string, radius: string, text: string) =>
  `<span style="position:absolute;${place};top:-4px;width:${width};height:16px;border-radius:${radius};background:#b44939;color:white;font:10px/16px sans-serif;text-align:center">${text}</span>`;

it.each(counts)("checks a %s count that is itself beside the surface", async (_, width, radius, text, reported) => {
  const restore = forceSquircleFallback();
  try {
    render(`<div style="position:relative;width:48px;height:44px">
      <span id="hover" class="rounded-ouro-md" style="position:absolute;inset:0;background:#ddd"></span>${countOf("right:-5px", width, radius, text)}
    </div>`);
    expect((await findSquirclePaint()).some((issue) => issue.element.startsWith("span#hover"))).toBe(reported);
  } finally {
    restore();
  }
}, paintTimeout);

it.each(counts)("checks a %s count on an icon beside the surface", async (_, width, radius, text, reported) => {
  const restore = forceSquircleFallback();
  try {
    render(`<div style="position:relative;width:48px;height:44px">
      <span id="hover" class="rounded-ouro-md" style="position:absolute;inset:0;background:#ddd"></span>
      <span style="position:absolute;left:16px;top:2px;width:24px;height:24px">
        ${countOf("right:-11px", width, radius, text)}
      </span>
    </div>`);
    expect((await findSquirclePaint()).some((issue) => issue.element.startsWith("span#hover"))).toBe(reported);
  } finally {
    restore();
  }
}, paintTimeout);

// NavigationRail draws a count from an attribute, so that an item's name holds only its words.
const written = (content: string, count = "99+", style = "") =>
  `<style>.written::after { content: ${content}; ${style} }</style>${countOf("right:-5px", "30px", "999px", "").replace("<span ", `<span class="written" data-count="${count}" `)}`;

it.each([
  ["an attribute", written("attr(data-count)")],
  ["a string", written("'99+'")],
  ["a counter", written("counter(new)")],
  ["an element with no box", countOf("right:-5px", "30px", "999px", '<style>.written::after { content: attr(data-count); }</style><span class="written" data-count="99+" style="display:contents"></span>')],
  ["a box laid over the pill", written("attr(data-count)", "99+", "position: absolute; inset: 0")],
  ["a box in the pill, outside the element's own", countOf("right:-5px", "30px", "999px", '<style>.written::after { content: "9"; position: absolute; left: 0; top: 0; width: 16px; }</style><span class="written" style="display:block;width:10px;height:16px;margin-left:20px"></span>')],
  ["a box centred by a transform", written("attr(data-count)", "99+", "position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%)")],
  ["a box whose clip hides nothing", written("attr(data-count)", "99+", "clip-path: inset(0)")],
  ["a box placed from the pill, past the element's own width", countOf("right:-5px", "30px", "999px", '<style>.written::after { content: "9"; position: absolute; left: 12px; top: 0; width: 16px; }</style><span class="written" style="display:block;width:10px;height:16px;margin-left:20px"></span>')],
] as const)("checks a count that ::after writes from %s", async (_, pill) => {
  const restore = forceSquircleFallback();
  try {
    render(`<div style="position:relative;width:48px;height:44px"><span id="hover" class="rounded-ouro-md" style="position:absolute;inset:0;background:#ddd"></span>${pill}</div>`);
    expect((await findSquirclePaint()).filter((issue) => issue.element.startsWith("span#hover"))).toEqual([]);
  } finally {
    restore();
  }
}, paintTimeout);

// Each breaks one of the things that make a pill a count, and only that one.
it.each([
  ["a long pill with text", countOf("right:-5px", "60px", "999px", "Half done")],
  ["a short pill with no text", countOf("right:-5px", "30px", "999px", "")],
  ["a short pill whose ::after is empty", written("''")],
  ["a short pill whose ::after reads an empty attribute", written("attr(data-count)", "")],
  ["a short pill whose ::after reads an attribute that isn't there", written("attr(data-missing)")],
  ["a short pill whose ::after is a zero-width space", written("'\\200b'")],
  ["a short pill whose ::after is only read aloud", written("'' / '99+'")],
  ...["display: none", "visibility: hidden", "opacity: 0", "font-size: 0", "clip-path: inset(50%)", "position: absolute; width: 1px; height: 1px; overflow: hidden", "position: absolute; left: -100px; width: 30px", "position: absolute; top: 40px", "position: fixed; left: -100px; top: 0; width: 30px", "position: relative; left: -100px", "margin-left: -100px", "display: inline-block; transform: translateX(-100px)", "clip-path: circle(0)"].map((hidden) =>
    [`a short pill whose ::after has ${hidden}`, written("'99+'", "99+", hidden)] as const),
  ...[["beside it", "position:absolute;left:100px"], ["on a faded element", "display:block;opacity:0"]].map(([where, style]) =>
    [`a short pill with ::after text ${where}`, countOf("right:-5px", "30px", "999px", `<style>.written::after { content: '10%'; }</style><span class="written" style="${style}"></span>`)] as const),
  ["a short pill with ::after text on an element nobody sees", countOf("right:-5px", "30px", "999px", `<style>.written::after { content: '99+'; }</style><span class="written" style="position:absolute;width:1px;height:1px;overflow:hidden"></span>`)],
  ["a short pill whose ::after is a picture", written("url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)")],
  ["an upright bar with no text", countOf("right:-5px", "10px", "999px", "")],
  ["a short pill whose text is drawn beside it", countOf("right:-5px", "30px", "999px", '<span style="position:absolute;left:100px">10%</span>')],
  ["a short pill whose text only a screen reader gets", countOf("right:-5px", "30px", "999px", '<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">10%</span>')],
] as const)("finds %s that hangs past the surface's corner", async (_, pill) => {
  const restore = forceSquircleFallback();
  try {
    // Wider than the long pill: one wider than the surface is no part of it, whatever its shape.
    render(`<div style="position:relative;width:80px;height:44px"><span id="hover" class="rounded-ouro-md" style="position:absolute;inset:0;background:#ddd"></span>${pill}</div>`);
    expect((await findSquirclePaint()).some((issue) => issue.element.startsWith("span#hover"))).toBe(true);
  } finally {
    restore();
  }
}, paintTimeout);

it.each([
  ["a short pill with text inside the box", '<span style="position:absolute;right:0;top:0;width:20px;height:8px;border-radius:999px;background:#b44939;color:white;font:6px/8px sans-serif;text-align:center">9</span>'],
  ["a bar in a content layer over the surface", '<div style="position:absolute;inset:0"><span style="position:absolute;left:0;bottom:0;width:60%;height:4px;border-radius:999px;background:#b44939"></span></div>'],
  ["a square picture in a round wrapper", '<span style="position:absolute;right:0;bottom:0;width:18px;height:18px;border-radius:999px;display:flex"><svg viewBox="0 0 18 18" width="18" height="18" style="display:block"><rect width="18" height="18" fill="#b44939"/></svg></span>'],
  ...[["the start edge", "left:-1px;bottom:0"], ["the start edge by more", "left:-2px;bottom:0"], ["the bottom edge", "left:0;bottom:-1px"], ["the bottom edge by more", "left:0;bottom:-2px"]].map(([edge, place]) =>
    [`a bar that ends just past ${edge}`, `<div style="position:absolute;inset:0"><span style="position:absolute;${place};width:60%;height:4px;border-radius:999px;background:#b44939"></span></div>`] as const),
] as const)("finds %s past the surface's corner", async (_, sibling) => {
  const restore = forceSquircleFallback();
  try {
    render(`<div style="position:relative;width:160px;height:80px"><span id="card" class="rounded-ouro-xl" style="position:absolute;inset:0;background:#ddd"></span>${sibling}</div>`);
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("span#card.rounded-ouro-xl");
  } finally {
    restore();
  }
}, paintTimeout);

it("does not excuse a filled SVG shape beside a curved independent stroke", async () => {
  const restore = forceSquircleFallback();
  try {
    const { path } = outlinedSurface();
    path.parentElement!.insertAdjacentHTML("beforeend", '<rect x="-8" y="-8" width="8" height="8" fill="#b44939"></rect><rect fill="none" stroke="none" width="1" height="1"></rect>');
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface.rounded-ouro-xl");
  } finally {
    restore();
  }
}, paintTimeout);

it("finds separate paint beside a curved independent SVG stroke", async () => {
  const restore = forceSquircleFallback();
  try {
    const { surface } = outlinedSurface();
    surface.insertAdjacentHTML("beforeend", '<div style="position:absolute;left:-12px;top:-12px;width:8px;height:8px;background:#b44939"></div>');
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface.rounded-ouro-xl");
  } finally {
    restore();
  }
}, paintTimeout);

it("preserves changes to an independent SVG stroke while measuring it", async () => {
  const restore = forceSquircleFallback();
  const capture = state.__ouroPaintCapture!;
  try {
    const { path, radius } = outlinedSurface();
    path.setAttribute("d", `M 0 ${radius} V 0 H ${radius}`);
    let changed = false;
    state.__ouroPaintCapture = async (clip) => {
      const image = await capture(clip);
      if (!changed && path.style.opacity === "0") {
        path.style.stroke = "blue";
        changed = true;
      }
      return image;
    };
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface.rounded-ouro-xl");
    expect(changed).toBe(true);
    expect(path.style.stroke).toBe("blue");
    expect(path.style.opacity).toBe("");
  } finally {
    state.__ouroPaintCapture = capture;
    restore();
  }
}, paintTimeout);



it("finds paint on a forced fallback and skips invisible or offscreen surfaces", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;border-radius:15px;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px;background:#fff"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  root.innerHTML = '<div hidden style="width:160px;height:120px;border-radius:28px;corner-shape:squircle"></div><div style="width:1px;height:1px;border-radius:28px;corner-shape:squircle"></div><div style="position:fixed;left:-600px;top:-600px;width:160px;height:120px;border-radius:28px;corner-shape:squircle"></div>';
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it("keeps a clipped fallback outline but finds a protruding sibling beside it", async () => {
  const clip = `path(evenodd, "M -1000 -1000 H 1000 V 1000 H -1000 Z M 0 0 H 160 V 120 H 0 Z M 0 28 A 28 28 0 0 1 28 0 H 132 A 28 28 0 0 1 160 28 V 92 A 28 28 0 0 1 132 120 H 28 A 28 28 0 0 1 0 92 Z")`;
  const root = render(`<div style="position:relative;width:160px;height:120px"><div class="surface" style='position:absolute;inset:0;border-radius:15.4px;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px;background:#fff;outline:6px solid #c65;clip-path:${clip}'></div><div class="control" style="display:none;position:absolute;left:-8px;top:-8px;width:16px;height:16px;background:#0a5"></div></div>`);
  expect(await findSquirclePaint()).toEqual([]);
  root.querySelector<HTMLElement>(".control")!.style.display = "block";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
}, paintTimeout);





it("keeps overlapping fallback surfaces separate while checking each one's paint", async () => {
  const restore = forceSquircleFallback();
  try {
    const root = render('<div style="display:flex"><div class="surface rounded-ouro-xl" style="position:relative;width:48px;height:48px;background:#579"></div><div class="surface rounded-ouro-xl" style="position:relative;width:48px;height:48px;margin-left:-8px;background:#c65"></div></div>');
    expect(await findSquirclePaint()).toEqual([]);
    const second = root.querySelectorAll<HTMLElement>(".surface")[1]!;
    second.style.clipPath = "none";
    second.innerHTML = '<div style="position:absolute;inset:0;background:#0a5"></div>';
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface.rounded-ouro-xl");
  } finally {
    restore();
  }
}, paintTimeout);

it.each([
  // Important, as an app's own outline must be to beat the fallback's transparent one, which its focus ring layer replaces.
  ["outline", "outline:6px solid #c65 !important"],
  ["shadow", "box-shadow:0 0 0 6px #c65"],
] as const)("finds a fallback surface's square %s without changing its inline style", async (_description, effect) => {
  const restore = forceSquircleFallback();
  try {
    const root = render('<div class="surface rounded-ouro-xl" style="width:160px;height:120px"></div>');
    const surface = root.querySelector<HTMLElement>(".surface")!;
    surface.style.cssText = `width:160px;height:120px;border-radius:0;clip-path:none;${effect}`;
    const original = surface.getAttribute("style");
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface.rounded-ouro-xl");
    expect(surface.getAttribute("style")).toBe(original);
  } finally {
    restore();
  }
}, paintTimeout);

it("finds a surface fill beyond its curve even when its shadow is rounded", async () => {
  const root = render('<div class="surface" style="width:200px;height:200px;--sq-tl:100px;--sq-tr:100px;--sq-br:100px;--sq-bl:100px;border-radius:54.3px;background:#d40;box-shadow:0 2px 6px #0004"></div>');
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const original = surface.getAttribute("style");
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
  expect(surface.getAttribute("style")).toBe(original);
}, paintTimeout);

it("checks a single squircle corner, accepts raw PNG data, and restores existing effects", async () => {
  const root = render('<div class="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px 0 0 0;corner-shape:squircle;opacity:.9;outline:2px solid red;box-shadow:0 2px 3px #000;transition:opacity 1s;clip-path:inset(0)"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const original = surface.getAttribute("style");
  state.__ouroPaintCapture = async (clip) => (await commands.squircleCapture(clip)).replace(/^data:image\/png;base64,/, "");
  try {
    expect(await findSquirclePaint()).toHaveLength(1);
    expect(surface.getAttribute("style")).toBe(original);
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
}, paintTimeout);

it("detects an outline on a percentage-radius fallback corner", async () => {
  const root = render('<div class="surface" style="width:160px;height:120px;--sq-tl:50%;outline:6px solid #c65"></div>');
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
  expect(root.querySelector<HTMLElement>(".surface")!.style.getPropertyValue("--sq-tl")).toBe("50%");
}, paintTimeout);

it("skips a fixed painted corner entirely outside the viewport", async () => {
  render('<div style="position:fixed;left:-1000px;top:-1000px;width:160px;height:120px;background:#fff;border-radius:28px;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px;clip-path:inset(0)"></div>');
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it("does not mistake the next line of a wrapped inline surface for corner paint", async () => {
  const root = render('<div style="width:220px;font:16px/24px monospace"><span style="display:inline-block;width:165px"></span><code id="inline" style="background:#dde4ed;border-radius:8px;corner-shape:squircle;--sq-tl:8px;--sq-tr:8px;--sq-br:8px;--sq-bl:8px"><span>one/</span><wbr><span>several-more-words</span></code></div>');
  const fragments = root.querySelector("#inline")!.getClientRects();
  expect(fragments.length).toBeGreaterThan(1);
  expect(fragments[0]!.left).toBeGreaterThan(fragments[fragments.length - 1]!.left);
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it.each([
  ["horizontal-tb", "ltr", "slice"],
  ["horizontal-tb", "rtl", "slice"],
  ["vertical-rl", "ltr", "slice"],
  ["vertical-rl", "rtl", "slice"],
  ["horizontal-tb", "ltr", "clone"],
] as const)(
  "checks the real ends of wrapped inline surfaces with %s, %s and %s",
  async (writingMode, direction, decoration) => {
    const root = render(`<div class="line" style="position:relative;width:120px;height:120px;writing-mode:${writingMode};direction:${direction};font:16px/24px monospace">
      <code class="inline" style="background:#eee;border-radius:8px;corner-shape:squircle;--sq-tl:8px;--sq-tr:8px;--sq-br:8px;--sq-bl:8px;-webkit-box-decoration-break:${decoration};box-decoration-break:${decoration}">one two three four five six seven eight nine ten</code>
    </div>`);
    const line = root.querySelector<HTMLElement>(".line")!;
    const inline = root.querySelector<HTMLElement>(".inline")!;
    const fragments = inline.getClientRects();
    expect(fragments.length, `${writingMode} ${direction} ${decoration}`).toBeGreaterThan(1);
    expect(await findSquirclePaint()).toEqual([]);
    const fragment = decoration === "clone" ? fragments[fragments.length - 1]! : fragments[0]!;
    const bounds = line.getBoundingClientRect();
    const horizontal = writingMode === "horizontal-tb";
    const x = horizontal && direction === "rtl" ? fragment.right - 4 : fragment.left;
    const y = !horizontal && direction === "rtl" ? fragment.bottom - 4 : fragment.top;
    inline.insertAdjacentHTML("beforeend", `<span style="position:absolute;left:${x - bounds.left}px;top:${y - bounds.top}px;width:4px;height:4px;background:#c30"></span>`);
    expect((await findSquirclePaint()).map((issue) => issue.element), `${writingMode} ${direction} ${decoration}`).toContain("code.inline");
  },
  paintTimeout,
);

it("batches disjoint plain surfaces in one viewport and isolates any leaking peer", async () => {
  const card = (id: string, extra = "") =>
    `<div id="${id}" style="position:relative;width:80px;height:60px;background:#eef4fa;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px;transition:opacity 1s">${extra}</div>`;
  const root = render(`<div style="display:flex;gap:12px;padding:12px">${card("a")}${card("b")}${card("c")}${card("d")}</div>`);
  const originals = [...root.querySelectorAll<HTMLElement>("[id]")].map((el) => [el, el.getAttribute("style")] as const);
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    return capture(clip);
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    // Four disjoint clean surfaces certify in one 3-frame batch (actual, masked, restored).
    expect(captures).toBe(3);
    for (const [el, style] of originals) expect(el.getAttribute("style")).toBe(style);

    // Leaking first or later surfaces in a batch fall back to lone isolation while clean peers stay certified.
    for (const id of ["a", "b"] as const) {
      captures = 0;
      const target = root.querySelector<HTMLElement>(`#${id}`)!;
      target.innerHTML = '<div style="position:absolute;inset:0;background:#f40"></div>';
      const issues = await findSquirclePaint();
      expect(issues.map((issue) => issue.element)).toEqual([`div#${id}`]);
      // 3 batch frames + lone isolation for the one leaking surface; the 3 clean peers stay certified.
      expect(captures).toBeLessThan(11);
      target.innerHTML = "";
    }
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("isolates wrapped inline paint even when a child fills its fragments' bounding box", async () => {
  const root = render(`<div style="width:100px;font:14px/20px monospace">
    <span id="inline" style="position:relative;background:#579;border-radius:8px;corner-shape:squircle;--sq-tl:8px;--sq-tr:8px;--sq-br:8px;--sq-bl:8px"><br>one two three four five six seven eight nine ten<br>more text</span>
  </div>`);
  const inline = root.querySelector<HTMLElement>("#inline")!;
  const rect = inline.getBoundingClientRect();
  const fragments = [...inline.getClientRects()];
  expect(fragments.length).toBeGreaterThan(1);
  inline.insertAdjacentHTML("beforeend", `<span style="position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;background:#f40"></span>`);
  const found = (await findSquirclePaint()).map(({ element }) => element);
  expect(found).toEqual(["span#inline"]);
}, paintTimeout);

it("rechecks a surface that leaves the viewport between visibility and batch preparation", async () => {
  const shape = "background:#579;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  const root = render(`<div id="surface" style="position:relative;width:100px;height:60px;${shape}"><div style="position:absolute;inset:0;background:#f40"></div></div>`);
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const rect = surface.getBoundingClientRect();
  const hit = document.elementsFromPoint.bind(document);
  let checks = 0;
  let moved = false;
  const spy = vi.spyOn(document, "elementsFromPoint").mockImplementation((x, y) => {
    const result = hit(x, y);
    if (x === rect.right - 1 && y === (rect.top + rect.bottom) / 2 && ++checks === 2) {
      surface.style.transform = `translateY(${innerHeight}px)`;
      moved = true;
    }
    return result;
  });
  try {
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual([]);
    expect(moved).toBe(true);
    surface.style.transform = "none";
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(["div#surface"]);
  } finally {
    spy.mockRestore();
  }
}, paintTimeout);

it("reads an early peer in its own turn after another capture moves it off screen", async () => {
  const shape = "background:#579;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  const root = render(`<div id="first" style="position:absolute;width:100px;height:60px;box-shadow:0 1px 2px #0003;${shape}"></div>
    <div id="peer" style="position:absolute;left:200px;width:100px;height:60px;${shape}"><div style="position:absolute;inset:0;background:#f40"></div></div>
    <div style="position:absolute;top:${innerHeight * 3}px;width:100px;height:60px;${shape}"></div>`);
  root.style.position = "absolute";
  const peer = root.querySelector<HTMLElement>("#peer")!;
  const capture = state.__ouroPaintCapture!;
  let moved = false;
  state.__ouroPaintCapture = (clip) => {
    if (!moved) {
      peer.style.top = `${innerHeight * 2}px`;
      moved = true;
    }
    return capture(clip);
  };
  try {
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(["div#peer"]);
    expect(moved).toBe(true);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("keeps a leaking peer in lone verification when another peer becomes batchable after drift", async () => {
  const card = (id: string, extra = "", shadow = "") =>
    `<div id="${id}" style="position:relative;width:80px;height:60px;background:#eef4fa;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px;${shadow}">${extra}</div>`;
  const leak = '<div style="position:absolute;inset:0;background:#f40"></div>';
  const root = render(`<div style="display:flex;gap:12px;padding:12px">${card("a", leak)}${card("b", "", "box-shadow:0 1px 2px #0003")}${card("c", leak)}${card("d")}</div>`);
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    if (captures === 1) root.querySelector<HTMLElement>("#b")!.style.boxShadow = "none";
    if (captures === 3) root.querySelector<HTMLElement>("#a")!.style.width = "81px";
    return capture(clip);
  };
  try {
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(["div#a", "div#c"]);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it.each(["clean", "corner leak", "without a notch", "square count", "moving badge", "vanishing notch", "failed mask", "failed badge capture"] as const)("batches notched SVG badges without hiding %s paint", async (kind) => {
  forceSquircleFallback();
  const notch = "clip-path:path('M 0 0 H 80 V 60 H 60 V 80 H 0 Z')";
  const card = (id: string) => `<div id="${id}" class="rounded-ouro-xl" style="position:relative;width:80px;height:80px;clip-path:none">
    <div class="rounded-ouro-xl" style="position:absolute;inset:0;background:#579;${notch}"></div>
    <span style="position:absolute;right:-2px;bottom:-2px;width:18px;height:18px;display:flex"><svg viewBox="0 0 18 18" width="18" height="18" style="display:block"><rect width="18" height="18" rx="6" fill="#b44939"/></svg></span>
  </div>`;
  const root = render(`<div style="display:flex;gap:20px;padding:12px">${card("a")}${card("b")}${card("c")}</div>`);
  const middle = root.querySelector<HTMLElement>("#b")!;
  if (kind === "corner leak") middle.insertAdjacentHTML("beforeend", '<span style="position:absolute;left:-2px;top:-2px;width:10px;height:10px;background:#f40"></span>');
  if (kind === "without a notch") (middle.firstElementChild as HTMLElement).style.clipPath = "none";
  if (kind === "square count") middle.querySelector("svg")!.outerHTML = '<span style="position:absolute;inset:0;background:#f40"></span>';
  const edited = kind === "moving badge" ? middle.lastElementChild : kind === "vanishing notch" ? middle.firstElementChild : null;
  const originals = [...root.querySelectorAll("[style]")].filter((el) => el !== edited).map((el) => [el, el.getAttribute("style")] as const);
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    if (captures === 1 && kind === "moving badge") {
      const badge = middle.lastElementChild as HTMLElement;
      Object.assign(badge.style, { right: "auto", bottom: "auto", left: "-2px", top: "-2px" });
    }
    if (captures === 1 && kind === "vanishing notch") (middle.firstElementChild as HTMLElement).style.clipPath = "none";
    if (kind === "failed mask" && root.querySelector<HTMLElement>("#a")!.style.clipPath !== "none" ||
      kind === "failed badge capture" && [...root.querySelectorAll<HTMLElement>("span")].some((badge) => badge.style.opacity === "0")) {
      throw new Error("shared badge capture failed");
    }
    return capture(clip);
  };
  try {
    if (kind === "failed mask" || kind === "failed badge capture") {
      await expect(findSquirclePaint()).rejects.toThrow("shared badge capture failed");
    } else {
      const found = (await findSquirclePaint()).map(({ element }) => element);
      if (kind === "clean") {
        expect(found).toEqual([]);
        expect(captures).toBeLessThanOrEqual(8);
      } else {
        expect(found).toContain("div#b.rounded-ouro-xl");
      }
    }
    for (const [el, style] of originals) expect(el.getAttribute("style")).toBe(style);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it.each(["before preparation", "during isolation", "during capture"])("drops a row replaced %s and still reports the next row's paint leak", async (when) => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(320, 640);
  const root = render(`<style>
    .row { display:block; position:relative; width:220px; height:100px; margin-bottom:16px;
      background:#579; border:0; border-radius:32px; corner-shape:squircle; }
    button.row { box-shadow:0 2px 4px #0003 }
  </style><button class="row">Old</button>
  <div class="row" id="leak"><div style="position:absolute;inset:0;background:#c65"></div></div>`);
  const row = root.querySelector("button")!;
  const sheets = [...document.adoptedStyleSheets];
  const replace = () => { row.outerHTML = '<button class="row">New</button>'; };
  const observer = new MutationObserver(() => {
    observer.disconnect();
    replace();
  });
  const capture = state.__ouroPaintCapture!;
  try {
    if (when === "before preparation") queueMicrotask(replace);
    else if (when === "during isolation") observer.observe(row, { attributes: true, attributeFilter: ["data-ouro-paint-solo"] });
    else state.__ouroPaintCapture = async (clip) => {
      const image = await capture(clip);
      if (row.hasAttribute("data-ouro-paint-solo")) replace();
      return image;
    };
    expect((await findSquirclePaint()).map((issue) => issue.element)).toEqual(["div#leak.row"]);
    expect(root.querySelector("button")!.textContent).toBe("New");
    expect(row.isConnected).toBe(false);
    expect(row.hasAttribute("style")).toBe(false);
    expect(row.hasAttribute("data-ouro-paint-solo")).toBe(false);
    expect([...document.adoptedStyleSheets]).toEqual(sheets);
  } finally {
    observer.disconnect();
    state.__ouroPaintCapture = capture;
    await page.viewport(...size);
  }
}, paintTimeout);

it("shares one round between list cards without markers, the boxes in them and recoloured pictures", async () => {
  const shape = (radius: number) => `border-radius:${radius}px;corner-shape:squircle;--sq-tl:${radius}px;--sq-tr:${radius}px;--sq-br:${radius}px;--sq-bl:${radius}px`;
  const root = render(`<style>
    #list { display:flex; gap:12px; margin:0; padding:12px; list-style:none; }
    #list > li { position:relative; box-sizing:border-box; width:100px; height:80px; padding:var(--inset, 12px); background:#eef4fa; ${shape(16)}; }
    #list .well { position:relative; height:100%; background:#d8e6f5; ${shape(12)}; }
    #list .hue { width:20px; height:10px; background:#a63; filter:hue-rotate(170deg) saturate(1.6); }
  </style><ul id="list"><li id="card"><div id="well" class="well"></div></li><li id="tinted"><div class="hue"></div></li><li id="plain"></li></ul>`);
  const list = root.querySelector<HTMLElement>("#list")!;
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  state.__ouroPaintCapture = (clip) => {
    captures++;
    return capture(clip);
  };
  const scan = async () => {
    captures = 0;
    return (await findSquirclePaint()).map((issue) => issue.element);
  };
  try {
    expect(await scan()).toEqual([]);
    // The cards are masked together, then the box in one of them: four shots, where each alone would take three.
    expect(captures).toBe(4);

    for (const [id, name] of [["card", "li#card"], ["well", "div#well.well"], ["tinted", "li#tinted"]] as const) {
      const leak = document.createElement("div");
      leak.style.cssText = "position:absolute;inset:0;background:#f40";
      root.querySelector(`#${id}`)!.prepend(leak);
      expect(await scan()).toEqual([name]);
      leak.remove();
    }

    // A box in its card's corners shares too.
    list.style.setProperty("--inset", "2px");
    expect(await scan()).toEqual([]);
    expect(captures).toBe(4);
    list.style.removeProperty("--inset");
    // A filter that spreads needs a round of its own, unless the card clips it; so does a marker.
    const hue = root.querySelector<HTMLElement>(".hue")!;
    hue.style.filter = "drop-shadow(1px 1px 1px #000)";
    await scan();
    expect(captures).toBeGreaterThan(4);
    root.querySelector<HTMLElement>("#tinted")!.style.overflow = "hidden";
    expect(await scan()).toEqual([]);
    // Only a native squircle clips its contents to its curve.
    if (CSS.supports("corner-shape", "squircle")) expect(captures).toBe(4);
    hue.style.filter = "";
    // The same goes for a shadow that a pseudo-element draws.
    const shadow = document.createElement("style");
    shadow.textContent = '#tinted::after { content:""; display:block; width:20px; height:10px; background:#a63; box-shadow:0 1px 2px #000; }';
    root.append(shadow);
    if (CSS.supports("corner-shape", "squircle")) {
      expect(await scan()).toEqual([]);
      expect(captures).toBe(4);
    }
    // Clipped one way only, the card lets it out the other.
    root.querySelector<HTMLElement>("#tinted")!.style.overflow = "clip visible";
    await scan();
    expect(captures).toBeGreaterThan(4);
    root.querySelector<HTMLElement>("#tinted")!.style.overflow = "";
    shadow.remove();
    list.style.listStyle = "inside disc";
    await scan();
    expect(captures).toBeGreaterThan(4);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

const chrome = /Chrome\//.test(navigator.userAgent);

it("still finds a nested leak its card's lower layer matches, and text that runs out of a list card", async () => {
  const shape = (radius: number) => `border-radius:${radius}px;corner-shape:squircle;--sq-tl:${radius}px;--sq-tr:${radius}px;--sq-br:${radius}px;--sq-bl:${radius}px`;
  const inner = (style: string) => `<div id="inner" style="position:relative;height:100%;background:#d8e6f5;${shape(12)}"><div style="position:absolute;inset:0;background:${style}"></div></div>`;
  const outer = `width:200px;height:140px;padding:24px;box-sizing:border-box;background:#fff;${shape(16)}`;
  const root = render("");
  // Masking the card with its box would move what lies under one of them over it, and hide the box's leak.
  const found: boolean[] = [];
  for (const html of [
    `<div id="outer" style="position:relative;${outer}"><div style="position:absolute;inset:10px;z-index:-1;background:#f40"></div>${inner("#f40")}</div>`,
    `<div style="position:relative;width:200px"><div style="position:absolute;left:18px;top:18px;width:164px;height:104px;background:#f40"></div><div id="outer" style="${outer}">${inner("#fff")}</div></div>`,
    `<div id="outer" style="position:relative;transform-style:preserve-3d;${outer}">${inner("#f40")}<div style="position:absolute;inset:10px;transform:translateZ(-1px);background:#f40"></div></div>`,
  ]) {
    root.innerHTML = html;
    found.push((await findSquirclePaint()).some((issue) => issue.element === "div#inner"));
  }
  // WebKit misses the last one, checked alone too.
  expect(found.slice(0, chrome ? 3 : 2)).toEqual(chrome ? [true, true, true] : [true, true]);
  root.innerHTML = `<ul style="list-style:none;margin:0;padding:12px">
    <li id="a" style="width:100px;height:80px;margin-bottom:20px;background:#eef4fa;${shape(16)}"><div style="white-space:nowrap;color:#000;font:16px/16px monospace">A label that runs past the card</div></li>
    <li id="b" style="width:100px;height:80px;background:#eef4fa;${shape(16)}"></li>
  </ul>`;
  expect((await findSquirclePaint()).map((issue) => issue.element)).toEqual(["li#a"]);
}, paintTimeout);

it.each(["first", "last", "unbatched"])("checks a leaking row that moves when the %s list neighbour disappears", async (removed) => {
  const root = render(`<style>
    .row { position:relative; width:140px; height:80px; margin-bottom:40px; background:#579; border-radius:24px; corner-shape:squircle; }
  </style><div style="display:flex;flex-direction:column">
    <div id="leak" class="row"><div style="position:absolute;inset:0;background:#c65"></div></div>
  </div>`);
  const leak = root.querySelector("#leak")!;
  leak.insertAdjacentHTML(removed === "first" ? "beforebegin" : "afterend", '<div id="peer" class="row" style="order:-1"></div>');
  const peer = root.querySelector<HTMLElement>("#peer")!;
  if (removed === "unbatched") {
    peer.style.boxShadow = "0 2px 4px #0003";
    leak.insertAdjacentHTML("beforebegin", '<div class="row" style="order:-2"></div>');
  }
  const original = peer.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = (clip) => {
    peer.remove();
    return capture(clip);
  };
  expect((await findSquirclePaint()).map((issue) => issue.element)).toEqual(["div#leak.row"]);
  expect(peer.getAttribute("style")).toBe(original);
}, paintTimeout);

it("drops a fallback row removed while decoding its hidden layer", async () => {
  const root = render(`<div style="position:relative;width:160px;height:120px;--sq-tl:32px;border-top-left-radius:17.6px">
    <div style="position:absolute;inset:0;background:#c65"></div>
  </div>`);
  const row = root.querySelector("div")!;
  const original = row.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  let hidden = false;
  state.__ouroPaintCapture = (clip) => {
    hidden = row.style.opacity === "0";
    return capture(clip);
  };
  const decode = window.createImageBitmap;
  const decoding = vi.spyOn(window, "createImageBitmap").mockImplementation((...args) => {
    if (hidden) row.remove();
    return decode.apply(window, args);
  });
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(row.isConnected).toBe(false);
    expect(row.getAttribute("style")).toBe(original);
  } finally {
    decoding.mockRestore();
  }
}, paintTimeout);

it("rejects an undersized screenshot returned as its row disappears", async () => {
  const root = render('<div style="width:80px;height:48px;background:#579;border-radius:16px;corner-shape:squircle"></div>');
  state.__ouroPaintCapture = async () => {
    root.firstElementChild!.remove();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    return canvas.toDataURL();
  };
  await expect(findSquirclePaint()).rejects.toThrow("capture must cover the requested clip");
});

it("validates the restored batch screenshot even when every row leaks and one disappears", async () => {
  const row = '<div style="position:relative;width:140px;height:80px;margin-bottom:16px;background:#579;border-radius:24px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#c65"></div></div>';
  const root = render(row + row);
  const first = root.querySelector("div")!;
  const original = first.getAttribute("style");
  const capture = state.__ouroPaintCapture!;
  let masked = false;
  state.__ouroPaintCapture = async (clip) => {
    if (first.style.clipPath) masked = true;
    else if (masked && first.isConnected) {
      first.remove();
      return document.createElement("canvas").toDataURL();
    }
    return capture(clip);
  };
  await expect(findSquirclePaint()).rejects.toThrow("screenshots changed size");
  expect(first.isConnected).toBe(false);
  expect(first.getAttribute("style")).toBe(original);
}, paintTimeout);

it("rejects a change in screenshot size when the row disappears during isolation", async () => {
  const root = render('<div style="width:80px;height:48px;background:#579;border-radius:16px;corner-shape:squircle;box-shadow:0 2px 4px #0003"></div>');
  const row = root.firstElementChild!;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    if (row.hasAttribute("data-ouro-paint-solo")) row.remove();
    canvas.width = clip.width - (row.isConnected ? 0 : 1);
    canvas.height = clip.height;
    return canvas.toDataURL();
  };
  await expect(findSquirclePaint()).rejects.toThrow("screenshots changed size");
});

it("reports a failed screenshot even if its surface was removed during capture", async () => {
  const root = render('<div id="row" style="width:80px;height:48px;background:#579;border-radius:16px;corner-shape:squircle"></div>');
  state.__ouroPaintCapture = async () => {
    root.firstElementChild!.remove();
    throw new Error("capture failed");
  };
  await expect(findSquirclePaint()).rejects.toThrow("could not capture div#row: capture failed");
});

it("rechecks corner geometry after scrolling a virtual row into view", async () => {
  const root = render(`<div style="height:140px;width:220px;overflow:auto">
    <div style="height:800px"></div>
    <div id="row" style="width:80px;height:48px;background:#579;border-radius:16px;corner-shape:squircle"></div>
  </div>`);
  const scroller = root.firstElementChild!;
  const row = root.querySelector<HTMLElement>("#row")!;
  scroller.addEventListener("scroll", () => { row.style.borderRadius = "0px"; }, { once: true });
  expect(await findSquirclePaint()).toEqual([]);
  expect(row.style.borderRadius).toBe("0px");
  expect(scroller.scrollTop).toBe(0);
}, paintTimeout);

it("falls back to lone verification when a batched surface changes between frames", async () => {
  const card = (id: string) =>
    `<div id="${id}" style="position:relative;width:80px;height:60px;background:#eef4fa;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px"></div>`;
  const root = render(`<div style="display:flex;gap:12px;padding:12px">${card("first")}${card("second")}</div>`);
  const second = root.querySelector<HTMLElement>("#second")!;
  const capture = state.__ouroPaintCapture!;
  let calls = 0;
  state.__ouroPaintCapture = async (clip) => {
    calls++;
    if (calls === 3) second.insertAdjacentHTML("beforeend", '<div style="position:absolute;inset:0;background:#f40"></div>');
    return capture(clip);
  };
  try {
    const issues = await findSquirclePaint();
    expect(issues.map((issue) => issue.element)).toEqual(["div#second"]);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("keeps batching out of nested, partially clipped, overflowing, pseudo and outward-effect surfaces", async () => {
  const plain = "background:#eef4fa;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  render(`<style>.has-pseudo::before{content:"x";position:absolute;left:-4px;top:-4px;width:6px;height:6px;background:#c30}.clipped-pseudo{overflow:hidden}.clipped-pseudo::after{content:"x";color:#246}</style>
    <div style="display:flex;flex-wrap:wrap;gap:10px;padding:12px">
      <div id="clean-1" style="width:70px;height:50px;${plain}"></div>
      <div id="unpainted" style="width:70px;height:50px;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px"></div>
      <div id="parent" style="padding:8px;width:90px;height:70px;${plain}"><div id="child" style="width:40px;height:30px;background:#d8e6f5;border-radius:8px;corner-shape:squircle;--sq-tl:8px;--sq-tr:8px;--sq-br:8px;--sq-bl:8px"></div></div>
      <div id="filtered" style="width:70px;height:50px;${plain}"><span style="display:block;width:20px;height:10px;text-shadow:1px 1px 2px #000">a</span></div>
      <div id="list-box" style="width:70px;height:50px;${plain}"><span style="display:list-item">b</span></div>
      <div id="unclipped-pseudo" class="has-pseudo" style="position:relative;width:70px;height:50px;${plain}"></div>
      <div id="clipped-pseudo" class="clipped-pseudo" style="position:relative;width:70px;height:50px;${plain}"></div>
      <div id="wide-child" style="position:relative;width:70px;height:50px;${plain}"><span style="position:absolute;left:-14px;top:20px;width:16px;height:10px;background:#246"></span></div>
      <div style="width:80px;height:30px;overflow:hidden"><div id="clipped-by-parent" style="width:70px;height:60px;${plain}"></div></div>
      <div id="clean-2" style="width:70px;height:50px;${plain}"></div>
    </div>`);
  const issues = await findSquirclePaint();
  expect(issues.map((issue) => issue.element)).toEqual(["div#list-box", "div#unclipped-pseudo.has-pseudo"]);
}, paintTimeout);

it("scans off-screen surfaces in a scroll container without resetting scroll between them and restores it once at the end", async () => {
  const card = (id: string) =>
    `<div id="${id}" style="width:80px;height:48px;margin-bottom:12px;background:#eef4fa;border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px"></div>`;
  const root = render(`<div id="scroller" style="height:140px;width:220px;overflow:auto;padding:8px">
    ${card("on-0")}
    <div style="height:800px"></div>
    ${card("off-1")}${card("off-2")}${card("off-3")}
  </div>`);
  const scroller = root.querySelector<HTMLElement>("#scroller")!;
  scroller.scrollTop = 10;
  const capture = state.__ouroPaintCapture!;
  const seenScrollTops: number[] = [];
  state.__ouroPaintCapture = (clip) => {
    seenScrollTops.push(scroller.scrollTop);
    return capture(clip);
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    const offscreenScrolls = seenScrollTops.filter((top) => top > 100);
    expect(offscreenScrolls.length).toBeGreaterThan(0);
    // Once scrolled down to the off-screen cards, stays there rather than bouncing back to 10 between them.
    const firstOffscreen = seenScrollTops.findIndex((top) => top > 100);
    expect(seenScrollTops.slice(firstOffscreen).every((top) => top > 100)).toBe(true);
    // Restored cleanly once the scan finished.
    expect(scroller.scrollTop).toBe(10);

    // Also restores scroll when a capture rejects mid-scan after scrolling.
    let calls = 0;
    state.__ouroPaintCapture = (clip) => {
      calls++;
      if (scroller.scrollTop > 100 && calls > 3) return Promise.reject(new Error("boom"));
      return capture(clip);
    };
    await expect(findSquirclePaint()).rejects.toThrow(/boom/);
    expect(scroller.scrollTop).toBe(10);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("ignores an antialiased pixel on a wrapped native corner but detects a flat square fill", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const root = render(`<div style="width:80px;font:16px/24px monospace">
    <code class="inline" style="background:#111;color:transparent;border-radius:8px;corner-shape:squircle;box-decoration-break:clone">one two three four five six</code>
  </div>`);
  const inline = root.querySelector<HTMLElement>(".inline")!;
  let fragment = inline.getClientRects()[0]!;
  expect(inline.getClientRects().length).toBeGreaterThan(1);
  const capture = state.__ouroPaintCapture!;
  let square = false;
  let sampled = false;
  let sampledAtEdge = false;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    if (inline.style.opacity !== "0" && inline.style.clipPath === "" && !inline.hasAttribute("data-ouro-paint-solo")) {
      for (let y = Math.floor(fragment.top - clip.y); y < fragment.top + 8 - clip.y; y++) {
        for (let x = Math.floor(fragment.left - clip.x); x < fragment.left + 8 - clip.x; x++) {
          const dx = (fragment.left + 8 - (clip.x + x + 0.5)) / 8;
          const dy = (fragment.top + 8 - (clip.y + y + 0.5)) / 8;
          if (dx <= 0 || dy <= 0 || dx > 1 || dy > 1 || dx ** 4 + dy ** 4 <= 1 ||
            (dx - 0.5 / 8) ** 4 + (dy - 0.5 / 8) ** 4 > 1) continue;
          pen.fillStyle = "#fff";
          pen.fillRect(x, y, square ? 2 : 1, square ? 2 : 1);
          sampled = true;
          sampledAtEdge ||= clip.x + x === innerWidth - 1;
          return canvas.toDataURL();
        }
      }
    }
    return canvas.toDataURL();
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(sampled).toBe(true);
    square = true;
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("code.inline");
    square = false;
    root.style.left = `${innerWidth - 2}px`;
    fragment = inline.getClientRects()[0]!;
    expect(await findSquirclePaint()).toEqual([]);
    expect(sampledAtEdge).toBe(true);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);



it("checks surfaces larger than the viewport and leaves no temporary style attribute", async () => {
  const root = render(`<style>.surface {
    width:${innerWidth + 100}px; height:${innerHeight + 100}px;
    background:#fff; border-radius:28px; corner-shape:squircle;
    --sq-tl:28px; --sq-tr:28px; --sq-br:28px; --sq-bl:28px;
  }</style><div class="surface"></div>`);
  root.style.cssText = "position:fixed;inset:0;overflow:auto";
  const surface = root.querySelector(".surface")!;
  const positions = new Set<string>();
  const images = new Map<string, string>();
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = async (clip) => {
    positions.add(`${root.scrollLeft},${root.scrollTop}`);
    const key = `${clip.width},${clip.height}`;
    if (!images.has(key)) {
      const canvas = document.createElement("canvas");
      canvas.width = clip.width;
      canvas.height = clip.height;
      images.set(key, canvas.toDataURL("image/png"));
    }
    return images.get(key)!;
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    expect(positions.size).toBe(4);
    expect([root.scrollLeft, root.scrollTop]).toEqual([0, 0]);
    expect(surface.hasAttribute("style")).toBe(false);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);



it("keeps a removed style attribute absent when calibrating a fallback shadow", async () => {
  const root = render('<style>.surface { position:relative; width:160px; height:120px; background:#fff; border-radius:2px; --sq-tl:28px; box-shadow:0 2px 6px #0004; }</style><div class="surface"></div>');
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const capture = state.__ouroPaintCapture!;
  let removed = false;
  let captures = 0;
  state.__ouroPaintCapture = async (clip) => {
    const image = await capture(clip);
    captures++;
    if (!removed) {
      surface.removeAttribute("style");
      removed = true;
    } else if (captures === 2) surface.setAttribute("style", "");
    return image;
  };
  try {
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
    expect(removed).toBe(true);
    expect(surface.hasAttribute("style")).toBe(false);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("checks a clipped squircle partly outside the viewport", async () => {
  const restore = forceSquircleFallback();
  try {
    const root = render('<div class="surface rounded-ouro-xl" style="width:160px;height:120px;background:#fff"></div>');
    root.style.left = "-8px";
    root.style.top = "-8px";
    expect(await findSquirclePaint()).toEqual([]);
  } finally {
    restore();
  }
}, paintTimeout);

it("captures paint at the bottom edge of the test viewport", async () => {
  const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"><div style="position:absolute;inset:0;background:#f40"></div></div>');
  root.style.top = "auto";
  root.style.bottom = "0";
  const original = await commands.squircleHostScroll({ y: null });
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = async (clip) => {
    const scrolled = await commands.squircleHostScroll({ y: 6 });
    expect(scrolled.scroll).toBeGreaterThan(0);
    expect(scrolled.top).toBeLessThan(0);
    const image = await capture(clip);
    expect(await commands.squircleHostScroll({ y: null })).toEqual(scrolled);
    return image;
  };
  try {
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  } finally {
    state.__ouroPaintCapture = capture;
    await commands.squircleHostScroll({ y: original.scroll });
  }
}, paintTimeout);

it("restores the surface when its screenshot capture fails", async () => {
  const root = render('<div id="surface" style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
  const surface = root.querySelector<HTMLElement>("#surface")!;
  const original = surface.getAttribute("style");
  state.__ouroPaintCapture = async () => { throw new Error("capture failed"); };
  try {
    await expect(findSquirclePaint()).rejects.toThrow("capture failed");
    expect(surface.getAttribute("style")).toBe(original);
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

it("checks coincident rounded siblings with different corners, and a contained squircle", async () => {
  const root = render(`<div style="position:relative;width:160px;height:120px">
    <div class="outer" style="position:absolute;inset:0;background:white;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"></div>
    <div class="inner" style="position:absolute;inset:0;background:#b44939;border-radius:12px;corner-shape:squircle;--sq-tl:12px;--sq-tr:12px;--sq-br:12px;--sq-bl:12px"></div>
  </div>`);
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.outer");
  const inner = root.querySelector<HTMLElement>(".inner")!;
  inner.style.inset = "40px auto auto 60px";
  inner.style.width = "20px";
  inner.style.height = "20px";
  expect(await findSquirclePaint()).toEqual([]);
}, paintTimeout);

it("checks a rounded document root without a parent element", async () => {
  const html = document.documentElement;
  const original = html.getAttribute("style");
  try {
    html.style.setProperty("--sq-tl", "28px");
    html.style.borderTopLeftRadius = "15px";
    expect(await findSquirclePaint()).toEqual([]);
  } finally {
    if (original === null) html.removeAttribute("style");
    else html.setAttribute("style", original);
  }
}, paintTimeout);

it("reports a missing capture and a screenshot whose size changed", async () => {
  delete state.__ouroPaintCapture;
  await expect(findSquirclePaint()).rejects.toThrow("needs a screenshot capture");
  render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
  const image = (clip: PaintClip, offset: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width + offset;
    canvas.height = clip.height;
    return canvas.toDataURL("image/png");
  };
  const captures = [0, 0, -1];
  state.__ouroPaintCapture = async (clip) => image(clip, captures.shift()!);
  try {
    await expect(findSquirclePaint()).rejects.toThrow("screenshots changed size");
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

it("rejects a capture that does not cover the requested clip at CSS or device scale", async () => {
  render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
  const image = (clip: PaintClip, width: number, height: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width * width;
    canvas.height = clip.height * height;
    return canvas.toDataURL("image/png");
  };
  const ratio = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
  try {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
    state.__ouroPaintCapture = async (clip) => image(clip, 2, 2);
    expect(await findSquirclePaint()).toEqual([]);
    state.__ouroPaintCapture = async (clip) => image(clip, 2, 1);
    await expect(findSquirclePaint()).rejects.toThrow("squircle-paint capture must cover the requested clip");
  } finally {
    if (ratio) Object.defineProperty(window, "devicePixelRatio", ratio);
    else Reflect.deleteProperty(window, "devicePixelRatio");
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

it("restores the native-shadow probe when its capture fails or changes size", async () => {
  const root = render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;box-shadow:0 4px 12px #0008"></div>');
  const surface = root.firstElementChild as HTMLElement;
  const original = surface.getAttribute("style");
  const image = (clip: PaintClip, offset: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width + offset;
    canvas.height = clip.height;
    return canvas.toDataURL("image/png");
  };
  try {
    let captures = [0, -1];
    state.__ouroPaintCapture = async (clip) => image(clip, captures.shift()!);
    await expect(findSquirclePaint()).rejects.toThrow("screenshots changed size");
    expect(surface.getAttribute("style")).toBe(original);
    expect(surface.hasAttribute("data-ouro-paint-solo")).toBe(false);
    captures = [0];
    state.__ouroPaintCapture = async (clip) => {
      if (captures.length === 0) throw new Error("probe failed");
      return image(clip, captures.shift()!);
    };
    await expect(findSquirclePaint()).rejects.toThrow("probe failed");
    expect(surface.getAttribute("style")).toBe(original);
    expect(surface.hasAttribute("data-ouro-paint-solo")).toBe(false);
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

it("does not attribute changing background pixels outside the box to a surface", async () => {
  render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
  const image = (color: string, clip: PaintClip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  };
  const captures = ["red", "blue", "green", "purple", "orange", "red", "blue", "green", "purple", "orange"];
  state.__ouroPaintCapture = async (clip) => image(captures.shift()!, clip);
  try {
    expect(await findSquirclePaint()).toEqual([]);
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

it.each(["grayscale(1)", "brightness(.8) contrast(1.2)"])("keeps a color filter from attributing a changing neighbor to a squircle: %s", async (filter) => {
  const root = render(`<div class="surface" style="position:relative;width:32px;height:32px;background:#fff;border-radius:12px;corner-shape:squircle;--sq-tl:12px;--sq-tr:12px;--sq-br:12px;--sq-bl:12px">
    <span style="display:block;width:20px;height:20px;filter:${filter}"></span>
  </div>`);
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    if (surface.style.opacity !== "0" && surface.style.clipPath === "" && !surface.hasAttribute("data-ouro-paint-solo")) {
      const rect = surface.getBoundingClientRect();
      pen.fillStyle = "#c30";
      pen.fillRect(rect.right - clip.x - 6, rect.top - clip.y - 28, 4, 4);
    }
    return canvas.toDataURL();
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    surface.insertAdjacentHTML("beforeend", '<span style="position:absolute;right:2px;top:-28px;width:4px;height:4px;background:#c30"></span>');
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it.each([
  ["an unrelated neighbor", "neighbor"],
  ["a descendant", "child"],
  ["a pseudo-element", "pseudo"],
  ["an important pseudo-element", "important"],
] as const)("attributes %s at an overflowing corner", async (_description, source) => {
  const root = render('<div class="surface" data-ouro-paint-hit="keep" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"></div><div style="position:absolute;left:178px;top:4px;width:8px;height:8px;background:#ddd"></div>');
  const surface = root.querySelector<HTMLElement>(".surface")!;
  if (source === "child") {
    surface.insertAdjacentHTML("beforeend", '<span style="position:absolute;left:178px;top:4px;width:8px;height:8px;background:#c30;pointer-events:none"></span>');
  } else if (source === "pseudo" || source === "important") {
    const priority = source === "important" ? " !important" : "";
    root.insertAdjacentHTML("beforeend", `<style>.surface.surface::after { content:""; position:absolute; left:178px; top:4px; width:8px; height:8px; background:#c30; pointer-events:none${priority} }</style>`);
  }
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    if (surface.style.opacity !== "0" && surface.style.clipPath === "" && !surface.hasAttribute("data-ouro-paint-solo")) {
      const rect = surface.getBoundingClientRect();
      pen.fillStyle = "#c30";
      pen.fillRect(rect.left - clip.x + 178, rect.top - clip.y + 4, 8, 8);
    }
    return canvas.toDataURL();
  };
  try {
    const issues = await findSquirclePaint();
    if (source === "neighbor") expect(issues).toEqual([]);
    else expect(issues.map((issue) => issue.element)).toContain("div.surface");
    expect(surface.getAttribute("data-ouro-paint-hit")).toBe("keep");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("ignores an unpainted rounded focus wrapper around a smaller control", async () => {
  const root = render(`<div class="wrapper" style="position:relative;width:160px;height:120px;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px">
    <div style="position:absolute;right:0;bottom:0;width:24px;height:24px;background:#d11"></div>
  </div>`);
  const wrapper = root.querySelector<HTMLElement>(".wrapper")!;
  const child = wrapper.firstElementChild as HTMLElement;
  expect(await findSquirclePaint()).toEqual([]);
  child.style.cssText = "position:absolute;inset:0;background:#d11";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.wrapper");
  child.style.cssText = "position:absolute;right:0;bottom:0;width:24px;height:24px;background:#d11";
  wrapper.style.background = "#fff";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.wrapper");
}, paintTimeout);

it("keeps a round bar separate from an unpainted narrow focus wrapper", async () => {
  const root = render('<button class="focus" style="position:relative;width:4px;height:47px;padding:0;border:0;background:transparent;border-radius:4.344px;--sq-tl:8px;--sq-tr:8px;--sq-br:8px;--sq-bl:8px"><span class="bar" style="position:absolute;left:2px;top:0;width:4px;height:47px;border-radius:9999px;background:#58b"></span></button>');
  const bar = root.querySelector<HTMLElement>(".bar")!;
  expect(await findSquirclePaint()).toEqual([]);
  bar.style.borderRadius = "0";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("button.focus");
}, paintTimeout);

it("keeps an independent floating squircle separate from an unpainted focus wrapper", async () => {
  const restore = forceSquircleFallback();
  try {
    const root = render(`<div id="focus" class="rounded-ouro-xl" style="position:relative;width:160px;height:120px">
      <div id="floating" class="rounded-ouro-lg" style="position:absolute;left:142px;top:102px;width:50px;height:32px;background:#ddd">
        <span style="position:absolute;inset:10px;background:#234"></span>
      </div>
    </div>`);
    expect(await findSquirclePaint()).toEqual([]);
    root.querySelector("#floating")!.insertAdjacentHTML("beforeend", '<span style="position:absolute;left:-5px;top:-5px;width:10px;height:10px;background:#d11"></span>');
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#floating.rounded-ouro-lg");
  } finally {
    restore();
  }
}, paintTimeout);

it("keeps a separate round badge distinct from square paint on it", async () => {
  const root = render('<div style="position:relative;width:64px;height:64px"><div class="surface" style="position:absolute;inset:0;background:#def;border-radius:20px;clip-path:inset(0 round 20px);--sq-tl:24px;--sq-tr:24px;--sq-br:24px;--sq-bl:24px"></div><span class="badge" style="position:absolute;right:-6px;bottom:-6px;width:28px;height:28px;border-radius:9999px;background:#357"></span></div>');
  expect(await findSquirclePaint()).toEqual([]);
  root.querySelector(".badge")!.insertAdjacentHTML("beforeend", '<span style="position:absolute;right:-4px;top:-4px;width:8px;height:8px;background:#d11"></span>');
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
}, paintTimeout);

it("separates a fractional badge raster edge from square paint", async () => {
  const root = render(`<style>.badge-text::before { content: "Note"; }</style>
    <div style="position:fixed;left:50px;top:50px;width:112px;height:112px">
      <div class="surface" style="position:absolute;inset:0;background:#456;border-radius:27px;clip-path:inset(0 round 27px);--sq-tl:49.28px;--sq-tr:49.28px;--sq-br:49.28px;--sq-bl:49.28px">
        <span style="position:absolute;left:20px;top:20px">A</span>
        <span class="badge-text" style="position:absolute;left:20px;top:40px"></span>
      </div>
      <span class="badge" style="position:absolute;right:-6.6px;bottom:-6.6px;width:31px;height:31px;border-radius:9999px;background:#fb0"></span>
    </div>`);
  const surface = root.querySelector<HTMLElement>(".surface")!;
  const badge = root.querySelector<HTMLElement>(".badge")!;
  const capture = state.__ouroPaintCapture!;
  let square = false;
  state.__ouroPaintCapture = async (clip) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    if (badge.style.opacity !== "0" && badge.style.clipPath === "" && !surface.hasAttribute("data-ouro-paint-solo")) {
      const rect = surface.getBoundingClientRect();
      pen.fillStyle = "#413109";
      pen.fillRect(rect.left + (square ? 124 : 108) - clip.x, rect.top + (square ? 90 : 118) - clip.y, 1, 1);
    }
    return canvas.toDataURL();
  };
  try {
    expect(await findSquirclePaint()).toEqual([]);
    surface.querySelector("span")!.remove();
    expect(await findSquirclePaint()).toEqual([]);
    badge.insertAdjacentHTML("beforeend", '<span style="position:absolute;left:34px;top:2px;width:8px;height:8px;background:#d11"></span>');
    square = true;
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.surface");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);
it("measures a fractional content-box surface under a scale transform", async () => {
  const restore = forceSquircleFallback();
  try {
    const root = render('<div class="surface rounded-ouro-xl" style="position:relative;box-sizing:content-box;width:99.4375px;height:40.25px;padding:1px 2px;border:1px solid transparent;background:white;transform:scale(.8);transform-origin:top left"></div>');
    const surface = root.querySelector<HTMLElement>(".surface")!;
    expect(surface.getBoundingClientRect().width).toBeCloseTo((99.4375 + 6) * 0.8, 1);
    expect((await findSquirclePaint()).map((issue) => issue.element)).not.toContain("div.surface.rounded-ouro-xl");
  } finally {
    restore();
  }
}, paintTimeout);

it("ignores a bottom corner when only the opposite border is painted", async () => {
  const root = render(`<div class="wrapper" style="position:relative;width:160px;height:120px;border-top:2px solid #444;border-radius:0 0 28px 28px;corner-shape:squircle;--sq-br:28px;--sq-bl:28px">
    <div style="position:absolute;left:0;bottom:0;width:24px;height:24px;background:#d11"></div>
  </div>`);
  const wrapper = root.querySelector<HTMLElement>(".wrapper")!;
  expect(await findSquirclePaint()).toEqual([]);
  wrapper.style.background = "#fff";
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div.wrapper");
}, paintTimeout);

it("rejects a changed screenshot size after restoring the painted surface", async () => {
  const root = render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
  const surface = root.firstElementChild!;
  const original = surface.getAttribute("style");
  const captures = [
    { color: "red", extra: 0 },
    { color: "blue", extra: 0 },
    { color: "blue", extra: 0 },
    { color: "purple", extra: 0 },
    { color: "orange", extra: 2 },
  ];
  state.__ouroPaintCapture = async (clip) => {
    const { color, extra } = captures.shift()!;
    const canvas = document.createElement("canvas");
    canvas.width = clip.width + extra;
    canvas.height = clip.height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  };
  try {
    await expect(findSquirclePaint()).rejects.toThrow("screenshots changed size");
    expect(surface.getAttribute("style")).toBe(original);
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

it("does not attribute a shadow probe's background difference to the surface", async () => {
  render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px;box-shadow:0 4px 12px #0008"></div>');
  const image = (clip: PaintClip, outside: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = clip.width;
    canvas.height = clip.height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = outside;
    context.fillRect(2, 2, 8, 8);
    return canvas.toDataURL("image/png");
  };
  const captures = ["red", "blue", "red", "red"];
  state.__ouroPaintCapture = async (clip) => image(clip, captures.shift()!);
  try {
    expect(await findSquirclePaint()).toEqual([]);
  } finally {
    state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
  }
});

const ringStyle = "outline:2px solid #06f;outline-offset:2px;border:0;padding:0;width:60px;height:30px;background:#789;border-radius:8px;corner-shape:squircle";

it("passes a focus ring that sits inside its container, and puts focus and styles back", () => {
  const root = render(`<div style="padding:12px;overflow:hidden;border-radius:24px;background:#eee"><button id="ring" style="${ringStyle}"></button></div><input id="other">`);
  const other = root.querySelector<HTMLInputElement>("#other")!;
  other.focus();
  expect(findFocusRingIssues()).toEqual([]);
  expect(document.activeElement).toBe(other);
  expect(root.querySelector<HTMLElement>("#ring")!.style.transition).toBe("");
});

it("finds a focus ring that an overflow-hidden container cuts at its side", () => {
  render(`<div id="box" style="padding:1px;overflow:hidden;background:#eee"><button id="ring" style="${ringStyle}"></button></div>`);
  const [issue] = findFocusRingIssues();
  expect(issue).toMatchObject({ rule: "ring-nest", element: "button#ring focus ring" });
  expect(issue!.detail).toContain("div#box clips the ring");
});

it("finds a focus ring whose corner a rounded container cuts, and passes one with room", () => {
  const root = render(`<div id="box" style="padding:4px;overflow:hidden;border-radius:24px;corner-shape:squircle;background:#eee"><button id="ring" style="${ringStyle}"></button></div>`);
  const [issue] = findFocusRingIssues();
  expect(issue!.detail).toMatch(/top left corner by [\d.]+px: div#box's rounded corner clips the ring/);
  root.querySelector<HTMLElement>("#box")!.style.padding = "14px";
  expect(findFocusRingIssues()).toEqual([]);
});

it("does not report the empty space beside a wrapped link's focus ring", () => {
  const root = render(`<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
    <div style="width:320px;padding:4px;overflow:hidden;border-radius:24px;background:#ddd;font:14px/24px monospace">
      Read the long <a id="link" href="#x">guide<br>to rings</a> first,<br>then the rest<br>of the page
    </div>`);
  expect([...root.querySelector("#link")!.getClientRects()].filter((r) => r.width > 0)).toHaveLength(2);
  expect(findFocusRingIssues()).toEqual([]);
});

it("reports the painted corner of a wrapped link's clipped focus ring, not an empty corner", () => {
  render(`<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
    <div id="box" style="width:320px;padding:4px;overflow:hidden;border-radius:24px;background:#ddd;font:14px/24px monospace">
      <a id="link" href="#x">guide<br><span style="display:inline-block;width:308px;height:14px"></span></a><br>then the rest<br>of the page
    </div>`);
  const [issue] = findFocusRingIssues();
  expect(issue).toMatchObject({ rule: "ring-nest", element: "a#link focus ring" });
  expect(issue!.detail).toContain("top left corner");
  expect(issue!.detail).not.toContain("top right corner");
});

it("reports a wrapped link's focus ring that is cut on its second line only, and passes it with room", () => {
  const root = render(`<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
    <div id="box" style="box-sizing:border-box;width:320px;padding:8px;overflow:hidden;background:#ddd;font:14px/24px monospace"><a id="link" href="#x">guide<br><span id="second" style="display:inline-block;width:311px;height:14px"></span></a></div>`);
  const [issue] = findFocusRingIssues();
  expect(issue!.detail).toMatch(/^right by 2px: div#box clips the ring/);
  root.querySelector<HTMLElement>("#second")!.style.width = "300px";
  expect(findFocusRingIssues()).toEqual([]);
});

it("leaves a wrapped link whose second line is scrolled out of its scroller to other rules", () => {
  const root = render(`<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
    <div id="box" style="padding:8px;overflow:hidden;background:#ddd;font:14px/24px monospace"><a id="link" href="#x">guide<br>to rings</a></div>`);
  const box = root.querySelector<HTMLElement>("#box")!;
  // Chromium also gives the line break a box of its own, so the second line is the last box, not the second.
  const lines = [...root.querySelector("#link")!.getClientRects()];
  const first = lines[0]!, last = lines.at(-1)!;
  expect(findFocusRingIssues()).toEqual([]);
  box.style.cssText += `;box-sizing:border-box;height:${first.bottom + 1 - box.getBoundingClientRect().top}px`;
  expect(last.top).toBeGreaterThan(box.getBoundingClientRect().bottom);
  expect(findFocusRingIssues()).toEqual([]);
});

it("finds a focus ring that the element's own clip-path cuts, as the squircle fallback's does", () => {
  render(`<button id="ring" style="${ringStyle};clip-path:inset(0 round 8px)"></button>`);
  expect(findFocusRingIssues()[0]!.detail).toContain("its own clip-path cuts the 4px ring");
});

it("leaves a control with no ring, an opted-out one and a control scrolled out of its scroller to other rules", () => {
  render(`<button style="${ringStyle};outline:none"></button><div style="overflow:hidden;width:100px;height:20px"><button id="half" style="${ringStyle}"></button></div><div data-ouro-allow="ring-nest" data-ouro-allow-why="test" style="overflow:hidden"><button style="${ringStyle}"></button></div>`);
  expect(findFocusRingIssues()).toEqual([]);
});

it("skips hidden, tiny, see-through and clipped-away controls, and one that will not take focus or has no ring to draw", () => {
  const box = "overflow:hidden;padding:0";
  render(`<button hidden style="${ringStyle}"></button><div class="sr-only"><button style="${ringStyle}"></button></div><button style="${ringStyle};width:1px"></button><div style="display:none"><button style="${ringStyle}"></button></div><div style="opacity:0"><button style="${ringStyle}"></button></div><button style="${ringStyle};clip-path:inset(50%)"></button><button style="${ringStyle}" onfocus="this.blur()"></button><div style="${box}"><button style="${ringStyle};outline-offset:-2px"></button></div><div data-ouro-allow="all" data-ouro-allow-why="test" style="${box}"><button style="${ringStyle}"></button></div>`);
  expect(findFocusRingIssues()).toEqual([]);
});

it("reads percentage radii and a squircle container, keeps a control's inline transition and names a clip-path-only container", () => {
  const root = render(`<div id="pct" style="padding:1px;overflow:hidden;border-radius:50%;background:#eee"><button id="a" style="${ringStyle};border-radius:50%;transition:opacity 1s"></button></div><div id="path" style="padding:1px;clip-path:inset(0 round 24px);background:#eee"><button id="b" style="${ringStyle}"></button></div><div id="mix" style="padding:14px;overflow:hidden;border-radius:24px 0 0 0;background:#eee"><button id="c" style="${ringStyle};border-radius:0"></button></div>`);
  const first = findFocusRingIssues();
  expect(first.map((i) => i.element)).toEqual(expect.arrayContaining(["button#a focus ring", "button#b focus ring"]));
  expect(findFocusRingIssues().length).toBe(first.length);
  expect(root.querySelector<HTMLElement>("#a")!.style.transition).toBe("opacity 1s");
  expect(root.querySelector("#a")!.getAttribute("data-ouro-check-ref")!.split(" ").length).toBe(2);
});

it("measures every corner of a bordered or clip-path container with room, and names classes and a plain-cornered control", () => {
  render(`<div class="frame tight" style="padding:4px;border:2px solid #999;overflow:hidden;border-radius:24px;background:#eee"><button class="plain" style="outline:2px solid #06f;outline-offset:2px;border:0;padding:0;width:60px;height:30px;border-radius:8px"></button></div><div style="padding:12px;clip-path:inset(0 round 24px);background:#eee"><button style="${ringStyle}"></button></div><div data-ouro-allow="ring-nest" style="padding:0;overflow:hidden"><button class="open" style="${ringStyle}"></button></div>`);
  delete (window as unknown as { __ouroCheckRef?: number }).__ouroCheckRef;
  const issues = findFocusRingIssues();
  expect(issues.map((i) => i.element)).toEqual(["button.plain focus ring"]);
  expect(issues[0]!.detail).toContain("div.frame.tight's rounded corner clips the ring");
});

it.each([
  ["inset(0 round 24px)", "4px", /^top (left corner )?by [\d.]+px, .*: div#box's clip-path cuts the ring/],
  ["inset(3px)", "4px", /^top by 3px, right by 3px, bottom by 3px, left by 3px: div#box's clip-path cuts the ring/],
  ["ellipse(closest-side closest-side)", "4px", /: div#box's clip-path cuts the ring/],
  ["polygon(0 0, 100% 0, 100% 100%, 2px 100%)", "4px", /^left by [\d.]+px: div#box's clip-path cuts the ring/],
])("asks the browser what a container's clip-path %s cuts, and passes the control with room", (path, padding, detail) => {
  const root = render(`<div id="box" style="display:grid;padding:${padding};clip-path:${path};background:#eee"><button id="ring" style="${ringStyle}"></button></div>`);
  expect(findFocusRingIssues()[0]!.detail).toMatch(detail);
  root.querySelector<HTMLElement>("#box")!.style.padding = "60px";
  expect(findFocusRingIssues()).toEqual([]);
  expect(document.querySelectorAll("[popover]")).toHaveLength(0);
});

it("measures how much of the ring the element's own clip-path cuts, and passes one drawn outside the ring", () => {
  const root = render(`<button id="ring" style="${ringStyle};clip-path:inset(-2px)"></button>`);
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^its own clip-path cuts the 4px ring: top by 2px, right by 2px, bottom by 2px, left by 2px/);
  root.querySelector<HTMLElement>("#ring")!.style.clipPath = "inset(-12px)";
  expect(findFocusRingIssues()).toEqual([]);
});

it.each([
  ["inset(2px)", /top by 4px, right by 4px, bottom by 4px, left by 4px/],
  ["polygon(10% 0, 100% 0, 90% 100%, 0 100%)", /^its own clip-path cuts the 4px ring: /],
])("reports the ring when the element's own clip-path %s cuts into the element, and passes one that hides it", (clipPath, detail) => {
  const root = render(`<button id="ring" style="${ringStyle};clip-path:${clipPath}"></button>`);
  expect(findFocusRingIssues().map((issue) => issue.detail)).toEqual([expect.stringMatching(detail)]);
  root.querySelector<HTMLElement>("#ring")!.style.clipPath = "inset(50%)";
  expect(findFocusRingIssues()).toEqual([]);
});

it.each([
  ["at one corner only", `<button id="ring" style="${ringStyle};corner-shape:round;clip-path:polygon(6px -4px,64px -4px,64px 34px,-4px 34px,-4px 6px)"></button>`, /^its own clip-path cuts the 4px ring: top left corner by 2px: /],
  ["round a square control", `<button id="ring" style="${ringStyle};border-radius:0;clip-path:inset(-2px)"></button>`, /^its own clip-path cuts the 4px ring: top by 2px, right by 2px, bottom by 2px, left by 2px: /],
  ["round an SVG control", `<svg id="ring" tabindex="0" style="${ringStyle};display:block;clip-path:inset(-2px)"></svg>`, /^its own clip-path cuts the 4px ring: top by 2px, right by 2px, bottom by 2px, left by 2px: /],
])("reports a ring that the control's own clip-path cuts %s", (_, html, detail) => {
  render(html);
  expect(findFocusRingIssues().map((issue) => issue.detail)).toEqual([expect.stringMatching(detail)]);
});

it("leaves a clip-path alone when the browser can't say what it cuts, and takes its stand-in away", () => {
  render(`<button id="ring" style="${ringStyle};clip-path:inset(0)"></button>`);
  const asked = vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  try {
    expect(findFocusRingIssues()).toEqual([]);
    expect(asked).toHaveBeenCalled();
    expect(document.querySelectorAll("[popover]")).toHaveLength(0);
  } finally {
    asked.mockRestore();
  }
});

it("reads a clip-path inside an open modal dialog and on a container wider than the window", () => {
  const root = render(`<div id="wide" style="display:grid;box-sizing:border-box;padding:1px;width:3000px;clip-path:inset(0);background:#eee"><button id="far" style="${ringStyle};width:2998px"></button></div>
    <dialog><div id="box" style="padding:1px;clip-path:inset(0)"><button id="ring" style="${ringStyle}"></button></div></dialog>`);
  expect(findFocusRingIssues().map((i) => i.detail.split(":")[0])).toEqual(["top by 3px, right by 3px, bottom by 3px, left by 3px"]);
  root.querySelector("dialog")!.showModal();
  expect(findFocusRingIssues().map((i) => i.element)).toEqual(["button#ring focus ring"]);
});

it("leaves a control its container's clip-path hides, or has no size to ask about, to other rules", () => {
  render(`<div style="padding:12px;clip-path:inset(0 0 26px)"><button style="${ringStyle}"></button></div><div style="height:0;clip-path:inset(0)"><button style="${ringStyle}"></button></div>`);
  expect(findFocusRingIssues()).toEqual([]);
});

it("judges overflow: clip one axis at a time, and gives it no rounded corner unless both axes clip", () => {
  const root = render(`<div id="box" style="display:grid;padding:1px 12px;overflow-x:clip;border-radius:24px;background:#eee"><button id="ring" style="${ringStyle}"></button></div>`);
  const box = root.querySelector<HTMLElement>("#box")!;
  expect(findFocusRingIssues()).toEqual([]);
  box.style.overflow = "visible clip";
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^top by 3px, bottom by 3px: div#box clips the ring/);
  box.style.cssText = "display:grid;padding:4px;overflow:clip;border-radius:24px;background:#eee";
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^top left corner by [\d.]+px: div#box's rounded corner clips the ring/);
});

it("gives overflow: clip its margin where the browser has one", () => {
  const root = render(`<div id="box" style="padding:1px;border:2px solid #999;overflow:clip;overflow-clip-margin:5px;background:#eee"><button id="ring" style="${ringStyle}"></button></div>`);
  const box = root.querySelector<HTMLElement>("#box")!;
  const supported = CSS.supports("overflow-clip-margin", "5px");
  expect(findFocusRingIssues()).toHaveLength(supported ? 0 : 1);
  if (!supported) return;
  box.style.setProperty("overflow-clip-margin", "2px");
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^left by 1px/);
  box.style.setProperty("overflow-clip-margin", "content-box 3px");
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^left by 1px/);
  box.style.setProperty("overflow-clip-margin", "border-box 1px");
  expect(findFocusRingIssues()).toEqual([]);
});

it("reads each line a wrapped link shows in an overflow: clip box, and leaves a line it hides", () => {
  render(`<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
    <div id="box" style="box-sizing:border-box;height:46px;padding:12px 1px;overflow:clip;background:#ddd;font:14px/40px monospace"><a id="link" href="#x">guide<br>to rings</a></div>`);
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^left by 2px: div#box clips the ring: /);
});

it("lets a scroller cut the ring on a side it can still scroll to, and reports it at the end of the scroll", () => {
  const root = render(`<div id="box" style="width:80px;height:60px;overflow:auto;scrollbar-width:none;background:#eee"><div style="width:200px;height:200px;padding:1px 0 0 1px;box-sizing:border-box"><button id="ring" style="${ringStyle}"></button></div></div>`);
  const box = root.querySelector<HTMLElement>("#box")!;
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^left by 3px, top by 3px: div#box clips the ring/);
  const content = box.firstElementChild as HTMLElement;
  content.style.padding = "40px 0 0 40px";
  box.scrollTo(39, 39);
  expect(findFocusRingIssues()).toEqual([]);
  box.style.direction = "rtl";
  content.style.cssText = "width:200px;height:200px;padding:20px 1px 0 0;box-sizing:border-box";
  box.scrollTo(0, 0);
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^right by 3px: div#box clips the ring/);
});

it("leaves a ring its scroller can still show whole alone in the boxes around the scroller too", () => {
  const root = render(`<div id="card" style="width:80px;overflow:hidden;border-radius:16px;background:#eee"><div id="list" style="height:60px;overflow:auto;scrollbar-width:none"><div style="height:200px;padding:30px 0 0 10px;box-sizing:border-box"><button id="ring" style="${ringStyle};display:block"></button></div></div></div>`);
  const card = root.querySelector<HTMLElement>("#card")!, list = root.querySelector<HTMLElement>("#list")!;
  expect(findFocusRingIssues()).toEqual([]);
  card.style.clipPath = "inset(0)";
  expect(findFocusRingIssues()).toEqual([]);
  card.style.clipPath = "";
  // With nothing left to scroll, the same cut stays cut.
  (list.firstElementChild as HTMLElement).style.height = "60px";
  expect(findFocusRingIssues().map((i) => i.detail.split(";")[0])).toEqual([expect.stringMatching(/^bottom by 4px: div#list clips the ring/)]);
});

it("reports a ring cut at the edge a sticky box is held to, which scrolling never shows", () => {
  const root = render(`<div id="box" style="width:80px;height:100px;overflow:auto;scrollbar-width:none;background:#eee"><div style="height:300px"></div><div id="bar" style="position:sticky;bottom:0;padding:10px 10px 0"><button id="ring" style="${ringStyle};display:block"></button></div><div style="height:100px"></div></div>`);
  expect(findFocusRingIssues()[0]!.detail).toMatch(/^bottom by 4px: div#box clips the ring/);
  root.querySelector<HTMLElement>("#bar")!.style.position = "relative";
  root.querySelector<HTMLElement>("#box")!.scrollTo(0, 240);
  expect(findFocusRingIssues()).toEqual([]);
});

it.each([
  ["display:flex;flex-direction:column-reverse", "bottom", "top"],
  ["display:flex;flex-direction:row-reverse", "right", "left"],
  ["writing-mode:vertical-rl", "right", "left"],
])("reads which end a scroller starts from (%s)", (style, start, end) => {
  const root = render(`<div id="box" style="width:100px;height:100px;overflow:auto;scrollbar-width:none;background:#eee;${style}"><div style="flex:none;position:relative;width:400px;height:400px"><button id="ring" style="${ringStyle};position:absolute"></button></div></div>`);
  const ring = root.querySelector<HTMLElement>("#ring")!;
  const across = start === "right";
  ring.style.setProperty(across ? "top" : "left", "20px");
  // Flush with the edge the scroll starts from: nothing further to scroll to.
  ring.style.setProperty(start, "0");
  if (across) root.querySelector<HTMLElement>("#box")!.scrollTop = 0;
  expect(findFocusRingIssues()[0]!.detail).toMatch(new RegExp(`^${start} by 4px: div#box clips the ring`));
  // Flush with the other edge of what shows: scrolling on shows it whole.
  ring.style.setProperty(start, across ? "40px" : "70px");
  expect(findFocusRingIssues(), `${end} edge`).toEqual([]);
});

it("reads the ring Ouro hides until a key moves focus, and puts the page's marks back", () => {
  const html = document.documentElement;
  const names = ["data-ouro-modality", "data-ouro-input-seen"];
  const was = names.map((name) => html.getAttribute(name));
  try {
    for (const name of names) html.removeAttribute(name);
    const root = render(`<div id="box" style="width:max-content;overflow:hidden"><button id="ring" data-ouro="button" class="focus-visible:outline-2 focus-visible:outline-offset-2 outline-ring"></button></div>`);
    const ring = root.querySelector<HTMLElement>("#ring")!;
    ring.style.cssText = "display:block;border:0;width:60px;height:30px";
    expect(findFocusRingIssues()[0]?.detail).toMatch(/^left by 4px, top by 4px, right by 4px, bottom by 4px: div#box clips the ring/);
    expect(names.map((name) => html.hasAttribute(name))).toEqual([false, false]);
    // Focus a press put there wears a mark that hides the ring.
    ring.focus();
    ring.setAttribute("data-ouro-pressed-focus", "");
    expect(findFocusRingIssues()).toHaveLength(1);
    expect(document.activeElement).toBe(ring);
    expect(ring.hasAttribute("data-ouro-pressed-focus")).toBe(true);
  } finally {
    names.forEach((name, i) => (was[i] === null ? html.removeAttribute(name) : html.setAttribute(name, was[i]!)));
  }
});

it("does not judge the boxes around a scroller that has the control partly out of view", () => {
  render(`<div style="overflow:hidden;width:80px;height:26px"><div style="overflow:auto;height:26px;scrollbar-width:none"><button style="${ringStyle}"></button></div></div>`);
  expect(findFocusRingIssues()).toEqual([]);
});

it.each([
  ["absolute", "", 0],
  ["absolute", "position:relative", 1],
  ["fixed", "position:relative", 0],
  ["fixed", "transform:translateX(0)", 1],
  ["fixed", "will-change:transform", 1],
  ["fixed", "contain:layout", 1],
])("clips a control with position: %s only from its containing block outwards (box: %s)", (position, style, count) => {
  render(`<div id="box" style="width:80px;height:40px;padding:1px;overflow:hidden;${style}"><button id="ring" style="${ringStyle};position:${position}"></button></div>`);
  expect(findFocusRingIssues()).toHaveLength(count);
});

it("ignores overflow on an inline box and any clip on one with display: contents", () => {
  render(`<span style="overflow:hidden"><button style="${ringStyle}"></button></span><div style="display:contents;overflow:hidden;clip-path:inset(0)"><button style="${ringStyle}"></button></div>`);
  expect(findFocusRingIssues()).toEqual([]);
});

const tallLink = (child: string, padding = "12px") => `<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
  <div id="box" style="padding:${padding};overflow:hidden;background:#ddd;font:14px/20px monospace"><a id="link" href="#x">go ${child}</a></div>`;
const swatch = "display:inline-block;width:20px;height:60px;background:#567";

it.each([
  ["an inline-block", `<span style="${swatch}"></span>`],
  ["an inline-block in a span", `<b><span style="${swatch}"></span></b>`],
  ["a picture", `<svg width="20" height="60" style="display:inline;vertical-align:top"></svg>`],
])("measures a link's ring round %s taller than its line", (_, child) => {
  const root = render(tallLink(child, "0 12px"));
  expect(findFocusRingIssues()[0]!.detail).toMatch(/(^|; )top by 3px(, bottom by [\d.]+px)?: div#box clips the ring/);
  root.querySelector<HTMLElement>("#box")!.style.padding = "12px";
  expect(findFocusRingIssues()).toEqual([]);
});

it("does not measure a ring round a link's hidden, floated or positioned children", () => {
  render(tallLink(`<span style="${swatch};display:none"></span><span style="float:left;width:20px;height:60px"></span><span style="${swatch};position:absolute;top:0"></span>`));
  expect(findFocusRingIssues()).toEqual([]);
});

it("measures a ring round a block inside a link only where the browser draws one", () => {
  render(tallLink('<span style="display:block;width:60px;height:20px"></span> on', "12px 1px").replace("go ", "<br>").replace(" on", ""));
  expect(findFocusRingIssues()).toHaveLength(navigator.vendor.startsWith("Apple") ? 1 : 0);
});

it("squares the inner corners of a wrapped link's joined ring only where the browser does", () => {
  const lines = (height: number) => `<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
    <div id="box" style="width:max-content;padding:5px;overflow:hidden;border-radius:12px;background:#ddd;font:14px/${height}px monospace"><a id="link" href="#x" style="border-radius:8px">guide to<br>rings in</a></div>`;
  const root = render(lines(18));
  const joined = findFocusRingIssues();
  if (navigator.vendor.startsWith("Apple")) {
    expect(joined[0]!.detail).toContain("top right corner");
    expect(joined[0]!.detail).toContain("bottom left corner");
    expect(joined[0]!.detail).not.toMatch(/top left|bottom right/);
  } else expect(joined).toEqual([]);
  root.innerHTML = lines(18).replace('id="box" style="', 'id="box" style="direction:rtl;');
  if (navigator.vendor.startsWith("Apple")) expect(findFocusRingIssues()[0]!.detail).toMatch(/top left corner[^]*bottom right corner/);
  else expect(findFocusRingIssues()).toEqual([]);
  root.innerHTML = lines(40);
  expect(findFocusRingIssues()).toEqual([]);
});

it("squares the ring of a link that starts with an empty line only where the browser does", () => {
  render(`<style>#link { outline:none } #link:focus { outline:2px solid #345; outline-offset:1px }</style>
    <div id="box" style="width:max-content;padding:5px;overflow:hidden;border-radius:12px;background:#ddd;font:14px/18px monospace"><a id="link" href="#x" style="border-radius:8px"><br>guide</a></div>`);
  const issues = findFocusRingIssues();
  if (navigator.vendor.startsWith("Apple")) expect(issues).toEqual([]);
  else expect(issues[0]!.detail).toContain("bottom left corner");
});

it("stops a surface that runs past its budget, naming the surface and the step", async () => {
  render('<div id="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
  const capture = state.__ouroPaintCapture!;
  state.__ouroPaintCapture = async (clip) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return capture(clip);
  };
  await expect(findSquirclePaint({ surfaceMs: 20 })).rejects.toThrow(/one surface took over 0\.02 s, at surface 1 of 1 \(.+\), step \d+: /);
}, paintTimeout);

it("skips redundant hidden and masked captures on clean surfaces while still catching a stale shadowed first frame", async () => {
  if (!CSS.supports("corner-shape", "squircle")) return;
  const capture = state.__ouroPaintCapture!;
  let count = 0;
  state.__ouroPaintCapture = async (clip) => {
    count++;
    return capture(clip);
  };
  try {
    render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"></div>');
    expect(await findSquirclePaint()).toEqual([]);
    expect(count).toBe(3);
    host.remove();

    count = 0;
    render('<div style="width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;box-shadow:0 4px 12px #0008"></div>');
    expect(await findSquirclePaint()).toEqual([]);
    expect(count).toBe(3);
    host.remove();

    const root = render('<div id="surface" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;box-shadow:0 4px 12px #0008"><div style="position:absolute;inset:0;background:#f40"></div></div>');
    const child = root.querySelector<HTMLElement>("#surface > div")!;
    let first = true;
    state.__ouroPaintCapture = async (clip) => {
      if (!first) return capture(clip);
      first = false;
      child.style.visibility = "hidden";
      try {
        return await capture(clip);
      } finally {
        child.style.removeProperty("visibility");
      }
    };
    expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it("checks a shadowed native border-image surface and restores container scroll after an off-screen surface", async () => {
  const root = render('<div id="scroller" style="width:240px;height:200px;overflow:auto"><div style="height:600px"></div><div id="surface" style="margin:24px;width:160px;height:120px;box-sizing:border-box;overflow:hidden;border:8px solid transparent;border-image:linear-gradient(red, red) 8;border-radius:18px;corner-shape:squircle;box-shadow:0 4px 12px #0008"></div></div>');
  const scroller = root.querySelector<HTMLElement>("#scroller")!;
  expect(scroller.scrollTop).toBe(0);
  expect((await findSquirclePaint()).map((issue) => issue.element)).toContain("div#surface");
  expect(scroller.scrollTop).toBe(0);
}, paintTimeout);

// Ouro check's hard-corner rule, which runs only where an app declares a rounded corner family: the theme's --radius,
// then each control, popup and raised surface, with the corners that belong to an edge and the opt-outs.
// scripts/check/check-corners.test.mts runs the whole check with and without the declaration.
let hardHost: HTMLDivElement;

function cleanHard(): void {
  hardHost?.remove();
  document.documentElement.style.removeProperty("--radius");
  delete state.__ouroCheckRef;
}

// Away from the screen's edges, on a grey of its own, so nothing in it sits on the screen's edge or its page's fill.
function renderHard(html: string): HTMLDivElement {
  hardHost = document.createElement("div");
  hardHost.style.cssText = "position:fixed;left:40px;top:40px;width:600px;padding:20px;background:rgb(230,232,236)";
  hardHost.innerHTML = html;
  document.body.append(hardHost);
  return hardHost;
}

const hardFound = () => findHardCornerIssues().map(({ rule, element, detail }) => [rule, element, detail]);
const hardFix = ": round it on the theme's radius steps (rounded-ouro-*)";
const hardFill = "background:white;border:0;padding:0;margin:0;display:block";

describe("findHardCornerIssues: the theme", () => {
  afterEach(cleanHard);

  it("names a --radius whose md step draws under 6px, and passes Ouro's own and a page with no --radius", () => {
    renderHard("");
    expect(hardFound()).toEqual([]);
    document.documentElement.style.setProperty("--radius", "6px");
    expect(hardFound()).toEqual([["hard-corner", ":root --radius", "6px, so the md step Ouro's fields and listboxes round with draws 4.8px, under 6px: give the theme a --radius of 7.5px or more"]]);
    document.documentElement.style.setProperty("--radius", "7.5px");
    expect(hardFound()).toEqual([]);
    document.documentElement.style.removeProperty("--radius");
    // With no theme at all there is no --radius to judge, and a fill sits on the canvas's white.
    const sheets = [...document.styleSheets];
    for (const sheet of sheets) sheet.disabled = true;
    const button = document.createElement("button");
    button.style.cssText = `${hardFill};position:fixed;left:40px;top:40px;background:rgb(40,40,40);width:120px;height:32px;border-radius:2px`;
    button.textContent = "Save";
    hardHost.append(button);
    hardHost.style.cssText = "";
    try {
      expect(getComputedStyle(document.documentElement).getPropertyValue("--radius")).toBe("");
      expect(hardFound()).toEqual([["hard-corner", 'button "Save"', `its corners 2px on a 120×32 control, under the 6px a rounded theme draws${hardFix}`]]);
    } finally {
      for (const sheet of sheets) sheet.disabled = false;
    }
  });
});

describe("findHardCornerIssues: surfaces", () => {
  afterEach(cleanHard);

  it("finds a popup, a control and a raised surface drawn with hard corners, once for each kind", () => {
    renderHard(`
      <div role="menu" aria-label="Models" style="${hardFill};width:200px;height:120px;border-radius:4px"></div>
      <button id="save" style="${hardFill};width:120px;height:32px;margin-top:12px;border-radius:2px">Save</button>
      <button style="${hardFill};width:120px;height:32px;margin-top:12px;border-radius:2px">Cancel</button>
      <div class="card" style="margin-top:12px;width:200px;height:80px;border-radius:0;box-shadow:0 4px 8px rgb(0 0 0 / 0.2)"></div>`);
    expect(hardFound()).toEqual([
      ["hard-corner", 'div[role=menu] "Models"', `its corners 4px on a 200×120 popup, under the 6px a rounded theme draws${hardFix}`],
      ["hard-corner", 'button#save "Save"', `its corners 2px on a 120×32 control, under the 6px a rounded theme draws, and 1 more like it${hardFix}`],
      ["hard-corner", "div.card", `its corners 0px on a 200×80 raised surface, under the 6px a rounded theme draws${hardFix}`],
    ]);
    // Each finding marks its element, again on a second run.
    findHardCornerIssues();
    expect(hardHost.querySelector("#save")!.getAttribute("data-ouro-check-ref")).toMatch(/^h\d+ h\d+$/);
  });

  it("judges a border, an inset ring and a gradient as edges, and leaves a control that draws none, a ring-only box and what isn't drawn", () => {
    renderHard(`
      <input aria-label="Search" style="display:block;width:200px;height:32px;border:1px solid rgb(120,120,120);background:transparent;border-radius:3px">
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:transparent;box-shadow:inset 0 0 0 1px rgb(120,120,120);border-radius:2px">Ring</button>
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:linear-gradient(white,rgb(200,200,200));border-radius:1px">Gradient</button>
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:transparent;border-radius:0">Ghost</button>
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:rgb(230,232,236);border-radius:0">Same as behind</button>
      <div style="margin-top:12px;width:200px;height:40px;box-shadow:0 0 0 1px rgb(120,120,120)"></div>
      <input type="checkbox" aria-label="Check" style="width:20px;height:20px;border-radius:0">
      <button style="${hardFill};width:120px;height:32px;opacity:0">Faded</button>
      <button hidden style="${hardFill};width:120px;height:32px">Hidden</button>
      <svg width="40" height="40" role="button" aria-label="Drawn"><rect width="40" height="40" fill="white"></rect></svg>`);
    expect(hardFound().map(([, element]) => element)).toEqual(['input "Search"', 'button "Ring"', 'button "Gradient"']);
  });

  it("passes a small chip with a small radius, a percentage, and Ouro's rounded corners", () => {
    renderHard(`
      <button style="${hardFill};width:60px;height:16px;border-radius:4px">Chip</button>
      <button style="${hardFill};margin-top:12px;width:120px;height:32px;border-radius:50%">Oval</button>
      <div role="dialog" aria-label="Rounded" style="${hardFill};margin-top:12px;width:200px;height:120px;border-radius:15px"></div>
      <button style="${hardFill};margin-top:12px;width:120px;height:16px;border-radius:2px">Small but hard</button>`);
    expect(hardFound().map(([, element, detail]) => [element, detail])).toEqual([['button "Small but hard"', `its corners 2px on a 120×16 control, under the 4px a rounded theme draws${hardFix}`]]);
  });
});

describe("findHardCornerIssues: corners that belong to an edge", () => {
  afterEach(cleanHard);

  it("leaves the inner corners of joined groups side by side and stacked, and a band along a clipped popup's edge, and finds a band's corners a popup doesn't clip", () => {
    const popup = (clip: boolean) =>
      `<div role="dialog" aria-label="${clip ? "Clipped" : "Unclipped"}" style="${hardFill};position:relative;margin-top:12px;width:200px;height:120px;border-radius:12px${clip ? ";overflow:hidden" : ""}">` +
      `<button style="${hardFill};position:absolute;left:0;right:0;bottom:0;height:32px;background:rgb(60,60,60);border-radius:0">${clip ? "Inside" : "Outside"}</button></div>`;
    renderHard(`
      <div style="display:flex">
        <button style="${hardFill};width:80px;height:32px;border-radius:8px 0 0 8px">One</button>
        <button style="${hardFill};width:80px;height:32px;border-radius:0;border-left:1px solid rgb(120,120,120)">Two</button>
        <button style="${hardFill};width:80px;height:32px;border-radius:0 8px 8px 0;border-left:1px solid rgb(120,120,120)">Three</button>
      </div>
      <div style="margin-top:12px;width:120px">
        <button style="${hardFill};width:120px;height:32px;border-radius:8px 8px 0 0">Up</button>
        <button style="${hardFill};width:120px;height:32px;border-radius:0 0 8px 8px;border-top:1px solid rgb(120,120,120)">Down</button>
      </div>
      ${popup(true)}${popup(false)}`);
    expect(hardFound().map(([, element, detail]) => [element, detail])).toEqual([
      ['button "Outside"', `bottom right, bottom left 0px on a 200×32 control, under the 6px a rounded theme draws${hardFix}`],
    ]);
  });

  it("leaves a bar that runs along the screen's edges and into its corners", () => {
    renderHard("");
    const bar = document.createElement("div");
    bar.style.cssText = "position:fixed;left:0;right:0;top:0;height:48px;background:white;box-shadow:0 2px 4px rgb(0 0 0 / 0.2)";
    hardHost.append(bar);
    expect(hardFound()).toEqual([]);
  });

  it("leaves an element allowed with a reason, and judges one allowed without", () => {
    renderHard(`
      <div data-ouro-allow="hard-corner" data-ouro-allow-why="a terminal's square look"><button style="${hardFill};width:120px;height:32px;border-radius:0">Terminal</button></div>
      <div data-ouro-allow="all" data-ouro-allow-why="  "><button style="${hardFill};margin-top:12px;width:120px;height:32px;border-radius:0">No reason</button></div>`);
    expect(hardFound().map(([, element]) => element)).toEqual(['button "No reason"']);
  });
});

describe("a bar fixed over a rounded panel", () => {
  const panel = "box-sizing:border-box;width:374px;border-radius:24px;background:#dce5ef";
  const placed = `${panel};position:absolute;left:8px;top:8px`;
  const bar = (style = "top:12px", role = "") => `<div id="bar" ${role} style="position:fixed;left:12px;width:366px;height:60px;background:#579;${style}"></div>`;
  let size: readonly [number, number];

  beforeEach(async () => {
    size = [innerWidth, innerHeight];
    await page.viewport(390, 600);
  });

  afterEach(async () => {
    document.documentElement.removeAttribute("style");
    document.body.style.overflow = "";
    scrollTo({ left: 0, top: 0, behavior: "instant" });
    await page.viewport(...size);
  });

  // On the page itself, not in `render`'s fixed box, so that the page scrolls the panel.
  const show = (content: string, style = "") => {
    host = document.createElement("div");
    host.style.cssText = `position:absolute;left:0;top:0;width:390px;${style}`;
    host.innerHTML = content;
    document.body.append(host);
  };
  const judged = () => findCornerIssues().some((issue) => issue.element === "div#bar in div#panel");

  it.each([
    ["nothing scrolls", `<div id="panel" style="${placed};height:500px"></div>${bar()}`, ""],
    ["the panel is stuck", `<div id="panel" style="${panel};position:sticky;top:8px;left:8px;height:400px"></div>${bar()}`, "height:3000px"],
    ["the panel is stuck both ways", `<div id="panel" style="${panel};position:sticky;top:8px;left:8px;height:400px"></div>${bar()}`, "width:3000px;height:3000px"],
    ["the panel is placed outside the scroller around it", `<div style="height:300px;overflow:auto"><div id="panel" style="${placed};height:500px"></div><div style="height:3000px"></div></div>${bar()}`, ""],
    ["the bar sits on the panel's corner, whatever scrolls", `<div id="panel" style="${placed};height:3000px"></div>${bar("top:8px;left:8px")}`, ""],
  ])("is compared with the panel when %s", (_, content, style) => {
    show(content, style);
    expect(judged()).toBe(true);
  });

  it.each([
    ["the page scrolls the panel out from under it", `<div id="panel" style="${placed};height:3000px"></div>${bar()}`, ""],
    ["it is flush with the side of a panel that scrolls away", `<div id="panel" style="${placed};height:3000px"></div>${bar("top:12px;left:8px")}`, ""],
    ["it is at the foot of a panel that scrolls away", `<div id="panel" style="${placed};height:584px"></div>${bar("bottom:12px")}`, "height:3000px"],
    ["a scroller around the panel scrolls it away", `<div style="position:absolute;inset:0;height:600px;overflow:auto"><div id="panel" style="${placed};height:3000px"></div></div>${bar()}`, ""],
    ["a panel stuck down the page leaves sideways", `<div id="panel" style="${panel};position:sticky;top:8px;margin-left:8px;height:400px"></div>${bar()}`, "width:3000px;height:3000px"],
    ["it is a toast, shown for a while", `<div id="panel" style="${placed};height:500px"></div>${bar("top:12px", 'role="status"')}`, ""],
  ])("is left alone when %s", (_, content, style) => {
    show(content, style);
    expect(judged()).toBe(false);
  });

  it("is left alone when the panel leaves only on the way back up", () => {
    show(`<div id="panel" style="${placed};top:404px;height:500px"></div>${bar()}`, "height:1000px");
    scrollTo({ top: 396, behavior: "instant" });
    expect(judged()).toBe(false);
    expect(scrollY).toBe(396);
  });

  it.each([
    ["down the page", "position:sticky;top:8px;left:8px", '<div style="height:52px"></div>', "height:3000px", 0, 300],
    ["across the page", "position:sticky;top:8px;left:8px;margin-left:52px", "", "width:3000px;height:500px", 300, 0],
  ] as const)("is compared with a panel stuck %s, though scrolling back would carry the panel to where it started", (_, place, above, style, left, top) => {
    show(`${above}<div id="panel" style="${panel};${place};height:400px"></div>${bar()}`, style);
    scrollTo({ left, top, behavior: "instant" });
    expect(judged()).toBe(true);
    expect([scrollX, scrollY]).toEqual([left, top]);
  });

  it("follows whether a person can scroll the page, on <html> or on <body>", () => {
    show(`<div id="panel" style="${placed};height:3000px"></div>${bar()}`);
    document.body.style.overflow = "hidden";
    expect(judged()).toBe(true);
    document.documentElement.style.overflow = "auto";
    expect(judged()).toBe(false);
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "hidden";
    expect(judged()).toBe(true);
  });

  it.each([
    ["stays", "position:sticky;top:8px;left:8px", [90, 300, 200, 500], true],
    ["leaves", "position:relative;top:8px;left:8px", [90, 300, 0, 0], false],
  ] as const)("puts every scroller back where it was when the panel %s", (_, place, at, found) => {
    document.documentElement.style.scrollBehavior = "smooth";
    show(`<div id="scroller" style="position:sticky;left:0;top:0;width:390px;height:600px;overflow:auto;scroll-behavior:smooth;scrollbar-width:none"><div style="width:3000px;height:3000px"><div id="panel" style="${panel};${place};height:400px"></div></div></div>${bar()}`, "width:1200px;height:2000px");
    const scroller = host.querySelector("#scroller")!;
    const places = () => [scrollX, scrollY, scroller.scrollLeft, scroller.scrollTop];
    scrollTo({ left: at[0], top: at[1], behavior: "instant" });
    scroller.scrollTo({ left: at[2], top: at[3], behavior: "instant" });
    expect(places()).toEqual(at);
    expect(judged()).toBe(found);
    expect(places()).toEqual(at);
  });
});

it("reads a covered surface again when a later surface's capture removes its cover", async () => {
  const shape = "border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  const root = render(`<div id="toast" style="position:fixed;z-index:9;left:0;top:0;width:200px;height:300px;background:#fff"></div>
    <div id="b" style="position:absolute;left:20px;top:40px;width:100px;height:60px;background:#eef4fa;${shape}"><div style="position:absolute;inset:0;background:#f40"></div></div>
    <div id="c" style="position:absolute;left:300px;top:40px;width:100px;height:60px;background:#eef4fa;${shape}"></div>`);
  root.style.position = "absolute";
  const capture = state.__ouroPaintCapture!;
  let uncovered = false;
  state.__ouroPaintCapture = (clip) => {
    if (clip.x > 200 && root.querySelector("#toast")) {
      root.querySelector("#toast")!.remove();
      uncovered = true;
    }
    return capture(clip);
  };
  try {
    expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(["div#b"]);
    expect(uncovered).toBe(true);
  } finally {
    state.__ouroPaintCapture = capture;
  }
}, paintTimeout);

it.each(["covered", "popups", "returning", "returning slides", "returning stagger"] as const)("never passes a surface in a shared round for lying under a bar or being cut off by its scroller (%s)", async (part) => {
  const shape = "border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  const leak = '<div style="position:absolute;inset:0;background:#f40"></div>';
  const card = (id: string, inside = "") => `<div id="${id}" style="position:relative;width:100px;height:60px;background:#eef4fa;${shape}">${inside}</div>`;
  const space = '<div style="height:1000px"></div>';
  const bar = "z-index:9;height:120px;background:#fff";
  const root = render("");
  root.style.position = "absolute";
  const capture = state.__ouroPaintCapture!;
  let captures = 0;
  let captured: (clip: { x: number }) => void = () => { };
  state.__ouroPaintCapture = (clip) => {
    captures++;
    captured(clip);
    return capture(clip);
  };
  const scan = async (html: string) => {
    root.innerHTML = html;
    captures = 0;
    return (await findSquirclePaint()).map((issue) => issue.element);
  };
  const gap = `<div style="height:${innerHeight - 160}px"></div>`;
  const below = `<div style="position:absolute;left:0;top:${innerHeight * 3}px">${card("z")}</div>`;
  const at = (id: string, left: number, top: number, of: string) => `<div style="position:absolute;left:${left}px;top:${top}px">${card(id, of)}</div>`;
  const follow = () => { root.querySelector<HTMLElement>("#popup")!.style.top = `${20 - scrollY}px`; };
  try {
    if (part === "covered") {
      // A title its own box cuts off is no paint past the card, so the cards still share a round.
      const title = '<div style="overflow:hidden;white-space:nowrap">A long title that runs past the card</div>';
      expect(await scan(`${space}${card("a", title)}<div style="height:20px"></div>${card("b", title)}${space}`)).toEqual([]);
      expect(captures).toBe(3);
      // Neither does an empty layer over the window, as a toast library leaves. A painted one keeps the card under it out of the round.
      const pair = `<div style="display:flex;gap:12px;padding:40px">${card("a")}${card("b")}</div>`;
      expect(await scan(`<div style="position:fixed;z-index:9;inset:0;pointer-events:none"></div>${pair}`)).toEqual([]);
      expect(captures).toBe(3);
      expect(await scan(`<div style="position:fixed;z-index:9;left:152px;top:0;width:100px;height:200px;background:#fff"></div>${pair}`)).toEqual([]);
      expect(captures).toBeGreaterThan(3);
      expect(await scan(`<div style="position:fixed;inset:0 0 auto;${bar}"></div>${space}${card("a", leak)}${space}`)).toEqual(["div#a"]);
      expect(await scan(`<div style="position:fixed;inset:auto 0 0;${bar}"></div>${space}${card("a")}${gap}${card("b", leak)}${space}`)).toEqual(["div#b"]);
      expect(await scan(`<div style="position:relative;height:400px"><div style="position:absolute;inset:0 0 auto;${bar}"></div><div style="height:400px;overflow:auto">${space}${card("a", leak)}${space}</div></div>`)).toEqual(["div#a"]);
      expect(await scan(`<div style="height:400px;overflow:auto">${space}${card("a", '<div style="position:absolute;left:0;top:-10px;width:16px;height:10px;background:#f40"></div>')}${space}</div>`)).toEqual(["div#a"]);
      expect(await scan(`<div style="height:400px;overflow:auto">${space}${card("a")}<div style="height:248px"></div>${card("b", '<div style="position:absolute;left:0;bottom:-10px;width:16px;height:10px;background:#f40"></div>')}${space}</div>`)).toEqual(["div#b"]);
      // A bar no position gives away.
      expect(await scan(`<div style="display:grid;height:400px"><div style="grid-area:1/1;overflow:auto;min-height:0">${space}${card("a", leak)}${space}</div><div style="grid-area:1/1;align-self:start;${bar}"></div></div>`)).toEqual(["div#a"]);
      // One in view that the middle would hide stays where it was.
      expect(await scan(`<div style="position:fixed;z-index:9;left:0;right:0;top:${innerHeight * 0.35}px;height:${innerHeight * 0.3}px;background:#fff"></div><div style="height:${innerHeight * 0.75}px"></div><div style="position:relative;width:100px">${card("a", leak)}<span style="position:absolute;right:-4px;top:-4px;width:12px;height:12px;background:#07c"></span></div>${space}`)).toEqual(["div#a"]);
      // One in view under a bar is looked at again after the tall card around it, whose scroll uncovers it.
      expect(await scan(`<div style="position:fixed;inset:auto 0 0;${bar}"></div><div id="tall" style="position:relative;width:200px;height:${innerHeight * 1.5}px;background:#dde;${shape}"><div style="position:absolute;left:40px;top:${innerHeight - 100}px">${card("b", leak)}</div></div>`)).toEqual(["div#b"]);
      // One a header covers at the start is read where the scrolls to the ones before it leave it clear.
      const bars = `<div style="position:fixed;z-index:9;inset:0 0 auto;${bar}"></div><div style="position:fixed;z-index:9;inset:auto 0 0;${bar}"></div>`;
      const start = innerHeight;
      for (const [of, leaks] of [["", ["div#b"]], [leak, ["div#a", "div#b"]]] as const) {
        root.innerHTML = `${bars}<div style="position:relative;height:${innerHeight * 4}px">${at("z", 20, start - innerHeight * 0.4, "")}${at("a", 20, start + innerHeight * 0.25, of)}${at("b", 200, start + 10, leak)}</div>`;
        scrollTo(0, start);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        expect((await findSquirclePaint()).map(({ element }) => element)).toEqual(leaks);
        expect(scrollY).toBe(start);
      }
      scrollTo(0, 0);
    }
    if (part === "popups") {
      // A fixed panel's scroll closes an open menu, so the panel waits for its turn: with the menu in view or half below the window, and
      // with what is in view in the menu covered until the page scrolls.
      const panel = `<div id="panel" style="position:fixed;left:200px;top:0;width:140px;height:200px;overflow:auto">${space}${card("p")}</div>`;
      const closeMenu = (event: Event) => { if ((event.target as Element).id === "panel") root.querySelector("#menu")?.remove(); };
      const uncover = () => { root.querySelector<HTMLElement>("#cover")?.style.setProperty("display", scrollY > 10 ? "none" : "block"); };
      document.addEventListener("scroll", closeMenu, true);
      addEventListener("scroll", uncover);
      for (const top of [0, innerHeight - 100]) {
        expect(await scan(`<div id="menu" style="position:absolute;left:0;top:${top}px;width:140px;height:200px;overflow:auto">${space}${card("i", leak)}</div>${panel}`)).toEqual(["div#i"]);
      }
      expect(await scan(`<div style="position:absolute;left:0;top:${innerHeight * 3}px">${card("z")}</div><div id="menu" style="position:absolute;left:0;top:${innerHeight - 100}px;width:140px">${card("b", leak)}</div>${panel}<div id="cover" style="position:fixed;z-index:9;left:0;bottom:0;width:140px;height:120px;background:#fff"></div>`)).toEqual(["div#b"]);
      document.removeEventListener("scroll", closeMenu, true);
      removeEventListener("scroll", uncover);
      // A popup that follows its trigger off the window is back when the page is, so what its scroller hides is read then.
      addEventListener("scroll", follow);
      expect(await scan(`<div style="position:absolute;left:0;top:${innerHeight * 3}px">${card("z")}</div><div id="popup" style="position:fixed;left:200px;top:20px;width:140px;height:200px;overflow:auto">${space}${card("i", leak)}</div>`)).toEqual(["div#i"]);
      removeEventListener("scroll", follow);
      // So is one placed on the page, whose trigger is in a pane that scrolls.
      const followPane = () => { root.querySelector<HTMLElement>("#popup")!.style.top = `${20 - root.querySelector("#pane")!.scrollTop}px`; };
      document.addEventListener("scroll", followPane, true);
      const hidden = `width:140px;height:200px;overflow:auto">${space}${card("i", leak)}</div>`;
      expect(await scan(`<div id="pane" style="width:180px;height:300px;overflow:auto">${space}${space}${card("x")}</div><div id="popup" style="position:absolute;left:200px;top:20px;${hidden}`)).toEqual(["div#i"]);
      document.removeEventListener("scroll", followPane, true);
    }
    if (part === "returning slides") {
      // One that slides back, at once or after a delay, is read once it is there, and one still sliding after 3 s is left out, though
      // the end of its slide is so slow that it looks still. One that jumps back with a
      // countdown running on it is read, as are two that fade out where they are, and one whose top alone is cut off.
      const away = `translateY(${innerHeight}px)`;
      for (const [property, gone, back, found] of [
        ["transform", away, "600ms linear", ["div#i"]],
        ["transform", away, "100ms linear 600ms", ["div#i"]],
        ["transform", away, "90s cubic-bezier(0, 1, 0, 1)", []],
        ["transform", away, "0s", ["div#i"]],
        ["opacity", "0", "0s", ["div#i"]],
        ["transform", "translateY(-90px)", "0s", ["div#i"]],
      ] as const) {
        const slide = () => {
          const tray = root.querySelector<HTMLElement>("#tray")!;
          tray.style.transition = scrollY > 10 ? "none" : `${property} ${back}`;
          tray.style.setProperty(property, scrollY > 10 ? gone : property === "opacity" ? "1" : "none");
        };
        addEventListener("scroll", slide);
        const top = property === "transform" && gone !== away ? '<div style="position:absolute;left:0;top:0;width:100px;height:20px;background:#f40"></div>' : leak;
        expect(await scan(`${below}<div id="tray" style="position:fixed;left:200px;top:20px;width:140px;height:${property === "opacity" ? 200 : 100}px;overflow:auto${back === "0s" && gone === away ? ";animation:ouro-test-countdown 60s linear" : ""}">${space}${property === "opacity" ? card("h") : ""}${card("i", top)}</div><style>@keyframes ouro-test-countdown { to { --left: 0 } }</style>`)).toEqual(found);
        removeEventListener("scroll", slide);
      }
    }
    if (part === "returning stagger") {
      // Two that fade back at different times are each read once they show, so the first's round doesn't settle the second.
      const stagger = () => {
        for (const [id, back] of [["h", "100ms"], ["i", "1200ms"]] as const) {
          const popup = root.querySelector<HTMLElement>(`#${id}`)!.parentElement!;
          popup.style.transition = scrollY > 10 ? "none" : `opacity 0s ${back}`;
          popup.style.opacity = scrollY > 10 ? "0" : "1";
          if (scrollY > 10) popup.querySelector<HTMLElement>("[hidden]")?.removeAttribute("hidden");
        }
      };
      addEventListener("scroll", stagger);
      const faded = (id: string, left: number) => `<div style="position:fixed;left:${left}px;top:20px">${card(id, leak.replace("<div", "<div hidden"))}</div>`;
      expect(await scan(`${below}${faded("h", 130)}${faded("i", 260)}`)).toEqual(["div#h", "div#i"]);
      // So is one whose fill is a child's.
      const filled = faded("i", 260).replace("background:#eef4fa;", "");
      expect(await scan(`${below}${faded("h", 130)}${filled}`)).toEqual(["div#h", "div#i"]);
      removeEventListener("scroll", stagger);
    }
    if (part === "returning") {
      // A bar that is hidden after a scroll is settled in the round before it. Its own shots, the only ones that start at it, never match.
      let turns = 0;
      const hide = () => { if (scrollY > 10) root.classList.add("scrolled"); };
      addEventListener("scroll", hide);
      captured = ({ x }) => {
        const surface = root.querySelector<HTMLElement>("#b")!;
        const masked = surface.style.clipPath || surface.style.opacity === "0" || surface.hasAttribute("data-ouro-paint-solo");
        if (root.classList.contains("scrolled") && x > 110 && !masked) root.classList.toggle("showing", ++turns % 2 === 1);
      };
      expect(await scan(`${below}<div id="b" style="position:fixed;left:200px;top:20px;width:100px;height:60px;background:#07c8;${shape}">${leak}</div><style>.scrolled:not(.showing) #b { opacity: 0 } :not(.showing) > #b > div { visibility: hidden }</style>`)).toEqual([]);
      expect(turns).toBeGreaterThan(1);
      root.classList.remove("scrolled", "showing");
      captured = () => { };
      removeEventListener("scroll", hide);
      // One that won't hold still before or after the page's own order, and is off the window in its turn, doesn't fail the scan.
      let shots = 0;
      addEventListener("scroll", follow);
      captured = () => {
        const surface = root.querySelector<HTMLElement>("#i")!;
        const masked = surface.style.clipPath || surface.style.opacity === "0" || surface.hasAttribute("data-ouro-paint-solo");
        (surface.firstElementChild as HTMLElement).style.visibility = scrollY === 0 && !masked && ++shots % 2 ? "hidden" : "visible";
      };
      for (const glass of ["", "backdrop-filter:blur(4px)"]) {
        shots = 0;
        expect(await scan(`${below}<div id="popup" style="position:fixed;left:200px;top:20px"><div id="i" style="position:relative;width:100px;height:60px;background:#eef4fa80;${shape};${glass}">${leak}</div></div>`)).toEqual([]);
        expect(shots).toBeGreaterThan(4);
      }
      captured = () => { };
      removeEventListener("scroll", follow);
      // A bar that appears once the page has scrolled.
      const appear = () => { root.querySelector<HTMLElement>("#late")!.style.display = scrollY > 10 ? "block" : "none"; };
      addEventListener("scroll", appear);
      try {
        expect(await scan(`<div id="late" style="display:none;position:fixed;inset:0 0 auto;${bar}"></div>${space}${card("a", leak)}${space}`)).toEqual(["div#a"]);
      } finally {
        removeEventListener("scroll", appear);
      }
      // Only the end of a strip that starts inside the card is under the bar.
      expect(await scan(`<div style="position:fixed;z-index:9;inset:0 0 auto;height:32px;background:#fff"></div>${space}${card("a", '<div style="position:absolute;left:10px;top:-10px;width:6px;height:70px;background:#f40"></div>')}${space}`)).toEqual(["div#a"]);
      // A leak found in a shared round is looked at again where it can be seen, though another surface moved the page between.
      expect(await scan(`<div style="position:fixed;inset:auto 0 0;${bar}"></div>${space}${card("a")}<div style="position:relative;width:100px;margin-top:20px">${card("c")}<span style="position:absolute;right:-4px;top:-4px;width:12px;height:12px;background:#07c"></span></div><div style="height:${innerHeight - 372}px"></div>${card("b", leak)}${space}`)).toContain("div#b");
    }
  } finally {
    state.__ouroPaintCapture = capture;
    scrollTo(0, 0);
  }
}, paintTimeout);

it("still finds what a card that clips one way only and text in a shadow root draw outside it", async () => {
  const shape = "border-radius:16px;corner-shape:squircle;--sq-tl:16px;--sq-tr:16px;--sq-br:16px;--sq-bl:16px";
  const root = render(`<div id="a" style="overflow-x:clip;overflow-y:visible;width:100px;height:60px;margin:40px;background:#eef4fa;${shape}"><div style="height:100%;box-shadow:0 -8px 0 #c00"></div></div>
    <div id="b" style="width:100px;height:60px;margin:40px;background:#eef4fa;${shape}"></div>`);
  const clipped = (await findSquirclePaint()).map((issue) => issue.element);
  if (chrome) expect(clipped).toEqual(["div#a"]);
  root.innerHTML = `<ul style="list-style:none;margin:0;padding:12px"><li id="a" style="width:100px;height:80px;margin-bottom:20px;background:#eef4fa;${shape}"><x-label style="display:block;width:100px"></x-label></li>
    <li id="b" style="width:100px;height:80px;background:#eef4fa;${shape}"></li></ul>`;
  root.querySelector("x-label")!.attachShadow({ mode: "open" }).innerHTML = '<div style="white-space:nowrap;color:#000;font:16px/16px monospace">A label that runs past the card</div>';
  expect((await findSquirclePaint()).map((issue) => issue.element)).toEqual(["li#a"]);
}, paintTimeout);
