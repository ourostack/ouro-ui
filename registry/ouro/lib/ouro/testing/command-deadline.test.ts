import { describe, expect, it, vi } from "vitest";
import { describeCommand, trackUserEventCommands } from "./command-deadline.ts";

type Track = (name: string, promise: Promise<unknown>, timeout: number, source?: Error) => Promise<unknown>;

/** A test deadline as Vitest keeps one: its remaining time, and the operations registered with it. */
function deadlineOf(track = vi.fn<Track>((_name, promise) => promise)) {
  return { derive: () => 14_000, track };
}

/** The browser runner's command entry point, as the test kit wraps it. */
interface Commands {
  triggerCommand: (command: string, args: unknown[], error?: Error) => Promise<unknown>;
}

/** The browser runner as Vitest keeps it while a test runs, wrapped by the test kit, and the commands it was sent. */
function wrapped(runner: { _deadline?: ReturnType<typeof deadlineOf>; _currentTaskStartTime?: number; _currentTaskTimeout?: number }) {
  const sent: [string, unknown[]][] = [];
  const commands: Commands = {
    triggerCommand: async (command, args) => {
      sent.push([command, args]);
    },
  };
  const state = { runner, commands };
  trackUserEventCommands(state);
  return { sent, trigger: (command: string, args: unknown[]) => state.commands.triggerCommand(command, args) };
}

