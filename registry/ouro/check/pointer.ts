export { movePointer, watchShadowRoots };

import type { CDPSession, Page } from "playwright";

const sessions = new WeakMap<Page, Promise<CDPSession>>();

async function watchShadowRoots(page: Page): Promise<{ safe: () => Promise<boolean>; close: () => Promise<void> }> {
  if (page.context().browser()?.browserType().name() !== "chromium") {
    return { safe: async () => false, close: async () => {} };
  }
  const session = await page.context().newCDPSession(page);
  let hasShadow = false;
  const onShadow = () => { hasShadow = true; };
  session.on("DOM.shadowRootPushed", onShadow);
  try {
    await session.send("DOM.enable");
    const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
    const nodes = [root];
    for (const node of nodes) {
      if (node.shadowRoots?.length) {
        hasShadow = true;
        if (process.env.OURO_CHECK_PROFILE === "site") {
          process.stderr.write(`SITE_SHADOW ${JSON.stringify({ node: node.nodeName, attributes: node.attributes, types: node.shadowRoots.map((shadow) => shadow.shadowRootType) })}\n`);
        }
      }
      if (node.children) nodes.push(...node.children);
      if (node.contentDocument) nodes.push(node.contentDocument);
    }
    return {
      safe: async () => {
        await session.send("Runtime.evaluate", { expression: "void 0" });
        return !hasShadow;
      },
      close: async () => {
        session.off("DOM.shadowRootPushed", onShadow);
        await session.detach();
      },
    };
  } catch (error) {
    await session.detach();
    throw error;
  }
}

async function movePointer(page: Page, x: number, y: number): Promise<void> {
  if (page.context().browser()?.browserType().name() !== "chromium") {
    await page.mouse.move(x, y);
    return;
  }
  let session = sessions.get(page);
  if (!session) {
    session = page.context().newCDPSession(page);
    sessions.set(page, session);
  }
  // Chromium aligns mousemove to a frame. A release of no button flushes that move without sending a press or release
  // to the page. End a walk with page.mouse.move so Playwright's own pointer position is synchronized before a press.
  const cdp = await session;
  await Promise.all([
    cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", button: "none", buttons: 0, x, y }),
    cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "none", buttons: 0, x, y }),
  ]);
}
