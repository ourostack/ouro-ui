import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";
import { OtpField } from "@/registry/ouro/components/ouro/otp-field/otp-field";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// A field's editor keeps its whole line, so the descenders of g, j, p, q and y are drawn, not cut flat at the baseline by a
// text trim. A button's label stays trimmed. Repository-only: it spans the theme and the components.

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

async function mount(node: React.ReactNode): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  await act(async () => createRoot(host).render(node));
  return host;
}

function trimOf(element: Element): string {
  const style = getComputedStyle(element) as CSSStyleDeclaration & { textBoxTrim?: string };
  return style.getPropertyValue("text-box-trim") || style.textBoxTrim || "none";
}

const SIZE = 20;
const INK = `${SIZE}px system-ui, sans-serif`;

/** The ink of what the field shows: its tallest and lowest dark rows, in CSS pixels from the top of the field's picture. */
async function inkOf(input: HTMLInputElement): Promise<{ top: number; bottom: number }> {
  input.style.cssText = `border:0;outline:0;margin:0;padding:10px;height:56px;box-sizing:border-box;width:160px;background:#fff;color:#000;font:${INK};letter-spacing:0`;
  input.blur();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const image = new Image();
  image.src = `data:image/png;base64,${await page.screenshot({ save: false, element: input, animations: "disabled", caret: "hide" })}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  const scale = image.naturalHeight / input.getBoundingClientRect().height;
  let top = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4]! < 128) {
        if (top < 0) top = y;
        bottom = y;
      }
    }
  }
  return { top: top / scale, bottom: (bottom + 1) / scale };
}

/** What the text's ink spans from its top to its lowest descender, from the font itself. */
function inkSpan(text: string): number {
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = INK;
  const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = context.measureText(text);
  return ascent + descent;
}

async function expectWhole(input: HTMLInputElement, text: string): Promise<void> {
  const { top, bottom } = await inkOf(input);
  expect(bottom - top).toBeGreaterThanOrEqual(inkSpan(text) - 1);
}

describe("a field's descenders", () => {
  it("are drawn to their full depth in a TextField", async () => {
    const host = await mount(<TextField label="Name" />);
    const input = host.querySelector("input")!;
    await userEvent.type(input, "Jgpqy");
    await expectWhole(input, "Jgpqy");
  });

  it("are drawn to their full depth in a Combobox's search input", async () => {
    const host = await mount(<Combobox label="Herbs" items={["Basil", "Mint"]} />);
    const input = host.querySelector<HTMLInputElement>('input[data-ouro-part="input"]')!;
    await userEvent.type(input, "Jgpqy");
    await expectWhole(input, "Jgpqy");
  });

  it("are not trimmed in an OtpField's slot", async () => {
    const host = await mount(<OtpField label="Code" length={4} />);
    const slot = host.querySelector<HTMLInputElement>('input[data-ouro-part="slot"]')!;
    expect(CSS.supports("text-box", "trim-both cap alphabetic") ? trimOf(slot) : "none").toBe("none");
  });

  it("keep a button label trimmed to its cap height", () => {
    const label = document.createElement("span");
    label.dataset.slot = "button-label";
    document.body.append(label);
    hosts.push(label);
    expect(CSS.supports("text-box", "trim-both cap alphabetic") ? trimOf(label) : "trim-both").toBe("trim-both");
  });
});