describe("trackUserEventCommands", () => {
  it("gives a waiting action no longer than its test has left", async () => {
    const { sent, trigger } = wrapped({ _deadline: deadlineOf() });
    const long = { position: { x: 1, y: 2 }, timeout: 60_000 };
    await trigger("__vitest_click", ["a", long]);
    await trigger("__vitest_hover", ["a", { timeout: 0 }]);
    await trigger("__vitest_dblClick", ["a", { timeout: 300 }]);
    await trigger("__vitest_dragAndDrop", ["a", "b", { timeout: 60_000 }]);
    for (const command of ["__vitest_fill", "__vitest_upload", "__vitest_selectOptions"]) await trigger(command, ["a", "b", undefined]);
    await trigger("tap", ["a"]);
    expect(sent).toEqual([
      ["__vitest_click", ["a", { position: { x: 1, y: 2 }, timeout: 14_000 }]],
      ["__vitest_hover", ["a", { timeout: 14_000 }]],
      ["__vitest_dblClick", ["a", { timeout: 300 }]],
      ["__vitest_dragAndDrop", ["a", "b", { timeout: 14_000 }]],
      ...["__vitest_fill", "__vitest_upload", "__vitest_selectOptions"].map((command) => [command, ["a", "b", { timeout: 14_000 }]]),
      ["tap", ["a", { timeout: 14_000 }]],
    ]);
    expect(long.timeout).toBe(60_000);
  });

  it("holds an app's own action timeout to the time its test has left", async () => {
    const worker = (globalThis as unknown as { __vitest_worker__: { config: { browser: { providerOptions?: { actionTimeout?: number } } } } }).__vitest_worker__;
    const { browser } = worker.config;
    const before = browser.providerOptions;
    const { sent, trigger } = wrapped({ _deadline: deadlineOf() });
    try {
      for (const actionTimeout of [60_000, 2000]) {
        browser.providerOptions = { ...before, actionTimeout };
        await trigger("__vitest_click", ["a", undefined]);
      }
    } finally {
      browser.providerOptions = before;
    }
    expect(sent.map(([, args]) => args[1])).toEqual([{ timeout: 14_000 }, { timeout: 2000 }]);
  });

  it("sends a wheel only once a hover that ends with the test has found the element", async () => {
    const { sent, trigger } = wrapped({ _deadline: deadlineOf() });
    const turn = { delta: { y: 100 } };
    await trigger("__vitest_wheel", ["a", turn]);
    expect(sent).toEqual([
      ["__vitest_hover", ["a", { timeout: 14_000 }]],
      ["__vitest_wheel", ["a", turn]],
    ]);
  });

  it("works out the time left from the test's start on Vitest 4", async () => {
    const { sent, trigger } = wrapped({ _currentTaskStartTime: performance.now() - 1000, _currentTaskTimeout: 5000 });
    await trigger("__vitest_click", ["a", { timeout: 60_000 }]);
    const { timeout } = sent[0]?.[1][1] as { timeout: number };
    expect(timeout).toBeGreaterThan(0);
    expect(timeout).toBeLessThanOrEqual(3900);
  });

  it("leaves an action alone where no test is timed", async () => {
    for (const runner of [{}, { _currentTaskStartTime: 1, _currentTaskTimeout: 0 }]) {
      const { sent, trigger } = wrapped(runner);
      await trigger("__vitest_click", ["a", { timeout: 60_000 }]);
      await trigger("__vitest_wheel", ["a", {}]);
      expect(sent).toEqual([
        ["__vitest_click", ["a", { timeout: 60_000 }]],
        ["__vitest_wheel", ["a", {}]],
      ]);
    }
  });

  it("registers a userEvent command with the running test's deadline, named with its text", () => {
    const track = vi.fn<Track>((_name, promise) => promise);
    const answer = Promise.resolve("done");
    const triggerCommand = vi.fn(() => answer);
    const state: { runner: { _deadline?: ReturnType<typeof deadlineOf> }; commands: Commands } = {
      runner: { _deadline: deadlineOf(track) },
      commands: { triggerCommand },
    };
    trackUserEventCommands(state);
    const args = ["one{Enter}", {}];
    expect(state.commands.triggerCommand("__vitest_keyboard", args)).toBe(answer);
    expect(triggerCommand).toHaveBeenCalledWith("__vitest_keyboard", args, undefined);
    expect(track).toHaveBeenCalledWith('keyboard "one{Enter}"', answer, 14_000, undefined);
  });

  it("leaves Vitest's own locator actions to the deadline they register themselves", () => {
    const track = vi.fn<Track>((_name, promise) => promise);
    const answer = Promise.resolve();
    const state: { runner: { _deadline?: ReturnType<typeof deadlineOf> }; commands: Commands } = {
      runner: { _deadline: deadlineOf(track) },
      commands: { triggerCommand: () => answer },
    };
    trackUserEventCommands(state);
    expect(state.commands.triggerCommand("__vitest_click", [{}])).toBe(answer);
    expect(track).not.toHaveBeenCalled();
  });

  it("rejects a stopped command, so its test's cleanup runs, and one that nobody awaits doesn't fail the run", async () => {
    const stopped = new Error("drag: the test that ran this has ended, so it stops here.");
    const state: { runner: object; commands: Commands } = { runner: {}, commands: { triggerCommand: () => Promise.reject(stopped) } };
    trackUserEventCommands(state);
    const cleanUp = vi.fn();
    const unhandled = vi.fn((event: PromiseRejectionEvent) => event.preventDefault());
    window.addEventListener("unhandledrejection", unhandled);
    try {
      void state.commands.triggerCommand("drag", [{}]);
      await expect(state.commands.triggerCommand("drag", [{}]).finally(cleanUp)).rejects.toBe(stopped);
      // The browser reports an unhandled rejection in a task of its own, after this one.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expect(cleanUp).toHaveBeenCalledOnce();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("unhandledrejection", unhandled);
    }
  });

  it("does nothing when no test deadline is running", () => {
    const answer = Promise.resolve(1);
    const state: { runner: { _deadline?: ReturnType<typeof deadlineOf> }; commands: Commands } = { runner: {}, commands: { triggerCommand: () => answer } };
    trackUserEventCommands(state);
    expect(state.commands.triggerCommand("__vitest_type", ["", "a"])).toBe(answer);
  });

  it("passes a command's failure through unchanged", async () => {
    const failure = new Error("the frame closed");
    const state: { runner: { _deadline?: ReturnType<typeof deadlineOf> }; commands: Commands } = {
      runner: { _deadline: deadlineOf() },
      commands: { triggerCommand: () => Promise.reject(failure) },
    };
    trackUserEventCommands(state);
    await expect(state.commands.triggerCommand("__vitest_tab", [{}])).rejects.toBe(failure);
  });
});

describe("describeCommand", () => {
  it("names a command by its verb and the text it was given", () => {
    expect(describeCommand("__vitest_keyboard", ["one{Shift>}{Enter}{/Shift}two", {}])).toBe('keyboard "one{Shift>}{Enter}{/Shift}two"');
  });

  it("names a command with no text by its verb alone, and cuts a long text to sixty characters", () => {
    expect(describeCommand("__vitest_tab", [{ shift: true }])).toBe("tab");
    expect(describeCommand("__vitest_keyboard", ["x".repeat(80), {}])).toBe(`keyboard "${"x".repeat(60)}…"`);
  });
});
