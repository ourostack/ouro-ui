export { markAnswers, readOpen };

// Run in the page (page.evaluate), so nothing in them may close over anything outside its function. The two halves of
// closes-on-answer, core's OA-05 "Opens when asked": markAnswers finds, in the open dialog, an answer to pick while the
// dialog still has another question to ask, and readOpen says afterwards whether the dialog and that other question are
// still there. The driver in run.ts picks the answer in between and waits.
//
// A radio that picks one of several answers, in a dialog with another question in it (a second group of radios, or an
// empty field), must leave the dialog open: the person has more to answer. A menu or picker that asks one question, and
// a control named for finishing (Send, Save, Done), may close the dialog and pass, so a radio is the only answer it
// presses. A dialog or radio opts out with data-ouro-allow="closes-on-answer" and a reason in data-ouro-allow-why.

type Answer = { element: string; answer: string; scope: string; other: string; href: string };

function markAnswers(): Answer | null {
  const counter = window as unknown as { __ouroCheckRef?: number };
  const mark = (el: Element) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `a${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const optedOut = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes("closes-on-answer") || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  const words = (el: Element) => (el.getAttribute("aria-label") || (el as HTMLInputElement).labels?.[0]?.textContent || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
  const scope = [...document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')].filter(shown).at(-1);
  if (!scope || optedOut(scope)) return null;
  const finishes = /^(send|save|done|ok|okay|submit|finish|confirm|apply|continue|next|add|create|post|publish)\b/i;
  const radios = [...scope.querySelectorAll('input[type="radio"], [role="radio"]')].filter((el) => shown(el) || ((el as HTMLInputElement).labels?.[0] && shown((el as HTMLInputElement).labels![0]!)));
  const groups = new Map<string, Element[]>();
  for (const el of radios) {
    if (el.matches(':disabled, [aria-disabled="true"]') || el.closest('[role="menu"], [role="menubar"], [role="listbox"]')) continue;
    const key = (el as HTMLInputElement).name || el.closest('[role="radiogroup"], fieldset')?.id || String([...scope.querySelectorAll('[role="radiogroup"], fieldset')].indexOf(el.closest('[role="radiogroup"], fieldset')!));
    groups.set(key, [...(groups.get(key) ?? []), el]);
  }
  const open = [...groups.values()].filter((g) => !g.some((el) => (el as HTMLInputElement).checked || el.getAttribute("aria-checked") === "true"));
  const field = [...scope.querySelectorAll('textarea, select, input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="submit"]):not([type="button"])')].find((el) => shown(el) && !(el as HTMLInputElement).value && !el.matches(":disabled"));
  const first = open[0]?.find((el) => !optedOut(el) && !finishes.test(words(el)));
  if (!first) return null;
  const other = open[1]?.[0] ?? field;
  if (!other) return null;
  const control = first.tagName === "INPUT" && !shown(first) && (first as HTMLInputElement).labels?.[0] ? (first as HTMLInputElement).labels![0]! : first;
  return { element: `"${words(first)}"`, answer: mark(control), scope: mark(scope), other: mark(other.tagName === "INPUT" && !shown(other) && (other as HTMLInputElement).labels?.[0] ? (other as HTMLInputElement).labels![0]! : other), href: location.href };
}

function readOpen({ scope, other, href }: { scope: string; other: string; href: string }): boolean {
  const find = (ref: string) => document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
  const el = find(scope);
  const next = find(other);
  const shown = (e: Element | null) => !!e && e.isConnected && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width >= 1;
  return location.href === href && shown(el) && shown(next) && !(el instanceof HTMLDialogElement && !el.open);
}
