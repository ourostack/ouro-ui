import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { expectMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  document.documentElement.style.removeProperty("--ouro-duration-fast");
  await commands.emulateMedia({ reducedMotion: "no-preference" });
  await userEvent.unhover(document.body);
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

async function render() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () =>
    root.render(
      <MessageList label="Launch channel" style={{ height: 240 }}>
        {["m0", "m1"].map((id) => (
          <Message key={id} id={id} variant="chat" role="assistant" name="Grace Hopper" actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>,
    ),
  );
}

const bar = () => document.querySelector<HTMLElement>('[data-ouro-part="bar"]');
const hover = (id: string) => userEvent.hover(document.getElementById(id)!.querySelector("[data-ouro-message-content]")!);
const fast = () => parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast"));

// Give the fast token a longer duration for tests that inspect the fade.
const slowFade = (duration = "1s") => document.documentElement.style.setProperty("--ouro-duration-fast", duration);

async function shown(id: string) {
  await expect.poll(async () => (await hover(id), document.getElementById(id)!.contains(bar()))).toBe(true);
}

// Past its first frame: the starting style is cleared and the fade-in it starts has finished.
const settled = () => !bar()!.hasAttribute("data-entering") && bar()!.getAnimations().length === 0;

async function unhoverAndHoldExit(leaving: HTMLElement) {
  // Pause in the page as the exit starts, before the pointer action's round trip can outlast it.
  const watch = new MutationObserver(() => {
    if (leaving.hasAttribute("data-ending-style")) {
      for (const animation of leaving.getAnimations()) animation.pause();
    }
  });
  watch.observe(leaving, { attributes: true, attributeFilter: ["data-ending-style"] });
  try {
    await userEvent.unhover(document.body);
    expect(leaving.getAnimations().map((animation) => animation.playState)).toEqual(["paused"]);
  } finally {
    watch.disconnect();
  }
}

// The transitions the bar runs once it is in the page, read each frame: the fade starts a frame after the bar is added.
function watchFade() {
  const seen: string[] = [];
  let frame = 0;
  const tick = () => {
    const next = bar();
    const running = next === null ? [] : next.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty);
    if (running.length > 0 && seen.length === 0) seen.push(...running);
    frame = requestAnimationFrame(tick);
  };
  tick();
  return { seen, stop: () => cancelAnimationFrame(frame) };
}

describe("MessageList bar fade", () => {
  it.each([false, true])("fades the bar in as it first shows, with reduced motion %s", async (reduced) => {
    await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    slowFade();
    await render();
    const watch = watchFade();
    try {
      await shown("m0");
      await expect.poll(() => watch.seen).toEqual(["opacity"]);
    } finally {
      watch.stop();
    }
    await expect.poll(() => getComputedStyle(bar()!).opacity).toBe("1");
  });

  it("never marks the bar as ending while the pointer still hovers it", async () => {
    await render();
    await shown("m0");
    expect(bar()!.hasAttribute("data-ending-style")).toBe(false);
  });

  async function fadesOutThenUnmounts(reduced: boolean) {
    await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    slowFade();
    await render();
    await shown("m0");
    await expect.poll(settled).toBe(true);
    const leaving = bar()!;
    await unhoverAndHoldExit(leaving);
    expect(bar()).toBe(leaving);
    expect(leaving.hasAttribute("data-ending-style")).toBe(true);
    const fade = leaving.getAnimations()[0]!;
    fade.currentTime = fast() / 2;
    await expect.poll(() => {
      const opacity = Number(getComputedStyle(leaving).opacity);
      return opacity > 0 && opacity < 1;
    }).toBe(true);
    expect(bar()).toBe(leaving);
    fade.currentTime = fast() * 0.95;
    const motion = expectMotion(leaving, { stem: "message", state: "data-ending-style", properties: { opacity: fast() }, reduced });
    fade.finish();
    await motion;
    await expect.poll(() => bar()).toBeNull();
    expect(document.querySelector("[data-ouro-message-bar-slot]")?.parentNode ?? null).toBeNull();
  }

  it("takes a bar away at once, without asking for its animations, while the page behind a modal is aria-hidden", async () => {
    await render();
    await shown("m0");
    hosts[hosts.length - 1]!.setAttribute("aria-hidden", "true");
    const asked = vi.spyOn(Element.prototype, "getAnimations");
    try {
      await userEvent.unhover(document.body);
      await expect.poll(() => bar()).toBeNull();
      expect(asked).not.toHaveBeenCalled();
    } finally {
      asked.mockRestore();
    }
  });

  // Two explicit tests, not it.each: motion coverage's recorded test names must match these titles literally, which an it.each "%s" template cannot do.
  it("fades the bar out over the fast duration when the pointer leaves, then unmounts it, with reduced motion false", () => fadesOutThenUnmounts(false));
  it("fades the bar out over the fast duration when the pointer leaves, then unmounts it, with reduced motion true", () => fadesOutThenUnmounts(true));

  it("fades a new bar in again after the old one fully ended and the pointer returned", async () => {
    slowFade();
    await render();
    await shown("m0");
    await expect.poll(settled).toBe(true);
    await userEvent.unhover(document.body);
    await expect.poll(() => bar()).toBeNull();
    const watch = watchFade();
    try {
      await shown("m0");
      await expect.poll(() => watch.seen).toEqual(["opacity"]);
    } finally {
      watch.stop();
    }
    await expect.poll(() => getComputedStyle(bar()!).opacity).toBe("1");
  });

  it("holds a new bar transparent past its commit, then clears it so the fade runs", async () => {
    slowFade();
    await render();
    const held: boolean[] = [];
    const watch = new MutationObserver(() => {
      const next = bar();
      if (next !== null && next.hasAttribute("data-entering") && held.length === 0) {
        queueMicrotask(() => held.push(next.hasAttribute("data-entering")));
      }
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-entering"] });
    try {
      await shown("m0");
    } finally {
      watch.disconnect();
    }
    expect(held).toEqual([true]);
    await expect.poll(() => bar()!.hasAttribute("data-entering")).toBe(false);
    await expect.poll(() => bar()!.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty)).toEqual(["opacity"]);
  });

  it("keeps the same bar, unfaded, when the pointer comes back during the exit", async () => {
    await render();
    await shown("m0");
    await expect.poll(settled).toBe(true);
    const before = bar()!;
    // An exit no run outlasts: the test is about a return during the exit, and a stalled runner must not turn it into a return after it.
    slowFade("3600s");
    await userEvent.unhover(document.body);
    expect(before.hasAttribute("data-ending-style")).toBe(true);
    const restyled: string[] = [];
    const watch = new MutationObserver((records) => restyled.push(...records.map((record) => record.attributeName!)));
    watch.observe(before, { attributes: true, attributeFilter: ["data-entering"] });
    await hover("m0");
    expect(bar()).toBe(before);
    expect(before.hasAttribute("data-ending-style")).toBe(false);
    watch.disconnect();
    // The exit that ended with the return does not send the bar back through its entrance.
    expect(restyled).toEqual([]);
    expect(bar()).toBe(before);
    for (const animation of before.getAnimations()) animation.finish();
    expect(getComputedStyle(before).opacity).toBe("1");
  });

  it("takes the bar away at once, with no fade, as it opens the menu", async () => {
    slowFade();
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <MessageList label="Launch channel" style={{ height: 240 }}>
          <Message id="m0" variant="chat" role="assistant" name="Grace Hopper" menu={[{ label: "Copy link", onClick: () => {} }]}>
            Message m0
          </Message>
        </MessageList>,
      ),
    );
    await shown("m0");
    await expect.poll(settled).toBe(true);
    await userEvent.click(bar()!.querySelector<HTMLElement>('[data-ouro-part="menu"]')!);
    await expect.element(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    expect(bar()).toBeNull();
  });

  it("fades out again after the menu closed and the pointer came back", async () => {
    slowFade();
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <MessageList label="Launch channel" style={{ height: 240 }}>
          <Message id="m0" variant="chat" role="assistant" name="Grace Hopper" menu={[{ label: "Copy link", onClick: () => {} }]}>
            Message m0
          </Message>
        </MessageList>,
      ),
    );
    await shown("m0");
    await expect.poll(settled).toBe(true);
    await userEvent.click(bar()!.querySelector<HTMLElement>('[data-ouro-part="menu"]')!);
    await expect.element(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.querySelector('[role="menuitem"]')).toBeNull();
    await shown("m0");
    const leaving = bar()!;
    await unhoverAndHoldExit(leaving);
    expect(bar()).toBe(leaving);
    expect(leaving.hasAttribute("data-ending-style")).toBe(true);
    for (const animation of leaving.getAnimations()) animation.finish();
    await expect.poll(() => bar()).toBeNull();
  });

  it("moves the bar from one message to the next without a fade", async () => {
    await render();
    await shown("m0");
    await expect.poll(settled).toBe(true);
    const before = bar()!;
    await shown("m1");
    expect(bar()).toBe(before);
    expect(before.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty)).toEqual([]);
  });

  it("fades a beside bar in and out on the toolbar inside its room wrapper, instead of unmounting it immediately", async () => {
    slowFade();
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <MessageList label="Thread replies" style={{ height: 240 }}>
          <Message id="m0" variant="reply" role="assistant" name="Grace Hopper" actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
            Reply m0
          </Message>
        </MessageList>,
      ),
    );
    await shown("m0");
    // The fade starts a frame after the bar mounts, once its entrance attribute is taken off.
    await expect.poll(() => bar()!.getAnimations().length).toBeGreaterThan(0);
    const seen = bar()!.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty);
    expect(bar()!.closest("[data-ouro-message-actions-room]")).not.toBeNull();
    expect(seen).toEqual(["opacity"]);
    for (const animation of bar()!.getAnimations()) animation.finish();
    await expect.poll(settled).toBe(true);
    const leaving = bar()!;
    await unhoverAndHoldExit(leaving);
    // Still mounted while the toolbar's own exit fade is paused, then gone once it finishes.
    expect(bar()).toBe(leaving);
    expect(leaving.hasAttribute("data-ending-style")).toBe(true);
    for (const animation of leaving.getAnimations()) animation.finish();
    await expect.poll(() => bar()).toBeNull();
  });

  it("keeps a beside bar's message its size container while the bar fades out, so the bar holds its place, and releases it once the bar is gone", async () => {
    slowFade();
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <MessageList label="Thread replies" style={{ height: 240 }}>
          <Message id="m0" variant="reply" role="assistant" name="Grace Hopper" actions={[{ key: "like", label: "Like", icon: "👍", onClick: () => {} }]}>
            Reply m0
          </Message>
        </MessageList>,
      ),
    );
    await shown("m0");
    for (const animation of bar()!.getAnimations()) animation.finish();
    await expect.poll(settled).toBe(true);
    const row = document.getElementById("m0")!;
    const leaving = bar()!;
    const room = leaving.closest<HTMLElement>("[data-ouro-message-actions-room]")!;
    const place = () => {
      const box = leaving.getBoundingClientRect();
      return { left: box.left, right: box.right, room: room.getBoundingClientRect().width };
    };
    const container = () => getComputedStyle(row).containerType;
    expect(container()).toBe("inline-size");
    const before = place();
    await unhoverAndHoldExit(leaving);
    expect(leaving.hasAttribute("data-ending-style")).toBe(true);
    const fade = leaving.getAnimations()[0]!;
    const frames: { container: string; place: ReturnType<typeof place> }[] = [];
    for (const at of [0, 0.5, 0.95]) {
      fade.currentTime = fast() * at;
      frames.push({ container: container(), place: place() });
    }
    expect(frames).toEqual([0, 0.5, 0.95].map(() => ({ container: "inline-size", place: before })));
    expect(bar()).toBe(leaving);
    fade.finish();
    await expect.poll(() => bar()).toBeNull();
    await expect.poll(container).toBe("normal");
    expect(row.hasAttribute("style")).toBe(false);
  });
});
