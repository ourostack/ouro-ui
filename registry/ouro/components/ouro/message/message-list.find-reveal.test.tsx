import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListFindReport } from "@/registry/ouro/components/ouro/message/message-list";
import { MessageFindLayer } from "@/registry/ouro/components/ouro/message/message-list-parts";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

beforeAll(() => import("@/registry/ouro/components/ouro/message/message-list-parts"));

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of mounted) host.remove();
  mounted = [];
});

/**
 * Logs every scrollTo on the scroller and every scrollIntoView on the page, each with the time since the
 * test's start and a short stack naming its caller, so a failed count says who scrolled.
 */
function logScrolls(scroller: HTMLElement) {
  const startedAt = performance.now();
  const lines: string[] = [];
  const note = (kind: string, options?: unknown) => {
    const stack = (new Error().stack ?? "").split("\n").slice(3, 8).map((line) => line.trim().replace(/^at /, ""));
    lines.push(`${(performance.now() - startedAt).toFixed(0)} ms ${kind} ${JSON.stringify(options)}\n    ${stack.join("\n    ")}`);
  };
  const scrollTo = scroller.scrollTo.bind(scroller) as (options: ScrollToOptions) => void;
  scroller.scrollTo = ((options: ScrollToOptions) => {
    note("scrollTo", options);
    scrollTo(options);
  }) as typeof scroller.scrollTo;
  const intoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element, options?: boolean | ScrollIntoViewOptions) {
    note("scrollIntoView", options);
    return intoView.call(this, options as ScrollIntoViewOptions);
  };
  return {
    lines,
    restore: () => {
      Element.prototype.scrollIntoView = intoView;
    },
    /** Runs the assertions, and adds the call log to the failure they throw. */
    async report(check: () => unknown) {
      try {
        await check();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`${message}\nScroll calls:\n${lines.join("\n") || "none"}`, { cause: error });
      }
    },
  };
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function Chat({ current, hasOlder, twice, tall, at, shape, report }: { current: number; hasOlder?: boolean; twice?: boolean; tall?: boolean; at?: number; shape?: "pair" | "heading" | undefined; report: MessageListFindReport[] }) {
  const [reports] = useState(report);
  return (
    <MessageList label="Chat" style={{ height: 300, width: 360 }} hasOlder={hasOlder} find={{ query: "needle", current }} onFindMatches={(next) => reports.push(next)}>
      {Array.from({ length: 400 }, (_, id) =>
        id === 200 && shape === "heading" ? (
          <h2 key={id} id="head" style={{ height: 80, margin: 0 }}>
            Day needle
          </h2>
        ) : id === 200 && shape === "pair" ? (
          <div key={id}>
            <Message id="first" role="user" name="Ana" style={{ height: 80, boxSizing: "border-box" }}>
              Pair needle
            </Message>
            <Message id="second" role="assistant" name="Ana" style={{ height: 80, boxSizing: "border-box" }}>
              Pair second
            </Message>
          </div>
        ) : (
        <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name="Ana" style={{ height: id === 200 && tall ? undefined : 80, boxSizing: "border-box" }}>
          {id === 200 && tall ? <div style={{ height: 1200 }} /> : null}
          {id === 200 && twice ? "Message 200 needle needle" : id === 3 || id === 200 || id === at ? `Message ${id} needle` : `Message ${id}`}
        </Message>
        ),
      )}
    </MessageList>
  );
}

