import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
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
});

const linkForm = () => document.querySelector<HTMLFormElement>("[data-ouro-composer-link]");
const editors = () => [...document.querySelectorAll<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]")];
const askForLink = () => userEvent.keyboard("{Control>}k{/Control}");

it("keeps the link popover closed in the conversation a person switched to while its code was loading, even with the same draft", async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const show = (conversation: string) =>
    act(async () => root!.render(<Composer format="rich" label="Message" conversation={conversation} value="words" onValueChange={() => {}} onSend={() => {}} />));
  await show("mia");
  await expect.poll(() => editors().length).toBe(1);
  await userEvent.click(editors()[0]!);
  await askForLink();
  await show("noor");
  expect(document.activeElement).toBe(editors()[0]);

  await act(async () => {
    code.arrive();
    await import("./composer-lazy");
  });
  expect(linkForm()).toBeNull();
  await askForLink();
  await expect.poll(linkForm).not.toBeNull();
});
