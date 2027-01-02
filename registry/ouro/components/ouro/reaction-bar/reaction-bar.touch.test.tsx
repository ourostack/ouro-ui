import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { ReactionBar, type Reaction } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

let root: Root | undefined;
const nodes: Element[] = [];
afterEach(async () => {
  await act(async () => root?.unmount());
  for (const node of nodes.splice(0)) node.remove();
});

it("gives each ReactionBar button a target at least 44px square to a finger", async () => {
  expect(matchMedia("(pointer: coarse)").matches).toBe(true);
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <ReactionBar
        reactions={[{ key: "like", label: "Like", emoji: "👍", count: 2 }]}
        quick={[{ key: "heart", label: "Heart", emoji: "❤️" }]}
        onReact={() => {}}
        onMore={() => {}}
      />,
    ),
  );
  const buttons = [...host.querySelectorAll<HTMLElement>('[data-ouro-control="reaction-bar"]')];
  expect(buttons).toHaveLength(3);
  for (const button of buttons) {
    const rect = button.querySelector<HTMLElement>("[data-ouro-touch-target]")!.getBoundingClientRect();
    expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(rect.width).toBeGreaterThanOrEqual(44);
  }
});

it("never brings up the phone's keyboard when a tap takes the last reaction: focus passes over the reply field", async () => {
  function Message() {
    const [list, setList] = useState<Reaction[]>([{ key: "like", label: "Like", emoji: "👍", count: 1, mine: true }]);
    return (
      <div>
        <ReactionBar reactions={list} onReact={() => setList([])} />
        <input aria-label="Reply" />
        <button type="button">Send</button>
      </div>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(async () => root!.render(<Message />));
  const rect = host.querySelector('[data-ouro-part="reaction"]')!.getBoundingClientRect();
  const typed: EventTarget[] = [];
  host.querySelector("input")!.addEventListener("focus", (event) => typed.push(event.target!));
  await commands.touchStep({ type: "touchStart", x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  await commands.touchStep({ type: "touchEnd" });
  await expect.poll(() => host.querySelector('[data-ouro="reaction-bar"]')).toBeNull();
  await expect.poll(() => document.activeElement).toBe(host.querySelector("button"));
  expect(typed).toEqual([]);
});
