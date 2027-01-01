import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { ReactionRing, type ReactionItem } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const items: ReactionItem[] = [
  { id: "hands", label: "Hands", emoji: "🙌" },
  { id: "fire", label: "Fire", emoji: "🔥", mine: true },
  { id: "heart", label: "Heart", emoji: "❤️" },
];
let root: Root;
let host: HTMLDivElement;

async function render(node: ReactNode) {
  host = document.createElement("div");
  host.style.padding = "40px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(node));
  return (next: ReactNode) => act(async () => root.render(next));
}

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
  await page.viewport(414, 896);
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("ReactionRing", () => {
  it("opens on the person's reaction, traps focus, and returns it on Escape", async () => {
    await render(<ReactionRing label="React" closeLabel="Close reactions" reactions={items} />);
    const trigger = page.getByRole("button", { name: "React" });
    await trigger.click();
    await expect.element(page.getByRole("dialog", { name: "React" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Fire" })).toHaveFocus();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Heart" })).toHaveFocus();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Close reactions" })).toHaveFocus();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Hands" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveFocus();
  });

  it("sends one original click on selection and returns focus", async () => {
    const press = vi.fn();
    await render(<ReactionRing label="React" reactions={items} onPress={press} />);
    await page.getByRole("button", { name: "React" }).click();
    await page.getByRole("button", { name: "Hands" }).click();
    expect(press).toHaveBeenCalledOnce();
    expect(press.mock.calls[0]?.[0]).toBe("hands");
    expect(press.mock.calls[0]?.[1].type).toBe("click");
    await expect.element(page.getByRole("button", { name: "React" })).toHaveFocus();
  });

  it("opens with the keyboard and presses once with Enter", async () => {
    const press = vi.fn();
    await render(<ReactionRing label="React" reactions={items} onPress={press} />);
    host.querySelector("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("button", { name: "Fire" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(press).toHaveBeenCalledOnce();
    expect(press.mock.calls[0]?.[0]).toBe("fire");
  });

  it("closes on an outside press without pressing the control behind it", async () => {
    const behind = vi.fn();
    await render(<><button id="behind" onClick={behind}>Behind</button><ReactionRing label="React" reactions={items} /></>);
    await page.getByRole("button", { name: "React" }).click();
    const rect = document.querySelector("#behind")!.getBoundingClientRect();
    await userEvent.click(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)!);
    expect(behind).not.toHaveBeenCalled();
    await expect.element(page.getByRole("button", { name: "React" })).toHaveFocus();
  });

  it("closes with its close button and does not reopen when the open prop changes", async () => {
    const rerender = await render(<ReactionRing label="React" reactions={items} open />);
    await page.getByRole("button", { name: "Close" }).click();
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    await rerender(<ReactionRing label="React" reactions={items} open={false} />);
    await rerender(<ReactionRing label="React" reactions={items} open />);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await expect.element(page.getByRole("button", { name: "React" })).toHaveFocus();
  });

  it("hands focus to the next control when disabled while open and stays closed when enabled", async () => {
    const view = (disabled: boolean) => <><ReactionRing label="React" reactions={items} disabled={disabled} /><button>Next</button></>;
    const rerender = await render(view(false));
    await page.getByRole("button", { name: "React" }).click();
    await rerender(view(true));
    await expect.element(page.getByRole("button", { name: "Next" })).toHaveFocus();
    await rerender(view(false));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await page.getByRole("button", { name: "React" }).click();
    await expect.element(page.getByRole("dialog", { name: "React" })).toBeVisible();
  });

  it("starts closed when disabled even if open was requested", async () => {
    const view = (disabled: boolean) => <ReactionRing label="React" reactions={items} open disabled={disabled} />;
    const rerender = await render(view(true));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await rerender(view(false));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await page.getByRole("button", { name: "React" }).click();
    await expect.element(page.getByRole("dialog", { name: "React" })).toBeVisible();
  });

  it("moves focus when the focused reaction disappears or becomes disabled", async () => {
    const rerender = await render(<ReactionRing label="React" reactions={items} open />);
    await expect.element(page.getByRole("button", { name: "Fire" })).toHaveFocus();
    await rerender(<ReactionRing label="React" reactions={[items[0]!, { ...items[1]!, disabled: true }, items[2]!]} />);
    await expect.element(page.getByRole("button", { name: "Hands" })).toHaveFocus();
    await rerender(<ReactionRing label="React" reactions={[items[2]!]} />);
    await expect.element(page.getByRole("button", { name: "Heart" })).toHaveFocus();
  });

  it("wraps more than ten reactions in order, and uses a panel when the disc cannot fit", async () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ id: String(i), label: `Choice ${i}`, emoji: "🔥" }));
    const rerender = await render(<ReactionRing label="React" reactions={many} open />);
    expect(document.querySelector('[data-presentation="panel"]')).not.toBeNull();
    expect([...document.querySelectorAll("[data-reaction-id]")].map((node) => node.getAttribute("data-reaction-id"))).toEqual(many.map((item) => item.id));
    await page.viewport(180, 180);
    await rerender(<ReactionRing label="React" reactions={items} />);
    await expect.poll(() => document.querySelector('[data-presentation="panel"]') !== null).toBe(true);
  });

  it("keeps a reaction at least 50px and scales the disc with text", async () => {
    await page.viewport(900, 700);
    await render(<div style={{ fontSize: 20 }}><ReactionRing label="React" reactions={items} open /></div>);
    const reaction = page.getByRole("button", { name: "Fire" });
    await expect.element(reaction).toBeVisible();
    const rect = (document.querySelector('[data-reaction-id="fire"] button') as HTMLElement).getBoundingClientRect();
    expect(rect.width).toBe(62.5);
    expect(rect.height).toBe(62.5);
    expect(document.querySelector('[data-presentation="disc"]')!.getBoundingClientRect().width).toBe(280);
    expect(host.querySelector("button")!.getBoundingClientRect().width).toBe(44);
  });

  it("places the disc beside or above and below the trigger, with direction breaking a tie", async () => {
    const previous = document.documentElement.dir;
    const view = (left: number, top: number) => (
      <div style={{ position: "fixed", left, top }}>
        <ReactionRing label="React" reactions={items} open />
      </div>
    );
    try {
      await page.viewport(900, 700);
      const rerender = await render(view(20, 300));
      const move = async (left: number, top: number) => {
        await rerender(view(left, top));
        await act(async () => window.dispatchEvent(new Event("resize")));
      };
      const bounds = () => ({
        trigger: host.querySelector("button")!.getBoundingClientRect(),
        disc: document.querySelector('[data-presentation="disc"]')!.getBoundingClientRect(),
      });
      let { trigger, disc } = bounds();
      expect(disc.left).toBe(trigger.right + 8);
      await move(836, 300);
      ({ trigger, disc } = bounds());
      expect(disc.right).toBe(trigger.left - 8);
      await move(428, 300);
      ({ trigger, disc } = bounds());
      expect(disc.left).toBe(trigger.right + 8);
      document.documentElement.dir = "rtl";
      await move(428, 300);
      ({ trigger, disc } = bounds());
      expect(disc.right).toBe(trigger.left - 8);

      document.documentElement.dir = "ltr";
      await page.viewport(300, 700);
      await move(128, 10);
      ({ trigger, disc } = bounds());
      expect(disc.top).toBe(trigger.bottom + 8);
      await move(128, 646);
      ({ trigger, disc } = bounds());
      expect(disc.bottom).toBe(trigger.top - 8);
    } finally {
      document.documentElement.dir = previous;
    }
  });

  it("puts the disc where it just fits, level with the button and inside the window, and a panel where it doesn't", async () => {
    // [window width, window height, button left, button top], and the disc's left and top, or null for the panel.
    const cases: [number, number, number, number, [number, number] | null][] = [
      [900, 700, 20, 300, [72, 210]],
      [900, 700, 20, 10, [72, 0]],
      [900, 700, 20, 640, [72, 476]],
      [900, 224, 20, 90, [72, 0]],
      [900, 223, 20, 90, null],
      [296, 700, 20, 300, [72, 210]],
      [295, 700, 20, 300, [0, 352]],
      [270, 700, 220, 300, [46, 352]],
      [300, 700, 128, 328, [38, 380]],
      [224, 276, 90, 0, [0, 52]],
      [224, 275, 90, 0, null],
      [223, 700, 90, 300, null],
    ];
    const view = (left: number, top: number) => <div style={{ position: "fixed", left, top }}><ReactionRing label="React" reactions={items} open /></div>;
    const rerender = await render(view(0, 0));
    const shown = [];
    for (const [width, height, left, top] of cases) {
      await page.viewport(width, height);
      await rerender(view(left, top));
      await act(async () => window.dispatchEvent(new Event("resize")));
      const disc = document.querySelector('[data-presentation="disc"]')?.getBoundingClientRect();
      shown.push([width, height, left, top, disc ? [disc.left, disc.top] : null]);
    }
    expect(shown).toEqual(cases);
  });

  it("centres the artwork and fallback panel in a right-to-left page", async () => {
    const previous = document.documentElement.dir;
    document.documentElement.dir = "rtl";
    try {
      await page.viewport(900, 700);
      const many = Array.from({ length: 11 }, (_, i) => ({ id: String(i), label: `Choice ${i}`, emoji: "🔥" }));
      const rerender = await render(<ReactionRing label="React" centre="Art" reactions={items} open />);
      const disc = document.querySelector('[data-presentation="disc"]')!.getBoundingClientRect();
      const centre = document.querySelector('[data-slot="reaction-ring-centre"]')!.getBoundingClientRect();
      expect(Math.abs((disc.left + disc.right) / 2 - (centre.left + centre.right) / 2)).toBeLessThan(1);
      await rerender(<ReactionRing label="React" reactions={many} open />);
      const panel = document.querySelector('[data-presentation="panel"]')!.getBoundingClientRect();
      expect(Math.abs((panel.left + panel.right) / 2 - document.documentElement.clientWidth / 2)).toBeLessThan(1);
    } finally {
      document.documentElement.dir = previous;
    }
  });

  it("focuses close when there are no enabled reactions and hands focus backward when disabled at the end", async () => {
    const view = (disabled: boolean) => <><button>Previous</button><ReactionRing label="React" reactions={[]} disabled={disabled} open /></>;
    const rerender = await render(view(false));
    await expect.element(page.getByRole("button", { name: "Close" })).toHaveFocus();
    await rerender(view(true));
    await expect.element(page.getByRole("button", { name: "Previous" })).toHaveFocus();
  });

  it("leaves the controls still under reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    await render(<ReactionRing label="React" reactions={items} open />);
    const button = page.getByRole("button", { name: "Fire" });
    await expect.element(button).toHaveFocus();
    const before = getComputedStyle(button.element()).transform;
    await button.click();
    expect(before).toBe("none");
  });

  it("exposes a standalone reaction as a pressed button and honours disabled", async () => {
    const press = vi.fn();
    await render(<Reaction label="Fire" emoji="🔥" mine disabled onPress={press} />);
    const button = page.getByRole("button", { name: "Fire", pressed: true });
    await expect.element(button).toBeDisabled();
    expect(press).not.toHaveBeenCalled();
  });
});
