import { createRoot, type Root } from "react-dom/client";
import { type ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { server } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// What windowing saves MessageList in a long conversation: 600 messages drawn whole (windowing={false}, as every
// MessageList was before) and windowed. Each arm reports how many messages and elements are in the page, and how many
// message components React renders in three commits: the first draw, the app drawing the list again (as when someone
// types in the composer), and a page of 100 older messages going in above a reader scrolled up. Renders are counted, not
// timed: a count is the work itself, so a busy runner cannot move it, where a time only ever grows with load (#2217, #2469,
// #4665). The counts are the cause of the milliseconds a reader waits for, whatever the runner.

const COUNT = 600;
const PAGE = 100;
const roots: Root[] = [];
let mounted: Element[] = [];
/** How many times a message component rendered since the count was last taken. */
let rendered = 0;
const takeRendered = () => {
  const count = rendered;
  rendered = 0;
  return count;
};

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const frame = () => new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

function Entry({ id }: { id: number }) {
  rendered++;
  const lines = ((id % 4) + 4) % 4;
  return (
    <Message
      id={`m${id}`}
      role={id % 3 === 0 ? "user" : "assistant"}
      name={id % 3 === 0 ? "Ana" : "Ouro"}
      quote={id % 17 === 0 ? { author: "Ana", excerpt: `Message ${id - 3}` } : undefined}
    >
      {`Message ${id}.${" A few more words, as people write.".repeat(lines * 3)}`}
    </Message>
  );
}

/** A conversation's worth of messages: a few lengths, both sides, with a quote now and then. */
function Chat({ from, count, windowing }: { from: number; count: number; windowing: boolean }) {
  return (
    <MessageList label="Conversation" style={{ height: 700, width: 420 }} windowing={windowing}>
      {Array.from({ length: count }, (_, offset) => (
        <Entry key={from + offset} id={from + offset} />
      ))}
    </MessageList>
  );
}

interface Counts {
  messages: number;
  elements: number;
  firstDraw: number;
  redraw: number;
  prepend: number;
}

async function measure(windowing: boolean): Promise<Counts> {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  takeRendered();
  await act(async () => root.render(<Chat from={0} count={COUNT} windowing={windowing} />));
  for (let wait = 0; wait < 6; wait++) await frame();
  const firstDraw = takeRendered();
  const list = host.querySelector<HTMLElement>('[data-ouro="message-list"]')!;
  const messages = list.querySelectorAll('[data-ouro="message"]').length;
  const elements = list.querySelectorAll("*").length;
  await act(async () => root.render(<Chat from={0} count={COUNT} windowing={windowing} />));
  for (let wait = 0; wait < 3; wait++) await frame();
  const redraw = takeRendered();
  // Up the conversation, a page of older messages loads above.
  const scroller = list.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await act(async () => void (scroller.scrollTop = scroller.scrollHeight / 2));
  for (let wait = 0; wait < 5; wait++) await frame();
  takeRendered();
  await act(async () => root.render(<Chat from={-PAGE} count={COUNT + PAGE} windowing={windowing} />));
  for (let wait = 0; wait < 5; wait++) await frame();
  const prepend = takeRendered();
  await act(async () => root.unmount());
  roots.splice(roots.indexOf(root), 1);
  return { messages, elements, firstDraw, redraw, prepend };
}

const report = (name: string, counts: Counts) =>
  `${name}: ${counts.messages} messages and ${counts.elements} elements in the page; ${counts.firstDraw} message renders in the first draw, ${counts.redraw} when the app draws again, ${counts.prepend} as a page of ${PAGE} older messages goes in (counted, so the same on any runner)`;

// One browser and a fine pointer: the counts compare like with like, and the touch project would only repeat them.
describe("MessageList windowing benchmark", () => {
  it.runIf(server.browser === "chromium" && matchMedia("(pointer: fine)").matches)("draws a conversation of 600 messages in a fraction of the elements and renders it takes drawn whole", async ({ annotate }) => {
    const whole = await measure(false);
    const windowed = await measure(true);
    await annotate(report("whole (windowing={false})", whole), "benchmark");
    await annotate(report("windowed", windowed), "benchmark");
    expect(whole.messages).toBe(COUNT);
    expect(windowed.messages).toBeLessThan(60);
    expect(windowed.elements).toBeLessThan(whole.elements / 20);
    expect(whole.firstDraw).toBeGreaterThanOrEqual(COUNT);
    expect(windowed.firstDraw, "message renders in the first draw").toBeLessThan(whole.firstDraw / 2);
    expect(windowed.redraw, "message renders when the app draws again").toBeLessThan(whole.redraw / 2);
    expect(windowed.prepend, "message renders as an older page goes in").toBeLessThan(whole.prepend / 2);
  });
});

/** How many times each row component rendered, by key, in the commits since it was last cleared. */
const renders = new Map<number, number>();

function Row({ id }: { id: number }) {
  renders.set(id, (renders.get(id) ?? 0) + 1);
  return (
    <Message id={`r${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"}>
      {`Row ${id}.${" A few more words, as people write.".repeat(((id % 4) + 4) % 4 * 3)}`}
    </Message>
  );
}

function Flat({ from, count }: { from: number; count: number }) {
  const rows: ReactNode[] = Array.from({ length: count }, (_, offset) => <Row key={from + offset} id={from + offset} />);
  return (
    <MessageList label="Conversation" style={{ height: 700, width: 420 }}>
      {rows}
    </MessageList>
  );
}

/**
 * Waits until the list has drawn every row it means to. It draws them a slice at a time, each after a frame and a task, so a
 * fixed number of frames can end between two slices on a busy runner, and the rows still to come then count against the page (#7337).
 */
async function settle(scroller: HTMLElement) {
  let last = "";
  await expect
    .poll(async () => {
      await frame();
      const slots = [...scroller.querySelectorAll("[data-ouro-message-list-slot]")].map((slot) => slot.getAttribute("data-ouro-message-list-slot"));
      const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${slots.join(",")}`;
      const same = now === last && !scroller.hasAttribute("data-ouro-message-list-drawing");
      last = now;
      return same;
    })
    .toBe(true);
}

describe("MessageList older page", () => {
  it("lands a page of 200 older rows above a scrolled-up reader as space, drawing and rendering only the band in that commit", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Flat from={0} count={500} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    await act(async () => void (scroller.scrollTop = scroller.scrollHeight / 2));
    await settle(scroller);
    const band = host.querySelectorAll("[data-ouro-message-list-slot]").length;
    renders.clear();
    await act(async () => root.render(<Flat from={-200} count={700} />));
    const slots = host.querySelectorAll("[data-ouro-message-list-slot]").length;
    expect(slots).toBeLessThanOrEqual(band + 2);
    expect(renders.size).toBeLessThanOrEqual(band + 2);
    expect([...renders.keys()].some((id) => id < 0)).toBe(false);
  });

  it("renders about a fifth of the rows, not the list again, when a short list the reader scrolled up in takes 200 older rows and 360 newer in one commit", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Flat from={0} count={40} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    await act(async () => void (scroller.scrollTop = 200));
    await settle(scroller);
    renders.clear();
    await act(async () => root.render(<Flat from={-200} count={600} />));
    expect(host.querySelectorAll("[data-ouro-message-list-slot]").length).toBeLessThanOrEqual(81);
    // Those, and the band the window then finds for the view: a fifth of the 560 rows the list would draw whole.
    expect(renders.size).toBeLessThanOrEqual(120);
  });
});
