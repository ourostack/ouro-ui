import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { EmojiPicker, type EmojiPickerCategory } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { rotate } from "@/registry/ouro/lib/ouro/testing/rotate";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

const categories: EmojiPickerCategory[] = [
  {
    label: "People",
    emoji: [
      { emoji: "👍", name: "thumbs up", skinTones: true },
      { emoji: "👋", name: "waving hand", skinTones: true },
    ],
  },
  { label: "Food", emoji: [{ emoji: "☕", name: "hot beverage" }] },
];

let root: Root | undefined;
const nodes: Element[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => root?.unmount());
  for (const node of nodes.splice(0)) node.remove();
  await rotate(390, 844);
});

describe("EmojiPicker on a phone", () => {
  it("keeps an emoji row usable in a short landscape sheet", async () => {
    const onSelect = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const people = Array.from({ length: 16 }, (_, index) => ({ emoji: "👍", name: `hand ${index}`, skinTones: true }));
    const food = [{ emoji: "☕", name: "coffee" }];
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji: people }, { label: "Food", emoji: food }]} quick={people.slice(0, 8)} trigger={<Button>React</Button>} onSelect={onSelect} />));
    await userEvent.click(host.querySelector("button")!);
    const cell = () => document.querySelector<HTMLElement>('[data-ouro-part="emoji"]');
    await expect.poll(cell).not.toBeNull();
    await rotate(568, 320);
    const sheet = cell()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const scroller = cell()!.closest<HTMLElement>(".overflow-y-auto")!;
    const grid = cell()!.closest<HTMLElement>('[role="grid"]')!;
    const heading = document.getElementById(grid.getAttribute("aria-labelledby")!)!;
    await expect.poll(() => scroller.clientHeight).toBeGreaterThanOrEqual(heading.offsetHeight + cell()!.offsetHeight);
    const sheetContent = sheet.querySelector<HTMLElement>("[data-ouro-sheet-content]")!;
    const panel = sheet.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
    // The panel measures the short screen a frame after the turn. Focus in that frame scrolls the tall panel, and the
    // shrunken one then rests a few pixels too far down; a cell focused before the turn is scrolled to again.
    await expect.poll(() => parseFloat(panel.style.maxHeight)).toBeLessThanOrEqual(sheetContent.clientHeight);
    await act(async () => cell()!.focus());
    const box = cell()!.getBoundingClientRect();
    const clip = scroller.getBoundingClientRect();
    const search = sheet.querySelector<HTMLInputElement>('input[type="search"]')!;
    const searchBox = search.closest<HTMLElement>("[data-ouro-input-group]")!;
    expect(box.top).toBeGreaterThanOrEqual(clip.top + heading.offsetHeight);
    expect(box.bottom).toBeLessThanOrEqual(clip.bottom);
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(searchBox.getBoundingClientRect().top).toBeGreaterThanOrEqual(sheetContent.getBoundingClientRect().top);
    const preview = sheet.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"]')!;
    expect(preview.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    const tone = sheet.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!;
    await userEvent.keyboard("{ArrowDown}");
    await act(async () => tone.focus({ focusVisible: true } as FocusOptions));
    const toneStyle = getComputedStyle(tone);
    const toneRing = parseFloat(toneStyle.outlineWidth) + parseFloat(toneStyle.outlineOffset);
    expect(toneRing).toBeGreaterThan(0);
    expect(tone.getBoundingClientRect().bottom + toneRing).toBeLessThanOrEqual(sheetContent.getBoundingClientRect().bottom);
    const spacing = document.createElement("span");
    spacing.style.cssText = "display:inline-block;width:calc(var(--spacing) * 0.5)";
    sheet.append(spacing);
    const minimum = spacing.getBoundingClientRect().width;
    spacing.remove();
    expect(tone.getBoundingClientRect().top - toneRing - scroller.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(minimum);
    await act(async () => search.focus({ focusVisible: true } as FocusOptions));
    const searchStyle = getComputedStyle(searchBox);
    const searchRing = parseFloat(searchStyle.outlineWidth) + parseFloat(searchStyle.outlineOffset);
    expect(searchRing).toBeGreaterThan(0);
    expect(searchBox.getBoundingClientRect().top - searchRing).toBeGreaterThanOrEqual(sheetContent.getBoundingClientRect().top);
    await commands.tap('[data-ouro-part="emoji"][data-cell="0"]');
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("keeps a long-named emoji under a finger through a short-landscape tap", async () => {
    await rotate(568, 320);
    const onSelect = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const people = Array.from({ length: 16 }, (_, index) => ({
      emoji: index === 1 ? "👋" : "👍",
      name: index === 1 ? "a long emoji name that wraps over several lines on this phone" : `hand ${index}`,
      skinTones: true,
    }));
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji: people }]} quick={people.slice(0, 8)} trigger={<Button>React</Button>} onSelect={onSelect} />));
    await userEvent.click(host.querySelector("button")!);
    const cell = () => document.querySelector<HTMLElement>('[data-ouro-part="emoji"][data-cell="1"]');
    await expect.poll(cell).not.toBeNull();
    const sheet = cell()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const first = document.querySelector<HTMLElement>('[data-ouro-part="emoji"][data-cell="0"]')!;
    await act(async () => first.focus());
    const before = cell()!.getBoundingClientRect();
    const x = (before.left + before.right) / 2;
    const y = (before.top + before.bottom) / 2;
    expect(document.elementFromPoint(x, y)?.closest('[data-ouro-part="emoji"]')).toBe(cell());
    try {
      await commands.touchStep({ type: "touchStart", x, y });
      await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
      const during = cell()!.getBoundingClientRect();
      expect(during.top).toBe(before.top);
      expect(during.left).toBe(before.left);
      expect(document.elementFromPoint(x, y)?.closest('[data-ouro-part="emoji"]')).toBe(cell());
    } finally {
      await commands.touchStep({ type: "touchEnd" });
    }
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ emoji: "👋" }), expect.anything());
  });

  it.each(["few", "many"] as const)("keeps the %s-emoji sheet stable when a focused name wraps", async (size) => {
    await rotate(320, 568);
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = Array.from({ length: size === "few" ? 2 : 30 }, (_, index) => ({
      emoji: "👍",
      name: index === (size === "few" ? 1 : 29) ? "a long emoji name that wraps over several lines on this phone" : `hand ${index}`,
      skinTones: true,
    }));
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji }]} quick={size === "many" ? emoji.slice(0, 8) : undefined} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cells = () => [...document.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
    await expect.poll(() => cells().length).toBe(emoji.length);
    const sheet = cells()[0]!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const scroller = cells()[0]!.closest<HTMLElement>(".overflow-y-auto")!;
    const before = { height: scroller.getBoundingClientRect().height, top: sheet.getBoundingClientRect().top };
    await act(async () => cells()[0]!.focus());
    const preview = sheet.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"]')!;
    const glyph = preview.firstElementChild!.getBoundingClientRect();
    const shortName = document.createRange();
    shortName.selectNodeContents(preview.lastElementChild!);
    const text = shortName.getBoundingClientRect();
    expect(Math.abs((glyph.top + glyph.bottom - text.top - text.bottom) / 2)).toBeLessThanOrEqual(2);
    expect(scroller.getBoundingClientRect().height).toBe(before.height);
    expect(sheet.getBoundingClientRect().top).toBe(before.top);
    await act(async () => cells().at(-1)!.focus());
    const name = sheet.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"] > span:last-child')!;
    expect((name.firstElementChild as HTMLElement).getBoundingClientRect().height).toBeGreaterThan(parseFloat(getComputedStyle(name).lineHeight) * 2);
    expect(scroller.getBoundingClientRect().height).toBe(before.height);
    expect(sheet.getBoundingClientRect().top).toBe(before.top);
    const cell = cells().at(-1)!.getBoundingClientRect();
    const clip = scroller.getBoundingClientRect();
    expect(cell.top).toBeGreaterThanOrEqual(clip.top);
    expect(cell.bottom).toBeLessThanOrEqual(clip.bottom);
    expect(cell.bottom).toBeLessThanOrEqual(window.innerHeight);
  });

  it.each(["small", "many"] as const)("keeps %s tones and the sheet in place at 320px", async (size) => {
    await rotate(320, 568);
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const people = Array.from({ length: size === "small" ? 2 : 24 }, (_, index) => ({
      emoji: "👍", name: `hand ${index}`, skinTones: true,
    }));
    const food = Array.from({ length: 24 }, (_, index) => ({ emoji: "🍕", name: `pizza ${index}` }));
    const choices = [{ label: "People", emoji: people }, ...(size === "many" ? [{ label: "Food", emoji: food }] : [])];
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={choices} quick={size === "many" ? people.slice(0, 8) : undefined} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = () => document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]');
    await expect.poll(() => panel()?.closest('[data-ouro="sheet"]')).toBeTruthy();
    const sheet = panel()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const search = panel()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    const scroller = panel()!.querySelector<HTMLElement>('[data-ouro-part="emoji"]')!.closest<HTMLElement>(".overflow-y-auto")!;
    const before = { search: search.getBoundingClientRect().top, height: scroller.getBoundingClientRect().height };
    if (size === "many") {
      expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
      expect(getComputedStyle(scroller).borderBottomStyle).toBe("solid");
      expect(parseFloat(getComputedStyle(scroller).borderBottomWidth)).toBeGreaterThan(0);
      expect(getComputedStyle(scroller).borderBottomColor).not.toBe(getComputedStyle(scroller).backgroundColor);
    }
    expect(panel()!.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    await userEvent.click(panel()!.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!);
    expect(search.getBoundingClientRect().top).toBe(before.search);
    expect(scroller.getBoundingClientRect().height).toBe(before.height);
    expect(panel()!.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    const controls = [...panel()!.querySelectorAll<HTMLElement>('[data-ouro-part="tone"], [data-ouro-part="skin-tone"]')].map((element) => element.getBoundingClientRect());
    for (const [index, box] of controls.entries()) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
      if (index > 0) expect(box.left).toBeGreaterThanOrEqual(controls[index - 1]!.right);
    }
    const selected = panel()!.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')!;
    const selectedRing = selected.querySelector<HTMLElement>('[data-slot="emoji-picker-tone-ring"]') ?? selected;
    expect(parseFloat(getComputedStyle(selectedRing).borderLeftWidth)).toBeGreaterThan(0);
    expect(selectedRing.getBoundingClientRect().left - sheet.getBoundingClientRect().left).toBeGreaterThanOrEqual(8);
    await userEvent.click(panel()!.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!);
    expect(panel()!.querySelector('[role="radiogroup"]')).toBeNull();
  });

  it("fits separate touch targets in a narrow sheet and navigates its actual rows", async () => {
    await rotate(320, 568);
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = Array.from({ length: 24 }, (_, index) => ({ emoji: "😀", name: `face ${index}` }));
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji }]} quick={emoji.slice(0, 8)} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = () => document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]');
    await expect.poll(() => panel()?.closest('[data-ouro="sheet"]')).toBeTruthy();
    const sheet = panel()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const cells = [...panel()!.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
    const scroller = cells[0]!.closest<HTMLElement>(".overflow-y-auto")!;
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
    const rows = [...panel()!.querySelectorAll<HTMLElement>('[role="row"]')];
    expect(rows[0]!.querySelectorAll('[data-ouro-part="emoji"]')).toHaveLength(6);
    for (const row of rows) {
      const boxes = [...row.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')].map((cell) => cell.getBoundingClientRect());
      for (let index = 1; index < boxes.length; index++) expect(boxes[index]!.left).toBeGreaterThanOrEqual(boxes[index - 1]!.right);
    }
    cells[0]!.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(cells[6]);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(cells[11]);
    const quick = [...panel()!.querySelectorAll<HTMLElement>('[data-ouro-part="quick"]')].map((cell) => cell.getBoundingClientRect());
    for (let index = 1; index < 6; index++) expect(quick[index]!.left).toBeGreaterThanOrEqual(quick[index - 1]!.right);
    for (let index = 0; index < 6; index++) expect(Math.abs(quick[index]!.left - cells[index]!.getBoundingClientRect().left)).toBeLessThanOrEqual(1);
    expect(quick[6]!.top).toBeGreaterThan(quick[5]!.top);
    await rotate(390, 844);
    await expect.poll(() => panel()!.querySelector('[role="row"]')!.querySelectorAll('[data-ouro-part="emoji"]').length).toBe(7);
    const resized = [...panel()!.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
    expect(document.activeElement).toBe(resized[11]);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(resized[7]);
  });

  it("keeps a full emoji target below a wrapped category heading", async () => {
    await rotate(320, 568);
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = [{ emoji: "😀", name: "face" }];
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "A category heading long enough to wrap onto another line", emoji }]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cell = () => document.querySelector<HTMLElement>('[data-ouro-part="emoji"]');
    await expect.poll(cell).not.toBeNull();
    const scroller = cell()!.closest<HTMLElement>(".overflow-y-auto")!;
    const grid = cell()!.closest<HTMLElement>('[role="grid"]')!;
    const heading = document.getElementById(grid.getAttribute("aria-labelledby")!)!;
    await act(async () => cell()!.focus());
    const box = cell()!.getBoundingClientRect();
    expect(heading.getBoundingClientRect().height).toBeGreaterThan(24);
    expect(box.top).toBeGreaterThanOrEqual(heading.getBoundingClientRect().bottom);
    expect(box.bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
  });

  it("shows a focused emoji's full name beside the tone control on a phone", async () => {
    await rotate(320, 568);
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const name = "a very long emoji name that needs more than one line";
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji: [{ emoji: "👍", name, skinTones: true }] }]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cell = () => document.querySelector<HTMLElement>('[data-ouro-part="emoji"]');
    await expect.poll(cell).not.toBeNull();
    await act(async () => cell()!.focus());
    const preview = document.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"]')!;
    const text = preview.lastElementChild as HTMLElement;
    expect(text.textContent).toBe(name);
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
    expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
    expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(preview.getBoundingClientRect().right);
  });

  it("lets a finger scroll an exceptionally long emoji name", async () => {
    await rotate(320, 568);
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const name = "an exceptionally long emoji name ".repeat(20);
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji: [{ emoji: "👍", name, skinTones: true }, { emoji: "👋", name: `${name} next`, skinTones: true }] }]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cell = () => document.querySelector<HTMLElement>('[data-ouro-part="emoji"]');
    await expect.poll(cell).not.toBeNull();
    const sheet = cell()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    await act(async () => cell()!.focus());
    const text = document.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"] > span:last-child')!;
    expect(text.scrollHeight).toBeGreaterThan(text.clientHeight);
    const box = text.getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(text.contains(document.elementFromPoint((box.left + box.right) / 2, box.bottom - 8))).toBe(true);
    await commands.touchDrag({ from: [(box.left + box.right) / 2, box.bottom - 8], to: [(box.left + box.right) / 2, box.top + 8], steps: 8, durationMs: 300 });
    await expect.poll(() => text.scrollTop).toBeGreaterThan(0);
    const next = document.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')[1]!;
    await act(async () => next.focus());
    const nextText = document.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"] > span:last-child')!;
    expect(nextText.scrollTop).toBe(0);
  });

  it("keeps the focused preview and search visible after rotating to short landscape", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = Array.from({ length: 24 }, (_, index) => ({ emoji: "👍", name: `hand ${index}`, skinTones: true }));
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji }, { label: "Food", emoji: [{ emoji: "☕", name: "coffee" }] }]} quick={emoji.slice(0, 8)} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cell = () => document.querySelector<HTMLElement>('[data-ouro-part="emoji"]');
    await expect.poll(cell).not.toBeNull();
    const sheet = cell()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    await act(async () => cell()!.focus());
    await rotate(568, 320);
    const preview = sheet.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"]')!;
    const content = sheet.querySelector<HTMLElement>("[data-ouro-sheet-content]")!;
    const search = sheet.querySelector<HTMLInputElement>('input[type="search"]')!.closest<HTMLElement>("[data-ouro-input-group]")!;
    await expect.poll(() => preview.getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
    await expect.poll(() => (document.activeElement as HTMLElement | null)?.dataset["ouroPart"]).toBe("emoji");
    expect(preview.textContent).toContain("hand 0");
    expect(search.getBoundingClientRect().top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);
  });

  it("uses the available space for a longer preview in a taller landscape sheet", async () => {
    await rotate(568, 390);
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const name = "a longer name for this emoji ".repeat(4);
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji: [{ emoji: "👍", name, skinTones: true }] }]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cell = () => document.querySelector<HTMLElement>('[data-ouro-part="emoji"]');
    await expect.poll(cell).not.toBeNull();
    await act(async () => cell()!.focus());
    const text = document.querySelector<HTMLElement>('[data-slot="emoji-picker-preview"] > span:last-child')!;
    const line = parseFloat(getComputedStyle(text).lineHeight);
    expect((text.firstElementChild as HTMLElement).getBoundingClientRect().height).toBeGreaterThan(line * 2);
    expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
  });

  it("follows the focused emoji's new column after a rotation", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = Array.from({ length: 60 }, (_, index) => ({ emoji: "😀", name: `face ${index}` }));
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji }]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cells = () => [...document.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
    await expect.poll(() => cells().length).toBe(60);
    await expect.poll(() => document.querySelector('[role="row"]')!.querySelectorAll('[data-ouro-part="emoji"]').length).toBe(7);
    cells()[4]!.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(cells()[11]);
    await rotate(320, 568);
    await expect.poll(() => document.querySelector('[role="row"]')!.querySelectorAll('[data-ouro-part="emoji"]').length).toBe(6);
    expect(document.activeElement).toBe(cells()[11]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(cells()[17]);
  });

  it("keeps a focused emoji visible when rotation moves it to another row", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = Array.from({ length: 80 }, (_, index) => ({ emoji: "😀", name: `face ${index}` }));
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji }]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const cells = () => [...document.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
    await expect.poll(() => cells().length).toBe(80);
    await expect.poll(() => document.querySelector('[role="row"]')!.querySelectorAll('[data-ouro-part="emoji"]').length).toBe(7);
    await act(async () => cells()[36]!.focus());
    await rotate(320, 568);
    await expect.poll(() => document.querySelector('[role="row"]')!.querySelectorAll('[data-ouro-part="emoji"]').length).toBe(6);
    const focused = cells()[36]!;
    expect(document.activeElement).toBe(focused);
    const scroller = focused.closest<HTMLElement>(".overflow-y-auto")!;
    const grid = focused.closest<HTMLElement>('[role="grid"]')!;
    const heading = document.getElementById(grid.getAttribute("aria-labelledby")!)!;
    expect(focused.getBoundingClientRect().top).toBeGreaterThanOrEqual(heading.getBoundingClientRect().bottom);
    expect(focused.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
  });

  it("draws each emoji once when the sheet first measures its columns", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = Array.from({ length: 80 }, (_, index) => ({ emoji: "😀", name: `face ${index}` }));
    const draw = vi.fn((item: { emoji: string }) => item.emoji);
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", icon: <span />, emoji }]} renderEmoji={draw} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    await expect.poll(() => document.querySelectorAll('[data-ouro-part="emoji"]').length).toBe(80);
    await expect.poll(() => document.querySelector('[role="row"]')!.querySelectorAll('[data-ouro-part="emoji"]').length).toBe(7);
    expect(draw).toHaveBeenCalledTimes(emoji.length);
  });

  it("does not scroll a one-row grid when the tone divider appears", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[categories[0]!]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = () => document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]');
    await expect.poll(() => panel()?.closest('[data-ouro="sheet"]')).toBeTruthy();
    const sheet = panel()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const scroller = panel()!.querySelector<HTMLElement>('[data-ouro-part="emoji"]')!.closest<HTMLElement>(".overflow-y-auto")!;
    expect(scroller.scrollHeight).toBeLessThanOrEqual(scroller.clientHeight);
    await userEvent.click(panel()!.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!);
    expect(scroller.scrollHeight).toBeLessThanOrEqual(scroller.clientHeight);
  });

  it("keeps the visible emoji rows and search in place while choosing a tone", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const emoji = [categories[0]!.emoji[0]!, ...Array.from({ length: 23 }, (_, index) => ({ emoji: "😀", name: `face ${index}` }))];
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={[{ label: "People", emoji }]} trigger={<Button>React</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = () => document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]');
    await expect.poll(() => panel()?.closest('[data-ouro="sheet"]')).toBeTruthy();
    const sheet = panel()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const cells = [...panel()!.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
    const scroller = cells[0]!.closest<HTMLElement>(".overflow-y-auto")!;
    const search = panel()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    const before = { height: scroller.getBoundingClientRect().height, search: search.getBoundingClientRect().top };
    expect(cells[23]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
    await userEvent.click(panel()!.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!);
    expect(scroller.getBoundingClientRect().height).toBe(before.height);
    expect(search.getBoundingClientRect().top).toBe(before.search);
    expect(cells[23]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
  });

  it("keeps the skin tone button tappable at its edge when its size token is compact", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    document.body.style.setProperty("--ouro-size-11", "32px");
    try {
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={categories} presentation="popover" trigger={<Button>React</Button>} onSelect={() => {}} />));
      await userEvent.click(host.querySelector("button")!);
      const tone = () => document.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]');
      await expect.poll(tone).not.toBeNull();
      const popover = tone()!.closest<HTMLElement>('[data-ouro="popover"]')!;
      await expect.poll(() => !popover.hasAttribute("data-starting-style") && popover.getAnimations({ subtree: true }).length === 0).toBe(true);
      const rect = tone()!.getBoundingClientRect();
      expect(rect.height).toBeGreaterThanOrEqual(44);
      expect(rect.width).toBeGreaterThanOrEqual(44);
      const x = rect.left + rect.width / 2;
      const y = rect.top + 2;
      expect(document.elementFromPoint(x, y)?.closest('[data-ouro-part="skin-tone"]')).toBe(tone());
      try {
        await commands.touchStep({ type: "touchStart", x, y });
      } finally {
        await commands.touchStep({ type: "touchEnd" });
      }
      await expect.poll(() => document.querySelectorAll('[data-ouro-part="tone"]').length).toBe(6);
      const expanded = tone()!.getBoundingClientRect();
      expect(expanded.height).toBeGreaterThanOrEqual(44);
      expect(expanded.width).toBeGreaterThanOrEqual(44);
    } finally {
      document.body.style.removeProperty("--ouro-size-11");
    }
  });

  it("keeps each emoji, category and tone 44px to a finger at a compact --spacing", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={categories} quick={[categories[0]!.emoji[0]!]} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = () => document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]');
    await expect.poll(() => panel()?.closest('[data-ouro="sheet"]')).toBeTruthy();
    const sheet = panel()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    await userEvent.click(panel()!.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!);
    const sizes = () => ["emoji", "category", "tone"].map((part) => [...panel()!.querySelectorAll<HTMLElement>(`[data-ouro-part="${part}"]`)].map((element) => element.getBoundingClientRect().height));
    expect(sizes()).toEqual([[44, 44, 44], [44, 44], [44, 44, 44, 44, 44, 44]]);
    document.body.style.setProperty("--spacing", "0.2rem");
    try {
      expect(sizes()).toEqual([[44, 44, 44], [44, 44], [44, 44, 44, 44, 44, 44]]);
    } finally {
      document.body.style.removeProperty("--spacing");
    }
  });

  it("is a bottom sheet whose emoji, categories and tones are 44px touch targets, and a tap chooses", async () => {
    const onSelect = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    await act(async () =>
      root!.render(<EmojiPicker label="Add a reaction" categories={categories} quick={[categories[0]!.emoji[0]!]} trigger={<Button aria-label="React">+</Button>} onSelect={onSelect} />),
    );
    await userEvent.click(host.querySelector("button")!);
    const panel = () => document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]');
    await expect.poll(() => panel()?.closest('[data-ouro="sheet"]')).toBeTruthy();
    // The sheet slides in with a transform, which a bounding box measures; wait until it settles.
    const sheet = panel()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const sizes = (part: string) => [...panel()!.querySelectorAll<HTMLElement>(`[data-ouro-part="${part}"]`)].map((element) => element.getBoundingClientRect().height);
    expect(sizes("emoji")).toEqual([44, 44, 44]);
    expect(sizes("quick")).toEqual([44]);
    expect(sizes("category")).toEqual([44, 44]);
    expect(sizes("skin-tone")[0]).toBeGreaterThanOrEqual(44);
    const tone = panel()!.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!;
    const search = panel()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    const top = search.getBoundingClientRect().top;
    expect(tone.textContent).toContain("Skin tone");
    await userEvent.click(tone);
    expect(search.getBoundingClientRect().top).toBe(top);
    expect(sizes("tone")).toEqual([44, 44, 44, 44, 44, 44]);
    const scroller = panel()!.querySelector<HTMLElement>('[data-ouro-part="emoji"]')!.closest<HTMLElement>(".overflow-y-auto")!;
    expect(scroller.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(panel()!.querySelectorAll<HTMLElement>('[data-ouro-part="tone"]')[2]!);
    await userEvent.click(panel()!.querySelector<HTMLElement>('[aria-label="waving hand"]')!);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ emoji: "👋🏼", skinTone: "medium-light" }), expect.anything());
  });

  it("keeps its search field where it is as the first letter is typed, though the sheet is held at its foot", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={categories} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = () => document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]');
    await expect.poll(() => panel()?.closest('[data-ouro="sheet"]')).toBeTruthy();
    const sheet = panel()!.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
    const search = panel()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    const emoji = panel()!.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]');
    const scroller = emoji[0]!.closest<HTMLElement>(".overflow-y-auto")!;
    expect(scroller.getBoundingClientRect().bottom - emoji[emoji.length - 1]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(4.1);
    const place = () => ({ sheet: sheet.getBoundingClientRect().top, search: search.getBoundingClientRect().top });
    const before = place();
    // It lost the category bar's height on the first letter, and with it the bar's 57px of the screen (ourostack/ouro-ui#696).
    await userEvent.type(search, "w");
    expect(panel()!.querySelectorAll('[data-ouro-part="category"]')).toHaveLength(0);
    expect(place()).toEqual(before);
  });
});
