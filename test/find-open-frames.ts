import { renderStoryFirstCommit, story } from "./stories.tsx";

/** Whether the message shows wholly in the scroller (`whole`) or at all (`any`): drawn there, and not hidden. */
function showing(scroller: HTMLElement, id: string): { any: boolean; whole: boolean } {
  const element = scroller.ownerDocument.getElementById(id);
  if (!element?.checkVisibility({ visibilityProperty: true })) return { any: false, whole: false };
  const box = element.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  return { any: box.bottom > view.top && box.top < view.bottom, whole: box.top >= view.top && box.bottom <= view.bottom };
}

/**
 * What a story shows at its first commit and then in each frame, read in each frame's animation callbacks: whether its find's match
 * shows whole, and whether its newest message shows at all, until the match has shown for five frames. `afterMount` runs right after
 * the first commit, before any frame.
 */
export async function storyFrames(id: string, match: string, newest: string, afterMount?: () => void): Promise<{ match: boolean; newest: boolean }[]> {
  let host: HTMLElement;
  try {
    host = renderStoryFirstCommit(story(id));
  } finally {
    afterMount?.();
  }
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  // The first commit, before any frame or the find layer's code can come: what the first paint shows unless a frame moves it.
  const frames = [{ match: showing(scroller, match).whole, newest: showing(scroller, newest).any }];
  await new Promise<void>((resolve) => {
    const tick = () => {
      frames.push({ match: showing(scroller, match).whole, newest: showing(scroller, newest).any });
      if (frames.filter((frame) => frame.match).length >= 5) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return frames;
}