describe("MessageList find in a windowed list", () => {
  it("draws a match that is not drawn, scrolls it into view and highlights it as the current one", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat current={0} report={report} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    expect(host.querySelector("#m200")).toBeNull();
    await act(async () => root.render(<Chat current={1} report={report} />));
    await expect.poll(() => host.querySelector("#m200") !== null).toBe(true);
    await expect.poll(async () => {
      await frame();
      const row = host.querySelector("#m200")!.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      return row.top >= view.top && row.bottom <= view.bottom;
    }).toBe(true);
    await expect.poll(() => [...(CSS.highlights.get("ouro-find-current") ?? [])].map((range) => range.toString())).toEqual(["needle"]);
    expect(report.at(-1)).toEqual({ count: 2, current: 1, partial: false });
  });

  it.each([
    ["a message", undefined, "#m200"],
    ["the first message of a child that holds several", "pair", "#first"],
    ["a child that holds no message", "heading", "#head"],
  ] as const)("centres %s that holds the match, not another", async (_name, shape, selector) => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat shape={shape} current={0} report={report} />));
    await act(async () => root.render(<Chat shape={shape} current={1} report={report} />));
    await expect.poll(() => host.querySelector(selector) !== null).toBe(true);
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    await expect.poll(async () => {
      await frame();
      const row = host.querySelector(selector)!.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      return Math.round(Math.abs(row.top + row.height / 2 - (view.top + view.height / 2)) / 10);
    }).toBe(0);
  });

  it("does not move a match that is drawn already to the middle of the list", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat at={5} current={0} report={report} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    await expect.poll(() => host.querySelector("#m5") !== null).toBe(true);
    await act(async () => root.render(<Chat at={5} current={1} report={report} />));
    await frame();
    await frame();
    const row = host.querySelector("#m5")!.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    expect(Math.abs(row.top + row.height / 2 - (view.top + view.height / 2))).toBeGreaterThan(30);
  });

  it("reserves room for the pill once centring a match leaves the list away from the end, with nothing to earn it the usual way", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat current={0} report={report} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    await act(async () => root.render(<Chat current={1} report={report} />));
    await expect.poll(() => host.querySelector("#m200") !== null).toBe(true);
    await expect.poll(() => host.querySelector("[data-ouro-message-list-jump]") !== null).toBe(true);
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
  });

  it("reports that more matches may lie in history that has not loaded", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat current={0} hasOlder report={report} />));
    expect(report.at(-1)?.partial).toBe(true);
  });

  it("draws the message again for the next match inside it after the window moved away", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat twice current={1} report={report} />));
    await expect.poll(() => host.querySelector("#m200") !== null).toBe(true);
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    await act(async () => scroller.scrollTo({ top: 0, behavior: "instant" }));
    await expect.poll(() => host.querySelector("#m200") === null).toBe(true);
    await act(async () => root.render(<Chat twice current={2} report={report} />));
    await expect.poll(() => host.querySelector("#m200") !== null).toBe(true);
    await expect.poll(() => [...(CSS.highlights.get("ouro-find-current") ?? [])].map((range) => range.toString())).toEqual(["needle"]);
    expect(report.at(-1)).toEqual({ count: 3, current: 2, partial: false });
  });

  it("scrolls to the match itself once its message is drawn, when the message is taller than the list", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat tall current={0} report={report} />));
    await act(async () => root.render(<Chat tall current={1} report={report} />));
    await expect.poll(() => host.querySelector("#m200") !== null).toBe(true);
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    await expect.poll(async () => {
      await frame();
      const match = ([...(CSS.highlights.get("ouro-find-current") ?? [])][0] as Range | undefined)?.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      return match !== undefined && match.top >= view.top && match.bottom <= view.bottom;
    }).toBe(true);
  });

  it("scrolls to the match again when another scroll lands over the find's own, once that scroll ends", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat tall current={0} report={report} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    const scrollTo = scroller.scrollTo.bind(scroller) as (options: ScrollToOptions) => void;
    let landed = false;
    let over = false;
    scroller.scrollTo = ((options: ScrollToOptions) => {
      scrollTo(options);
      // Another scroll, such as the list's own reveal, lands once the find's has come to rest.
      if (!landed && options.behavior === "smooth") {
        landed = true;
        void (async () => {
          let still = 0;
          for (let last = -1; still < 4; ) {
            await frame();
            still = scroller.scrollTop === last ? still + 1 : 0;
            last = scroller.scrollTop;
          }
          scroller.scrollTop -= 150;
          over = true;
        })();
      }
    }) as typeof scroller.scrollTo;
    await act(async () => root.render(<Chat tall current={1} report={report} />));
    await expect.poll(() => over).toBe(true);
    await expect.poll(async () => {
      await frame();
      const match = ([...(CSS.highlights.get("ouro-find-current") ?? [])][0] as Range | undefined)?.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      return match !== undefined && match.top >= view.top + 46 && match.bottom <= view.bottom - 46;
    }).toBe(true);
  });

  it("brings the match back at most four times when scrolls keep landing over it", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat tall current={0} report={report} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    const scrollTo = scroller.scrollTo.bind(scroller) as (options: ScrollToOptions) => void;
    let calls = 0;
    scroller.scrollTo = ((options: ScrollToOptions) => {
      scrollTo(options);
      calls += 1;
      void (async () => {
        let still = 0;
        for (let last = -1; still < 4; ) {
          await frame();
          still = scroller.scrollTop === last ? still + 1 : 0;
          last = scroller.scrollTop;
        }
        scroller.scrollTop -= 150;
      })();
    }) as typeof scroller.scrollTo;
    await act(async () => root.render(<Chat tall current={1} report={report} />));
    await expect.poll(() => calls).toBeGreaterThanOrEqual(5);
    let quiet = 0;
    for (let seen = calls, total = 0; quiet < 24 && total < 600; total += 1) {
      await frame();
      quiet = calls === seen ? quiet + 1 : 0;
      seen = calls;
    }
    expect(quiet).toBe(24);
  }, 40_000);

  it("does not scroll again when the match is gone by the time its scroll has come to rest", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat tall current={0} report={report} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    const log = logScrolls(scroller);
    const scrollTo = scroller.scrollTo;
    let calls = 0;
    scroller.scrollTo = ((options: ScrollToOptions) => {
      scrollTo(options);
      calls += 1;
      // Keep the tall spacer: collapsing the row can window it out and remount its original matching text.
      for (const part of host.querySelectorAll("#m200 [data-ouro-message-content]")) part.lastChild!.textContent = "gone";
    }) as typeof scroller.scrollTo;
    try {
      await act(async () => root.render(<Chat tall current={1} report={report} />));
      await log.report(() => expect.poll(() => calls).toBe(1));
      expect(host.querySelector("#m200 [data-ouro-message-content] > div")?.getBoundingClientRect().height).toBe(1200);
      await expect.poll(() => [...(CSS.highlights.get("ouro-find-current") ?? [])].map((range) => range.toString())).toEqual([]);
      for (let count = 0; count < 40; count += 1) await frame();
      await log.report(() => expect(calls).toBe(1));
    } finally {
      log.restore();
    }
  });

  it("does not scroll back to a match that was in the window, once the reader has moved away", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const report: MessageListFindReport[] = [];
    await act(async () => root.render(<Chat at={398} current={2} report={report} />));
    const scroller = host.querySelector<HTMLElement>("[data-ouro='message-list']")!.querySelector<HTMLElement>("[data-ouro-message-list-scroller]") ?? host.querySelector<HTMLElement>("[data-ouro='message-list']")!;
    await expect.poll(() => [...(CSS.highlights.get("ouro-find-current") ?? [])].map((range) => range.toString())).toEqual(["needle"]);
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -200 }));
      scroller.scrollTo({ top: scroller.scrollTop - 200, behavior: "instant" });
    });
    await frame();
    const top = scroller.scrollTop;
    await act(async () => host.querySelector("[data-ouro-message-list-slot]")!.parentElement!.append(document.createElement("i")));
    await frame();
    await frame();
    expect(scroller.scrollTop).toBe(top);
  });

  it("tells the newest onSettled it was given that its scroll has come, not the one from its first render", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const content = { current: host };
    const layer = (query: string, onSettled: () => void) => (
      <MessageFindLayer all={[]} keys={[]} find={{ query }} hasOlder={false} scroller={{ current: host }} content={content} slot="data-slot-key" onFindMatches={undefined} onMarks={() => {}} request={{ current: () => {} }} reserveJumpRoom={() => {}} onSettled={onSettled} />
    );
    const first = vi.fn();
    const second = vi.fn();
    await act(async () => root.render(layer("needle", first)));
    expect(first).toHaveBeenCalledTimes(1);
    await act(async () => root.render(layer("thread", second)));
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("asks for no message to be drawn when nothing matches", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const request = { current: vi.fn() };
    const content = { current: host };
    await act(async () =>
      root.render(
        <MessageFindLayer all={[]} keys={[]} find={{ query: "needle" }} hasOlder={false} scroller={{ current: host }} content={content} slot="data-slot-key" onFindMatches={undefined} onMarks={() => {}} request={request} reserveJumpRoom={() => {}} onSettled={() => {}} />,
      ),
    );
    await frame();
    expect(request.current).not.toHaveBeenCalled();
  });
});
