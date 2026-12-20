/** A browser timer function: `setTimeout` or `setInterval`. */
export type TimerFunction = (handler: TimerHandler, timeout?: number, ...args: unknown[]) => number;

/**
 * Wraps `setInterval` so that each turn of a callback is skipped while `held()` is true. The callback runs as the native one
 * would, with the receiver the browser gives it and the arguments passed after the delay; a string handler is passed to the
 * native function as it came, for the browser to run.
 */
export function holdableSetInterval(native: TimerFunction, held: () => boolean): TimerFunction {
  return (handler, timeout, ...args) => typeof handler === "function"
    ? native(function (this: unknown, ...given: unknown[]) {
      if (!held()) handler.apply(this, given);
    }, timeout, ...args)
    : native(handler, timeout, ...args);
}
