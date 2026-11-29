import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { findDesignIssues } from "@/registry/ouro/check/design-check";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import AgentChangeDemo from "./agent-change.demo";

let root: Root | undefined;
let host: HTMLDivElement | undefined;
let size: { width: number; height: number };

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await page.viewport(size.width, size.height);
  window.scrollTo(0, 0);
});

async function sendRequest(request = "Turn task alerts on") {
  const message = page.getByRole("textbox", { name: "Message" });
  await userEvent.fill(message, request);
  await userEvent.keyboard("{Enter}");
  return message;
}

it("sends an example request from the composer and keeps focus there during the change", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  const message = page.getByRole("textbox", { name: "Message" });
  await userEvent.fill(message, "Turn task alerts on.");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await expect.element(message).toHaveFocus();
  await expect.element(message).toHaveValue("");
  expect(host.textContent).toContain("Turn task alerts on.");
  await expect.element(page.getByRole("button", { name: /^Dismiss/ })).toBeVisible();
});

it("explains an unsupported example request without changing a setting", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  const message = page.getByRole("textbox", { name: "Message" });
  await userEvent.fill(message, "Set quiet hours");
  await userEvent.keyboard("{Enter}");
  await expect.element(message).toHaveValue("Set quiet hours");
  expect(host.textContent).toContain("This example can't do that.");
  expect(host.querySelector('[aria-label="Agent settings"]')).toBeNull();
});

it("keeps both values in the receipt while the changed setting is still arriving", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    disconnect() {}
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  await sendRequest();
  const receipt = host.querySelector('[data-ouro-part="dismiss"]')!.closest(".sticky")!;
  expect(receipt.textContent).toContain("Task alerts: off to on");
  expect(receipt.textContent).toContain("Your agent");
});

it("finishes an agent-opened review on Dismiss without undoing the setting", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  const message = await sendRequest();
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await expect.element(page.getByRole("button", { name: "Dismiss settings", exact: true })).toBeVisible();
  expect([...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Close")).toBe(false);
  const composerTop = message.element().getBoundingClientRect().top;
  await userEvent.click(page.getByRole("button", { name: /^Dismiss/ }));
  expect(host.querySelector('[aria-label="Agent settings"]')).toBeNull();
  expect(host.textContent).toContain("Task alerts are on.");
  await expect.element(message).toHaveFocus();
  expect(Math.abs(message.element().getBoundingClientRect().top - composerTop)).toBeLessThanOrEqual(1);
  await sendRequest();
  expect(host.textContent).toContain("Task alerts are already on.");
});

it("reviews a dismissed change again without changing the setting or losing focus", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  await sendRequest();
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await userEvent.click(page.getByRole("button", { name: "Dismiss settings", exact: true }));
  const review = page.getByRole("button", { name: "Review change" });
  await userEvent.click(review);
  await expect.element(review).toHaveFocus();
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  expect(host.querySelector('[data-ouro-part="dismiss"]')!.closest(".sticky")!.textContent).toContain("Task alerts: off to on");

  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).not.toBeChecked();
  await userEvent.click(page.getByRole("button", { name: "Close" }));
  expect(host.textContent).toContain("Undid: task alerts are off.");
  expect(host.textContent).not.toContain("Review change");
});

it("forgets the review when a person changes the setting", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  await sendRequest();
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await userEvent.click(page.getByRole("button", { name: "Dismiss settings", exact: true }));
  await expect.element(page.getByRole("button", { name: "Review change" })).toBeVisible();
  await sendRequest("Show task alerts");
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await userEvent.click(setting);
  await expect.element(setting).not.toBeChecked();
  await userEvent.click(page.getByRole("button", { name: "Close" }));
  expect(host.textContent).not.toContain("Review change");
});

