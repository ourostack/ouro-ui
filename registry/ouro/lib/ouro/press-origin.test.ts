import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { pressOrigin, type PressOrigin } from "@/registry/ouro/lib/ouro/press-origin";

const hosts: HTMLElement[] = [];
afterEach(() => hosts.splice(0).forEach((host) => host.remove()));

function button(): { el: HTMLButtonElement; origins: PressOrigin[] } {
  const el = document.body.appendChild(document.createElement("button"));
  el.textContent = "Go";
  hosts.push(el);
  const origins: PressOrigin[] = [];
  el.addEventListener("click", (event) => origins.push(pressOrigin(event)));
  return { el, origins };
}

it("reads a mouse click as a pointer press", async () => {
  const { el, origins } = button();
  await userEvent.click(el);
  expect(origins).toEqual(["pointer"]);
});

it("reads Enter and Space on a focused control as keyboard presses, and the next bare click as assistive technology's", async () => {
  const { el, origins } = button();
  el.focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard(" ");
  await expect.poll(() => origins).toEqual(["keyboard", "keyboard"]);
  await new Promise((done) => requestAnimationFrame(done));
  el.click();
  expect(origins).toEqual(["keyboard", "keyboard", "assistive-technology"]);
});

it("reads a click with no position and no key down as assistive technology's, and a key down elsewhere as no help", async () => {
  const { el, origins } = button();
  const other = button();
  el.click();
  other.el.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => other.origins).toEqual(["keyboard"]);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  el.click();
  expect(origins).toEqual(["assistive-technology", "assistive-technology"]);
});

it("ignores other keys", async () => {
  const { el, origins } = button();
  el.focus();
  await userEvent.keyboard("a");
  el.click();
  expect(origins).toEqual(["assistive-technology"]);
});

it("forgets a key that was never released once a pointer presses or focus leaves", async () => {
  const { el, origins } = button();
  const other = button();
  el.focus();
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await userEvent.click(other.el);
  el.click();
  el.focus();
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  el.blur();
  el.click();
  expect(origins).toEqual(["assistive-technology", "assistive-technology"]);
});
