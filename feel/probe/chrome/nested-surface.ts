import { finding, isSurface, tokenPx, visible, visibleText, type ChromeFinding } from "./common.ts";

export function nestedSurface(): ChromeFinding[] {
  const insetLimit = tokenPx("--ouro-size-2") * (window.devicePixelRatio || 1);
  const scale = window.devicePixelRatio || 1;
  const candidates = [...document.querySelectorAll("body *")].filter(isSurface);
  const findings: ChromeFinding[] = [];
  for (const outer of candidates) {
    const outerBox = outer.getBoundingClientRect();
    for (const inner of [...outer.children]) {
      if (!candidates.includes(inner)) continue;
      const innerBox = inner.getBoundingClientRect();
      const insets = [
        (innerBox.top - outerBox.top) * scale,
        (outerBox.right - innerBox.right) * scale,
        (outerBox.bottom - innerBox.bottom) * scale,
        (innerBox.left - outerBox.left) * scale,
      ];
      if (insets.every((value) => value >= 0 && value <= insetLimit)) {
        findings.push(finding(inner, { topInset: insets[0]!, rightInset: insets[1]!, bottomInset: insets[2]!, leftInset: insets[3]! }, outer));
      }
    }
  }
  for (const divider of document.querySelectorAll("hr, [role=separator]")) {
    if (!visible(divider) || divider.matches("[data-ouro-control], [tabindex]:not([tabindex='-1'])")) continue;
    const previousHasText = divider.previousElementSibling !== null && visibleText(divider.previousElementSibling);
    const nextHasText = divider.nextElementSibling !== null && visibleText(divider.nextElementSibling);
    if (previousHasText !== nextHasText) {
      findings.push(finding(divider, { emptySide: previousHasText ? 1 : -1 }, previousHasText ? divider.previousElementSibling! : divider.nextElementSibling ?? undefined));
    }
  }
  const line = tokenPx("--ouro-size-0_5") * scale;
  for (const element of document.querySelectorAll("body *")) {
    if (!visible(element) || element.children.length > 0 || visibleText(element)) continue;
    if (!element.matches("div") || element.matches("button, a[href], input, textarea, select, [role], [contenteditable], [data-ouro-control]")) continue;
    const style = getComputedStyle(element);
    const decorated =
      style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
      (["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"] as const).some((side) => parseFloat(style[side]) > 0) ||
      style.boxShadow !== "none";
    const rect = element.getBoundingClientRect();
    const parent = element.parentElement?.getBoundingClientRect();
    if (!decorated || parent === undefined || rect.width < parent.width * 0.75 || rect.width < rect.height * 2 || rect.height * scale <= line) continue;
    const siblings = [...element.parentElement!.children];
    const index = siblings.indexOf(element);
    const content = siblings.slice(0, index).find(visibleText);
    if (!content) continue;
    findings.push(finding(element, { bandHeight: Math.round(rect.height * scale * 10) / 10, line: Math.round(line * 10) / 10 }, content));
  }
  return findings;
}
