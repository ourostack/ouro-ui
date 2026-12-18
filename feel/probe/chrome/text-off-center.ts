import { finding, isSurface, visible, type ChromeFinding } from "./common.ts";

const controls =
  "button, a[data-ouro=button], [data-ouro=badge], input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=hidden], [type=image]), select, textarea, [role=button], [role=tab], [role=option], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=combobox], [role=spinbutton], [role=menuitemcheckbox], [role=menuitemradio], [role=treeitem]";

function px(value: string): number {
  return Number.parseFloat(value) || 0;
}

// The middle of the box a person sees (inside the border), so padding that deliberately lifts text counts.
function contentCenter(element: HTMLElement, rect: DOMRect, scale: number): number {
  return rect.top + (px(getComputedStyle(element).borderTopWidth) + element.clientHeight / 2) * scale;
}

function contentFrame(control: Element, text: Text): Element {
  for (let ancestor = text.parentElement; ancestor && ancestor !== control; ancestor = ancestor.parentElement) {
    if (isSurface(ancestor)) return ancestor;
  }
  return control;
}

function isEmoji(text: string): boolean {
  return /\p{Extended_Pictographic}/u.test(text);
}

function textRects(control: Element): { first: Text | null; rects: DOMRect[] } {
  const rects: DOMRect[] = [];
  let first: Text | null = null;
  const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      const rect = parent?.getBoundingClientRect();
      return node.textContent?.trim() && parent && rect && rect.width > 1 && rect.height > 1 && visible(parent)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT;
    },
  });
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    first ??= node;
    const range = document.createRange();
    range.selectNodeContents(node);
    rects.push(...range.getClientRects());
  }
  return { first, rects };
}

type TrimHeights = { trimmed: number; plain: number };
const trimSamples = new WeakMap<Document, Map<string, TrimHeights>>();

function sampleStyle(textStyle: CSSStyleDeclaration, trim: string): string {
  return `position:fixed;visibility:hidden;display:inline-block;margin:0;padding:0;border:0;white-space:nowrap;font:${textStyle.fontStyle} ${textStyle.fontWeight} ${textStyle.fontSize}/${textStyle.lineHeight === "normal" ? "normal" : textStyle.lineHeight} ${textStyle.fontFamily};text-box:${trim}`;
}

// An engine or face that ignores text-box shows no trim in a computed style, so the trim is trusted only when a sample in the same face really shrinks, to about its cap height: a face's cap metric and its canvas ink differ by under a pixel.
// Each face is measured once, with both samples in one layout, because a sample in the page forces a full layout every time and this runs for every control while frames are being timed. A face that loads later clears what was measured, and nothing is kept while one is loading.
export function trimTakesEffect(textStyle: CSSStyleDeclaration, cap: number): boolean {
  let known = trimSamples.get(document);
  if (!known) {
    const faces = new Map<string, TrimHeights>();
    known = faces;
    trimSamples.set(document, faces);
    document.fonts?.addEventListener("loadingdone", () => faces.clear());
  }
  const key = `${sampleStyle(textStyle, "")};${textStyle.fontVariationSettings};${textStyle.fontStretch};${window.devicePixelRatio}`;
  let heights = known.get(key);
  if (!heights) {
    const samples = ["trim-both cap alphabetic", "none"].map((trim) => {
      const sample = document.createElement("span");
      sample.textContent = "H";
      sample.style.cssText = sampleStyle(textStyle, trim);
      return sample;
    });
    document.body.append(...samples);
    heights = { trimmed: samples[0]!.getBoundingClientRect().height, plain: samples[1]!.getBoundingClientRect().height };
    for (const sample of samples) sample.remove();
    if (document.fonts?.status !== "loading") known.set(key, heights);
  }
  return heights.plain - heights.trimmed > 1 && Math.abs(heights.trimmed - cap) <= 1.5;
}

