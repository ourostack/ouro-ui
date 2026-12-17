import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Menu } from "@/registry/ouro/components/ouro/menu/menu";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { userEvent } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// Counts reads of the popup's module: the lazy import reads its default export once, as it loads.
const chunk = vi.hoisted(() => ({ loads: 0 }));
vi.mock("./tooltip-lazy", async (original) => {
  const real = await original<typeof import("./tooltip-lazy")>();
  return {
    get default() {
      chunk.loads += 1;
      return real.default;
    },
  };
});

const roots: Root[] = [];
const hosts: Element[] = [];

async function render(node: React.ReactNode) {
  const host = document.createElement("div");
  host.style.padding = "80px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return root;
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  chunk.loads = 0;
});

const frames = () => act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

it("loads no popup for a tooltip with no content, and keeps the trigger as content comes and goes", async () => {
  const view = (content?: string) => (
    <Tooltip content={content}>
      <Button>Paste</Button>
    </Tooltip>
  );
  // Warm the module, so a load that follows is a few microtasks and the frames below outwait it.
  await import("./tooltip-lazy");
  chunk.loads = 0;
  const root = await render(view(undefined));
  const button = document.querySelector<HTMLElement>('[data-ouro="button"]')!;

  await pressTab();
  expect(document.activeElement).toBe(button);
  await frames();
  expect(chunk.loads).toBe(0);

  await act(async () => root.render(view("Nothing copied yet")));
  expect(document.querySelector('[data-ouro="button"]')).toBe(button);
  expect(document.activeElement).toBe(button);

  await act(async () => button.blur());
  await act(async () => button.focus());
  await expect.poll(() => chunk.loads).toBe(1);
  expect(document.activeElement).toBe(button);

  await act(async () => root.render(view(undefined)));
  expect(document.querySelector('[data-ouro="button"]')).toBe(button);
  expect(document.activeElement).toBe(button);
});

it("loads no tooltip popup for a menu item with disabledReason undefined, keeping the same focused item as a reason comes and goes", async () => {
  const menu = (reason?: string) => (
    <Menu trigger={<Button>Edit</Button>} open onOpenChange={() => {}} items={[{ label: "Cut", onClick: vi.fn() }, { label: "Paste", onClick: vi.fn(), disabledReason: reason }]} />
  );
  await import("./tooltip-lazy");
  chunk.loads = 0;
  const root = await render(menu(undefined));
  await expect.poll(() => document.querySelector('[role="menu"]')).not.toBeNull();
  const paste = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((el) => el.textContent?.includes("Paste"))!;
  const node = paste();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await expect.poll(() => document.activeElement).toBe(node);
  await frames();
  expect(chunk.loads).toBe(0);

  await act(async () => root.render(menu("Nothing copied yet")));
  expect(paste()).toBe(node);
  expect(node.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(node);

  await act(async () => root.render(menu(undefined)));
  expect(paste()).toBe(node);
  expect(document.activeElement).toBe(node);
});
