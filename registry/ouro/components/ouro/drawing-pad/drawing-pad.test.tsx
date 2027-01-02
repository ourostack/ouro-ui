import { StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { inkBox } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad-parts";
import { DrawingPad, type DrawingPadDrawing } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";
import { wordsFor } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad-parts";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function mount(element: ReactNode, style: Partial<CSSStyleDeclaration> = { width: "400px" }) {
  const host = document.createElement("div");
  Object.assign(host.style, style);
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(element));
  return { host, render: (next: ReactNode) => act(async () => root.render(next)), unmount: () => act(async () => root.unmount()) };
}

const paper = () => document.querySelector<HTMLCanvasElement>("canvas")!;
const count = () => paper().getAttribute("aria-label");
const button = (name: string) => page.getByRole("button", { name, exact: true }).element() as HTMLButtonElement;
const press = (name: string) => act(async () => button(name).click());

let pointers = 100;
/** One part of a stroke, at a place given as shares of the paper's side. */
function pointer(type: string, x: number, y: number, init: PointerEventInit = {}) {
  const box = paper().getBoundingClientRect();
  return act(async () => {
    paper().dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: pointers, button: type === "pointermove" ? -1 : 0, clientX: box.left + x * box.width, clientY: box.top + y * box.height, ...init }),
    );
  });
}
async function draw(...points: [number, number][]) {
  pointers++;
  await pointer("pointerdown", ...points[0]!);
  for (const point of points.slice(1)) await pointer("pointermove", ...point);
  await pointer("pointerup", ...points.at(-1)!);
}

/** The colour on the paper or in a picture, at a place given as shares of its side. */
function colorAt(canvas: HTMLCanvasElement, x: number, y: number) {
  return [...canvas.getContext("2d")!.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data];
}

const brown = [0x71, 0x42, 0x1d, 255];
const clear = [0, 0, 0, 0];
const line: DrawingPadDrawing = { lines: [{ color: "#71421d", points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] }], pen: "#71421d" };

