import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { chromium, webkit } from "playwright";
import { movePointer, watchShadowRoots } from "../../registry/ouro/check/pointer.ts";

test("the pointer reaches hover without sending a press, and tracks shadow roots added before or during a walk", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><button style="position:absolute;left:0;top:0;width:100px;height:60px">Action</button><iframe srcdoc="<p>Frame</p>"></iframe>');
    await page.evaluate(() => {
      const events: string[] = [];
      (window as unknown as { events: string[] }).events = events;
      for (const name of ["pointerdown", "pointerup", "mousedown", "mouseup"]) {
        document.addEventListener(name, () => events.push(name));
      }
    });
    const guard = await watchShadowRoots(page);
    try {
      assert.equal(await guard.safe(), true);
      await movePointer(page, 25, 25);
      await movePointer(page, 30, 30);
      await page.waitForFunction(() => document.querySelector("button")?.matches(":hover"));
      assert.deepEqual(await page.evaluate(() => (window as unknown as { events: string[] }).events), []);
      await page.evaluate(() => {
        const host = document.createElement("div");
        document.body.append(host);
        host.attachShadow({ mode: "closed" }).innerHTML = "<span>Inside</span>";
      });
      assert.equal(await guard.safe(), false);
    } finally {
      await guard.close();
    }
    const existing = await watchShadowRoots(page);
    try {
      assert.equal(await existing.safe(), false);
    } finally {
      await existing.close();
    }
  } finally {
    await browser.close();
  }
});

test("the shadow guard notices a detached host whose closed root is connected during a walk", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><main></main>");
    const guard = await watchShadowRoots(page);
    try {
      assert.equal(await guard.safe(), true);
      await page.evaluate(() => {
        const host = document.createElement("div");
        host.attachShadow({ mode: "closed" }).innerHTML = "<span>Inside</span>";
        document.querySelector("main")!.append(host);
      });
      assert.equal(await guard.safe(), false);
    } finally {
      await guard.close();
    }
  } finally {
    await browser.close();
  }
});

test("the pointer uses the browser's own movement when Chromium's protocol is unavailable", async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><button style="position:absolute;left:0;top:0;width:100px;height:60px">Action</button>');
    const guard = await watchShadowRoots(page);
    assert.equal(await guard.safe(), false);
    await movePointer(page, 25, 25);
    await page.waitForFunction(() => document.querySelector("button")?.matches(":hover"));
    await guard.close();
  } finally {
    await browser.close();
  }
});

test("a shadow-root watcher detaches its protocol session when setup fails", async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const createSession = context.newCDPSession.bind(context);
    let detached = false;
    mock.method(context, "newCDPSession", async (target) => {
      const session = await createSession(target);
      const detach = session.detach.bind(session);
      mock.method(session, "send", async () => { throw new Error("protocol unavailable"); });
      mock.method(session, "detach", async () => {
        detached = true;
        await detach();
      });
      return session;
    });
    await assert.rejects(watchShadowRoots(page), /protocol unavailable/);
    assert.equal(detached, true);
  } finally {
    mock.restoreAll();
    await browser.close();
  }
});
