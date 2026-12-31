interface Deadline {
  derive(): number;
  track(name: string, promise: Promise<unknown>, timeout: number, source?: Error): Promise<unknown>;
}

interface RunnerState {
  /** Vitest 5 keeps the running test's deadline; Vitest 4 only when it started and its timeout. */
  runner?: { _deadline?: Deadline | undefined; _currentTaskStartTime?: number | undefined; _currentTaskTimeout?: number | undefined };
  commands: { triggerCommand: (command: string, args: unknown[], error?: Error) => Promise<unknown> };
}

/** The commands `userEvent` sends (`ensureAwaited` in @vitest/browser), which Vitest does not register with the deadline. */
const USER_EVENT_COMMANDS = new Set(["__vitest_keyboard", "__vitest_type", "__vitest_tab", "__vitest_cleanup"]);

/** The commands that wait for an element before they act on it, and where each takes its options. Vitest's `type` and `clear` wait too, but take no timeout. */
const WAITING_COMMANDS = new Map([
  ["__vitest_click", 1],
  ["__vitest_dblClick", 1],
  ["__vitest_tripleClick", 1],
  ["__vitest_hover", 1],
  ["__vitest_dragAndDrop", 2],
  ["__vitest_fill", 2],
  ["__vitest_upload", 2],
  ["__vitest_selectOptions", 2],
  ["tap", 1],
]);

/** The page's own clock, taken before a test can fake it: the one Vitest 4 times a test by. */
const now = performance.now.bind(performance);

/** Milliseconds the running test has left, a little short of its timeout, or undefined where none is timed. */
function timeLeft(runner: RunnerState["runner"]): number | undefined {
  if (runner?._deadline) return runner._deadline.derive();
  const { _currentTaskStartTime: started, _currentTaskTimeout: timeout } = runner ?? {};
  if (!started || !timeout || timeout === Number.POSITIVE_INFINITY) return undefined;
  return Math.max(1, Math.floor(started + timeout - now()) - 100);
}

/** Playwright's own limit on an action, when the app's Vitest config sets one. */
function actionTimeout(): number | undefined {
  const worker = (globalThis as { __vitest_worker__?: { config?: { browser?: { providerOptions?: { actionTimeout?: number } } } } }).__vitest_worker__;
  return worker?.config?.browser?.providerOptions?.actionTimeout;
}

/** A waiting command's arguments, with its timeout no longer than its test has left. To Playwright, 0 is no limit. */
function endWithTest(args: unknown[], at: number, left: number): unknown[] {
  const options = args[at] as { timeout?: number } | undefined;
  const asked = options?.timeout ?? actionTimeout();
  const capped = [...args];
  capped[at] = { ...options, timeout: asked ? Math.min(asked, left) : left };
  return capped;
}

/** The rejection of a kit command that `resetPointer` stopped (`pointerInput` in commands.ts). */
const STOPPED = /the test that ran this has ended, so it stops here/;

/**
 * The command's own promise, except that one stopped with its test and awaited by nobody doesn't fail the run as an unhandled rejection.
 * It still rejects, so the ended test's `finally` blocks put back what they changed in the page.
 */
function quietWhenStopped(promise: Promise<unknown>): Promise<unknown> {
  const answer: Promise<unknown> = promise.catch((error: unknown) => {
    if (error instanceof Error && STOPPED.test(error.message)) answer.catch(() => {});
    throw error;
  });
  return answer;
}

/** The command as a timeout names it: its verb, and its first string argument (the text typed) when it has one. */
export function describeCommand(command: string, args: unknown[]): string {
  const verb = command.slice("__vitest_".length);
  const text = args.find((arg): arg is string => typeof arg === "string");
  if (text === undefined) return verb;
  const shown = text.length > 60 ? `${text.slice(0, 60)}…` : text;
  return `${verb} ${JSON.stringify(shown)}`;
}

