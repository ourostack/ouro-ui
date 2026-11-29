import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import AgentChangeDemo from "./agent-change.demo";

let root: Root | undefined;
let host: HTMLDivElement | undefined;
let size: { width: number; height: number };

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
  await page.viewport(size.width, size.height);
  window.scrollTo(0, 0);
});

it("replays the AgentChange demo when its setting comes into view, without moving the page on arrival", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(1280, 800);
  window.scrollTo(0, 0);
  host = document.createElement("div");
  host.style.marginTop = "200vh";
  document.body.append(host);
  root = createRoot(host);
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");

  await act(async () => root!.render(<AgentChangeDemo />));
  await act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  expect(scroll).not.toHaveBeenCalled();
  expect(window.scrollY).toBe(0);

  window.scrollTo({ top: host.getBoundingClientRect().top + window.scrollY, behavior: "instant" });
  await expect.poll(() => host!.querySelector('[data-ouro-part="highlight"]')).not.toBeNull();
  await expect.poll(() => host!.querySelector('[role="switch"][aria-checked="true"]')).not.toBeNull();
  await expect.poll(() => scroll.mock.calls.length).toBeGreaterThan(0);

  const calls = scroll.mock.calls.length;
  const replay = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Replay change"))!;
  await act(async () => replay.click());
  await expect.poll(() => scroll.mock.calls.length).toBeGreaterThan(calls);
  await expect.poll(() => host!.querySelector('[data-ouro-part="dismiss"]')).not.toBeNull();
  const dismiss = host.querySelector<HTMLButtonElement>('[data-ouro-part="dismiss"]')!;
  dismiss.focus();
  await act(async () => dismiss.click());
  expect(host.querySelector('[data-ouro-part="dismiss"]')).toBeNull();
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  expect(host.querySelector('[aria-label="Agent settings"]')).not.toBeNull();
  await expect.poll(() => document.activeElement?.getAttribute("role")).toBe("switch");
  await userEvent.click(page.getByRole("button", { name: "Close" }));
  expect(host.textContent).toContain("Turn task alerts back on.");
  expect(host.textContent).toContain("Task alerts are on.");
  await expect.poll(() => document.activeElement?.getAttribute("placeholder")).toBe("Ask your agent");
});

it("keeps the setting description on one line when the phone pane has room", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  host.style.width = "300px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  const descriptionId = setting.element().getAttribute("aria-describedby");
  const description = document.getElementById(descriptionId!);
  expect(description).not.toBeNull();
  const lineHeight = Number.parseFloat(getComputedStyle(description!).lineHeight);
  expect(description!.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight + 1);
});

it("keeps the pane open when a person changes the shown setting", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(1280, 800);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  const control = setting.element();
  control.focus();
  await userEvent.click(setting);
  await expect.element(setting).not.toBeChecked();
  await expect.poll(() => host!.querySelector('[data-ouro-part="dismiss"]')).toBeNull();
  expect(host.querySelector('[aria-label="Agent settings"]')).not.toBeNull();
  expect(document.activeElement).toBe(control);
});

it("keeps the restored setting in the pane after Undo", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(1280, 800);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).not.toBeChecked();
  expect(host.querySelector('[aria-label="Agent settings"]')).not.toBeNull();
  expect(host.querySelector('[data-ouro-part="dismiss"]')).toBeNull();
  await expect.poll(() => document.activeElement?.getAttribute("role")).toBe("switch");
});
