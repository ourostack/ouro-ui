import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { loadSheet, useLatchedSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// A held load that fails, in a file of its own because the loader keeps one load for a whole file.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
});

function Probe({ open }: { open: boolean }) {
  const { asSheet, waiting } = useLatchedSheet(true, open);
  return <span data-as-sheet={String(asSheet)} data-waiting={String(waiting)} />;
}

const read = () => host?.querySelector("span")?.dataset;

it("stops waiting the moment the sheet's code fails to load, without running out the wait", async () => {
  let fail!: (error: Error) => void;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<Probe open={false} />));
  const load = loadSheet(() => new Promise((_, reject) => (fail = reject)));
  await act(async () => root!.render(<Probe open />));
  expect(read()?.waiting).toBe("true");

  await act(async () => {
    fail(new Error("made-up network failure"));
    await load.catch(() => {});
  });
  expect(read()?.waiting).toBe("false");
  expect(read()?.asSheet).toBe("false");
});
