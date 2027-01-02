import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { toast } from "@/registry/ouro/lib/ouro/toast";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

let root: Root | undefined;
let host: HTMLElement;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  vi.useRealTimers();
});

it("native Toaster keeps localized buttons in Tab order and sends close only for dismissal", async () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<><button>Before</button><Toaster closeLabel="Dismiss all" /></>));
  const closed = vi.fn();
  const action = vi.fn();
  await act(async () => void toast("Recette supprimée", { action: { label: "Annuler", onClick: action }, closeLabel: "Fermer", onClose: closed }));
  await expect.element(page.getByRole("button", { name: "Annuler" })).toBeVisible();
  document.getAnimations().forEach((animation) => animation.finish());
  expect(page.getByRole("group", { name: "Recette supprimée" }).element().tabIndex).toBe(-1);
  page.getByRole("button", { name: "Before" }).element().focus();
  await pressTab();
  expect(document.activeElement).toBe(page.getByRole("button", { name: "Annuler" }).element());
  await pressTab();
  expect(document.activeElement).toBe(page.getByRole("button", { name: "Fermer" }).element());
  await userEvent.keyboard("{Enter}");
  expect(closed).toHaveBeenCalledTimes(1);
  expect(action).not.toHaveBeenCalled();
  await act(async () => void toast("Second", { action: { label: "Undo", onClick: action }, onClose: closed }));
  await expect.element(page.getByRole("button", { name: "Dismiss all" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  expect(action).toHaveBeenCalledTimes(1);
  expect(closed).toHaveBeenCalledTimes(1);
});

it("native Toaster wraps its message clear of Undo at a phone width with doubled text", async () => {
  const size = [innerWidth, innerHeight] as const;
  const font = document.documentElement.style.fontSize;
  try {
    await page.viewport(390, 844);
    document.documentElement.style.fontSize = "200%";
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root!.render(<Toaster />));
    await act(async () => void toast("Recipe deleted", { action: { label: "Undo", onClick: () => {} } }));
    await expect.element(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect.poll(() => document.querySelector<HTMLElement>('[data-ouro="toast"]')!.getAnimations().length).toBe(0);
    const title = document.querySelector<HTMLElement>("[data-ouro-toast-title]")!;
    const range = document.createRange();
    range.selectNodeContents(title);
    const right = page.getByRole("button", { name: "Undo" }).element().getBoundingClientRect().left;
    for (const line of range.getClientRects()) expect(line.right).toBeLessThanOrEqual(right);
  } finally {
    document.documentElement.style.fontSize = font;
    await page.viewport(...size);
  }
});

it("native Toaster reserves the slot when a changed ID returns during its previous exit", async () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<Toaster />));
  await act(async () => {
    toast("First", { id: "reused", duration: 0 });
    toast("Second", { duration: 0 });
    toast("Third", { duration: 0 });
    toast("Waiting", { duration: 0 });
  });
  await expect.element(page.getByRole("group", { name: "First" })).toBeVisible();
  await act(async () => {
    toast.dismiss("reused");
    toast("First changed", { id: "reused", duration: 0 });
  });
  await expect.element(page.getByRole("group", { name: "First changed" })).toBeVisible();
  expect(page.getByRole("group", { name: "Waiting" }).elements()).toHaveLength(0);
  expect(document.querySelectorAll('[data-ouro="toast"]:not([data-ending-style])')).toHaveLength(3);
  await act(async () => toast.dismiss("reused"));
  await expect.poll(() => {
    document.getAnimations().forEach((animation) => animation.finish());
    return page.getByRole("group", { name: "Waiting" }).elements().length;
  }).toBe(1);
});

it("native Toaster delivers pending close once and preserves a replacement made by its callback", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const closed = vi.fn(() => { toast("Replacement", { id: "pending-close", duration: 0 }); });
  toast("Pending", { id: "pending-close", onClose: closed });
  toast.dismiss("pending-close");
  expect(closed).toHaveBeenCalledTimes(1);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<Toaster />));
  await expect.element(page.getByRole("group", { name: "Replacement" })).toBeVisible();
  await act(async () => toast.dismiss("pending-close"));
  expect(closed).toHaveBeenCalledTimes(1);
});
