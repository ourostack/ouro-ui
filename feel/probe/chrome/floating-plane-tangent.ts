import { allowed, finding, tokenPx, visible, type ChromeFinding } from "./common.ts";
import { visibleGutterAvatarRect } from "./ghost-avatar-gutter.ts";

const FLOATING_TANGENT_ALLOW_RULES = ["floating-plane-tangent", "floatingPlaneTangent"] as const;
const FLOATING_TANGENT_MIN_OVERHANG_PX = 8;
const FLOATING_TANGENT_MAX_ASYMMETRY_PX = 4;
const FLOATING_TANGENT_MIN_STREAM_WIDTH_PX = 280;
const FLOATING_TANGENT_MIN_FRAME_WIDTH_PX = 120;
const FLOATING_TANGENT_MIN_FRAME_HEIGHT_PX = 24;
const FLOATING_TANGENT_MIN_OVERLAP_PX = 2;
const FLOATING_TANGENT_EDGE_EPSILON_PX = 0.5;
const FLOATING_TANGENT_MAX_PANE_WALK = 3;
const FLOATING_TANGENT_MAX_PANE_SLACK_PX = 48;

function roundTangentPx(value: number): number {
  return Math.round(value * 10) / 10;
}

function hasPositionedAncestorWithin(element: Element, stopAt: Element): boolean {
  for (let node: Element | null = element; node && node !== stopAt; node = node.parentElement) {
    if (/^(absolute|fixed|sticky)$/.test(getComputedStyle(node).position)) return true;
  }
  return false;
}

function nearestConversationPane(list: Element): Element {
  const listWidth = list.getBoundingClientRect().width;
  let pane: Element = list;
  for (let step = 0; step < FLOATING_TANGENT_MAX_PANE_WALK; step++) {
    const parent = pane.parentElement;
    if (!parent || parent === document.body || parent === document.documentElement) break;
    if (parent.getBoundingClientRect().width > listWidth + FLOATING_TANGENT_MAX_PANE_SLACK_PX) break;
    pane = parent;
  }
  return pane;
}

function findFloatingComposerFrames(list: Element, scroller: Element, content: Element): Element[] {
  const scrollerRect = scroller.getBoundingClientRect();
  const pane = nearestConversationPane(list);
  const listDialog = list.closest('[role="dialog"], [role="alertdialog"]');
  const raw = new Set<Element>([
    ...pane.querySelectorAll("[data-ouro-composer-frame]"),
    ...list.querySelectorAll('[data-ouro-message-list-foot] :is([data-ouro-composer-frame], textarea, [contenteditable="true"], [role="textbox"])'),
  ]);

  const frames: Element[] = [];
  for (const el of raw) {
    if (content.contains(el) || !visible(el) || allowed(el, ...FLOATING_TANGENT_ALLOW_RULES)) continue;
    // Skip an inner editor when its own composer frame is already in the candidate set.
    const ownFrame = el.closest("[data-ouro-composer-frame]");
    if (ownFrame && ownFrame !== el && raw.has(ownFrame)) continue;
    const elDialog = el.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [data-ouro="popover"]');
    if (elDialog && elDialog !== listDialog) continue;

    const inFoot = el.closest("[data-ouro-message-list-foot]") !== null && list.contains(el);
    if (!inFoot && !hasPositionedAncestorWithin(el, pane)) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < FLOATING_TANGENT_MIN_FRAME_WIDTH_PX || rect.height < FLOATING_TANGENT_MIN_FRAME_HEIGHT_PX) continue;
    const vOverlap = Math.min(rect.bottom, scrollerRect.bottom) - Math.max(rect.top, scrollerRect.top);
    const hOverlap = Math.min(rect.right, scrollerRect.right) - Math.max(rect.left, scrollerRect.left);
    if (vOverlap < FLOATING_TANGENT_MIN_OVERLAP_PX || hOverlap < FLOATING_TANGENT_MIN_OVERLAP_PX) continue;
    frames.push(el);
  }
  return frames;
}

/**
 * Checks Z-plane separation between a floating composer and the scrolling message stream behind it:
 * painted message edges (bubbles and visible avatars, never `<article>` wrapper boxes) should extend
 * symmetrically past both sides of the floating composer by at least `--ouro-size-2` (8 px), avoiding
 * 0 px edge tangents, composers wider than the stream, and left/right visual asymmetry. When only one side's
 * bubbles are in view, the other side's edge is the message column's inner edge (`columnEdge: 1`).
 * Opt out with `data-ouro-allow="floating-plane-tangent"` (or `floatingPlaneTangent`) and `data-ouro-allow-why`.
 */
