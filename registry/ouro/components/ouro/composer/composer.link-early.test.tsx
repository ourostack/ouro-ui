import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// The link popover's code, held until a test lets it arrive, as on a slow connection.
const code = vi.hoisted(() => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  return { arrive, arrived, asked: false };
});
vi.mock("./composer-lazy", async (importOriginal) => {
  code.asked = true;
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

it("opens the link popover once its code arrives, in the editor the person is still in", async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <>
        <Composer format="rich" label="First" defaultValue="first" onSend={() => {}} />
        <Composer format="rich" label="Second" defaultValue="second" onSend={() => {}} />
      </>,
    ),
  );
  await expect.poll(() => editors().length).toBe(2);
  // Fetched as the editor mounts, before anyone asks for a link.
  await expect.poll(() => code.asked).toBe(true);
  const [first, second] = editors();
  await userEvent.click(first!);
  await askForLink();
  await userEvent.click(second!);
  await askForLink();
  expect(linkForm()).toBeNull();

  await act(async () => code.arrive());
  await expect.poll(linkForm).not.toBeNull();
  expect(document.querySelectorAll("[data-ouro-composer-link]")).toHaveLength(1);
  await expect.poll(() => document.activeElement).toBe(linkForm()!.querySelector("input[type=url]"));
  await userEvent.keyboard("{Escape}");
  await expect.poll(linkForm).toBeNull();
  await expect.poll(() => document.activeElement).toBe(second);
});
