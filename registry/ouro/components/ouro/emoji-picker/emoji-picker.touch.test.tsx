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
});

describe("EmojiPicker on a phone", () => {
  it.each(["emoji", "quick"] as const)("shows a %s emoji's name while a finger rests on it", async (part) => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const onSelect = vi.fn();
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={categories} quick={[categories[0]!.emoji[0]!]} trigger={<Button aria-label="React">+</Button>} onSelect={onSelect} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
    const sheet = panel.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations().length === 0).toBe(true);
    const emoji = panel.querySelector<HTMLElement>(`[data-ouro-part="${part}"]`)!;
    const box = emoji.getBoundingClientRect();
    try {
      await commands.touchStep({ type: "touchStart", x: box.left + box.width / 2, y: box.top + box.height / 2 });
      await expect.poll(() => panel.querySelector('[data-slot="emoji-picker-preview"]')!.textContent).toContain("thumbs up");
    } finally {
      await commands.touchStep({ type: "touchEnd" });
    }
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: "thumbs up" }), expect.anything());
  });

  it("clears the preview when a finger scrolls instead of choosing", async () => {
    const many: EmojiPickerCategory[] = [{
      label: "Faces",
      emoji: Array.from({ length: 60 }, (_, index) => ({ emoji: "😀", name: `face ${index}` })),
    }];
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const onSelect = vi.fn();
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={many} trigger={<Button aria-label="React">+</Button>} onSelect={onSelect} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
    const sheet = panel.closest<HTMLElement>('[data-ouro="sheet"]')!;
    await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations().length === 0).toBe(true);
    const emoji = panel.querySelector<HTMLElement>('[data-ouro-part="emoji"]')!;
    const scroller = emoji.closest<HTMLElement>(".overflow-y-auto")!;
    const box = emoji.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    try {
      await commands.touchStep({ type: "touchStart", x, y });
      await expect.poll(() => panel.querySelector('[data-slot="emoji-picker-preview"]')!.textContent).toContain("face 0");
      await commands.touchStep({ type: "touchMove", x, y: y - 70 });
      await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
      expect(panel.querySelector('[data-slot="emoji-picker-preview"]')!.textContent).toBe("");
    } finally {
      await commands.touchStep({ type: "touchEnd" });
    }
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("names the expanded skin-tone setting on a wider phone", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={categories} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
    await userEvent.click(host.querySelector("button")!);
    const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
    await userEvent.click(panel.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!);
    const label = panel.querySelector<HTMLElement>('[data-slot="emoji-picker-tone-label"]')!;
    expect(label.innerText).toContain("Skin tone");
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  });

  it.each([320, 390])("keeps the emoji and quick targets distinct at %spx and moves between their visual rows", async (width) => {
    await rotate(width, 844);
    try {
      const many: EmojiPickerCategory[] = [{
        label: "Faces",
        emoji: ["😀", "😃", "😄", "😁", "😆", "😅", "😂", "🙂", "😉", "😊"].map((emoji, index) => ({ emoji, name: `face ${index}` })),
      }];
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      const onSelect = vi.fn();
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={many} quick={many[0]!.emoji.slice(0, 6)} trigger={<Button aria-label="React">+</Button>} onSelect={onSelect} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const sheet = panel.closest<HTMLElement>('[data-ouro="sheet"]')!;
      await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
      const emoji = [...panel.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
      const quick = [...panel.querySelectorAll<HTMLElement>('[data-ouro-part="quick"]')];
      expect(emoji).toHaveLength(10);
      expect(quick).toHaveLength(6);
      for (const controls of [emoji, quick]) {
        for (const [index, control] of controls.entries()) {
          const box = control.getBoundingClientRect();
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("button")).toBe(control);
          for (const other of controls.slice(index + 1)) {
            const next = other.getBoundingClientRect();
            expect(box.right <= next.left || next.right <= box.left || box.bottom <= next.top || next.bottom <= box.top).toBe(true);
          }
        }
      }
      await act(async () => emoji[0]!.focus());
      await userEvent.keyboard("{ArrowDown}");
      const first = emoji[0]!.getBoundingClientRect();
      const nextRow = emoji.find((control) => control.getBoundingClientRect().top > first.top);
      expect(document.activeElement).toBe(nextRow);
      await userEvent.click(quick[5]!);
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: "face 5" }), expect.anything());
    } finally {
      await rotate(390, 844);
    }
  });

  it.each(["ltr", "rtl"] as const)("keeps a phone grid reachable beside a 17px scrollbar in %s", async (direction) => {
    await rotate(320, 844);
    const previousDirection = document.documentElement.getAttribute("dir");
    const style = document.createElement("style");
    style.textContent = ".test-classic-scrollbar::-webkit-scrollbar { width: 17px; }";
    document.head.append(style);
    document.documentElement.dir = direction;
    try {
      const many: EmojiPickerCategory[] = [{
        label: "Faces",
        emoji: Array.from({ length: 24 }, (_, index) => ({ emoji: "😀", name: `face ${index}` })),
      }];
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={many} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const sheet = panel.closest<HTMLElement>('[data-ouro="sheet"]')!;
      await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
      const emoji = [...panel.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
      const scroller = emoji[0]!.closest<HTMLElement>(".overflow-y-auto")!;
      scroller.classList.add("test-classic-scrollbar");
      expect(scroller.offsetWidth - scroller.clientWidth).toBeGreaterThanOrEqual(17);
      for (let index = 1; index < 6; index++) {
        const previous = emoji[index - 1]!.getBoundingClientRect();
        const next = emoji[index]!.getBoundingClientRect();
        expect(previous.right <= next.left || next.right <= previous.left).toBe(true);
      }
      await act(async () => emoji[0]!.focus());
      await userEvent.keyboard("{End}");
      expect(document.activeElement).toBe(emoji[5]);
      const viewport = scroller.getBoundingClientRect();
      const last = emoji[5]!.getBoundingClientRect();
      expect(last.left).toBeGreaterThanOrEqual(viewport.left + scroller.clientLeft);
      expect(last.right).toBeLessThanOrEqual(viewport.left + scroller.clientLeft + scroller.clientWidth);
      expect(document.elementFromPoint(last.left + last.width / 2, last.top + last.height / 2)?.closest("button")).toBe(emoji[5]);
    } finally {
      style.remove();
      if (previousDirection === null) document.documentElement.removeAttribute("dir");
      else document.documentElement.setAttribute("dir", previousDirection);
      await rotate(390, 844);
    }
  });

  it.each(["ltr", "rtl"] as const)("scrolls a long quick row to the focused reaction in %s", async (direction) => {
    await rotate(320, 844);
    const previousDirection = document.documentElement.getAttribute("dir");
    document.documentElement.dir = direction;
    try {
      const many: EmojiPickerCategory[] = [{
        label: "Faces",
        emoji: ["😀", "😃", "😄", "😁", "😆", "😅", "😂", "🙂", "😉"].map((emoji, index) => ({ emoji, name: `face ${index}` })),
      }];
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      const onSelect = vi.fn();
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={many} quick={many[0]!.emoji} trigger={<Button aria-label="React">+</Button>} onSelect={onSelect} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const sheet = panel.closest<HTMLElement>('[data-ouro="sheet"]')!;
      await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
      const quick = [...panel.querySelectorAll<HTMLElement>('[data-ouro-part="quick"]')];
      const toolbar = quick[0]!.closest<HTMLElement>('[role="toolbar"]')!;
      expect(toolbar.scrollWidth).toBeGreaterThan(toolbar.clientWidth);
      expect(new Set(quick.map((control) => control.getBoundingClientRect().top)).size).toBe(1);
      await act(async () => quick[0]!.focus());
      await userEvent.keyboard("{End}");
      expect(document.activeElement).toBe(quick[8]);
      const bounds = toolbar.getBoundingClientRect();
      const last = quick[8]!.getBoundingClientRect();
      expect(last.left).toBeGreaterThanOrEqual(bounds.left);
      expect(last.right).toBeLessThanOrEqual(bounds.right);
      await userEvent.click(quick[8]!);
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: "face 8" }), expect.anything());
    } finally {
      if (previousDirection === null) document.documentElement.removeAttribute("dir");
      else document.documentElement.setAttribute("dir", previousDirection);
      await rotate(390, 844);
    }
  });

  it("keeps a forced narrow popover's row reachable without overlapping targets", async () => {
    await rotate(320, 844);
    try {
      const many: EmojiPickerCategory[] = [{
        label: "Faces",
        emoji: ["😀", "😃", "😄", "😁", "😆", "😅", "😂", "🙂"].map((emoji, index) => ({ emoji, name: `face ${index}` })),
      }];
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      const onSelect = vi.fn();
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" presentation="popover" categories={many} trigger={<Button aria-label="React">+</Button>} onSelect={onSelect} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const popover = panel.closest<HTMLElement>('[data-ouro="popover"]')!;
      await expect.poll(() => !popover.hasAttribute("data-starting-style") && popover.getAnimations({ subtree: true }).length === 0).toBe(true);
      const emoji = [...panel.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
      const scroller = emoji[0]!.closest<HTMLElement>(".overflow-y-auto")!;
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
      for (let index = 1; index < emoji.length; index++) {
        expect(emoji[index - 1]!.getBoundingClientRect().right).toBeLessThanOrEqual(emoji[index]!.getBoundingClientRect().left);
      }
      await act(async () => emoji[0]!.focus());
      await userEvent.keyboard("{End}");
      expect(document.activeElement).toBe(emoji[7]);
      const bounds = scroller.getBoundingClientRect();
      const last = emoji[7]!.getBoundingClientRect();
      expect(last.left).toBeGreaterThanOrEqual(bounds.left);
      expect(last.right).toBeLessThanOrEqual(bounds.right);
      expect(scroller.scrollLeft).toBeGreaterThan(0);
      const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
      await userEvent.click(search);
      await userEvent.type(search, "face 0");
      expect(scroller.scrollLeft).toBe(0);
      await userEvent.clear(search);
      await act(async () => panel.querySelector<HTMLElement>('[data-ouro-part="emoji"]')!.focus());
      await userEvent.keyboard("{End}");
      await userEvent.keyboard("{Enter}");
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: "face 7" }), expect.anything());
    } finally {
      await rotate(390, 844);
    }
  });

  it("fits eight separate touch targets in a wide popover without horizontal scrolling", async () => {
    await rotate(700, 844);
    try {
      const many: EmojiPickerCategory[] = [{
        label: "Faces",
        emoji: ["😀", "😃", "😄", "😁", "😆", "😅", "😂", "🙂"].map((emoji, index) => ({ emoji, name: `face ${index}` })),
      }];
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={many} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const popover = panel.closest<HTMLElement>('[data-ouro="popover"]')!;
      await expect.poll(() => !popover.hasAttribute("data-starting-style") && popover.getAnimations({ subtree: true }).length === 0).toBe(true);
      const emoji = [...panel.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]')];
      const scroller = emoji[0]!.closest<HTMLElement>(".overflow-y-auto")!;
      expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
      for (let index = 1; index < emoji.length; index++) {
        expect(emoji[index - 1]!.getBoundingClientRect().right).toBeLessThanOrEqual(emoji[index]!.getBoundingClientRect().left);
      }
    } finally {
      await rotate(390, 844);
    }
  });

  it("keeps all tone choices and their close control inside a narrow phone", async () => {
    await rotate(320, 844);
    try {
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={categories} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const sheet = panel.closest<HTMLElement>('[data-ouro="sheet"]')!;
      await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
      panel.style.setProperty("--ouro-gap-min", "12px");
      const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
      const searchBox = search.getBoundingClientRect();
      const opener = panel.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!;
      const openerBox = opener.getBoundingClientRect();
      const emoji = panel.querySelectorAll<HTMLElement>('[data-ouro-part="emoji"]');
      const scroller = emoji[0]!.closest<HTMLElement>(".overflow-y-auto")!;
      expect(scroller.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(emoji[emoji.length - 1]!.getBoundingClientRect().bottom);
      await userEvent.click(opener);
      const nextSearchBox = search.getBoundingClientRect();
      expect([nextSearchBox.left, nextSearchBox.top, nextSearchBox.width]).toEqual([searchBox.left, searchBox.top, searchBox.width]);
      expect(scroller.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(emoji[emoji.length - 1]!.getBoundingClientRect().bottom);
      const frame = panel.getBoundingClientRect();
      const controls = [...panel.querySelectorAll<HTMLElement>('[data-ouro-part="tone"], [data-ouro-part="skin-tone"]')];
      expect(controls).toHaveLength(7);
      for (const control of controls) {
        const box = control.getBoundingClientRect();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.left).toBeGreaterThanOrEqual(frame.left);
        expect(box.right).toBeLessThanOrEqual(frame.right);
      }
      const lastTone = controls[5]!.getBoundingClientRect();
      const close = controls[6]!;
      const closeBox = close.getBoundingClientRect();
      expect(close.textContent).toContain("Default");
      expect(close.textContent).toContain("Skin tone");
      const toneLabel = close.querySelector<HTMLElement>('[data-slot="emoji-picker-tone-label"]')!;
      expect(toneLabel.scrollWidth).toBeLessThanOrEqual(toneLabel.clientWidth);
      expect(closeBox.top - lastTone.bottom).toBeGreaterThanOrEqual(14.5);
      expect(closeBox.top - lastTone.bottom).toBeLessThanOrEqual(15.5);
      expect(closeBox.bottom).toBeCloseTo(openerBox.bottom, 0);
    } finally {
      await rotate(390, 844);
    }
  });

  it("keeps search and tone controls visible on a short phone with a long catalogue", async () => {
    await rotate(320, 568);
    try {
      const many: EmojiPickerCategory[] = [
        { label: "People", emoji: Array.from({ length: 24 }, (_, index) => ({ emoji: "👍", name: `person ${index}`, skinTones: true })) },
        { label: "Faces", emoji: Array.from({ length: 24 }, (_, index) => ({ emoji: "😀", name: `face ${index}` })) },
      ];
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" categories={many} quick={many[0]!.emoji.slice(0, 6)} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const sheet = panel.closest<HTMLElement>('[data-ouro="sheet"]')!;
      await expect.poll(() => !sheet.hasAttribute("data-starting-style") && sheet.getAnimations({ subtree: true }).length === 0).toBe(true);
      const search = panel.querySelector<HTMLElement>('input[type="search"]')!;
      const toneButton = panel.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!;
      const searchBefore = search.getBoundingClientRect();
      const toneBefore = toneButton.getBoundingClientRect();
      expect(searchBefore.top).toBeGreaterThanOrEqual(0);
      expect(toneBefore.bottom).toBeLessThanOrEqual(innerHeight);
      await userEvent.click(toneButton);
      expect(search.getBoundingClientRect().top).toBe(searchBefore.top);
      expect(panel.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    } finally {
      await rotate(390, 844);
    }
  });

  it("keeps a forced popover's controls visible on a short phone with a long catalogue", async () => {
    await rotate(320, 568);
    try {
      const many: EmojiPickerCategory[] = [
        { label: "People", emoji: Array.from({ length: 24 }, (_, index) => ({ emoji: "👍", name: `person ${index}`, skinTones: true })) },
        { label: "Faces", emoji: Array.from({ length: 24 }, (_, index) => ({ emoji: "😀", name: `face ${index}` })) },
      ];
      const host = document.createElement("div");
      document.body.append(host);
      nodes.push(host);
      root = createRoot(host);
      await act(async () => root!.render(<EmojiPicker label="Add a reaction" presentation="popover" categories={many} quick={many[0]!.emoji.slice(0, 6)} trigger={<Button aria-label="React">+</Button>} onSelect={() => {}} />));
      await userEvent.click(host.querySelector("button")!);
      const panel = document.querySelector<HTMLElement>('[data-ouro="emoji-picker"]')!;
      const popup = panel.closest<HTMLElement>('[data-ouro="popover"]')!;
      await expect.poll(() => !popup.hasAttribute("data-starting-style") && popup.getAnimations({ subtree: true }).length === 0).toBe(true);
      const scroller = panel.closest<HTMLElement>('[data-slot="popover-scroller"]')!;
      const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
      const toneButton = panel.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]')!;
      const withinViewport = (control: HTMLElement) => {
        const box = control.getBoundingClientRect();
        const bounds = scroller.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(Math.max(0, bounds.top));
        expect(box.bottom).toBeLessThanOrEqual(Math.min(innerHeight, bounds.bottom));
      };
      withinViewport(search);
      withinViewport(toneButton);
      const before = search.getBoundingClientRect().top;
      await userEvent.click(toneButton);
      expect(search.getBoundingClientRect().top).toBe(before);
      for (const control of panel.querySelectorAll<HTMLElement>('[data-ouro-part="tone"], [data-ouro-part="skin-tone"]')) withinViewport(control);
    } finally {
      await rotate(390, 844);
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
    expect(scroller.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(emoji[emoji.length - 1]!.getBoundingClientRect().bottom);
    const place = () => ({ sheet: sheet.getBoundingClientRect().top, search: search.getBoundingClientRect().top });
    const before = place();
    // It lost the category bar's height on the first letter, and with it the bar's 57px of the screen (ourostack/ouro-ui#696).
    await userEvent.type(search, "w");
    expect(panel()!.querySelectorAll('[data-ouro-part="category"]')).toHaveLength(0);
    expect(place()).toEqual(before);
  });
});
