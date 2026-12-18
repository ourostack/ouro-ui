/** A browser timer function: `setTimeout` or `setInterval`. */
export type TimerFunction = (handler: TimerHandler, timeout?: number, ...args: unknown[]) => number;

/**
 * Wraps `setInterval` so that each turn is skipped while `held()` is true. A callback runs as the native one would: with the
 * receiver the browser gives it and the arguments passed after the delay; a string handler runs as global code.
 */
export function holdableSetInterval(native: TimerFunction, held: () => boolean): TimerFunction {
  return (handler, timeout, ...args) => native(function (this: unknown, ...given: unknown[]) {
    if (held()) return;
    if (typeof handler === "function") handler.apply(this, given);
    else (0, eval)(handler);
  }, timeout, ...args);
}