export function textOffCenter(): ChromeFinding[] {
  const threshold = 0.5;
  const scale = window.devicePixelRatio || 1;
  const findings: ChromeFinding[] = [];
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return findings;
  for (const control of document.querySelectorAll(controls)) {
    if (!visible(control)) continue;
    if (control.closest("[data-test-harness]")) continue;
    const style = getComputedStyle(control);
    const rect = control.getBoundingClientRect();
    const field = control.matches("input, textarea");
    const input = control as HTMLInputElement;
    const placeholder = field && !input.value;
    const value = field ? input.value || input.placeholder : "";
    const textStyle = placeholder ? getComputedStyle(control, "::placeholder") : style;
    context.font = `${textStyle.fontStyle} ${textStyle.fontWeight} ${textStyle.fontSize} ${textStyle.fontFamily}`;
    const metrics = context.measureText(value || "H");
    const ascent = metrics.fontBoundingBoxAscent || metrics.actualBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent || metrics.actualBoundingBoxDescent;
    const lineHeight = style.lineHeight === "normal" ? ascent + descent : px(style.lineHeight);
    const element = control as HTMLElement;
    const elementScale = rect.height / (element.offsetHeight || rect.height || 1);
    const paddingTop = px(style.paddingTop);
    const paddingBottom = px(style.paddingBottom);
    const borderTop = px(style.borderTopWidth);
    const contentHeight = element.clientHeight - paddingTop - paddingBottom;
    if (rect.height > 72 * elementScale || contentHeight <= lineHeight || contentHeight >= lineHeight * 2) continue;

    let baseline: number;
    let inkCenter: number;
    let cap = context.measureText("H").actualBoundingBoxAscent;
    let inkTop: number;
    let inkBottom: number;
    let trimmed: boolean;
    if (field) {
      if (!value) continue;
      const contentTop = rect.top + borderTop * elementScale + paddingTop * elementScale;
      baseline = control.matches("input")
        ? contentTop + (contentHeight / 2 + (ascent - descent) / 2) * elementScale
        : contentTop + ((lineHeight - ascent - descent) / 2 + ascent) * elementScale;
      const fieldTrim = style.getPropertyValue("text-box-trim") || (style as CSSStyleDeclaration & { textBoxTrim?: string }).textBoxTrim || "";
      trimmed = control.matches("input") && Boolean(fieldTrim && fieldTrim !== "none") && trimTakesEffect(textStyle, cap);
      if (trimmed) baseline = contentTop + (contentHeight / 2 + cap / 2) * elementScale;
      inkCenter = baseline - cap * elementScale / 2;
      inkTop = baseline - cap * elementScale;
      inkBottom = baseline;
    } else {
      const { first, rects } = textRects(control);
      if (!first || rects.length === 0 || rects.some((line) => Math.abs(line.top - rects[0]!.top) > 2)) continue;
      if (isEmoji(first.textContent ?? "")) continue;
      if (style.display.includes("flex") && style.flexDirection.startsWith("column")) continue;
      const line = rects[0]!;
      const hasStackedIcon = [...control.querySelectorAll("svg, img, canvas, video")].some((icon) => {
        const iconRect = icon.getBoundingClientRect();
        return iconRect.width > 1 && iconRect.height > 1 && (iconRect.bottom <= line.top + 1 || iconRect.top >= line.bottom - 1);
      });
      if (hasStackedIcon) continue;
      const ownerStyle = getComputedStyle(first.parentElement!);
      context.font = `${ownerStyle.fontStyle} ${ownerStyle.fontWeight} ${ownerStyle.fontSize} ${ownerStyle.fontFamily}`;
      let trim = "";
      for (let ancestor: Element | null = first.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const ancestorStyle = getComputedStyle(ancestor);
        trim ||= ancestorStyle.getPropertyValue("text-box-trim") || (ancestorStyle as CSSStyleDeclaration & { textBoxTrim?: string }).textBoxTrim || "";
        if (ancestor === control) break;
      }
      trimmed = Boolean(trim && trim !== "none") && trimTakesEffect(ownerStyle, context.measureText("H").actualBoundingBoxAscent);
      const frame = contentFrame(control, first);
      const frameBox = frame.getBoundingClientRect();
      const frameElement = frame as HTMLElement;
      const frameScale = frameBox.height / (frameElement.offsetHeight || frameBox.height || 1);
      if (trimmed) {
        const textBox = first.parentElement!.getBoundingClientRect();
        inkCenter = textBox.top + textBox.height / 2;
        inkTop = textBox.top;
        inkBottom = textBox.bottom;
        cap = textBox.height / frameScale;
      } else {
        baseline = line.top + context.measureText(first.textContent!).fontBoundingBoxAscent * frameScale;
        inkCenter = baseline - cap * frameScale / 2;
        inkTop = baseline - cap * frameScale;
        inkBottom = baseline;
      }
      const center = contentCenter(frameElement, frameBox, frameScale);
      const delta = Math.abs(inkCenter - center) * scale;
      if (delta > threshold) {
        findings.push(finding(frame, {
          inkTop: inkTop * scale,
          inkBottom: inkBottom * scale,
          contentCenter: center * scale,
          centerDelta: delta,
          lineHeight: lineHeight * scale,
          cap: cap * scale,
          trimmed: trimmed ? 1 : 0,
          threshold,
        }, frame !== control ? control : undefined));
      }
      continue;
    }

    const center = contentCenter(element, rect, elementScale);
    const delta = Math.abs(inkCenter - center) * scale;
    if (delta > threshold) {
      findings.push(finding(control, {
        inkTop: inkTop * scale,
        inkBottom: inkBottom * scale,
        contentCenter: center * scale,
        centerDelta: delta,
        lineHeight: lineHeight * scale,
        cap: cap * scale,
        trimmed: trimmed ? 1 : 0,
        threshold,
      }));
    }
  }
  return findings;
}
