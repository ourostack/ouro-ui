import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { expectMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

function Chat({ ids }: { ids: string[] }) {
  return (
    <MessageList label="Conversation" style={{ height: 300 }}>
      {ids.map((id) => (
        <Message key={id} id={id} variant="chat" role={id.startsWith("u") ? "user" : "assistant"} name={id.startsWith("u") ? "Ana" : "Ouro"}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
}

async function start(ids: string[], { hidden = false } = {}) {
  const host = document.createElement("div");
  host.hidden = hidden;
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Chat ids={ids} />));
  return (next: string[]) => act(async () => root.render(<Chat ids={next} />));
}

const frames = async (count: number) => {
  for (let frame = 0; frame < count; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
};
const bubble = (id: string) => document.getElementById(id)!.querySelector<HTMLElement>('[data-ouro-part="bubble"]')!;
const fast = () => parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast"));

describe("MessageList arrival", () => {
  it("fades a new message's bubble in over the fast duration, with or without reduced motion, and scales nothing", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const ids = [`u1-${reduced}`, `a1-${reduced}`];
      const render = await start(ids);
      const sent = `u2-${reduced}`;
      const held = new Set<Animation>();
      // Capture the state before async act can outlive the arrival.
      const observer = new MutationObserver(() => {
        for (const animation of document.getElementById(sent)?.getAnimations({ subtree: true }) ?? []) {
          held.add(animation);
          animation.pause();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      let motion: Promise<void>;
      try {
        await render([...ids, sent]);
        motion = expectMotion(bubble(sent), {
          stem: "message",
          state: "data-starting-style",
          properties: { opacity: fast() },
          reduced,
        });
      } finally {
        observer.disconnect();
        for (const animation of held) animation.play();
      }
      await motion;
      await expect.poll(() => document.getElementById(sent)!.hasAttribute("data-starting-style")).toBe(false);
    }
  });

  it("animates only opacity on a sent and a received bubble, so nothing repaints each frame or grows the scroll range", async () => {
    const render = await start(["u1", "a1"]);
    await render(["u1", "a1", "u2", "a2"]);
    for (const element of [bubble("u2"), bubble("a2")]) {
      const animation = element.getAnimations().find((found): found is CSSAnimation => found instanceof CSSAnimation && found.animationName === "ouro-message-fade");
      expect(animation).toBeDefined();
      for (const frame of (animation!.effect as KeyframeEffect).getKeyframes()) {
        expect(Object.keys(frame).filter((key) => !["offset", "easing", "composite", "computedOffset", "opacity"].includes(key))).toEqual([]);
      }
    }
  });

  it("keeps the mark through another animation's end inside the message, and drops it when the arrival ends", async () => {
    const render = await start(["u1", "a1"]);
    await render(["u1", "a1", "u2"]);
    const article = document.getElementById("u2")!;
    expect(article.hasAttribute("data-starting-style")).toBe(true);
    // Paused, the arrival cannot end on its own while the test waits.
    for (const animation of article.getAnimations({ subtree: true })) animation.pause();
    bubble("u2").dispatchEvent(new AnimationEvent("animationend", { animationName: "ouro-pulse", bubbles: true }));
    await frames(3);
    expect(article.hasAttribute("data-starting-style")).toBe(true);
    bubble("u2").dispatchEvent(new AnimationEvent("animationend", { animationName: "ouro-message-fade", bubbles: true }));
    // It stays a frame, so the finished animation is not dropped in the same moment it ends.
    expect(article.hasAttribute("data-starting-style")).toBe(true);
    await expect.poll(() => article.hasAttribute("data-starting-style")).toBe(false);
  });

  it("drops the mark when the arrival is cancelled", async () => {
    const render = await start(["u1", "a1"]);
    await render(["u1", "a1", "u2"]);
    const article = document.getElementById("u2")!;
    for (const animation of article.getAnimations({ subtree: true })) animation.pause();
    bubble("u2").dispatchEvent(new AnimationEvent("animationcancel", { animationName: "ouro-message-fade", bubbles: true }));
    await expect.poll(() => article.hasAttribute("data-starting-style")).toBe(false);
  });

  it("draws the messages already there, and one that fills an empty list, with no arrival", async () => {
    const render = await start(["u1", "a1"]);
    expect(document.querySelector("[data-starting-style]")).toBeNull();
    await render([]);
    await render(["a9"]);
    expect(document.querySelector("[data-starting-style]")).toBeNull();
  });

  it("marks no arrival for a message that comes in while the list is hidden, so it does not grow in when shown", async () => {
    const render = await start(["u1", "a1"], { hidden: true });
    await render(["u1", "a1", "u2"]);
    expect(document.getElementById("u2")).not.toBeNull();
    expect(document.querySelector("[data-starting-style]")).toBeNull();
  });
});