export function floatingPlaneTangent(): ChromeFinding[] {
  const findings: ChromeFinding[] = [];
  const minOverhang = Math.max(FLOATING_TANGENT_MIN_OVERHANG_PX, tokenPx("--ouro-size-2") || FLOATING_TANGENT_MIN_OVERHANG_PX);

  for (const list of document.querySelectorAll('[data-ouro="message-list"]')) {
    if (!visible(list) || allowed(list, ...FLOATING_TANGENT_ALLOW_RULES)) continue;
    const scroller = list.querySelector("[data-ouro-message-list-scroller]");
    const content = list.querySelector("[data-ouro-message-list-content]") ?? list;
    if (!scroller || !visible(scroller)) continue;

    const scrollerRect = scroller.getBoundingClientRect();
    if (scrollerRect.width < FLOATING_TANGENT_MIN_STREAM_WIDTH_PX) continue;

    const frames = findFloatingComposerFrames(list, scroller, content);
    if (frames.length === 0) continue;

    const rows = [...content.querySelectorAll('[data-ouro="message"]')].filter((row) => {
      if (row.closest('[data-ouro="message-list"]') !== list) return false;
      if (!visible(row)) return false;
      return row.getAttribute("data-role") !== "system";
    });
    if (rows.length === 0) continue;

    const inViewRows = rows.filter((row) => {
      const bubble = row.querySelector("[data-ouro-message-content]");
      if (!bubble || !visible(bubble)) return false;
      const rect = bubble.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.bottom > scrollerRect.top && rect.top < scrollerRect.bottom;
    });
    const sampledRows = inViewRows.length > 0 ? inViewRows : rows;

    const rtl = getComputedStyle(content).direction === "rtl";
    const leftEdges: number[] = [];
    const rightEdges: number[] = [];

    for (const row of sampledRows) {
      const bubble = row.querySelector("[data-ouro-message-content]");
      if (!bubble || !visible(bubble)) continue;
      const bubbleRect = bubble.getBoundingClientRect();
      if (bubbleRect.width <= 0 || bubbleRect.height <= 0) continue;

      const gutter = row.querySelector("[data-ouro-message-gutter]");
      let avatarRect = gutter && visible(gutter) ? visibleGutterAvatarRect(gutter) : null;
      if (!avatarRect) {
        for (const av of row.querySelectorAll('[data-ouro="avatar"], [data-ouro-avatar-surface]')) {
          if (bubble.contains(av) || !visible(av)) continue;
          const ar = av.getBoundingClientRect();
          if (ar.width >= 12 && ar.height >= 12) {
            avatarRect = ar;
            break;
          }
        }
      }
      const paintedLeft = avatarRect ? Math.min(bubbleRect.left, avatarRect.left) : bubbleRect.left;
      const paintedRight = avatarRect ? Math.max(bubbleRect.right, avatarRect.right) : bubbleRect.right;

      const variant = row.getAttribute("data-variant");
      const isUser = row.getAttribute("data-role") === "user";
      if (variant === "post") {
        leftEdges.push(paintedLeft);
        rightEdges.push(paintedRight);
      } else if (isUser) {
        if (rtl) leftEdges.push(paintedLeft);
        else rightEdges.push(paintedRight);
      } else {
        if (rtl) rightEdges.push(paintedRight);
        else leftEdges.push(paintedLeft);
      }
    }

    if (leftEdges.length === 0 && rightEdges.length === 0) continue;
    // A single-sided stream (only incoming, or only outgoing, bubbles in view) takes its absent edge from the
    // column's inner box, never from the far edge of a width-capped bubble.
    const column = content.getBoundingClientRect();
    const columnStyle = getComputedStyle(content);
    const streamLeft = leftEdges.length > 0 ? Math.min(...leftEdges) : column.left + (Number.parseFloat(columnStyle.paddingLeft) || 0);
    const streamRight = rightEdges.length > 0 ? Math.max(...rightEdges) : column.right - (Number.parseFloat(columnStyle.paddingRight) || 0);
    if (streamRight - streamLeft < FLOATING_TANGENT_MIN_STREAM_WIDTH_PX) continue;

    for (const frame of frames) {
      const frameRect = frame.getBoundingClientRect();
      const leftOverhangPx = frameRect.left - streamLeft;
      const rightOverhangPx = streamRight - frameRect.right;
      const asymmetryPx = Math.abs(leftOverhangPx - rightOverhangPx);

      const leftFault = leftOverhangPx < minOverhang - FLOATING_TANGENT_EDGE_EPSILON_PX;
      const rightFault = rightOverhangPx < minOverhang - FLOATING_TANGENT_EDGE_EPSILON_PX;
      const asymmetryFault = asymmetryPx > FLOATING_TANGENT_MAX_ASYMMETRY_PX;

      if (!leftFault && !rightFault && !asymmetryFault) continue;

      findings.push(
        finding(
          frame,
          {
            minOverhangPx: roundTangentPx(minOverhang),
            leftOverhangPx: roundTangentPx(leftOverhangPx),
            rightOverhangPx: roundTangentPx(rightOverhangPx),
            asymmetryPx: roundTangentPx(asymmetryPx),
            columnEdge: leftEdges.length === 0 || rightEdges.length === 0 ? 1 : 0,
            tangentOrWider: leftFault || rightFault ? 1 : 0,
            asymmetric: asymmetryFault ? 1 : 0,
          },
          list,
        ),
      );
    }
  }

  return findings;
}
