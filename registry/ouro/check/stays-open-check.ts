export { markAnswers, readOpen };

// Run in the page (page.evaluate), so nothing in them may close over anything outside its function. The two halves of
// closes-on-answer, core's OA-05 "Opens when asked": markAnswers finds, in the open dialog or else on the page, an answer
// to pick while another question there is unanswered, and readOpen says afterwards whether that other question is still
// there to answer. The driver in run.ts picks the answer in between, on a load of the page kept for it, and waits.
//
// The answer is a radio in a group with nothing chosen, and the other question a second such group or an empty field. A
// menu or picker that asks one question has no other question, so it may close; a search box beside its choices is not
// one. Only a radio is pressed, so a button that says it finishes (Send, Save) may close the dialog too. A dialog or
// radio opts out with data-ouro-allow="closes-on-answer" and a reason in data-ouro-allow-why.

type Answer = { element: string; answer: string; scope: string; other: string; question: string; dialog: boolean };

function markAnswers({ dialogOnly = false }: { dialogOnly?: boolean } = {}): Answer | null {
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
  const labelOf = (el: Element) => (el as HTMLInputElement).labels?.[0];
  const words = (el: Element) => (el.getAttribute("aria-label") || labelOf(el)?.textContent || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
  // What a person presses: the control, or the label that stands for a control drawn out of sight.
  const seen = (el: Element) => (shown(el) ? el : labelOf(el) && shown(labelOf(el)!) ? labelOf(el)! : null);
  // A component's own hidden input, which repeats the control a person sees, is no question of its own.
  const usable = (el: Element) => !el.matches(':disabled, [aria-disabled="true"]') && !el.closest('[aria-hidden="true"], [inert]') && seen(el) !== null;
  const dialog = [...document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')].filter(shown).at(-1);
  if (!dialog && dialogOnly) return null;
  const scope = dialog ?? document.querySelector("main") ?? document.body;
  const groups = new Map<unknown, Element[]>();
  for (const el of scope.querySelectorAll('input[type="radio"], [role="radio"]')) {
    if (!usable(el) || el.closest('[role="menu"], [role="menubar"], [role="listbox"]')) continue;
    const key = el.closest('[role="radiogroup"]') ?? ((el as HTMLInputElement).name || el.closest("fieldset") || el.parentElement);
    groups.set(key, [...(groups.get(key) ?? []), el]);
  }
  const open = [...groups.values()].filter((group) => !group.some((el) => (el as HTMLInputElement).checked || el.getAttribute("aria-checked") === "true"));
  const fields = [...scope.querySelectorAll('textarea, select, input:not([type="radio"], [type="checkbox"], [type="hidden"], [type="submit"], [type="button"], [type="reset"], [type="image"], [type="search"], [role="searchbox"])')]
    .filter((el) => usable(el) && !(el as HTMLInputElement).value && !el.closest('[role="search"], search'));
  for (const group of open) {
    const first = group.find((el) => !optedOut(el));
    if (!first) continue;
    // On a page, only the same form's questions belong together: a newsletter's field is not the picker's.
    const other = [...open.filter((g) => g !== group).map((g) => g[0]!), ...fields].find((el) => dialog || el.closest("form") === first.closest("form"));
    if (!other) continue;
    return { element: `"${words(first)}"`, answer: mark(seen(first)!), scope: mark(scope), other: mark(seen(other)!), question: words(other), dialog: Boolean(dialog) };
  }
  return null;
}

function readOpen({ other, question, dialog }: Answer): boolean {
  const shown = (el: Element) => el.getBoundingClientRect().width >= 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const inPlace = (el: Element) => shown(el) && (!dialog || el.closest('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]') !== null);
  const marked = document.querySelector(`[data-ouro-check-ref~="${other}"]`);
  if (marked) return inPlace(marked);
  // An app that drew the question anew lost the mark: the same words on a question still there are the same question.
  const words = (el: Element) => (el.getAttribute("aria-label") || (el as HTMLInputElement).labels?.[0]?.textContent || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
  return question !== "" && [...document.querySelectorAll('input, textarea, select, [role="radio"]')].some((el) => words(el) === question && inPlace((el as HTMLInputElement).labels?.[0] && !shown(el) ? (el as HTMLInputElement).labels![0]! : el));
}
