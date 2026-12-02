export { pauseStateTimers, settleStateTimers, startStateTimers, stopStateTimers };

interface StateTimerWatch {
  settle: () => Promise<boolean>;
  pause: () => boolean;
  close: () => void;
}

type TimerWindow = Window & { __ouroCheckStateTimers?: StateTimerWatch };

function startStateTimers(): void {
  const page: TimerWindow = window;
  if (page.__ouroCheckStateTimers) throw new Error("Ouro check: state timers are already being watched");
  const set = page.setTimeout;
  const clear = page.clearTimeout;
  const pending = new Map<number, { done: Promise<void>; finish: () => void; sentinel: number }>();
  const events = ["pointerover", "pointerout", "pointerenter", "pointerleave", "pointermove", "mouseover", "mouseout", "mouseenter", "mouseleave", "mousemove", "focus", "blur"];
  let collecting = false;
  const input = () => { collecting = true; };
  const finish = (id: number) => {
    const timer = pending.get(id);
    if (!timer) return;
    pending.delete(id);
    clear.call(window, timer.sentinel);
    timer.finish();
  };
  const schedule: Window["setTimeout"] = (handler, timeout, ...args) => {
    if (!collecting) return set.call(window, handler, timeout, ...args);
    let resolve!: () => void;
    const done = new Promise<void>((complete) => { resolve = complete; });
    let id: number;
    let converted = 0;
    const delay = {
      [Symbol.toPrimitive]() {
        converted = +(timeout ?? 0);
        return converted;
      },
    };
    if (typeof handler === "function") {
      id = Reflect.apply(set, window, [function (this: Window, ...values: unknown[]) {
        const previous = collecting;
        collecting = true;
        try {
          handler.apply(this, values);
        } finally {
          collecting = previous;
          finish(id);
        }
      }, delay, ...args]);
    } else {
      id = Reflect.apply(set, window, [handler, delay, ...args]);
    }
    // A page may have saved the original clearTimeout before the watcher was installed.
    const sentinel = set.call(window, () => finish(id), converted);
    pending.set(id, { done, finish: resolve, sentinel });
    return id;
  };
  const cancel: Window["clearTimeout"] = (id) => {
    if (id !== undefined) finish(id);
    clear.call(window, id);
  };
  page.setTimeout = schedule;
  page.clearTimeout = cancel;
  for (const event of events) window.addEventListener(event, input, true);
  page.__ouroCheckStateTimers = {
    settle: async () => {
      if (page.setTimeout !== schedule || page.clearTimeout !== cancel) {
        throw new Error("Ouro check: the page replaced its timers while a state was being checked");
      }
      if (!pending.size) return false;
      let timeout: number | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timeout = set.call(window, () => reject(new Error("Ouro check: interaction timers did not settle within 10 seconds")), 10_000);
      });
      try {
        for (let pass = 0; pending.size; pass++) {
          if (pass === 32) throw new Error("Ouro check: a state kept starting interaction timers while it was inspected");
          await Promise.race([Promise.all([...pending.values()].map(({ done }) => done)), deadline]);
        }
        return true;
      } finally {
        clear.call(window, timeout);
      }
    },
    pause: () => {
      if (pending.size) return false;
      collecting = false;
      return true;
    },
    close: () => {
      for (const event of events) window.removeEventListener(event, input, true);
      if (page.setTimeout === schedule) page.setTimeout = set;
      if (page.clearTimeout === cancel) page.clearTimeout = clear;
      for (const id of pending.keys()) finish(id);
    },
  };
}

async function settleStateTimers(): Promise<boolean> {
  const page: TimerWindow = window;
  const watcher = page.__ouroCheckStateTimers;
  if (!watcher) throw new Error("Ouro check: state timers are not being watched");
  return watcher.settle();
}

function pauseStateTimers(): boolean {
  const page: TimerWindow = window;
  const watcher = page.__ouroCheckStateTimers;
  if (!watcher) throw new Error("Ouro check: state timers are not being watched");
  return watcher.pause();
}

function stopStateTimers(): void {
  const page: TimerWindow = window;
  page.__ouroCheckStateTimers?.close();
  delete page.__ouroCheckStateTimers;
}
