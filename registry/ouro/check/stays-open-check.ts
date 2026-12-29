export { markAnswers, NEVER_ANSWER, noteDialogs, readOpen };

// Run in the page (page.evaluate), so nothing in them may close over anything outside its function. The two halves of
// closes-on-answer, core's OA-05 "Opens when asked": markAnswers finds, in the open dialog or on the page, an answer to
// pick while another question there is unanswered, and readOpen says afterwards whether what asked them is still there.
// The driver in run.ts picks the answer in between, on a load of the page kept for it, and waits.
//
// The answer is a radio in a group with nothing chosen, and the other question a second such group or an empty field. A
// menu or picker that asks one question has no other question, so it may close; a search box beside its choices is not
// one. Only a radio is pressed, so a button that says it finishes (Send, Save) may close the dialog too. A dialog or
// radio opts out with data-ouro-allow="closes-on-answer" and a reason in data-ouro-allow-why.

type Answer = { element: string; answer: string; scope: string; questions: { ref: string; name: string }[]; dialog: boolean };

// Radios never picked: one that is, or is inside, something marked data-ouro-check-no-press or set in a destructive tone,
// and one that is a form's submit button. NEVER_PRESS's class test is left out: shadcn's radios carry a destructive class for
// when they are invalid.
const NEVER_ANSWER = '[data-ouro-check-no-press], [data-tone="destructive"], [data-variant="destructive"], form button:not([type="button"]):not([type="reset"]), button[form]:not([type="button"]):not([type="reset"])';

// Notes the dialogs open now, so a popup opened next isn't blamed for one that was there already.
function noteDialogs(): void {
  (window as unknown as { __ouroDialogs?: Element[] }).__ouroDialogs = [...document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')].filter((el) => el.checkVisibility());
}

function markAnswers({ dialogOnly, never }: { dialogOnly: boolean; never: string }): Answer | null {
  const counter = window as unknown as { __ouroCheckRef?: number; __ouroDialogs?: Element[] };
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
  // What a person presses: the control, or the label that stands for one drawn out of sight or clipped to a dot.
  const seen = (el: Element) => {
    const { width, height } = el.getBoundingClientRect();
    if (shown(el) && Math.min(width, height) >= 8) return el;
    const label = labelOf(el);
    return label && shown(label) ? label : shown(el) ? el : null;
  };
  // A component's own hidden input, which repeats the control a person sees, is no question of its own.
  const usable = (el: Element) => !el.matches(':disabled, [aria-disabled="true"]') && !el.closest('[aria-hidden="true"], [inert]') && seen(el) !== null;
  // A question's name: its group's, or the field's. readOpen names them the same way.
  const nameOf = (el: Element) => {
    const group = el.matches('input[type="radio"], [role="radio"]') ? el.closest('[role="radiogroup"], fieldset') : null;
    const by = document.getElementById(group?.getAttribute("aria-labelledby") ?? "");
    const text = group ? group.getAttribute("aria-label") || by?.textContent || group.querySelector("legend")?.textContent : el.getAttribute("aria-label") || labelOf(el)?.textContent || el.getAttribute("placeholder");
    return (text || el.getAttribute("name") || "").trim().replace(/\s+/g, " ");
  };
  const DIALOG = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const before = dialogOnly ? (counter.__ouroDialogs ?? []) : [];
  const dialogs = [...document.querySelectorAll(DIALOG)].filter((el) => shown(el) && !before.includes(el));
  // A modal dialog is all a person can answer. One that isn't, such as a cookie notice, leaves the page to answer too.
  const modal = dialogs.filter((el) => el.matches(':modal, [aria-modal="true"]')).at(-1);
  const scopes = modal ? [modal] : dialogOnly ? dialogs : [document.body, ...dialogs];
  for (const scope of scopes) {
    const dialog = scope !== document.body;
    const inScope = (el: Element) => usable(el) && (dialog || !el.closest(DIALOG));
    const groups = new Map<unknown, Element[]>();
    for (const el of scope.querySelectorAll('input[type="radio"], [role="radio"]')) {
      if (!inScope(el) || el.closest('[role="menu"], [role="menubar"], [role="listbox"]')) continue;
      const key = el.closest('[role="radiogroup"]') ?? ((el as HTMLInputElement).name || el.closest("fieldset") || el.parentElement);
      groups.set(key, [...(groups.get(key) ?? []), el]);
    }
    const open = [...groups.values()].filter((group) => !group.some((el) => (el as HTMLInputElement).checked || el.getAttribute("aria-checked") === "true"));
    const fields = [...scope.querySelectorAll('textarea, select, input:not([type="radio"], [type="checkbox"], [type="hidden"], [type="submit"], [type="button"], [type="reset"], [type="image"], [type="search"], [role="searchbox"])')]
      .filter((el) => inScope(el) && !(el as HTMLInputElement).value && !el.closest('[role="search"], search'));
    // A field that narrows a list of choices is part of the question it narrows.
    const narrows = (el: Element, group: Element[]) => /\b(search|filter|find)\b/i.test(`${words(el)} ${el.getAttribute("placeholder") ?? ""}`) || document.getElementById(el.getAttribute("aria-controls") ?? "")?.contains(group[0]!);
    for (const group of open) {
      const first = group.find((el) => !optedOut(el) && !el.closest(never));
      if (!first) continue;
      // On a page, only the same form's questions belong together: a newsletter's field is not the picker's.
      const form = first.closest('form, [role="form"]');
      const other = [...open.filter((g) => g !== group).map((g) => g[0]!), ...fields.filter((el) => !narrows(el, group))].find((el) => dialog || (form !== null && form.contains(el)));
      if (!other) continue;
      const questions = [first, other].map((el) => ({ ref: mark(seen(el)!), name: nameOf(el) }));
      return { element: `"${words(first)}"`, answer: questions[0]!.ref, scope: mark(scope), questions, dialog };
    }
  }
  return null;
}

// Either question still there, under its name, means it stayed: an answer may hide or reword a question it changes. One that
// closed or moved on took both, though an app may ask the next questions with the same elements.
function readOpen({ questions, dialog }: Answer): boolean {
  const labelOf = (el: Element) => (el as HTMLInputElement).labels?.[0];
  const shown = (el: Element) => el.getBoundingClientRect().width >= 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const inPlace = (el: Element) => [el, labelOf(el)].some((e) => e && shown(e)) && (!dialog || el.closest('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]') !== null);
  const nameOf = (el: Element) => {
    const group = el.matches('input[type="radio"], [role="radio"]') ? el.closest('[role="radiogroup"], fieldset') : null;
    const by = document.getElementById(group?.getAttribute("aria-labelledby") ?? "");
    const text = group ? group.getAttribute("aria-label") || by?.textContent || group.querySelector("legend")?.textContent : el.getAttribute("aria-label") || labelOf(el)?.textContent || el.getAttribute("placeholder");
    return (text || el.getAttribute("name") || "").trim().replace(/\s+/g, " ");
  };
  return questions.some(({ ref, name }) => {
    const marked = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
    const control = (marked as HTMLLabelElement | null)?.control ?? marked;
    if (control && nameOf(control) === name) return inPlace(control);
    // An app that drew the question anew lost the mark, or gave it to another question, and its name says which one it is.
    return name !== "" && [...document.querySelectorAll('input, textarea, select, [role="radio"]')].some((el) => nameOf(el) === name && inPlace(el));
  });
}
