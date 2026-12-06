import { finding, visible, type ChromeFinding } from "./common.ts";

const bands = "[data-ouro=alert], [role=alert]";
const controls = "button, a[href], [role=button]";

// The least width text keeps beside an action before the band should wrap the action under it.
const MIN_TEXT_REM = 12;

function words(element: Element): boolean {
  return Boolean(element.textContent?.trim());
}

/**
 * A banner that stacks its one action under its text although one row would hold both: the text keeps at least 12rem beside
 * the action. Such a band is a tall slab where a compact row would do.
 */
export function stackedAction(): ChromeFinding[] {
  const scale = window.devicePixelRatio || 1;
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const findings: ChromeFinding[] = [];
  for (const band of document.querySelectorAll(bands)) {
    if (!visible(band) || band.closest("[data-test-harness]")) continue;
    const actions = [...band.querySelectorAll(controls)].filter(visible);
    if (actions.length !== 1) continue;
    const action = actions[0]!;
    const bandBox = band.getBoundingClientRect();
    const actionBox = action.getBoundingClientRect();
    const style = getComputedStyle(band);
    const inner = bandBox.width - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0);
    const rows = [...band.querySelectorAll("*")].filter((node) => !action.contains(node) && !node.contains(action) && words(node) && visible(node));
    if (rows.length === 0) continue;
    const textBottom = Math.max(...rows.map((node) => node.getBoundingClientRect().bottom));
    const stacked = actionBox.top >= textBottom - 1;
    const gap = Number.parseFloat(getComputedStyle(band).columnGap) || Number.parseFloat(getComputedStyle(action.parentElement!).columnGap) || 0;
    const roomBeside = inner - actionBox.width - gap;
    if (stacked && roomBeside >= MIN_TEXT_REM * rem) {
      findings.push(
        finding(band, {
          bandHeight: Math.round(bandBox.height * scale * 10) / 10,
          actionWidth: Math.round(actionBox.width * scale * 10) / 10,
          roomBeside: Math.round(roomBeside * scale * 10) / 10,
          minText: MIN_TEXT_REM * rem * scale,
        }, action),
      );
    }
  }
  return findings;
}
