import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit.

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

function List({ count, row }: { count: number; row: number }) {
  return (
    <MessageList label="Rows" style={{ height: 200 }}>
      {Array.from({ length: count }, (_, index) => (
        <Message key={index} id={`r${index}`} variant="chat" role="assistant" name="Ana Lind" style={{ height: row }}>
          {`Row ${index}`}
        </Message>
      ))}
    </MessageList>
  );
}

/** How often the list read its scroll height from inside the whole-pixel rounding, as one message arrives. */
async function roundingReads(row: number) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<List count={8} row={row} />));
  await frame();
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const native = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")!;
  let reads = 0;
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get: () => {
      if (new Error().stack?.includes("keepWhole")) reads++;
      return native.get!.call(scroller);
    },
  });
  try {
    await act(async () => root.render(<List count={9} row={row} />));
    await frame();
  } finally {
    delete (scroller as { scrollHeight?: number }).scrollHeight;
  }
  return reads;
}

describe("MessageList whole-pixel rounding", () => {
  it("reads no scroll height while the content is already a whole number of pixels", async () => {
    expect(await roundingReads(60)).toBe(0);
  });

  it("still reads it when the content ends on a fraction of a pixel", async () => {
    expect(await roundingReads(60.4)).toBeGreaterThan(0);
  });
});