/**
 * Wraps the browser runner's command entry point, which Vitest reads on every call, so a `userEvent` command
 * made while a deadline runs is tracked with it. Where no test deadline is running, it does nothing.
 *
 * It also ends an action that waits for its element (a click, a hover, a wheel, a drag and drop, a fill, an upload, a selection, `commands.tap`) before its
 * test times out, whatever `timeout` it was given: Playwright would otherwise go on waiting, and act in the next test. Vitest leaves some waits
 * with no limit to shorten: those of `userEvent.type` and `userEvent.clear`, a selection's for an option given as an element, and a wheel's when its element goes away once hovered. On Vitest 4,
 * the limit is also lost once an earlier test that timed out finishes, because Vitest then forgets when the running test started.
 *
 * A kit command that `resetPointer` stopped rejects, so the ended test's `finally` blocks still run, and one nobody awaits doesn't fail the run.
 * A promise made from it, as with `then`, still does.
 * @claim "Wraps the browser runner's command entry point, which Vitest reads on every call, so a `userEvent` command made while a deadline runs is tracked with it." registry/ouro/lib/ouro/testing/command-deadline.test.ts verify:testExists(registry/ouro/lib/ouro/testing/command-deadline.test.ts::trackUserEventCommands > registers a userEvent command with the running test's deadline, named with its text)
 * @claim "Where no test deadline is running, it does nothing." registry/ouro/lib/ouro/testing/command-deadline.test.ts verify:testExists(registry/ouro/lib/ouro/testing/command-deadline.test.ts::trackUserEventCommands > does nothing when no test deadline is running)
 * @claim "It also ends an action that waits for its element" registry/ouro/lib/ouro/testing/command-deadline.test.ts verify:testExists(registry/ouro/lib/ouro/testing/command-deadline.test.ts::trackUserEventCommands > gives a waiting action no longer than its test has left) verify:testExists(registry/ouro/lib/ouro/testing/command-deadline.test.ts::trackUserEventCommands > sends a wheel only once a hover that ends with the test has found the element) verify:testExists(registry/ouro/lib/ouro/testing/command-deadline.test.ts::trackUserEventCommands > works out the time left from the test's start on Vitest 4)
 * @claim "A kit command that `resetPointer` stopped rejects" registry/ouro/lib/ouro/testing/command-deadline.test.ts verify:testExists(registry/ouro/lib/ouro/testing/command-deadline.test.ts::trackUserEventCommands > rejects a stopped command, so its test's cleanup runs, and one that nobody awaits doesn't fail the run)
 * @claim "Playwright would otherwise go on waiting" registry/ouro/lib/ouro/testing/commands.test.ts verify:testExists(registry/ouro/lib/ouro/testing/commands.test.ts::a click left waiting by a timed-out test never lands in the next one)
 */
export function trackUserEventCommands(state: RunnerState | undefined = (globalThis as { __vitest_browser_runner__?: RunnerState }).__vitest_browser_runner__): void {
  const commands = state?.commands;
  if (!state || !commands) return;
  state.commands = new Proxy(commands, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if (key !== "triggerCommand" || typeof value !== "function") return value;
      return (command: string, args: unknown[], error?: Error) => {
        const send = (name: string, sent: unknown[]) => value.call(target, name, sent, error) as Promise<unknown>;
        const left = timeLeft(state.runner);
        // Vitest hovers before it turns the wheel, and gives that hover no timeout. This one finds the element first.
        if (command === "__vitest_wheel" && left !== undefined) return send("__vitest_hover", endWithTest([args[0]], 1, left)).then(() => send(command, args));
        const at = WAITING_COMMANDS.get(command);
        const promise = send(command, at === undefined || left === undefined ? args : endWithTest(args, at, left));
        if (!command.startsWith("__vitest_")) return quietWhenStopped(promise);
        const deadline = state.runner?._deadline;
        if (!USER_EVENT_COMMANDS.has(command) || !deadline) return promise;
        return deadline.track(describeCommand(command, args), promise, deadline.derive(), error);
      };
    },
  });
}
