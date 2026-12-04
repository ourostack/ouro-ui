import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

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
const bubble = (id: string) => document.getElementById(id)!.querySelector<HTMLElement>("[data-ouro-message-content]")!;

describe("MessageList arrival", () => {
  it("draws an arriving message at once while the reader types, with or without reduced motion", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const ids = [`u1-${reduced}`, `a1-${reduced}`];
      const render = await start(ids);
      const composer = document.createElement("textarea");
      document.body.append(composer);
      hosts.push(composer);
      composer.focus();
      await userEvent.type(composer, "draft");
      const arrived = `a2-${reduced}`;
      const arrivals: string[] = [];
      const onAnimationStart = (event: Event) => {
        const name = (event as AnimationEvent).animationName;
        if (name.startsWith("ouro-message-")) arrivals.push(name);
      };
      document.addEventListener("animationstart", onAnimationStart, true);
      try {
        await render([...ids, arrived]);
        const article = document.getElementById(arrived)!;
        await frames(2);
        expect(document.activeElement).toBe(composer);
        expect(composer.value).toBe("draft");
        expect(bubble(arrived).textContent).toBe(`Message ${arrived}`);
        expect(article.hasAttribute("data-starting-style")).toBe(false);
        expect(article.getAnimations({ subtree: true })).toEqual([]);
        expect(arrivals).toEqual([]);
        await userEvent.type(composer, " more");
        expect(composer.value).toBe("draft more");
        expect(article.getAnimations({ subtree: true })).toEqual([]);
      } finally {
        document.removeEventListener("animationstart", onAnimationStart, true);
      }
    }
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
