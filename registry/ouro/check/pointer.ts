export { movePointer, parkPointer, pointerSettlement, watchShadowRoots };

import type { CDPSession, Page } from "playwright";

const sessions = new WeakMap<Page, Promise<CDPSession>>();

function pointerSettlement(): { moved: () => void; settle: () => Promise<void> } {
  let movedAt = Number.NEGATIVE_INFINITY;
  return {
    moved: () => { movedAt = performance.now(); },
    settle: async () => {
      // Menus may wait 50ms before opening or closing on hover.
      const remaining = Math.ceil(50 - (performance.now() - movedAt));
      if (remaining > 0) await new Promise<void>((resolve) => setTimeout(resolve, remaining));
    },
  };
}

type ShadowNode = {
  shadowRootType?: string;
  shadowRoots?: ShadowNode[];
  children?: ShadowNode[];
  contentDocument?: ShadowNode;
};

async function watchShadowRoots(page: Page): Promise<{ safe: () => Promise<boolean>; close: () => Promise<void> }> {
  if (page.context().browser()?.browserType().name() !== "chromium") {
    return { safe: async () => false, close: async () => {} };
  }
  const session = await page.context().newCDPSession(page);
  let hasShadow = false;
  let changed = false;
  // Browser-owned roots are outside the in-page rules; an author root can change light-DOM paint.
  const onShadow = ({ root }: { root: ShadowNode }) => {
    if (root.shadowRootType !== "user-agent") hasShadow = true;
  };
  // A connected subtree can already contain a closed root; CDP only reports roots on nodes it knows.
  const onInsert = () => { changed = true; };
  session.on("DOM.shadowRootPushed", onShadow);
  session.on("DOM.childNodeInserted", onInsert);
  session.on("DOM.documentUpdated", onInsert);
  const inspect = (root: ShadowNode) => {
    const nodes = [root];
    for (const node of nodes) {
      if (node.shadowRoots?.some((shadow) => shadow.shadowRootType !== "user-agent")) hasShadow = true;
      if (node.children) nodes.push(...node.children);
      if (node.contentDocument) nodes.push(node.contentDocument);
    }
  };
  const refresh = async () => {
    changed = false;
    const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
    inspect(root);
  };
  try {
    await session.send("DOM.enable");
    await refresh();
    return {
      safe: async () => {
        if (hasShadow) return false;
        await session.send("Runtime.evaluate", { expression: "void 0" });
        for (let attempt = 0; changed && !hasShadow && attempt < 2; attempt++) await refresh();
        return !hasShadow && !changed;
      },
      close: async () => {
        session.off("DOM.shadowRootPushed", onShadow);
        session.off("DOM.childNodeInserted", onInsert);
        session.off("DOM.documentUpdated", onInsert);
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

async function parkPointer(page: Page, synchronize = false): Promise<void> {
  if (synchronize) await page.mouse.move(-1, -1);
  else await movePointer(page, -1, -1);
}