it("shows a dismissed setting again without changing it", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 500);
  host = document.createElement("div");
  host.style.margin = "150vh 0";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  window.scrollTo({ top: host.getBoundingClientRect().top + window.scrollY, behavior: "instant" });

  const message = await sendRequest();
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await userEvent.click(page.getByRole("button", { name: /^Dismiss/ }));
  expect(host.textContent).not.toContain("Ask to show task alerts.");
  window.scrollBy({
    top: message.element().getBoundingClientRect().bottom - (innerHeight - 24),
    behavior: "instant",
  });
  expect(message.element().getBoundingClientRect().bottom).toBeGreaterThan(innerHeight - 80);
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  await sendRequest("Show task alerts");
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  await expect.element(message).toHaveFocus();
  await expect.element(page.getByRole("button", { name: "Close" })).toBeVisible();
  expect(host.querySelector('[data-ouro-part="dismiss"]')).toBeNull();
  await expect.poll(() => {
    const scroller = host!.querySelector<HTMLElement>('[aria-label="Settings options"]')!;
    const viewport = scroller.getBoundingClientRect();
    const row = setting.element().closest('[data-ouro="switch"]')!.getBoundingClientRect();
    return {
      requested: scroll.mock.contexts.includes(setting.element().closest('[data-ouro="agent-change"]')!),
      scrolled: scroller.scrollTop > 0,
      visible: row.top >= viewport.top && row.bottom <= viewport.bottom && row.top >= 0 && row.bottom <= innerHeight,
      composerVisible: message.element().getBoundingClientRect().top >= 0 && message.element().getBoundingClientRect().bottom <= innerHeight,
    };
  }).toEqual({ requested: true, scrolled: true, visible: true, composerVisible: true });
});

it("reports an already-on request and can change the setting back off through the same composer", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(1280, 800);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  const message = page.getByRole("textbox", { name: "Message" });
  await userEvent.fill(message, "Turn task alerts on");
  await userEvent.keyboard("{Enter}");
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  await userEvent.fill(message, "Turn task alerts on");
  await userEvent.keyboard("{Enter}");
  expect(host.textContent).toContain("Task alerts are already on.");
  await expect.element(setting).toBeChecked();
  await userEvent.fill(message, "Turn task alerts off");
  await userEvent.keyboard("{Enter}");
  await expect.element(setting).not.toBeChecked();
  await expect.element(message).toHaveFocus();
  await expect.poll(() => host!.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.textContent)
    .toContain("Task alerts: on to off");
  const receiptText = host.querySelector('[data-ouro-part="dismiss"]')!.closest(".sticky")!.firstElementChild!;
  await expect.element(page.elementLocator(receiptText)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(setting).toBeChecked();
});

it("opens and scrolls the AgentChange demo from the example request without moving focus", async () => {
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
  expect(host.querySelector('[aria-label="Agent settings"]')).toBeNull();
  expect(scroll).not.toHaveBeenCalled();
  expect(window.scrollY).toBe(0);

  window.scrollTo({ top: host.getBoundingClientRect().top + window.scrollY, behavior: "instant" });
  const message = await sendRequest();
  await expect.poll(() => host!.querySelector('[aria-label="Agent settings"]')).not.toBeNull();
  await expect.poll(() => host!.querySelector<HTMLElement>('[aria-label="Settings options"]')?.scrollTop ?? 0).toBeGreaterThan(0);
  await expect.poll(() => host!.querySelector('[role="switch"][aria-checked="true"]')).not.toBeNull();
  await expect.poll(() => scroll.mock.calls.length).toBeGreaterThan(0);
  await expect.element(message).toHaveFocus();
  await expect.poll(() => host!.querySelector('[data-ouro-part="dismiss"]')).not.toBeNull();
  const dismiss = host.querySelector<HTMLButtonElement>('[data-ouro-part="dismiss"]')!;
  dismiss.focus();
  await act(async () => dismiss.click());
  expect(host.querySelector('[data-ouro-part="dismiss"]')).toBeNull();
  expect(host.querySelector('[aria-label="Agent settings"]')).toBeNull();
  expect(host.textContent).toContain("Turn task alerts on");
  expect(host.textContent).toContain("Task alerts are on.");
  await expect.element(message).toHaveFocus();
});

