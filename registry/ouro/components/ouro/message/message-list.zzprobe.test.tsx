import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Its own file, so the find layer's code loads here, before the list under test mounts, and nowhere earlier.
const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const chat = (length: number, anchor?: string) => (
  <MessageList label="Chat" initialAnchor={anchor} style={{ height: 240 }} find={{ query: "lunch", current: 0 }}>
    {Array.from({ length }, (_, index) => (
      <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
        {index === 12 ? "Lunch at noon?" : `Message ${index}`}
      </Message>
    ))}
  </MessageList>
);

function mount(): { root: Root; host: HTMLElement } {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  return { root, host };
}

function snap(host: HTMLElement) {
  const sc = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const c = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const m = host.querySelector("#m12");
  const v = sc.getBoundingClientRect();
  const b = m?.getBoundingClientRect();
  return JSON.stringify({ st: Math.round(sc.scrollTop), sh: sc.scrollHeight, vis: getComputedStyle(c).visibility, m12: !!m, top: b && Math.round(b.top - v.top), bot: b && Math.round(b.bottom - v.top), n: host.querySelectorAll("[id^=m]").length, ids: [...host.querySelectorAll("[id^=m]")].map((x) => x.id).filter((x,i,a)=>i===0||i===a.length-1).join(","), owed: sc.hasAttribute("data-ouro-scroll-owed") });
}

describe("PROBE", () => {
  it.each([[undefined],["m12"]])("probe preloaded %s", async (anchor) => {
    (globalThis as any).__dbg = [];
    const first = mount();
    await act(async () => first.root.render(chat(30)));
    await expect.poll(() => CSS.highlights.get("ouro-find-current")?.size).toBe(1);
    await act(async () => first.root.unmount());
    const { root, host } = mount();
    flushSync(() => root.render(chat(300, anchor)));
    const out = [snap(host)];
    await new Promise<void>((resolve) => {
      const tick = () => { out.push(snap(host)); if (out.length >= 8) resolve(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    throw new Error("PROBE " + String(anchor) + " " + out.join(" | ") + " DBG " + JSON.stringify((globalThis as any).__dbg));
  });
});
