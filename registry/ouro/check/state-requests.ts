export { settleStateActivity, watchStateRequests };

import type { Page, Request, Response } from "playwright";

async function settleStateActivity(
  frame: () => Promise<void>,
  requests: Pick<ReturnType<typeof watchStateRequests>, "settle">,
  pause: () => Promise<boolean>,
  signal?: AbortSignal,
  pointer?: Promise<void>,
): Promise<void> {
  for (let pass = 0; pass < 32; pass++) {
    signal?.throwIfAborted();
    await frame();
    await requests.settle(frame, signal);
    if (pointer) {
      await pointer;
      pointer = undefined;
      await requests.settle(frame, signal);
    }
    signal?.throwIfAborted();
    if (await pause()) return;
  }
  throw new Error("Ouro check: a state kept starting interaction timers while it was inspected");
}

function watchStateRequests(page: Page): { settle: (frame: () => Promise<void>, signal?: AbortSignal) => Promise<void>; close: () => void } {
  const pending = new Set<Request>();
  const waiters = new Set<() => void>();
  let changed = false;
  const finish = (request: Request) => {
    if (!pending.delete(request) || pending.size) return;
    for (const waiter of waiters) waiter();
  };
  const onRequest = (request: Request) => {
    if (!/^https?:/.test(request.url()) || ["eventsource", "websocket", "media"].includes(request.resourceType())) return;
    pending.add(request);
    changed = true;
  };
  const onResponse = (response: Response) => {
    if (response.headers()["content-type"]?.toLowerCase().startsWith("text/event-stream")) finish(response.request());
  };
  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfinished", finish);
  page.on("requestfailed", finish);
  const wait = (signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      waiters.delete(done);
    };
    const done = () => { cleanup(); resolve(); };
    const abort = () => { cleanup(); reject(signal?.reason); };
    const timer = setTimeout(() => {
      const names = [...pending].slice(0, 3).map((request) => `${request.method()} ${new URL(request.url()).pathname}`).join(", ");
      cleanup();
      reject(new Error(`Ouro check: requests did not settle while checking a state: ${names}`));
    }, 10_000);
    waiters.add(done);
    signal?.addEventListener("abort", abort, { once: true });
  });
  const settleCommit = (signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    };
    const done = () => { cleanup(); resolve(); };
    const abort = () => { cleanup(); reject(signal?.reason); };
    // A Suspense retry can commit 300ms after its resources finish, even with no request left in flight.
    const timer = setTimeout(done, 350);
    signal?.addEventListener("abort", abort, { once: true });
  });
  return {
    settle: async (frame, signal) => {
      for (let pass = 0; changed || pending.size; pass++) {
        signal?.throwIfAborted();
        if (pass === 32) throw new Error("Ouro check: a state kept starting requests while it was inspected");
        changed = false;
        if (pending.size) await wait(signal);
        await frame();
        if (!changed && !pending.size) {
          await settleCommit(signal);
          await frame();
        }
      }
      signal?.throwIfAborted();
    },
    close: () => {
      page.off("request", onRequest);
      page.off("response", onResponse);
      page.off("requestfinished", finish);
      page.off("requestfailed", finish);
    },
  };
}
