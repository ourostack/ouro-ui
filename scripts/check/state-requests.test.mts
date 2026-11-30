import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, type Page, type Request, type Response } from "playwright";
import { settleStateActivity, watchStateRequests } from "../../registry/ouro/check/state-requests.ts";

async function withPage(run: (page: Page) => Promise<void>) {
  const browser = await chromium.launch();
  try {
    await run(await browser.newPage());
  } finally {
    await browser.close();
  }
}

function request(resourceType: string, url = "https://example.test/data"): Request {
  return { resourceType: () => resourceType, url: () => url, method: () => "GET" } as Request;
}

function response(forRequest: Request, contentType?: string): Response {
  return { request: () => forRequest, headers: () => contentType ? { "content-type": contentType } : {} } as Response;
}

test("state settlement drains work appearing during paint and stops on cancellation or repeated work", async () => {
  let frames = 0;
  let pauses = 0;
  const requests = { settle: async () => {} };
  await settleStateActivity(async () => { frames++; }, requests, async () => ++pauses === 2);
  assert.equal(frames, 2);
  await assert.rejects(settleStateActivity(async () => {}, requests, async () => false), /state kept starting interaction timers/);

  const controller = new AbortController();
  await assert.rejects(settleStateActivity(async () => {}, {
    settle: async () => { controller.abort(new Error("stop state walk")); },
  }, async () => true, controller.signal), /stop state walk/);
  await assert.rejects(settleStateActivity(async () => {}, requests, async () => true, controller.signal), /stop state walk/);
});

test("state settlement paints while the pointer settles and catches work started before it finishes", async () => {
  let release!: () => void;
  const pointer = new Promise<void>((resolve) => { release = resolve; });
  let painted!: () => void;
  const frameReached = new Promise<void>((resolve) => { painted = resolve; });
  let firstRequestsSettled!: () => void;
  const firstRequests = new Promise<void>((resolve) => { firstRequestsSettled = resolve; });
  let frames = 0;
  let requests = 0;
  let pauses = 0;
  let lateRequest = false;
  const work = settleStateActivity(async () => {
    frames++;
    painted();
  }, {
    settle: async () => {
      requests++;
      if (lateRequest) lateRequest = false;
      if (requests === 1) firstRequestsSettled();
    },
  }, async () => {
    assert.equal(lateRequest, false);
    return ++pauses === 2;
  }, undefined, pointer);
  await frameReached;
  await firstRequests;
  assert.equal(pauses, 0);
  lateRequest = true;
  release();
  await work;
  assert.equal(frames, 2);
  assert.equal(requests, 3);
  assert.equal(pauses, 2);
});

test("state requests wait for finite loads and loads started by their next frame", async () => {
  await withPage(async (page) => {
    const watcher = watchStateRequests(page);
    try {
      const first = request("fetch");
      const parallel = request("fetch");
      const second = request("script");
      page.emit("request", first);
      page.emit("request", parallel);
      page.emit("response", response(first));
      let frames = 0;
      const settled = watcher.settle(async () => {
        if (++frames === 1) page.emit("request", second);
      }, new AbortController().signal);
      assert.equal(frames, 0);
      page.emit("requestfailed", first);
      assert.equal(frames, 0);
      page.emit("requestfinished", parallel);
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(frames, 1);
      page.emit("requestfinished", second);
      await settled;
      assert.equal(frames, 3);
    } finally {
      watcher.close();
    }
  });
});

test("state requests do not wait for streaming media, event streams or non-HTTP resources", async () => {
  await withPage(async (page) => {
    const watcher = watchStateRequests(page);
    try {
      for (const kind of ["eventsource", "websocket", "media"]) page.emit("request", request(kind));
      page.emit("request", request("fetch", "data:text/plain,ready"));
      const eventStream = request("fetch");
      page.emit("request", eventStream);
      page.emit("response", response(eventStream, "text/event-stream; charset=utf-8"));
      page.emit("requestfinished", eventStream);
      let frames = 0;
      await watcher.settle(async () => { frames++; });
      assert.equal(frames, 2);
    } finally {
      watcher.close();
    }
  });
});

test("state request waits can be cancelled and remove their listeners", async () => {
  await withPage(async (page) => {
    const initial = ["request", "response", "requestfinished", "requestfailed"].map((name) => page.listenerCount(name));
    const watcher = watchStateRequests(page);
    const controller = new AbortController();
    page.emit("request", request("fetch"));
    const cancelled = assert.rejects(watcher.settle(async () => {}, controller.signal), /stop state walk/);
    controller.abort(new Error("stop state walk"));
    await cancelled;
    await assert.rejects(watcher.settle(async () => {}, controller.signal), /stop state walk/);
    watcher.close();
    assert.deepEqual(["request", "response", "requestfinished", "requestfailed"].map((name) => page.listenerCount(name)), initial);
  });
});

test("state request commit waits can be cancelled", async () => {
  await withPage(async (page) => {
    const watcher = watchStateRequests(page);
    try {
      const load = request("fetch");
      page.emit("request", load);
      page.emit("requestfinished", load);
      const controller = new AbortController();
      let frameReached!: () => void;
      const frame = new Promise<void>((resolve) => { frameReached = resolve; });
      const settled = watcher.settle(async () => { frameReached(); }, controller.signal);
      await frame;
      controller.abort(new Error("stop commit wait"));
      await assert.rejects(settled, /stop commit wait/);
    } finally {
      watcher.close();
    }
  });
});

test("state request waits fail when a finite load never completes", async (t) => {
  await withPage(async (page) => {
    const watcher = watchStateRequests(page);
    try {
      page.emit("request", request("fetch"));
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const timedOut = assert.rejects(watcher.settle(async () => {}), /requests did not settle.*GET \/data/);
      t.mock.timers.tick(10_000);
      await timedOut;
    } finally {
      t.mock.timers.reset();
      watcher.close();
    }
  });
});

test("state request waits fail when every frame starts another load", async () => {
  await withPage(async (page) => {
    const watcher = watchStateRequests(page);
    try {
      const load = request("fetch");
      page.emit("request", load);
      page.emit("requestfinished", load);
      await assert.rejects(watcher.settle(async () => {
        page.emit("request", load);
        page.emit("requestfinished", load);
      }), /state kept starting requests/);
    } finally {
      watcher.close();
    }
  });
});
