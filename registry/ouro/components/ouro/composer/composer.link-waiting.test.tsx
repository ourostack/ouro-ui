import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { clearComposerDrafts, isApple } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// The link popover's code, held until a test lets it arrive, as on a slow connection.
const code = vi.hoisted(() => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  return { arrive, arrived };
});
vi.mock("./composer-lazy", async (importOriginal) => {
  await code.arrived;
  return importOriginal();
});

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  clearComposerDrafts();
});

const linkForm = () => document.querySelector<HTMLFormElement>("[data-ouro-composer-link]");

it("opens the link popover a person asked for before a format that also waited for the editor", async () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  flushSync(() => root!.render(<Composer format="rich" label="Message" name="message" defaultValue="a `b cd" onSend={() => {}} />));
  const box = host.querySelector<HTMLElement & { setSelectionRange(start: number, end: number): void }>("[data-ouro-composer-editor]")!;
  const press = (key: string) => flushSync(() => box.dispatchEvent(new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, ctrlKey: !isApple(), metaKey: isApple(), bubbles: true, cancelable: true })));
  box.focus();
  box.setSelectionRange(5, 7);
  press("k");
  press("b");
  expect(box.hasAttribute("data-lexical-editor")).toBe(false);
  await expect.poll(() => box.querySelector("strong")?.textContent).toBe("cd");
  expect(linkForm()).toBeNull();
  await act(async () => code.arrive());
  await expect.poll(linkForm).not.toBeNull();
});