it("keeps the setting description on one line when the phone pane has room", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  host.style.width = "300px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  await sendRequest();

  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  const descriptionId = setting.element().getAttribute("aria-describedby");
  const description = document.getElementById(descriptionId!);
  expect(description).not.toBeNull();
  const lineHeight = Number.parseFloat(getComputedStyle(description!).lineHeight);
  expect(description!.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight + 1);
  const label = document.getElementById(setting.element().getAttribute("aria-labelledby")!);
  const receiptText = host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest(".sticky")!.firstElementChild!;
  expect(Math.abs(label!.getBoundingClientRect().left - receiptText.getBoundingClientRect().left)).toBeLessThanOrEqual(1);
  const scroller = host.querySelector<HTMLElement>('[aria-label="Settings options"]')!;
  await expect.poll(() => {
    const viewport = scroller.getBoundingClientRect();
    return [...scroller.querySelectorAll<HTMLElement>('[data-ouro="switch"]')].flatMap((row) => {
      const bounds = row.getBoundingClientRect();
      const visible = Math.min(bounds.bottom, viewport.bottom) - Math.max(bounds.top, viewport.top);
      if (visible <= 1 || (bounds.top >= viewport.top - 1 && bounds.bottom <= viewport.bottom + 1)) return [];
      return [{ text: row.textContent, top: bounds.top - viewport.top, bottom: bounds.bottom - viewport.bottom }];
    });
  }).toEqual([]);
  const bottomGap = () => {
    const bottom = scroller.getBoundingClientRect().bottom;
    const rowBottoms = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="switch"]')]
      .map((row) => row.getBoundingClientRect().bottom)
      .filter((edge) => edge <= bottom + 1);
    return bottom - Math.max(...rowBottoms);
  };
  expect(bottomGap()).toBeLessThanOrEqual(32);
});

it.each(["light", "dark"] as const)("keeps the settings pane on one %s surface", async (scheme) => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  if (scheme === "dark") host.className = "dark";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  await sendRequest();

  const pane = host.querySelector<HTMLElement>('[aria-label="Agent settings"]')!;
  const scroller = host.querySelector<HTMLElement>('[aria-label="Settings options"]')!;
  const line = host.querySelector<HTMLElement>(".sticky")!;
  const surface = getComputedStyle(pane).backgroundColor;
  expect(getComputedStyle(scroller).backgroundColor).toBe(surface);
  expect(getComputedStyle(line).backgroundColor).toBe(surface);
});

it.each(["light", "dark"] as const)("makes the demo's scrolling edge visible in %s", async (scheme) => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  host.style.width = "300px";
  if (scheme === "dark") host.className = "dark";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  await sendRequest();
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();

  const scroller = host.querySelector<HTMLElement>('[aria-label="Settings options"]')!;
  const row = scroller.querySelector<HTMLElement>('[data-ouro="switch"]')!;
  scroller.style.scrollSnapType = "none";
  scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + row.offsetHeight / 2;
  await act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
  const bounds = row.getBoundingClientRect();
  const top = scroller.getBoundingClientRect().top;
  expect(bounds.top).toBeLessThan(top);
  expect(bounds.bottom).toBeGreaterThan(top);
  const issues = findDesignIssues({}).filter((issue) =>
    issue.rule === "cut-off-edge" && scroller.matches(`[data-ouro-check-ref~="${issue.ref}"]`));
  expect(issues).toEqual([]);
});

it("keeps the request, pane controls, and changed row visible in a short viewport", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 500);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));

  const message = await sendRequest();
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  const dismiss = page.getByRole("button", { name: /^Dismiss/ });
  await expect.element(dismiss).toBeVisible();
  const highlight = host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
  await expect.poll(() => getComputedStyle(highlight).opacity).toBe("0");

  const receipt = dismiss.element().closest(".sticky")!.getBoundingClientRect();
  const target = setting.element().closest('[data-ouro="switch"]')!.getBoundingClientRect();
  expect(target.top - receipt.bottom).toBeGreaterThanOrEqual(8);
  expect(target.top - receipt.bottom).toBeLessThanOrEqual(16);
  for (const element of [
    message.element(),
    page.getByRole("heading", { name: "Agent settings" }).element(),
    dismiss.element(),
    setting.element(),
  ]) {
    const bounds = element.getBoundingClientRect();
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(innerHeight);
  }
  await expect.element(message).toHaveFocus();
});

