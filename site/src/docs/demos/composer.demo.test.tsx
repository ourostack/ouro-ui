import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import axe from "axe-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { preloadRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import ComposerDemo from "./composer.demo";

let root: Root;
let host: HTMLDivElement;

beforeAll(() => preloadRichEditor());

async function render(width = "480px") {
  host = document.body.appendChild(document.createElement("div"));
  host.style.width = width;
  root = createRoot(host);
  await act(async () => root.render(<ComposerDemo />));
  await expect.poll(() => host.querySelector("[data-ouro-composer-editor]")).not.toBeNull();
}

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("ComposerDemo", () => {
  it("names the writing mode and reveals its formatting and send-key guidance", async () => {
    await render("320px");
    const toggle = page.getByRole("button", { name: "Long compose", exact: true });
    await userEvent.click(toggle);
    await expect.element(page.getByRole("toolbar", { name: "Message formatting" })).toBeVisible();
    expect(toggle.element().getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector("[data-ouro-composer-send-hint]")?.textContent).toContain("to preview");
    await userEvent.click(toggle);
    expect(toggle.element().getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps example recovery beside its hint without adding its action to the editor description", async () => {
    await render("320px");
    const editor = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await userEvent.fill(editor, "A little light");
    const restore = page.getByRole("button", { name: "Restore example", exact: true }).element();
    const descriptions = (editor.getAttribute("aria-describedby") ?? "").split(/\s+/).map((id) => document.getElementById(id)).filter((node) => node !== null);
    const hint = descriptions.find((node) => node.textContent === "Type @ for people.")!;
    expect(hint).toBeDefined();
    expect(descriptions.map((node) => node.textContent).join(" ")).not.toContain("Restore example");
    const hintBox = hint.getBoundingClientRect();
    const restoreBox = restore.getBoundingClientRect();
    expect(Math.abs(hintBox.top + hintBox.height / 2 - restoreBox.top - restoreBox.height / 2)).toBeLessThanOrEqual(1);
  });

  it("returns an emptied resized draft to its compact height", async () => {
    await render("320px");
    const editor = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
    await expect.poll(() => host.querySelector("[data-ouro-moving]")).toBeNull();
    await userEvent.click(editor);
    const mod = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "Meta" : "Control";
    await userEvent.keyboard(`{${mod}>}a{/${mod}}{Backspace}`);
    await expect.poll(() => host.querySelector("[data-ouro-composer-placeholder]")).not.toBeNull();
    const placeholder = host.querySelector<HTMLElement>("[data-ouro-composer-placeholder]")!;
    const words = document.createRange();
    words.selectNodeContents(placeholder);
    expect(words.getClientRects()).toHaveLength(1);
    const compact = frame.getBoundingClientRect().height;
    await userEvent.fill(editor, "A little light");
    await act(async () => host.querySelector<HTMLElement>('[data-ouro-part="resize-edge"]')!.focus());
    await userEvent.keyboard("{End}");
    await expect.poll(() => frame.getBoundingClientRect().height).toBeGreaterThan(compact);
    await userEvent.click(editor);
    await userEvent.keyboard(`{${mod}>}a{/${mod}}{Backspace}`);
    await expect.poll(() => editor.textContent).toBe("");
    await expect.poll(() => frame.getBoundingClientRect().height).toBe(compact);
  });

  it("previews the sent invitation and returns to the same draft for editing", async () => {
    await render();
    const editor = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const before = editor.textContent;
    const mentionWeight = getComputedStyle(editor.querySelector("[data-ouro-mention]")!).fontWeight;
    await userEvent.click(page.getByRole("button", { name: "Preview", exact: true }));
    await expect.poll(() => host.querySelector('article, [role="article"]')).not.toBeNull();
    const preview = host.querySelector<HTMLElement>('article, [role="article"]')!;
    expect(preview.querySelector('[data-ouro="skeleton"]')).toBeNull();
    expect(preview.querySelector('[role="status"]')).toBeNull();
    await expect.poll(() => preview.querySelector("strong")?.textContent).toBe("Friday at six?");
    expect(preview.querySelector("ol li")?.textContent).toBe("Bring bread.");
    expect(preview.querySelector('a[href="https://www.timeanddate.com/sun/"]')).not.toBeNull();
    const mention = preview.querySelector<HTMLElement>("[data-ouro-mention]")!;
    expect(mention?.textContent).toBe("Noor");
    expect(getComputedStyle(mention).fontWeight).toBe(mentionWeight);
    expect(getComputedStyle(mention).fontSize).toBe(getComputedStyle(mention.parentElement!).fontSize);
    expect((await axe.run(preview, { runOnly: ["color-contrast"] })).violations).toEqual([]);
    await userEvent.click(page.getByRole("button", { name: "Back to draft", exact: true }));
    expect(editor.checkVisibility()).toBe(true);
    expect(editor.textContent).toBe(before);
    expect(document.activeElement).toBe(editor);
  });
});
