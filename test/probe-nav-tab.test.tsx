import { composeStories } from "@storybook/react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page, server, userEvent } from "vitest/browser";
import * as stories from "@/registry/ouro/components/ouro/navigation-menu/navigation-menu.stories";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Probe only (lane-wip, #5712): does Tab reach the links in NavigationMenu's open Cookbooks panel? Each case fails on
// purpose with what it saw, so the log carries it.

const { Playground, InContext } = composeStories(stories);
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  await page.viewport(1280, 800);
});

const frames = async (count: number) => {
  for (let index = 0; index < count; index++) await new Promise((done) => requestAnimationFrame(done));
};
const label = (element: Element | null) => {
  if (!element || element === document.body) return "body";
  const part = element.getAttribute("data-ouro-part");
  return `${element.tagName.toLowerCase()}${part ? `[${part}]` : ""}"${(element.textContent ?? "").trim().slice(0, 24)}"`;
};
// The link's place inside the menu's portal, as the motion sweep names it: tag:index from the portal's child down.
const placeOf = (element: Element | null) => {
  const parts: string[] = [];
  for (let node = element; node && node.parentElement && node.parentElement !== document.body; node = node.parentElement) {
    parts.unshift(`${node.tagName.toLowerCase()}:${[...node.parentElement.children].indexOf(node)}`);
  }
  return parts.join(">");
};
const link = (text: string) => [...document.querySelectorAll<HTMLAnchorElement>('[data-ouro-part="panel-link"]')].find((anchor) => anchor.textContent?.includes(text)) ?? null;
const trigger = (text: string) => [...host!.querySelectorAll<HTMLButtonElement>('[data-ouro-part="trigger"]')].find((button) => button.textContent?.includes(text))!;

async function render(Story: typeof Playground) {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<Story />));
  await frames(5);
}

async function tabs(count: number, keys: string) {
  const seen: string[] = [];
  for (let press = 0; press < count; press++) {
    await userEvent.keyboard(keys);
    await frames(3);
    seen.push(label(document.activeElement));
  }
  return seen.join(" -> ");
}

describe.each([["Playground", Playground], ["InContext", InContext]] as const)("NavigationMenu %s", (_name, Story) => {
  it("Tab from the Cookbooks trigger, its panel opened by a press", async () => {
    await render(Story);
    await userEvent.click(trigger("Cookbooks"));
    await frames(20);
    trigger("Cookbooks").focus();
    const plain = await tabs(5, "{Tab}");
    expect(`${server.browser} ${server.platform}: open=${link("Yours") !== null}; Tab: ${plain}`).toBe("");
  });

  it("Option/Alt+Tab from the Cookbooks trigger, its panel opened by a press", async () => {
    await render(Story);
    await userEvent.click(trigger("Cookbooks"));
    await frames(20);
    trigger("Cookbooks").focus();
    const alt = await tabs(5, "{Alt>}{Tab}{/Alt}");
    expect(`${server.browser} ${server.platform}: Alt+Tab: ${alt}`).toBe("");
  });

  it("Tab from the Cookbooks trigger, its panel opened by Enter", async () => {
    await render(Story);
    trigger("Cookbooks").focus();
    await userEvent.keyboard("{Enter}");
    await frames(20);
    const plain = await tabs(5, "{Tab}");
    expect(`${server.browser} ${server.platform}: open=${link("Yours") !== null}; Tab: ${plain}`).toBe("");
  });

  it("names the Yours link by its place, switched to from Recipes and opened fresh", async () => {
    await render(Story);
    await userEvent.click(trigger("Recipes"));
    await frames(20);
    await userEvent.click(trigger("Cookbooks"));
    await frames(3);
    const switching = placeOf(link("Yours"));
    await frames(40);
    const switched = placeOf(link("Yours"));
    await userEvent.click(trigger("Cookbooks"));
    await frames(40);
    await userEvent.click(trigger("Cookbooks"));
    await frames(40);
    const fresh = placeOf(link("Yours"));
    expect(`${server.browser}: while switching ${switching}; after the switch ${switched}; opened fresh ${fresh}`).toBe("");
  });
});
