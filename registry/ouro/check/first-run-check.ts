export { findFirstRunIssues, listenForPresses };
export type { FirstRunOptions };

import type { PageIssue } from "./size-check.ts";

// Runs in the page (page.evaluate), so nothing in it may close over anything outside its function. The rules a first
// run must keep on any page: from a fresh install the app goes to sign-in and then to the app, and whatever the person
// does on the way, they can't end up stuck on a blank screen, a dismissed step or a signed-out window that looks empty:
//
//   blank-pane         the pane a person looks at (the open modal dialog, else the main landmark, else the body) draws
//                      nothing to read and nothing to press, and names no progress (a progressbar, a busy region with a
//                      name, a status region with words, or words that end in "…")
//   dismissable-step   an open modal dialog that can be put away (a close control, or Escape, which every modal dialog
//                      takes) over a page that would strand the person: behind it the main landmark is blank, or, signed
//                      out, offers no way to sign in and no progress
//   empty-modal        an open dialog (dialog[open], role dialog or alertdialog, aria-modal) whose body holds nothing beyond
//                      its chrome (a title, a close control), or only fallback words ("No updates yet", "Coming soon"):
//                      a What's new that opens onto its fallback. A modal that draws nothing at all is blank-pane's
//                      A dialog behind another that shows nothing, as an older toast in a stack, is judged on what it holds
//   signed-out-empty   a signed-out page (data-ouro-session="signed-out" on it or around it, or `signedOut`) that shows
//                      the empty state a signed-in person would see: an Ouro Empty, or words that say there is nothing
//                      ("All caught up", "No messages yet"), which tell a signed-out person nothing is wrong
//   opens-unasked      with `nothingPressed`, a dialog, sheet or modal that is open over the page although nobody pressed
//                      anything, or a card that floats over it with a button to put it away: it answers a question nobody
//                      has asked yet. Not a toast, a dialog in the page's own flow, one that holds the main landmark, which
//                      is the page, or a bar that is always there: one with nothing to put it away, a toolbar or a navigation.
//                      The runner looks as the page settles and again as its visit ends, so one that opens when data
//                      arrives is found too
//
// An element opts out of a rule with data-ouro-allow="<rule ids>" and a reason in data-ouro-allow-why, as the other rules
// do. `element` names the element the same way at every size; `detail` says what was read.

interface FirstRunOptions {
  /** The person is signed out, where the page doesn't say so with data-ouro-session. */
  signedOut?: boolean;
  /** Words on a control that signs in, as a regular expression's source, read without case. */
  signIn?: string;
  /** Words that say there is nothing here, beyond an Ouro Empty, as a regular expression's source, read without case. */
  empty?: string;
  /** Words a modal shows in place of its content (an empty What's new), beyond the built-in ones, as a regular expression's source, read without case. */
  fallback?: string;
  /** Words that name progress, beyond a progressbar or a busy region, as a regular expression's source, read without case. */
  progress?: string;
  /** Words on a control that puts a floating card away, beside the dismiss button an Ouro component marks, as a regular expression's source, read without case. */
  putAway?: string;
  /** Nobody has clicked, tapped or pressed a key since the page opened, so whatever is open over it opened by itself. */
  nothingPressed?: boolean;
  /** The refs of opens-unasked findings already made, whose elements are not found again under another name. */
  found?: string[];
}

// An init script: tells the runner, through its __ouroPress binding, that somebody clicked, tapped or pressed a key. It
// runs in every frame, so a press inside one that asks the page around it for a dialog is heard too. Only the browser's
// own events count (isTrusted): a script that calls click() has asked for nothing.
function listenForPresses(): void {
  const heard = (event: Event) => {
    if (event.isTrusted) (window as unknown as { __ouroPress: () => void }).__ouroPress();
  };
  for (const type of ["pointerdown", "click", "keydown"]) addEventListener(type, heard, { capture: true, passive: true });
}