it("keeps the receipt and changed row whole as the viewport is resized", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  host = document.createElement("div");
  host.style.width = "300px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  const message = await sendRequest();
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();

  for (const height of [500, 844]) {
    await page.viewport(390, height);
    await expect.poll(() => {
      const scroller = host!.querySelector<HTMLElement>('[aria-label="Settings options"]')!;
      const viewport = scroller.getBoundingClientRect();
      const receipt = scroller.querySelector('[data-ouro-part="dismiss"]')!.closest(".sticky")!.getBoundingClientRect();
      const row = setting.element().closest('[data-ouro="switch"]')!.getBoundingClientRect();
      return {
        receipt: receipt.top >= viewport.top && receipt.bottom <= viewport.bottom,
        row: row.top >= receipt.bottom + 4 && row.bottom <= viewport.bottom - 4,
      };
    }).toEqual({ receipt: true, row: true });
    await expect.element(message).toHaveFocus();
  }
});

it.each([
  { width: 320, height: 568, paneWidth: 230 },
  { width: 390, height: 500, paneWidth: 300 },
  { width: 390, height: 600, paneWidth: 300 },
  { width: 390, height: 700, paneWidth: 300 },
  { width: 390, height: 844, paneWidth: 300 },
  { width: 1280, height: 800, paneWidth: 560 },
])("keeps the receipt and neighboring settings whole at $width by $height px", async ({ width, height, paneWidth }) => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(width, height);
  host = document.createElement("div");
  host.style.width = `${paneWidth}px`;
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  await sendRequest();

  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  const scroller = host.querySelector<HTMLElement>('[aria-label="Settings options"]')!;
  const clearEdges = () => {
    const viewport = scroller.getBoundingClientRect();
    const top = viewport.top + scroller.clientTop;
    const bottom = top + scroller.clientHeight;
    const receipt = scroller.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
    const clipped = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="switch"]')].flatMap((row) => {
      const bounds = row.getBoundingClientRect();
      const visible = Math.min(bounds.bottom, bottom) - Math.max(bounds.top, top);
      return visible <= 1 || (bounds.top >= top + 4 && bounds.bottom <= bottom - 4) ? [] : [row.textContent?.trim()];
    });
    return { receiptVisible: !receipt || (receipt.top >= top && receipt.bottom <= bottom), clipped };
  };
  expect(scroller.querySelector('[data-ouro-part="dismiss"]')).not.toBeNull();
  await expect.poll(clearEdges).toEqual({ receiptVisible: true, clipped: [] });
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(setting).not.toBeChecked();
  await expect.element(setting).toHaveFocus();
  await expect.poll(clearEdges).toEqual({ receiptVisible: true, clipped: [] });
  const heading = page.getByRole("heading", { name: "Agent settings" }).element();
  const lineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight);
  expect(heading.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight + 1);
});

it("keeps the pane open when a person changes the shown setting", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(1280, 800);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  await sendRequest();

  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect.element(setting).toBeChecked();
  const control = setting.element();
  control.focus();
  await userEvent.click(setting);
  await expect.element(setting).not.toBeChecked();
  await expect.poll(() => host!.querySelector('[data-ouro-part="dismiss"]')).toBeNull();
  expect(host.querySelector('[aria-label="Agent settings"]')).not.toBeNull();
  expect(document.activeElement).toBe(control);

  await sendRequest("Turn task alerts on");
  await expect.element(setting).toBeChecked();
  await expect.element(page.getByRole("button", { name: "Close" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Dismiss change", exact: true })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /^Dismiss/ }));
  expect(host.querySelector('[aria-label="Agent settings"]')).not.toBeNull();
  await expect.element(setting).toBeChecked();
  await expect.element(setting).toHaveFocus();
});

it("keeps the restored setting in the pane after Undo", async () => {
  size = { width: innerWidth, height: innerHeight };
  await page.viewport(1280, 800);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<AgentChangeDemo />));
  await sendRequest();

  await expect.element(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(page.getByRole("switch", { name: "Task alerts" })).not.toBeChecked();
  expect(host.querySelector('[aria-label="Agent settings"]')).not.toBeNull();
  expect(host.querySelector('[data-ouro-part="dismiss"]')).toBeNull();
  expect(host.textContent).toContain("Undid: task alerts are off.");
  await expect.element(page.getByRole("button", { name: "Close" })).toBeVisible();
  await expect.poll(() => document.activeElement?.getAttribute("role")).toBe("switch");
  await userEvent.click(page.getByRole("button", { name: "Close" }));
  expect(host.textContent).toContain("Undid: task alerts are off.");
});