describe("DrawingPad", () => {
  it("draws a line as the pointer moves, and a dot for a tap", async () => {
    await mount(<DrawingPad label="Draw" />);
    expect(count()).toBe("No lines");
    pointers++;
    await pointer("pointerdown", 0.2, 0.5);
    await pointer("pointermove", 0.6, 0.5);
    // Before the pen lifts.
    expect(colorAt(paper(), 0.4, 0.5)).toEqual(brown);
    await pointer("pointerup", 0.6, 0.5);
    expect(count()).toBe("1 line");

    await draw([0.8, 0.8]);
    expect(count()).toBe("2 lines");
    expect(colorAt(paper(), 0.8, 0.8)).toEqual(brown);
    expect(colorAt(paper(), 0.8, 0.84)).toEqual(clear);
  });

  it("draws in the chosen pen's color", async () => {
    await mount(<DrawingPad label="Draw" />);
    expect(button("Brown").getAttribute("aria-pressed")).toBe("true");
    await press("Blue");
    expect(button("Brown").getAttribute("aria-pressed")).toBe("false");
    expect(button("Blue").getAttribute("aria-pressed")).toBe("true");
    await draw([0.2, 0.5], [0.8, 0.5]);
    expect(colorAt(paper(), 0.5, 0.5)).toEqual([0x4a, 0x90, 0xd9, 255]);
  });

  it("draws with one finger and the main button only", async () => {
    await mount(<DrawingPad label="Draw" />);
    await pointer("pointerdown", 0.2, 0.2, { button: 2 });
    await pointer("pointerdown", 0.2, 0.2, { pointerId: 1 });
    await pointer("pointerdown", 0.8, 0.8, { pointerId: 2 });
    await pointer("pointermove", 0.5, 0.8, { pointerId: 2 });
    await pointer("pointerup", 0.5, 0.8, { pointerId: 2 });
    expect(count()).toBe("No lines");
    await pointer("pointerup", 0.2, 0.2, { pointerId: 1 });
    expect(count()).toBe("1 line");
    expect(colorAt(paper(), 0.8, 0.8)).toEqual(clear);
  });

  it.each(["pointercancel", "lostpointercapture"])("keeps the line so far on %s", async (type) => {
    await mount(<DrawingPad label="Draw" />);
    await pointer("pointerdown", 0.2, 0.5);
    await pointer("pointermove", 0.6, 0.5);
    await pointer(type, 0.6, 0.5);
    await pointer("pointermove", 0.6, 0.9);
    expect(count()).toBe("1 line");
    expect(colorAt(paper(), 0.4, 0.5)).toEqual(brown);
    expect(colorAt(paper(), 0.6, 0.8)).toEqual(clear);
  });

  it("takes the last line away with Undo, and gives focus to the chosen pen after the last", async () => {
    await mount(<DrawingPad label="Draw" />);
    expect(button("Undo").disabled).toBe(true);
    expect(button("Done").disabled).toBe(true);
    await press("Red");
    await draw([0.2, 0.2], [0.8, 0.2]);
    await draw([0.2, 0.8], [0.8, 0.8]);
    button("Undo").focus();
    await press("Undo");
    expect(count()).toBe("1 line");
    expect(colorAt(paper(), 0.5, 0.8)).toEqual(clear);
    expect(colorAt(paper(), 0.5, 0.2)[3]).toBe(255);
    expect(document.activeElement).toBe(button("Undo"));
    await press("Undo");
    expect(count()).toBe("No lines");
    expect(document.activeElement).toBe(button("Red"));
  });

  it("undoes with the platform's shortcut after drawing", async () => {
    await mount(<DrawingPad label="Draw" defaultDrawing={line} />);
    const apple = /mac|iphone|ipad/i.test(navigator.platform);
    const mod = apple ? "Meta" : "Control";
    await draw([0.2, 0.2], [0.8, 0.2]);
    expect(document.activeElement).toBe(button("Brown"));
    await userEvent.keyboard(`{${mod}>}{Shift>}z{/Shift}{/${mod}}`);
    await userEvent.keyboard(`{${apple ? "Control" : "Meta"}>}z{/${apple ? "Control" : "Meta"}}`);
    expect(count()).toBe("2 lines");
    await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
    expect(count()).toBe("1 line");
    await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
    await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
    expect(count()).toBe("No lines");
  });

  it("sends one picture however often Done is pressed, until it is answered", async () => {
    let answer!: () => void;
    const onDone = vi.fn<(picture: string) => Promise<void>>(() => new Promise<void>((resolve) => (answer = resolve)));
    await mount(<DrawingPad label="Draw" doneLabel="Send" defaultDrawing={line} onDone={onDone} />);
    button("Send").focus();
    await act(async () => {
      button("Send").click();
      button("Send").click();
    });
    await press("Send");
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(button("Send").getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(button("Send"));
    await draw([0.2, 0.2], [0.8, 0.2]);
    expect(count()).toBe("1 line");

    await act(async () => answer());
    expect(button("Send").hasAttribute("aria-busy")).toBe(false);
    expect(count()).toBe("1 line");
    await press("Send");
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it("does not wait for an app that answers at once", async () => {
    const onDone = vi.fn();
    await mount(<DrawingPad label="Draw" defaultDrawing={line} onDone={onDone} />);
    await press("Done");
    expect(button("Done").hasAttribute("aria-busy")).toBe(false);
    await press("Done");
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it("can't be changed or sent again while it is busy", async () => {
    const onDone = vi.fn();
    const onDrawingChange = vi.fn();
    const pad = (busy: boolean) => <DrawingPad label="Draw" defaultDrawing={line} busy={busy} onDone={onDone} onDrawingChange={onDrawingChange} />;
    const { render } = await mount(pad(false));
    button("Undo").focus();
    await render(pad(true));
    expect(document.activeElement).toBe(button("Done"));
    onDrawingChange.mockClear();
    await draw([0.2, 0.2], [0.8, 0.2]);
    for (const name of ["Blue", "Undo", "Done"]) await press(name);
    const mod = /mac|iphone|ipad/i.test(navigator.platform) ? "Meta" : "Control";
    await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
    expect(onDrawingChange).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("keeps a line that is still being drawn when it turns busy", async () => {
    const { render } = await mount(<DrawingPad label="Draw" />);
    await pointer("pointerdown", 0.2, 0.5);
    await pointer("pointermove", 0.6, 0.5);
    await render(<DrawingPad label="Draw" busy />);
    await pointer("pointermove", 0.6, 0.9);
    expect(count()).toBe("1 line");
    expect(colorAt(paper(), 0.6, 0.8)).toEqual(clear);
  });

  it("comes back with its lines and its pen from what it last gave", async () => {
    let kept: DrawingPadDrawing | undefined;
    const pad = () => (
      <StrictMode>
        <DrawingPad label="Draw" defaultDrawing={kept} onDrawingChange={(drawing) => (kept = drawing)} />
      </StrictMode>
    );
    const { unmount } = await mount(pad());
    await press("Green");
    await draw([0.2, 0.2], [0.8, 0.2]);
    // The pad goes in the middle of a line.
    await pointer("pointerdown", 0.2, 0.5);
    await pointer("pointermove", 0.6, 0.5);
    await unmount();
    await mount(pad());
    expect(count()).toBe("2 lines");
    expect(button("Green").getAttribute("aria-pressed")).toBe("true");
    expect(colorAt(paper(), 0.4, 0.5)).toEqual([0x4e, 0xac, 0x63, 255]);
  });

  it("names its pens and counts its lines in the person's language", async () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["sv-SE", "fr-CA", "en"]);
    await mount(<DrawingPad label="Dessiner" defaultDrawing={line} />);
    expect(count()).toBe("1 trait");
    expect(button("Marron").lang).toBe("fr");
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["sv-SE"]);
    await act(async () => window.dispatchEvent(new Event("languagechange")));
    expect(count()).toBe("1 line");
  });

  it.each([
    [["zh-TW"], "2 條線"],
    [["zh-Hant-HK"], "2 條線"],
    [["zh-CN"], "2 条线"],
    [["pt-BR", "en"], "2 linhas"],
    [["ja"], "線2本"],
    [[], "2 lines"],
  ])("counts two lines for %j as %s", (tags, words) => {
    expect(wordsFor(tags).lines(2)).toBe(words);
  });

  it("is English on the server", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["fr"]);
    expect(renderToString(<DrawingPad label="Draw" />)).toContain('aria-label="No lines"');
  });

  it("names the pad and keeps the paper's color out of the theme", async () => {
    await mount(<DrawingPad label="Draw a reaction" paper="#f4e6d0" />);
    const group = page.getByRole("group", { name: "Draw a reaction" }).element();
    expect(group.contains(paper())).toBe(true);
    expect(getComputedStyle(paper()).backgroundColor).toBe("rgb(244, 230, 208)");
  });

  it("says what to write for a prop it doesn't have", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount(<DrawingPad label="" {...({ onChange: () => {}, onSave: () => {} } as object)} />);
    const said = warn.mock.calls.flat().join("\n");
    expect(said).toContain("onDrawingChange");
    expect(said).toContain("onDone");
    expect(said).toContain("it has no name");
  });
});

describe("DrawingPad picture", () => {
  /** The picture Done gives for a drawing, on a canvas to read. */
  async function pictureOf(...lines: [number, number][][]) {
    const onDone = vi.fn();
    await mount(<DrawingPad label="Draw" paper="#f4e6d0" onDone={onDone} />);
    for (const points of lines) await draw(...points);
    await press("Done");
    const address = onDone.mock.calls[0]![0] as string;
    expect(address).toMatch(/^data:image\/png;base64,/);
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    const inked = (test: (x: number, y: number) => number) => {
      const found: number[] = [];
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (data[(y * canvas.width + x) * 4 + 3]! > 127) found.push(test(x, y));
      return found;
    };
    const xs = inked((x) => x);
    const ys = inked((_, y) => y);
    const range = (all: number[]) => [all.reduce((a, b) => Math.min(a, b)), all.reduce((a, b) => Math.max(a, b))];
    return { canvas, x: range(xs), y: range(ys) };
  }

  it("is 192 by 192 with a clear background and the pen's own color", async () => {
    const { canvas } = await pictureOf([[0.2, 0.5], [0.8, 0.5]]);
    expect([canvas.width, canvas.height]).toEqual([192, 192]);
    expect(colorAt(canvas, 0.5, 0.5)).toEqual(brown);
    expect(colorAt(canvas, 0.5, 0.2)).toEqual(clear);
  });

  it("scales the ink to touch two opposite edges, whole and in the middle", async () => {
    // 0.6 long and 0.05 wide, with its round ends: 0.65 by 0.05.
    const { x, y } = await pictureOf([[0.1, 0.2], [0.7, 0.2]]);
    expect(x).toEqual([0, 191]);
    const width = (192 * 0.05) / 0.65;
    expect(y[1]! - y[0]! + 1).toBeGreaterThan(width - 2);
    expect(y[1]! - y[0]! + 1).toBeLessThan(width + 2);
    expect(Math.abs(y[0]! + y[1]! - 191)).toBeLessThanOrEqual(1);
  });

  it("keeps a dot a dot", async () => {
    // A twentieth of the paper, scaled as if it were a quarter: a fifth of the picture.
    const { x, y } = await pictureOf([[0.9, 0.9]]);
    for (const [from, to] of [x, y]) {
      expect(to! - from! + 1).toBeGreaterThanOrEqual(37);
      expect(to! - from! + 1).toBeLessThanOrEqual(39);
      expect(Math.abs(from! + to! - 191)).toBeLessThanOrEqual(1);
    }
  });

  it("leaves out ink past the paper's edge", async () => {
    // From the middle to well past the right edge: what is on the paper is 0.525 wide.
    const { x, y } = await pictureOf([[0.5, 0.5], [1.5, 0.5]]);
    expect(x).toEqual([0, 191]);
    const width = (192 * 0.05) / 0.525;
    expect(Math.abs(y[1]! - y[0]! + 1 - width)).toBeLessThan(2);
  });

  it("measures only the ink that is on the paper", () => {
    expect(inkBox([])).toBeUndefined();
    // Out through the right edge at a slant: the paper's corner stays empty.
    const box = inkBox([{ color: "#000000", points: [{ x: 0.9, y: 0.5 }, { x: 1.9, y: 1.5 }] }])!;
    expect(box.right).toBe(1);
    expect(box.bottom).toBeCloseTo(0.6 + Math.SQRT2 / 40, 3);
  });

  it.each([
    ["right", [0.5, 0.5], [1.1, 0.5], { left: 0.475, top: 0.475, right: 1, bottom: 0.525 }],
    ["left", [0.5, 0.5], [-0.1, 0.5], { left: 0, top: 0.475, right: 0.525, bottom: 0.525 }],
    ["bottom", [0.5, 0.5], [0.5, 1.1], { left: 0.475, top: 0.475, right: 0.525, bottom: 1 }],
    ["top", [0.5, 0.5], [0.5, -0.1], { left: 0.475, top: 0, right: 0.525, bottom: 0.525 }],
  ] as const)("keeps a line's round end and full width when it runs off the %s", (_, [x, y], [toX, toY], expected) => {
    const box = inkBox([{ color: "#000000", points: [{ x, y }, { x: toX, y: toY }] }])!;
    for (const side of ["left", "top", "right", "bottom"] as const) expect(box[side]).toBeCloseTo(expected[side], 7);
  });
});

describe("DrawingPad layout", () => {
  it("is square and as wide as its place, up to 480", async () => {
    const { host } = await mount(<DrawingPad label="Draw" />, { width: "300px" });
    expect([paper().offsetWidth, paper().offsetHeight]).toEqual([300, 300]);
    host.style.width = "900px";
    await expect.poll(() => [paper().offsetWidth, paper().offsetHeight, paper().width]).toEqual([480, 480, Math.round(480 * devicePixelRatio)]);
  });

  it("scales the drawing with the paper", async () => {
    const { host } = await mount(<DrawingPad label="Draw" defaultDrawing={line} />, { width: "480px" });
    host.style.width = "240px";
    await expect.poll(() => paper().width).toBe(Math.round(240 * devicePixelRatio));
    expect(colorAt(paper(), 0.5, 0.5)).toEqual(brown);
    expect(colorAt(paper(), 0.5, 0.56)).toEqual(clear);
  });

  it("fills a place with the largest paper that leaves room for the rest, never under 200", async () => {
    const { host } = await mount(<DrawingPad label="Draw" fill />, { width: "600px", height: "600px" });
    const pad = host.firstElementChild as HTMLElement;
    expect(pad.offsetHeight).toBe(600);
    expect(pad.scrollHeight).toBe(600);
    const actions = host.querySelector<HTMLElement>("[data-slot=drawing-pad-actions]")!;
    expect(Math.round(actions.getBoundingClientRect().bottom - pad.getBoundingClientRect().top)).toBe(600);
    expect(paper().offsetHeight).toBe(paper().offsetWidth);
    expect(paper().offsetHeight).toBeGreaterThan(400);

    Object.assign(host.style, { width: "300px", height: "800px" });
    expect([paper().offsetWidth, paper().offsetHeight]).toEqual([300, 300]);
    Object.assign(host.style, { width: "300px", height: "220px" });
    expect([paper().offsetWidth, paper().offsetHeight]).toEqual([200, 200]);
    expect(pad.offsetHeight).toBeGreaterThan(220);
  });

  it("puts pens on a second row, whole, when they don't fit", async () => {
    await mount(<DrawingPad label="Draw" />, { width: "240px" });
    const boxes = [...document.querySelectorAll("[data-ouro-part=pen]")].map((pen) => pen.getBoundingClientRect());
    expect(boxes.every(({ width, height }) => width === 44 && height === 44)).toBe(true);
    expect(new Set(boxes.map(({ top }) => top)).size).toBe(2);
  });
});
