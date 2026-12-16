import { allowed, finding, visible, type ChromeFinding } from "./common.ts";

const GHOST_GUTTER_ALLOW_RULES = ["ghost-avatar-gutter", "ghostAvatarGutter"] as const;
const GHOST_GUTTER_MIN_WIDTH_PX = 12;
const GHOST_GUTTER_MIN_ASYMMETRY_PX = 12;
const GHOST_GUTTER_MIN_AVATAR_PX = 12;

function roundGhostPx(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Returns the bounding box of a visible avatar drawn inside a message gutter, or null when the gutter holds none. */
export function visibleGutterAvatarRect(gutter: Element): DOMRect | null {
  for (const node of gutter.querySelectorAll('[data-ouro="avatar"], [data-ouro-avatar-surface], img, canvas, svg')) {
    if (node.closest("[data-ouro-message-pending-gutter], .sr-only, [data-ouro-touch-target]")) continue;
    if (!visible(node)) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width >= GHOST_GUTTER_MIN_AVATAR_PX && rect.height >= GHOST_GUTTER_MIN_AVATAR_PX) return rect;
  }
  for (const child of gutter.children) {
    if (child.matches("[data-ouro-message-pending-gutter], .sr-only, [data-ouro-touch-target]")) continue;
    if (!visible(child)) continue;
    const rect = child.getBoundingClientRect();
    if (rect.width < GHOST_GUTTER_MIN_AVATAR_PX || rect.height < GHOST_GUTTER_MIN_AVATAR_PX) continue;
    const style = getComputedStyle(child);
    const painted =
      Boolean(child.textContent?.trim()) ||
      (style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent") ||
      style.backgroundImage !== "none";
    if (painted) return rect;
  }
  return null;
}

/**
 * Finds avatarless message lists whose start-aligned rows still reserve an empty avatar gutter
 * (`[data-ouro-message-gutter]`), pushing incoming painted bubbles inward while outgoing rows sit flush.
 * Opt out with `data-ouro-allow="ghost-avatar-gutter"` (or `ghostAvatarGutter`) and `data-ouro-allow-why`.
 */
export function ghostAvatarGutter(): ChromeFinding[] {
  const findings: ChromeFinding[] = [];

  for (const list of document.querySelectorAll('[data-ouro="message-list"]')) {
    if (!visible(list) || allowed(list, ...GHOST_GUTTER_ALLOW_RULES)) continue;
    const content = list.querySelector("[data-ouro-message-list-content]") ?? list;
    const scroller = list.querySelector("[data-ouro-message-list-scroller]");

    const allRows = [...content.querySelectorAll('[data-ouro="message"]')].filter(
      (row) => row.closest('[data-ouro="message-list"]') === list,
    );
    const messages = allRows
      .filter((row) => {
        if (!visible(row)) return false;
        const role = row.getAttribute("data-role");
        const variant = row.getAttribute("data-variant");
        return role !== "system" && variant !== "post";
      })
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    if (messages.length < 2) continue;

    // Any visible avatar anywhere in the mounted list means avatars belong to this conversation (e.g. a group chat).
    let visibleAvatars = 0;
    for (const row of allRows) {
      const gutter = row.querySelector("[data-ouro-message-gutter]");
      if (gutter && visible(gutter) && visibleGutterAvatarRect(gutter) !== null) {
        visibleAvatars += 1;
        break;
      }
    }
    if (visibleAvatars > 0) continue;

    const emptyGutters: { row: Element; gutter: Element; gutterRect: DOMRect; bubbleRect: DOMRect | null }[] = [];
    const outgoingBubbles: DOMRect[] = [];
    for (const row of messages) {
      if (allowed(row, ...GHOST_GUTTER_ALLOW_RULES)) continue;
      const bubble = row.querySelector("[data-ouro-message-content]");
      const bubbleRect = bubble && visible(bubble) ? bubble.getBoundingClientRect() : null;
      if (row.getAttribute("data-role") === "user") {
        if (bubbleRect && bubbleRect.width > 0 && bubbleRect.height > 0) outgoingBubbles.push(bubbleRect);
        continue;
      }
      const gutter = row.querySelector("[data-ouro-message-gutter]");
      if (!gutter || !visible(gutter)) continue;
      const gutterRect = gutter.getBoundingClientRect();
      if (gutterRect.width < GHOST_GUTTER_MIN_WIDTH_PX) continue;
      if (visibleGutterAvatarRect(gutter) !== null) continue;
      emptyGutters.push({ row, gutter, gutterRect, bubbleRect });
    }
    if (emptyGutters.length === 0) continue;

    const emptyRowSet = new Set(emptyGutters.map((entry) => entry.row));
    let hasTurnBoundaryEmpty = false;
    for (let index = 1; index < messages.length; index++) {
      if (emptyRowSet.has(messages[index]!) && messages[index - 1]!.getAttribute("data-role") === "user") {
        hasTurnBoundaryEmpty = true;
        break;
      }
    }
    const hasTopEmpty = (scroller ? scroller.scrollTop <= 2 : true) && emptyRowSet.has(messages[0]!);

    const rtl = getComputedStyle(content).direction === "rtl";
    const contentRect = content.getBoundingClientRect();
    const incomingInsets = emptyGutters
      .map((entry) => entry.bubbleRect)
      .filter((rect): rect is DOMRect => rect !== null && rect.width > 0)
      .map((rect) => (rtl ? contentRect.right - rect.right : rect.left - contentRect.left));
    const outgoingInsets = outgoingBubbles.map((rect) => (rtl ? rect.left - contentRect.left : contentRect.right - rect.right));

    const hasInsets = incomingInsets.length > 0 && outgoingInsets.length > 0;
    const incomingInsetPx = hasInsets ? Math.min(...incomingInsets) : 0;
    const outgoingInsetPx = hasInsets ? Math.min(...outgoingInsets) : 0;
    const asymmetryPx = hasInsets ? incomingInsetPx - outgoingInsetPx : 0;
    const hasPaintedAsymmetry = hasInsets && asymmetryPx >= GHOST_GUTTER_MIN_ASYMMETRY_PX;

    if (!hasPaintedAsymmetry && !hasTurnBoundaryEmpty && !hasTopEmpty) continue;

    const first = emptyGutters[0]!;
    findings.push(
      finding(
        first.gutter,
        {
          gutterWidthPx: roundGhostPx(first.gutterRect.width),
          emptyGutterRows: emptyGutters.length,
          visibleAvatars: 0,
          ...(hasInsets
            ? {
                incomingInsetPx: roundGhostPx(incomingInsetPx),
                outgoingInsetPx: roundGhostPx(outgoingInsetPx),
                asymmetryPx: roundGhostPx(asymmetryPx),
              }
            : {}),
          turnBoundary: hasTurnBoundaryEmpty ? 1 : 0,
          topOfList: hasTopEmpty ? 1 : 0,
        },
        list,
      ),
    );
  }

  return findings;
}
