import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { chromium, webkit } from "playwright";
import { movePointer, parkPointer, watchShadowRoots } from "../../registry/ouro/check/pointer.ts";

test("parking between states sends a trusted leave without waiting on Playwright's mouse move", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><button style="position:absolute;left:0;top:0;width:100px;height:60px">Action</button>');
    await page.evaluate(() => {
      const events: string[] = [];
      (window as unknown as { events: string[] }).events = events;
      const button = document.querySelector("button")!;
      for (const name of ["pointerleave", "mouseleave", "pointerdown", "pointerup", "mousedown", "mouseup"]) {
        button.addEventListener(name, (event) => events.push(`${name}:${event.isTrusted}`));
      }
    });
    const moves = mock.method(page.mouse, "move");
    await movePointer(page, 25, 25);
    await parkPointer(page);
    await page.waitForFunction(() => !document.querySelector("button")?.matches(":hover"));
    assert.deepEqual(await page.evaluate(() => (window as unknown as { events: string[] }).events), [
      "pointerleave:true", "mouseleave:true",
    ]);
    assert.equal(moves.mock.callCount(), 0);
    await parkPointer(page, true);
    assert.equal(moves.mock.callCount(), 1);
  } finally {
    mock.restoreAll();
    await browser.close();
  }
});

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
    for (const nested of [false, true]) {
      const page = await browser.newPage();
      await page.setContent("<!doctype html><main></main>");
      const guard = await watchShadowRoots(page);
      try {
        assert.equal(await guard.safe(), true);
        await page.evaluate(() => {
          const temporary = document.createElement("div");
          document.body.append(temporary);
          temporary.remove();
        });
        assert.equal(await guard.safe(), true);
        await page.evaluate((wrap) => {
          const host = document.createElement("div");
          host.attachShadow({ mode: "closed" }).innerHTML = "<span>Inside</span>";
          const subtree = wrap ? document.createElement("section") : host;
          if (wrap) subtree.append(host);
          document.querySelector("main")!.append(subtree);
        }, nested);
        assert.equal(await guard.safe(), false, `nested: ${nested}`);
      } finally {
        await guard.close();
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test("the shadow guard keeps watching descendants inserted before they receive a root", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><main></main>");
    const guard = await watchShadowRoots(page);
    try {
      await page.evaluate(() => {
        const wrapper = document.createElement("section");
        wrapper.innerHTML = '<div id="later-host"></div>';
        document.querySelector("main")!.append(wrapper);
      });
      assert.equal(await guard.safe(), true);
      await page.evaluate(() => { document.querySelector("#later-host")!.attachShadow({ mode: "closed" }); });
      assert.equal(await guard.safe(), false);
    } finally {
      await guard.close();
    }
  } finally {
    await browser.close();
  }
});

test("the shadow guard ignores browser-owned roots but not an author's closed root", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><details><summary>Details</summary>Text</details><input type=search>");
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("DOM.enable");
      const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
      const nodes = [root];
      let browserRoot = false;
      for (const node of nodes) {
        if (node.children) nodes.push(...node.children);
        if (node.shadowRoots?.some((shadow) => shadow.shadowRootType === "user-agent")) browserRoot = true;
      }
      assert.equal(browserRoot, true);
    } finally {
      await session.detach();
    }
    const guard = await watchShadowRoots(page);
    try {
      assert.equal(await guard.safe(), true);
      await page.evaluate(() => {
        const details = document.createElement("details");
        details.innerHTML = "<summary>More</summary>Text";
        document.body.append(details);
      });
      assert.equal(await guard.safe(), true);
      await page.evaluate(() => {
        const host = document.createElement("div");
        document.body.append(host);
        host.attachShadow({ mode: "closed" });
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