function findFirstRunIssues({
  signedOut,
  signIn = "^(sign in|log in|sign up|get started|continue with)\\b",
  empty = "^(all caught up|inbox zero|nothing (here|new|to show|unread)( yet)?|no (chats|messages|conversations|activity|meetings|results|items|notifications|files|posts)( yet)?)\\b",
  fallback = "^(nothing (here|new|to show|to see)( yet)?|no (updates|news|changes|content|items|results|notes|announcements|releases)( (available|to show))?( yet)?|(content )?(is )?(unavailable|not available)|coming soon|n/a|none|tbd|placeholder|lorem ipsum)\\b",
  progress = "(…|\\.\\.\\.)$|^(loading|signing|starting|getting|connecting|syncing|reading|preparing|setting up)\\b",
  putAway = "^(close|dismiss|not now|no,? thanks|(maybe )?later|got it|skip|×|✕|x)$",
  nothingPressed = false,
  found = [],
}: FirstRunOptions = {}): PageIssue[] {
  const issues: PageIssue[] = [];
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ref = (el: Element) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `p${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const optedOut = (el: Element, rule: string) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes(rule) || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  const tidy = (text: string | null | undefined) => (text ?? "").trim().replace(/\s+/g, " ");
  const words = (el: Element) => tidy((el as HTMLElement).innerText);
  // The words an element draws itself, not its children's: text nodes directly inside it.
  const ownWords = (el: Element) => tidy([...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(" "));
  const nameOf = (el: Element) => tidy(el.getAttribute("aria-label") || words(el) || (el as HTMLInputElement).value);
  const describe = (el: Element) => {
    const w = nameOf(el);
    const classes = [...el.classList].slice(0, 3);
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${classes.length ? `.${classes.join(".")}` : ""}${w ? ` "${w.slice(0, 40)}${w.length > 40 ? "…" : ""}"` : ""}`;
  };
  const shown = (el: Element, foldedContent?: Element | null) => {
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || (n !== foldedContent && Number(s.opacity) <= 0.05)) return false;
    }
    return true;
  };
  // Drawn: on the page with a size, not hidden by itself or an ancestor. What is hidden from assistive tech only (inert,
  // aria-hidden, as behind an open modal or a name drawn beside its label) still counts: these rules judge what a person sees.
  const drawn = (el: Element, foldedContent?: Element | null) => {
    if (el.closest("[hidden], template")) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && shown(el, foldedContent);
  };
  const fallbackWords = new RegExp(fallback, "i");
  const progressWords = new RegExp(progress, "i");
  const signInWords = new RegExp(signIn, "i");
  const emptyWords = new RegExp(empty, "i");
  const controls =
    "a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=menuitem], [role=tab], [role=checkbox], [role=radio], [role=switch], [role=option], [role=combobox], [role=textbox]";
  const enabled = (el: Element) => !(el as HTMLButtonElement).disabled && el.getAttribute("aria-disabled") !== "true";
  const isProgress = (el: Element) =>
    el.matches("[role=progressbar], progress") ||
    (el.matches("[aria-busy=true]") && Boolean(el.getAttribute("aria-label") || words(el))) ||
    (el.matches("[role=status]") && Boolean(words(el))) ||
    progressWords.test(ownWords(el));
  const isControl = (el: Element) => el.matches(controls) && enabled(el);
  // A control with a name reads as one, though it is off or draws only an icon.
  const isRead = (el: Element) => Boolean(ownWords(el)) || (el.matches(controls) && Boolean(nameOf(el))) || el.matches("img[alt]:not([alt='']), svg[aria-label]:not([aria-label='']), [role=img][aria-label]:not([aria-label='']), canvas, video, iframe");
  // The first element in the pane (the pane too) that is drawn and passes `test`, or null. What an open modal over the pane
  // holds is the modal's, not the pane's: it goes when the modal does.
  const first = (pane: Element, test: (el: Element) => boolean) =>
    [pane, ...pane.querySelectorAll("*")].find((el) => !modals.some((m) => m.contains(el) && !m.contains(pane)) && test(el) && drawn(el)) ?? null;
  const holds = (pane: Element) => first(pane, (el) => isProgress(el) || isControl(el) || isRead(el)) !== null;
  const wayIn = (pane: Element) => first(pane, (el) => isProgress(el) || (isControl(el) && signInWords.test(nameOf(el)))) !== null;
  // The session where an element is: its own or nearest marker, else `signedOut`, else a signed-out marker on the page
  // with no signed-in one.
  const signedOutAt = (el: Element) => {
    const marker = el.closest("[data-ouro-session]");
    if (marker) return marker.getAttribute("data-ouro-session") === "signed-out";
    if (signedOut !== undefined) return signedOut;
    return document.querySelector('[data-ouro-session="signed-out"]') !== null && document.querySelector('[data-ouro-session="signed-in"]') === null;
  };
  // A landmark that is there even when it holds nothing: an empty main collapses to no height, and is still the pane.
  const present = (el: Element) => !el.closest("[hidden], template") && shown(el);
  const modals = [...document.querySelectorAll("dialog:modal, [role=dialog][aria-modal=true], [role=alertdialog][aria-modal=true]")].filter((el) => drawn(el));
  const top = modals.at(-1) ?? null;
  const main = [...document.querySelectorAll("main, [role=main]")].find(present) ?? document.body;
  const pane = top ?? main;

  if (!optedOut(pane, "blank-pane") && !holds(pane)) {
    const what = top ? "the open dialog" : pane === document.body ? "the page" : "the main landmark";
    issues.push({ ref: ref(pane), rule: "blank-pane", element: describe(pane), detail: `${what} draws nothing to read, nothing to press and no named progress` });
  }

  if (top && !top.contains(main) && !optedOut(top, "dismissable-step")) {
    const close = first(top, (el) => el.matches("button, [role=button]") && enabled(el) && /^(close|dismiss|cancel|×|✕)$/i.test(nameOf(el)));
    const blank = !holds(main);
    if (blank || (signedOutAt(main) && !wayIn(main))) {
      const way = close ? `its "${nameOf(close)}" button or Escape` : "Escape";
      const onto = blank ? "a blank page: nothing to read, press or wait for" : "a signed-out page with no way to sign in";
      issues.push({ ref: ref(top), rule: "dismissable-step", element: describe(top), detail: `${way} puts it away onto ${onto}` });
    }
  }

  // empty-modal: what a dialog holds beyond its chrome. Its title (a heading, or what aria-labelledby names) and its close
  // control are chrome; a picture, a control, progress or words that aren't fallback words are content.
  const pictures = "img[alt]:not([alt='']), svg[aria-label]:not([aria-label='']), [role=img][aria-label]:not([aria-label='']), canvas, video, iframe";
  const closing = /^(close|dismiss|cancel|×|✕|x)$/i;
  const dialogs = [...document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]")].filter((el) => drawn(el) && !el.matches("[popover]:not(:popover-open)"));
  // Another dialog lies over its middle.
  const covered = (dialog: Element) => {
    const r = dialog.getBoundingClientRect();
    const over = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return dialogs.some((other) => other !== dialog && other.contains(over));
  };
  for (const dialog of dialogs) {
    if (optedOut(dialog, "empty-modal") || dialogs.some((inner) => inner !== dialog && dialog.contains(inner)) || (dialog === pane && !holds(dialog))) continue;
    // A dialog behind another that shows nothing, as an older toast until its stack opens: judge what it holds, hidden or not.
    const folded = !holds(dialog) && covered(dialog);
    const named = (dialog.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => (id ? document.getElementById(id) : null));
    // A toast's title is its message. Only the folded stack's content wrapper may hide it until the stack opens.
    if (dialog.matches('[data-ouro="toast"]')) {
      const message = dialog.querySelector("[data-ouro-toast-title]");
      if (message && words(message) && drawn(message, message.closest('[data-slot="toaster-content"][data-behind]:not([data-expanded])'))) continue;
    }
    const chrome = [...dialog.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading], [data-ouro-part=title], [data-ouro-part=close], [data-ouro-part=description]")];
    for (const el of dialog.querySelectorAll("button, [role=button]")) if (closing.test(nameOf(el))) chrome.push(el);
    for (const el of named) if (el && dialog.contains(el)) chrome.push(el);
    // The words a title or description holds are not content; a description is the dialog's own lead-in, not its body.
    const inChrome = (el: Element) => chrome.some((c) => c.contains(el));
    const body = [dialog, ...dialog.querySelectorAll("*:not(style, script, template)")].filter((el) => !inChrome(el) && (folded || drawn(el)));
    const content = body.filter((el) => isProgress(el) || isControl(el) || ownWords(el) !== "" || el.matches(pictures));
    const real = content.filter((el) => !(ownWords(el) && !isControl(el) && !isProgress(el) && fallbackWords.test(ownWords(el)) && !el.matches(pictures)));
    if (real.length) continue;
    const said = tidy(content.map((el) => ownWords(el)).join(" "));
    const detail = said ? `its body says only "${said.slice(0, 60)}", a fallback, and shows nothing else` : "it holds only its title and close control, with nothing to read or press";
    issues.push({ ref: ref(dialog), rule: "empty-modal", element: describe(dialog), detail });
  }

  // opens-unasked: over the page means in the top layer (a modal <dialog>, an open popover) or taken out of the page's flow,
  // itself or by a box around it. A dialog drawn in the flow is part of the page, as a demo of one is.
  if (nothingPressed) {
    const made = (el: Element) => (el.getAttribute("data-ouro-check-ref") ?? "").split(" ").some((id) => found.includes(id));
    const over = (el: Element) => {
      if (el.matches(":modal, :popover-open")) return true;
      for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) if (/^(fixed|absolute)$/.test(getComputedStyle(n).position)) return true;
      return false;
    };
    for (const dialog of dialogs) {
      if (dialog.matches('[data-ouro="toast"]') || dialog.contains(main) || dialogs.some((outer) => outer !== dialog && outer.contains(dialog)) || !over(dialog) || made(dialog) || optedOut(dialog, "opens-unasked")) continue;
      issues.push({ ref: ref(dialog), rule: "opens-unasked", element: describe(dialog), detail: "it opened over the page with nothing clicked, tapped or typed" });
    }
    // A card with no dialog role, such as an offer to install the app: what a button that puts it away floats in. Ouro's
    // components mark that button in any language; any other is known by its words.
    const putAwayWords = new RegExp(putAway, "i");
    const putsAway = (el: Element) => el.matches('[data-ouro-part="dismiss"]') || putAwayWords.test(nameOf(el));
    const fixed = (el: Element) => getComputedStyle(el).position === "fixed";
    const covers = (el: Element) => {
      const r = el.getBoundingClientRect();
      return Math.min(r.right, innerWidth) - Math.max(r.left, 0) >= innerWidth * 0.95 && Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) >= innerHeight * 0.95;
    };
    const bars = "nav, [role=navigation], [role=toolbar]";
    // The cards found, and the floating boxes that hold none: every other button straight inside one has the same answer.
    const cards = new Set<Element>();
    const clear = new Set<Element>();
    const answered = (button: Element) => {
      for (let n = button.parentElement; n; n = n.parentElement) {
        if (cards.has(n) || clear.has(n)) return true;
        if (fixed(n)) return false;
      }
      return false;
    };
    const cardOf = (button: Element): Element | null => {
      // What a card shows besides the button that puts it away: words, a control or a picture.
      const shows = (el: Element) => !button.contains(el) && (isControl(el) || isRead(el) || el.matches("img, svg") || getComputedStyle(el).backgroundImage !== "none");
      let card: Element | null = null;
      let inner: Element | null = null;
      for (let n = button.parentElement; n && n !== document.body && !n.contains(main); n = n.parentElement) {
        if (n.matches(bars)) {
          // What floats over its own bar is part of it, as a drawer's header is; an offer that floats clear of it is a card.
          const [bar, over] = [n.getBoundingClientRect(), card?.getBoundingClientRect()];
          if (over && over.left < bar.right && over.right > bar.left && over.top < bar.bottom && over.bottom > bar.top) return null;
          break;
        }
        if (fixed(n)) {
          // A sidebar with the way around in it, or the box around a dialog, which is judged above.
          if (n.querySelector(bars) || dialogs.some((dialog) => n!.contains(dialog))) {
            clear.add(n);
            return null;
          }
          // A full-screen shell gives way to the one card in it. Otherwise the card is the outermost box that floats.
          if (!covers(n)) card = (!card || drawn(n)) && first(n, shows) ? n : card;
          else if (!card) card = inner && !first(n, (el) => el !== n && !inner!.contains(el) && shows(el)) ? inner : first(n, shows) ? n : null;
        }
        if (!covers(n) && first(n, shows)) inner = n;
      }
      if (!card) return null;
      // Parked past the edge of the screen, or folded to nothing, it covers nobody's page.
      const box = card.getBoundingClientRect();
      const clips = getComputedStyle(card).overflow !== "visible";
      const inSight = (el: Element) => {
        const r = el.getBoundingClientRect();
        const [left, top, right, bottom] = clips ? [box.left, box.top, box.right, box.bottom] : [0, 0, innerWidth, innerHeight];
        return Math.min(r.right, right, innerWidth) - Math.max(r.left, left, 0) > 1 && Math.min(r.bottom, bottom, innerHeight) - Math.max(r.top, top, 0) > 1;
      };
      return first(card, (el) => shows(el) && inSight(el)) ? card : null;
    };
    for (const button of document.querySelectorAll("button, [role=button]")) {
      // One inside a status or an alert puts away what says how something went.
      if (!putsAway(button) || !drawn(button) || button.closest("[role=status], [role=alert]") || answered(button)) continue;
      const card = cardOf(button);
      if (card) cards.add(card);
    }
    for (const card of cards) {
      // A shell with a close button of its own holds the card, and isn't another.
      if ([...cards].some((other) => other !== card && card.contains(other)) || dialogs.some((dialog) => dialog.contains(card)) || made(card) || card.closest("[aria-live]") || optedOut(card, "opens-unasked")) continue;
      issues.push({ ref: ref(card), rule: "opens-unasked", element: describe(card), detail: "it floats over the page until somebody puts it away, with nothing clicked, tapped or typed" });
    }
  }

  // Only a page that is signed out somewhere reads its headings and paragraphs, so a signed-in page pays nothing here.
  if (signedOut === true || document.querySelector('[data-ouro-session="signed-out"]')) {
    // Each empty state once: a status region or an Empty is one, with the words inside it.
    const seen: Element[] = [];
    for (const el of document.querySelectorAll('[data-ouro="empty"], h1, h2, h3, h4, h5, h6, p, [role=status], [role=heading]')) {
      const box = el.closest('[data-ouro="empty"]') ?? el;
      if (seen.some((done) => done.contains(box)) || !signedOutAt(box)) continue;
      if (box === el && !el.matches('[data-ouro="empty"]') && !emptyWords.test(words(el))) continue;
      seen.push(box);
      // An Empty that holds the way in (Sign in, or progress) is the signed-out screen itself.
      if (!drawn(box) || optedOut(box, "signed-out-empty") || (box.matches('[data-ouro="empty"]') && wayIn(box))) continue;
      issues.push({ ref: ref(box), rule: "signed-out-empty", element: describe(box), detail: `signed out, it says "${words(box).slice(0, 60)}", what a signed-in person with nothing new reads` });
    }
  }
  return issues;
}
