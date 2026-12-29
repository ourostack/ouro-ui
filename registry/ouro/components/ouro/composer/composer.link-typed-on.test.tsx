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

it("leaves a person who typed on alone when the link popover's code arrives, and opens it the next time they ask", async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const seen: string[] = [];
  await act(async () => root!.render(<Composer format="rich" label="Message" defaultValue="words" onValueChange={(value) => void seen.push(value)} onSend={() => {}} />));
  await expect.poll(() => editors().length).toBe(1);
  await userEvent.click(editors()[0]!);
  await askForLink();
  await userEvent.keyboard("!");
  await expect.poll(() => seen.at(-1)).toContain("!");

  await act(async () => {
    code.arrive();
    await import("./composer-lazy");
  });
  expect(linkForm()).toBeNull();
  expect(document.activeElement).toBe(editors()[0]);
  await askForLink();
  await expect.poll(linkForm).not.toBeNull();
});
