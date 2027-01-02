import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppBack } from "./app-host-back";

const going: AppBack[] = [];
/** What a router keeps in an entry. Each test begins on an entry of its own, with one before it. */
const router = { page: "app" };
let before = "";
const on = () => (history.state as { ouroApp?: { at: string } } | null)?.ouroApp?.at ?? null;
const landed = () => new Promise<void>((resolve) => { addEventListener("popstate", () => resolve(), { once: true }); });

function appBack(onBack = vi.fn()) {
  const back = new AppBack("list", onBack);
  going.push(back);
  return { back, onBack };
}
async function pressBack() {
  const arrived = landed();
  history.back();
  await arrived;
}

beforeEach(() => {
  before = crypto.randomUUID();
  history.pushState({ before }, "");
  history.pushState(router, "");
});
afterEach(async () => {
  going.splice(0).forEach((back) => back.end());
  // Past the timer that takes the added entry away, and the move it makes.
  await expect.poll(on).not.toBe("guard");
});

describe("an app's hold on the browser's back", () => {
  it("leaves the history alone until the app has somewhere to go back to", async () => {
    const { back, onBack } = appBack();
    const entries = history.length;
    back.settle();
    back.give(false);
    expect([history.length, on()]).toEqual([entries, null]);
    await pressBack();
    expect(history.state).toEqual({ before });
    expect(onBack).not.toHaveBeenCalled();
  });

  it("gives the app each back while it wants them, and keeps the router's own state", async () => {
    const { back, onBack } = appBack();
    back.give(true);
    expect(history.state).toMatchObject({ ...router, ouroApp: { name: "list", at: "guard" } });
    const entries = history.length;
    for (const times of [1, 2, 3]) {
      await pressBack();
      expect(onBack).toHaveBeenCalledTimes(times);
      await expect.poll(on).toBe("guard");
    }
    expect(history.length).toBe(entries);
  });

  it("doesn't use up a back with the entry it added, once the app has nowhere to go back to", async () => {
    const { back, onBack } = appBack();
    back.give(true);
    back.give(false);
    await expect.poll(on).toBe("base");
    await pressBack();
    expect(history.state).toEqual({ before });
    expect(onBack).not.toHaveBeenCalled();
  });

  it("leaves the page with one back when the app gave it up in answer to the last one", async () => {
    const { back, onBack } = appBack();
    back.give(true);
    onBack.mockImplementation(() => back.give(false));
    await pressBack();
    expect(onBack).toHaveBeenCalledOnce();
    expect(on()).toBe("base");
    await pressBack();
    expect(history.state).toEqual({ before });
  });

  it("goes back for the app when it had no use for a back after all", async () => {
    const { back, onBack } = appBack();
    back.give(true);
    onBack.mockImplementation(() => {
      back.give(false);
      back.leave();
    });
    await pressBack();
    await expect.poll(() => history.state as unknown).toEqual({ before });
  });

  it("goes past the entry it added when it leaves from there", async () => {
    const { back } = appBack();
    back.give(true);
    back.leave();
    await expect.poll(() => history.state as unknown).toEqual({ before });
  });

  it("stands on the app's own entry again after a person goes forward to the added one", async () => {
    const { back, onBack } = appBack();
    back.give(true);
    back.give(false);
    await expect.poll(on).toBe("base");
    history.forward();
    await landed();
    await expect.poll(on).toBe("base");
    expect(onBack).not.toHaveBeenCalled();
  });

  it("uses the entry after a reload, or takes it away", async () => {
    const first = appBack();
    first.back.give(true);
    // A reload forgets everything but the history.
    const again = appBack();
    const entries = history.length;
    again.back.give(true);
    expect([history.length, on()]).toEqual([entries, "guard"]);
    await pressBack();
    expect(again.onBack).toHaveBeenCalledOnce();
    await expect.poll(on).toBe("guard");
    const third = appBack();
    third.back.settle();
    await expect.poll(on).toBe("base");
  });

  it("takes the added entry away when the app ends, but not one that came after it", async () => {
    const first = appBack();
    first.back.give(true);
    first.back.end();
    await expect.poll(on).toBe("base");
    const second = appBack();
    second.back.give(true);
    const entries = history.length;
    history.pushState({ page: "recipe" }, "");
    second.back.end();
    await new Promise((resolve) => setTimeout(resolve));
    expect(history.state).toEqual({ page: "recipe" });
    expect(history.length).toBe(entries + 1);
    await pressBack();
    await pressBack();
  });

  it("adds its entry again when the one it goes forward to isn't there", async () => {
    const { back, onBack } = appBack();
    back.give(true);
    onBack.mockImplementation(() => { history.replaceState(history.state, ""); });
    const go = vi.spyOn(history, "go").mockImplementation(() => {});
    try {
      await pressBack();
      expect(go).toHaveBeenCalledWith(1);
      await expect.poll(on).toBe("guard");
    } finally {
      go.mockRestore();
    }
  });
});
