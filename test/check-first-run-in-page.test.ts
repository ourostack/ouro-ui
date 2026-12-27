import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { findFirstRunIssues, listenForPresses, type FirstRunOptions } from "@/registry/ouro/check/first-run-check";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { toast } from "@/registry/ouro/lib/ouro/toast";

// Ouro check's first-run rules (blank-pane, dismissable-step, signed-out-empty and opens-unasked) in a real browser: the pages a first
// run strands a person on, the near misses that pass, and the opt-outs. scripts/check/check.test.mts runs the whole
// check on their fixture pages.

const state = window as unknown as { __ouroCheckRef?: number; __ouroPress?: () => void };
let host: HTMLDivElement | undefined;

afterEach(() => {
  host?.remove();
  host = undefined;
  delete state.__ouroCheckRef;
});

function render(html: string): HTMLDivElement {
  host?.remove();
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

const issues = (options?: FirstRunOptions) => findFirstRunIssues(options).map(({ rule, element, detail }) => [rule, element, detail]);
const rules = (html: string, options?: FirstRunOptions) => {
  render(html);
  const found = findFirstRunIssues(options).map(({ rule }) => rule);
  host!.remove();
  host = undefined;
  return found;
};
const nothing = "draws nothing to read, nothing to press and no named progress";

describe("findFirstRunIssues: blank-pane", () => {
  it("finds a main landmark that draws nothing, though it collapses to no height, and names it the same at every size", () => {
    render(`<nav><a href="#a">Inbox</a></nav><main id="pane" class="a b c d"><span hidden>Loading</span><img alt=""><p style="display:none">Hi</p></main>`);
    expect(issues()).toEqual([["blank-pane", "main#pane.a.b.c", `the main landmark ${nothing}`]]);
    const ref = findFirstRunIssues()[0]!.ref;
    expect(host!.querySelector("main")!.getAttribute("data-ouro-check-ref")).toBe(`p1 ${ref}`);
  });

  it("judges the page when no main landmark is there to see, and the open modal dialog over everything else", () => {
    render(`<main hidden><p>Old</p></main><div role="main" style="visibility:hidden"><p>Old</p></div>`);
    expect(findFirstRunIssues().map(({ rule, detail }) => [rule, detail])).toEqual([["blank-pane", `the page ${nothing}`]]);
    host!.remove();
    render(`<main><p>Inbox</p></main><div role="dialog" aria-modal="true" aria-label="Welcome" style="width:200px;height:100px"><svg aria-label="" width="20" height="20"></svg></div>`);
    expect(issues()).toEqual([["blank-pane", 'div "Welcome"', `the open dialog ${nothing}`]]);
  });

  it("passes a pane with words, a picture, a control or named progress, however small", () => {
    const cases = [
      `<main>Hello <b></b></main>`,
      `<main><img alt="A map" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40"></main>`,
      `<main><svg aria-label="Logo" width="20" height="20"></svg></main>`,
      `<main><canvas width="40" height="40"></canvas></main>`,
      `<main><button>Retry</button></main>`,
      `<main><button disabled aria-label="Bold" style="width:40px;height:40px"></button></main>`,
      `<main><span aria-hidden="true">Mara Lind</span></main>`,
      `<main><div role="progressbar" aria-label="Sync" style="width:40px;height:4px"></div></main>`,
      `<main><div aria-busy="true" aria-label="Messages" style="width:40px;height:40px"></div></main>`,
      `<main><div role="status" style="width:40px;height:40px">Saved</div></main>`,
      `<main><span style="width:40px;height:40px;display:inline-block">Signing you in</span></main>`,
    ];
    expect(cases.flatMap((html) => rules(html))).toEqual([]);
  });

  it("does not count what a person can't use or read: an unnamed control that is off, an unnamed busy region, an empty status, a hidden word", () => {
    const cases = [
      `<main><button disabled style="width:40px;height:40px"></button></main>`,
      `<main><div role="button" aria-disabled="true" style="width:40px;height:40px"></div></main>`,
      `<main><div aria-busy="true" style="width:40px;height:40px"></div></main>`,
      `<main><div role="status" style="width:40px;height:40px"></div></main>`,
      `<main><p style="opacity:0">Hello</p></main>`,
      `<main><p hidden>Hello</p></main>`,
      `<main><p style="width:1px;overflow:hidden">Hello</p></main>`,
      `<main><p style="height:1px;overflow:hidden">Hello</p></main>`,
    ];
    expect(cases.map((html) => rules(html))).toEqual(cases.map(() => ["blank-pane"]));
  });

  it("takes an allow only with its reason, on the pane or around it", () => {
    expect(rules(`<main data-ouro-allow="blank-pane"></main>`)).toEqual(["blank-pane"]);
    expect(rules(`<main data-ouro-allow="blank-pane" data-ouro-allow-why="a splash that paints itself"></main>`)).toEqual([]);
    expect(rules(`<div data-ouro-allow="all" data-ouro-allow-why="a canvas game"><main></main></div>`)).toEqual([]);
  });
});

describe("findFirstRunIssues: dismissable-step", () => {
  const dialog = (inner: string, attrs = "") => `<div role="dialog" aria-modal="true" aria-label="Welcome" ${attrs}><p>Getting your messages…</p>${inner}</div>`;

  it("finds a modal dialog that Escape or its close button puts away onto a blank page", () => {
    render(`<main aria-hidden="true" inert></main>${dialog("<button>Close</button>")}`);
    expect(issues()).toEqual([["dismissable-step", 'div "Welcome"', 'its "Close" button or Escape puts it away onto a blank page: nothing to read, press or wait for']]);
    expect(rules(`<main></main><div role="alertdialog" aria-modal="true" aria-label="Sign in?"><p>You were signed out.</p></div>`)).toEqual(["dismissable-step"]);
  });

  it("does not count what the dialog holds as the page behind it, where the page has no main landmark or the dialog sits in it", () => {
    expect(rules(`<div id="app"></div>${dialog("<button>Close</button>")}`)).toEqual(["dismissable-step"]);
    expect(rules(`<div id="app" data-ouro-session="signed-out"><p>Your chats</p></div>${dialog("<button>Sign in</button>")}`)).toEqual(["dismissable-step"]);
    render(`<main></main>`);
    const native = document.createElement("dialog");
    native.innerHTML = "<p>Getting your messages…</p>";
    host!.querySelector("main")!.append(native);
    native.showModal();
    expect(issues()).toEqual([["dismissable-step", 'dialog "Getting your messages…"', "Escape puts it away onto a blank page: nothing to read, press or wait for"]]);
    native.close();
  });

  it("finds one that puts a signed-out person onto a page with no way to sign in, and passes one with a way in or progress", () => {
    render(`<main data-ouro-session="signed-out"><p>Your chats</p><button>Settings</button></main>${dialog("")}`);
    expect(issues()).toEqual([["dismissable-step", 'div "Welcome"', "Escape puts it away onto a signed-out page with no way to sign in"]]);
    host!.remove();
    expect(rules(`<main data-ouro-session="signed-out"><p>Your chats</p><a href="/login">Sign in</a></main>${dialog("")}`)).toEqual([]);
    expect(rules(`<main data-ouro-session="signed-out"><p>Signing you in…</p></main>${dialog("")}`)).toEqual([]);
    expect(rules(`<main><p>Your chats</p></main>${dialog("")}`, { signedOut: true })).toEqual(["dismissable-step"]);
    expect(rules(`<main><p>Your chats</p></main>${dialog("")}`)).toEqual([]);
  });

  it("passes a dialog over a page that holds something, one that holds the main landmark, a non-modal dialog and an allowed one", () => {
    const cases = [
      `<main><p>Inbox</p></main>${dialog("<button>Close</button>")}`,
      `<div role="dialog" aria-modal="true" aria-label="Setup"><main><p>Step 1</p></main></div>`,
      `<main></main><div role="dialog" aria-label="Tips"><p>Drag to sort</p></div>`,
      `<main></main><div role="dialog" aria-modal="true" aria-label="Gone" style="display:none"><p>Hi</p></div>`,
      `<main></main>${dialog("", 'data-ouro-allow="dismissable-step" data-ouro-allow-why="Escape does nothing here"')}`,
    ];
    expect(cases.map((html) => rules(html).filter((rule) => rule === "dismissable-step"))).toEqual(cases.map(() => []));
  });

  it("reads a close control by its name, not a disabled one or one that goes forward", () => {
    render(`<main></main>${dialog('<button disabled>Close</button><button aria-label="Dismiss">×</button>')}`);
    expect(issues()[0]![2]).toMatch(/^its "Dismiss" button or Escape/);
    host!.remove();
    render(`<main></main>${dialog("<button>Skip</button>")}`);
    expect(issues()[0]![2]).toMatch(/^Escape puts it away/);
  });
});

describe("findFirstRunIssues: signed-out-empty", () => {
  it("finds an Ouro Empty or words that say there is nothing, on a signed-out page, once per empty state", () => {
    render(`<main data-ouro-session="signed-out"><h1>Inbox</h1><div data-ouro="empty"><h2>All caught up</h2><p>Nothing new since you last looked.</p></div><div role="status" id="feed"><p>No messages yet</p></div></main>`);
    expect(issues()).toEqual([
      ["signed-out-empty", 'div "All caught up Nothing new since you last…"', 'signed out, it says "All caught up Nothing new since you last looked.", what a signed-in person with nothing new reads'],
      ["signed-out-empty", 'div#feed "No messages yet"', 'signed out, it says "No messages yet", what a signed-in person with nothing new reads'],
    ]);
  });

  it("judges each empty state by the session around it, else the option, else the page's one marker", () => {
    const empty = `<h2>All caught up</h2>`;
    expect(rules(`<main>${empty}</main>`)).toEqual([]);
    expect(rules(`<main>${empty}</main>`, { signedOut: true })).toEqual(["signed-out-empty"]);
    expect(rules(`<main data-ouro-session="signed-out">${empty}</main>`, { signedOut: false })).toEqual(["signed-out-empty"]);
    expect(rules(`<header data-ouro-session="signed-out"><p>Signed out</p></header><main>${empty}</main>`)).toEqual(["signed-out-empty"]);
    expect(rules(`<header data-ouro-session="signed-out"><p>Signed out</p></header><main>${empty}</main>`, { signedOut: false })).toEqual([]);
    expect(rules(`<header data-ouro-session="signed-out"><p>Signed out</p></header><main data-ouro-session="signed-in">${empty}</main>`)).toEqual([]);
    expect(rules(`<p data-ouro-session="signed-out">Signed out</p><aside data-ouro-session="signed-in"></aside><main>${empty}</main>`)).toEqual([]);
  });

  it("passes the way in, an empty state no one sees, words that only mention nothing and an allowed one, and takes the app's own words", () => {
    const out = (body: string) => `<main data-ouro-session="signed-out"><button>Sign in</button>${body}</main>`;
    const cases = [
      out(`<h2>You are signed out</h2>`),
      out(`<div data-ouro="empty" hidden><h2>All caught up</h2></div>`),
      out(`<p>There are no messages here until you sign in</p>`),
      out(`<div data-ouro="empty"><h3>You are signed out</h3><button>Sign in</button></div>`).replace("<button>Sign in</button><div", "<div"),
      out(`<div data-ouro="empty"><h3>Nothing here yet</h3><p>Signing you in…</p></div>`).replace("<button>Sign in</button><div", "<div"),
      out(`<div data-ouro="empty" data-ouro-allow="signed-out-empty" data-ouro-allow-why="a public page's own empty search"><h2>No results</h2></div>`),
    ];
    expect(cases.flatMap((html) => rules(html))).toEqual([]);
    expect(rules(out(`<p>Zilch to show</p>`), { empty: "^zilch\\b" })).toEqual(["signed-out-empty"]);
  });
});

describe("findFirstRunIssues: the app's own words", () => {
  it("takes the app's words for a way in and for progress", () => {
    const step = (main: string) => `<main data-ouro-session="signed-out">${main}</main><div role="dialog" aria-modal="true" aria-label="Hi"><p>Hello</p></div>`;
    expect(rules(step(`<button>Join</button>`))).toEqual(["dismissable-step"]);
    expect(rules(step(`<button>Join</button>`), { signIn: "^join$" })).toEqual([]);
    expect(rules(`<main><span style="display:inline-block;width:40px;height:20px">Brewing</span></main>`, { progress: "^brewing$" })).toEqual([]);
  });
});

describe("findFirstRunIssues: empty-modal", () => {
  const modal = (inner: string, attrs = "") => `<main><p>Inbox</p></main><div role="dialog" aria-modal="true" aria-labelledby="t" ${attrs}><h2 id="t">What's new</h2><button aria-label="Close">×</button>${inner}</div>`;

  it("counts a toast's message as content in front and folded behind another toast", async () => {
    const root = createRoot(render(""));
    try {
      await act(() => root.render(createElement(Toaster)));
      await act(() => {
        toast("Link copied", { duration: Infinity });
        toast("Could not save", { duration: Infinity, tone: "destructive" });
      });
      const items = () => [...document.querySelectorAll('[data-ouro="toast"]')];
      await expect.poll(() => items().map((item) => getComputedStyle(item).opacity)).toEqual(["1", "1"]);
      await expect.poll(() => items().map((item) => getComputedStyle(item.querySelector('[data-slot="toaster-content"]')!).opacity)).toEqual(["1", "0"]);
      expect(issues()).toEqual([]);
    } finally {
      await act(() => {
        toast.dismiss();
        root.unmount();
      });
    }
  });

  it("reports a blank toast or a hidden message even behind another toast", () => {
    const item = (message: string, attrs = "") => `<main>Inbox</main><div role="dialog" data-ouro="toast" aria-labelledby="t"><div data-slot="toaster-content" ${attrs}><div id="t" data-ouro-toast-title>${message}</div><button data-ouro-part="close">Dismiss</button></div></div>`;
    const folded = 'data-behind style="opacity:0"';
    expect(rules(item(" "))).toEqual(["empty-modal"]);
    expect(rules(item(" ", folded))).toEqual(["empty-modal"]);
    expect(rules(item("<span hidden>Link copied</span>", folded))).toEqual(["empty-modal"]);
    expect(rules(item("Link copied", `${folded} data-expanded`))).toEqual(["empty-modal"]);
  });

  it("finds a dialog with only its title and close control, and one that shows only fallback words", () => {
    render(modal(""));
    expect(issues()).toEqual([["empty-modal", 'div "What\'s new ×"', "it holds only its title and close control, with nothing to read or press"]]);
    host!.remove();
    render(modal("<p>No updates yet</p><p>Coming soon</p>"));
    expect(issues()).toEqual([["empty-modal", 'div "What\'s new × No updates yet Coming soon"', 'its body says only "No updates yet Coming soon", a fallback, and shows nothing else']]);
  });

  it("passes a dialog with words, a control, a picture or named progress, and takes the app's own fallback words", () => {
    const cases = [
      modal("<p>Search is faster.</p>"),
      modal("<button>Got it</button>"),
      modal('<img alt="Preview" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">'),
      modal("<p>Getting the latest…</p>"),
      modal("<p>No updates yet</p><button>Notify me</button>"),
      modal("", 'data-ouro-allow="empty-modal" data-ouro-allow-why="a splash the app fills in"'),
      `<main><p>Inbox</p></main><div role="dialog" aria-label="Hidden" style="display:none"><h2>Hi</h2></div>`,
    ];
    expect(cases.flatMap((html) => rules(html))).toEqual([]);
    expect(rules(modal("<p>Zilch</p>"), { fallback: "^zilch$" })).toEqual(["empty-modal"]);
  });

  it("judges a dialog behind another that shows nothing on what it holds, and any other on what it shows", () => {
    const toastAt = (name: string, opacity: number, top: number, body = "<p>Find it in your cookbook.</p>") =>
      `<div role="dialog" aria-label="${name}" style="position:fixed;left:0;top:${top}px;width:200px;height:80px;background:white"><div style="opacity:${opacity}"><h2 style="margin:0">${name}</h2>${body}</div></div>`;
    const page = "<main><p>Inbox</p></main>";
    expect(rules(`${page}${toastAt("Older", 0, 0)}${toastAt("Newer", 1, 10)}`)).toEqual([]);
    expect(rules(`${page}${toastAt("Older", 0, 0, "<style>p { margin: 0 }</style>")}${toastAt("Newer", 1, 10)}`)).toEqual(["empty-modal"]);
    expect(rules(`${page}${toastAt("Older", 0, 0)}${toastAt("Newer", 1, 100)}`)).toEqual(["empty-modal"]);
    expect(rules(`${page}${toastAt("Older", 1, 0, '<p style="opacity:0">Find it in your cookbook.</p>')}${toastAt("Newer", 1, 10)}`)).toEqual(["empty-modal"]);
  });
});

describe("findFirstRunIssues: opens-unasked", () => {
  const main = `<main><h1>Kitchen</h1><p>Your recipes.</p></main>`;
  const news = (attrs: string, style = "position:fixed;inset:20px") => `<div aria-label="What's new" style="${style}" ${attrs}><p>Search is faster.</p><button>Got it</button></div>`;
  const unasked = (html: string) => rules(html, { nothingPressed: true }).filter((rule) => rule === "opens-unasked");

  it("finds a modal, a sheet and a dialog that is not modal, open over a page nobody pressed, once each", () => {
    render(`${main}${news('role="dialog" aria-modal="true"')}`);
    expect(issues({ nothingPressed: true })).toEqual([["opens-unasked", `div "What's new"`, "it opened over the page with nothing clicked, tapped or typed"]]);
    expect(unasked(`${main}<div style="position:fixed;inset:0">${news('role="alertdialog" aria-modal="true"', "margin:20px")}</div>`)).toEqual(["opens-unasked"]);
    expect(unasked(`${main}${news('role="dialog"', "position:absolute;bottom:0;height:80px")}`)).toEqual(["opens-unasked"]);
    // A dialog inside another came up with it; two that lie side by side came up on their own.
    const outer = (inner: string) => `<div role="dialog" aria-modal="true" aria-label="News" style="position:fixed;inset:0"><p>Search is faster.</p>${inner}</div>`;
    expect(unasked(`${main}${outer(news('role="dialog"'))}`)).toEqual(["opens-unasked"]);
    expect(unasked(`${main}${outer("")}${news('role="dialog"')}`)).toEqual(["opens-unasked", "opens-unasked"]);
    render(main);
    const native = document.createElement("dialog");
    native.innerHTML = "<p>Search is faster.</p><button>Got it</button>";
    host!.append(native);
    native.showModal();
    expect(issues({ nothingPressed: true }).map(([rule]) => rule)).toEqual(["opens-unasked"]);
    native.close();
  });

  const offer = (attrs = "", style = "position:fixed;bottom:20px;width:300px", put = "Not now") =>
    `<div id="offer" style="${style}" ${attrs}><div><p>Install Spoonjoy</p><button>${put}</button> <button>Install</button></div></div>`;

  it("finds a card that floats over the page with a button to put it away, once", () => {
    render(`${main}${offer()}`);
    expect(issues({ nothingPressed: true })).toEqual([["opens-unasked", 'div#offer "Install Spoonjoy Not now Install"', "it floats over the page until somebody puts it away, with nothing clicked, tapped or typed"]]);
    expect(unasked(`${main}${offer("", undefined, "Close")}`)).toEqual(["opens-unasked"]);
    expect(unasked(`${main}<div style="position:fixed;inset:0">${offer()}</div>`)).toEqual(["opens-unasked"]);
  });

  it("passes a card in the page, a bar with nothing to put it away, one that says how something went, one with the way around and an allowed one", () => {
    const cases = [
      `${main}${offer("", "margin:20px")}`,
      `${main}<div style="position:fixed;bottom:0"><button>Search</button></div>`,
      `${main}${offer('role="status"')}`,
      `${main}<div style="position:fixed;top:0"><div role="alert"><p>Couldn't save</p><button>Dismiss</button></div></div>`,
      `${main}<div style="position:fixed;left:0"><nav><a href="#k">Kitchen</a></nav><button>Close</button></div>`,
      `<div style="position:fixed;inset:0">${main}<button>Close</button></div>`,
      `${main}${offer("", "position:fixed;visibility:hidden")}`,
      `${main}${offer('data-ouro-allow="opens-unasked" data-ouro-allow-why="The law asks for this notice"')}`,
    ];
    expect(cases.map(unasked)).toEqual(cases.map(() => []));
    expect(rules(`${main}${offer()}`)).toEqual([]);
  });

  it("finds a card by the dismiss button its component marks, whatever its language, and by the app's own words", () => {
    const marked = (part: string) => offer("", undefined, "Ahora no").replace("<button>", `<button data-ouro-part="${part}">`);
    expect(unasked(`${main}${offer("", undefined, "Ahora no")}`)).toEqual([]);
    expect(unasked(`${main}${marked("dismiss")}`)).toEqual(["opens-unasked"]);
    // A ThreadRail marks its button close, and a link can open the page with the thread beside it.
    expect(unasked(`${main}${marked("close")}`)).toEqual([]);
    expect(rules(`${main}${offer("", undefined, "Ahora no")}`, { nothingPressed: true, putAway: "^ahora no$" })).toEqual(["opens-unasked"]);
  });

  it("names the card, not the shell it floats in, and passes one parked out of sight or a button that floats alone", () => {
    const shell = (inner: string) => `<div id="shell" style="position:fixed;inset:0">${inner}</div>`;
    const found = (html: string) => {
      render(html);
      return issues({ nothingPressed: true }).map(([rule, element]) => [rule, element]);
    };
    const card = [["opens-unasked", 'div#offer "Install Spoonjoy Not now Install"']];
    expect(found(`${main}${shell(offer())}`)).toEqual(card);
    expect(found(shell(`${main}${offer()}`))).toEqual(card);
    // The box around the button alone is not the card.
    const corner = (inner: string) => `<div id="offer" style="position:fixed;bottom:20px;width:300px"><p>Install Spoonjoy</p>${inner}</div>`;
    const close = `<div style="position:fixed;top:0;right:0"><button aria-label="Close"><svg width="20" height="20"></svg></button></div>`;
    expect(found(`${main}${corner(close)}`)).toEqual([["opens-unasked", 'div#offer "Install Spoonjoy"']]);
    expect(found(`${main}${corner(close.replace("<button", "<span>Esc</span><button"))}`)).toEqual([["opens-unasked", 'div#offer "Install Spoonjoy Esc"']]);
    // Laid out in the shell instead of fixed itself, or drawn inside the bar it sits above.
    expect(found(`${main}${shell(offer("", "position:absolute;bottom:20px;width:300px"))}`)).toEqual(card);
    expect(found(`${main}${shell(offer("", "margin:80px auto;width:300px"))}`)).toEqual(card);
    expect(found(`${main}<nav style="position:fixed;bottom:0;left:0;right:0"><a href="#a">Home</a>${offer("", "position:fixed;bottom:80px;width:300px")}</nav>`)).toEqual(card);
    expect(found(`${main}<div role="toolbar"><button>Bold</button>${offer()}</div>`)).toEqual(card);
    // The shell's own close button, behind the card or beside it, makes no second finding.
    for (const own of ["inset:0;opacity:.3", "top:8px;right:8px"]) expect(found(`${main}${shell(`<button aria-label="Close" style="position:absolute;${own}"></button>${offer()}`)}`)).toEqual(card);
    // A box with no size around it clips nothing that is fixed.
    expect(found(`${main}<div style="position:fixed;width:0;height:0;overflow:hidden">${offer()}</div>`)).toEqual(card);
    // One that fills the screen is the shell, and one drawn as a picture is still a card.
    expect(found(`${main}${shell("<div><b>News</b><button>Close</button></div><p>Search is faster.</p>")}`).map(([, element]) => element)).toEqual([expect.stringContaining("div#shell")]);
    for (const picture of ["background:linear-gradient(red,blue)", ""]) {
      const drawnOnly = `<div style="position:fixed;bottom:20px;width:300px;height:200px;${picture}">${picture ? "" : '<svg width="200" height="100"></svg>'}<button>Close</button></div>`;
      expect(unasked(`${main}${drawnOnly}`)).toEqual(["opens-unasked"]);
    }
    // Words read out as they change don't make an offer a status, and a dialog's own corner is not a second card.
    expect(unasked(`${main}${offer().replace("<div><p>", '<div aria-live="polite"><p>')}`)).toEqual(["opens-unasked"]);
    expect(unasked(`${main}${shell(`<div style="position:fixed;top:0;right:0"><span>Esc</span><button>Close</button></div>${news('role="dialog" aria-modal="true"', "margin:80px")}`)}`)).toEqual(["opens-unasked"]);
    // Taller than the window, with its button below the fold, it still covers the page.
    expect(found(`${main}${offer("", "position:fixed;top:0;width:300px;padding-bottom:0").replace("<p>", '<p style="margin-bottom:200vh">')}`)).toEqual(card);
    // A card inside a dialog came up with it, so the dialog is the one finding.
    expect(found(`${main}${news('role="dialog"', "position:absolute;top:0").replace("<p>", `${offer()}<p>`)}`).map(([, element]) => element)).toEqual([`div "What's new"`]);
    const cases = [
      `${main}${close}`,
      // A full-screen box that shows only its button.
      `${main}${shell("<button>Close</button>")}`,
      `${main}${offer("", "position:fixed;top:0;left:110vw;width:300px")}`,
      `${main}${shell(offer("", "position:fixed;top:0;left:110vw;width:300px"))}`,
      `${main}${shell(offer("", "position:absolute;top:0;left:110vw;width:300px"))}`,
      `${main}${offer("", "position:fixed;top:0;left:0;width:300px;transform:translateX(-100%)")}`,
      `${main}${offer("", "position:fixed;bottom:0;width:300px;height:0;overflow:hidden")}`,
    ];
    expect(cases.map(unasked)).toEqual(cases.map(() => []));
  });

  it("passes a bar that is a toolbar or a navigation itself", () => {
    const bar = (role: string, inner = "") => `<div style="position:fixed;bottom:0" ${role}>${inner}<button>Close</button><button>Save</button></div>`;
    const cases = [
      `${main}${bar('role="toolbar"')}`,
      `${main}${bar('role="navigation"')}`,
      `${main}<nav style="position:fixed;left:0"><a href="#k">Kitchen</a><button>Close</button></nav>`,
      `${main}<aside style="position:fixed;left:0;top:0;bottom:0;width:260px"><nav><div style="position:fixed;top:0;left:0;width:260px"><b>Kitchen</b><button>Close</button></div><a href="#a">Home</a></nav></aside>`,
      // The header of a sidebar that holds the way around.
      `${main}<aside style="position:fixed;left:0;top:0;bottom:0;width:260px"><div style="position:fixed;top:0;width:260px"><b>Kitchen</b><button>Close</button></div><nav><a href="#a">Home</a></nav></aside>`,
    ];
    expect(cases.map(unasked)).toEqual(cases.map(() => []));
  });

  it("passes a toast, a dialog in the page's flow, one that holds the page, a hidden one, an allowed one and any page that was pressed", () => {
    const modal = 'role="dialog" aria-modal="true"';
    const cases = [
      `${main}${news('role="dialog" data-ouro="toast"')}`,
      `${main}${news(modal, "margin:20px")}`,
      `<div style="position:fixed;inset:0" role="dialog" aria-label="Setup">${main}</div>`,
      `${main}${news(modal, "position:fixed;inset:20px;visibility:hidden")}`,
      `${main}${news(`${modal} data-ouro-allow="opens-unasked" data-ouro-allow-why="The address names this dialog"`)}`,
    ];
    expect(cases.map(unasked)).toEqual(cases.map(() => []));
    expect(rules(`${main}${news(modal)}`)).toEqual([]);
  });

  it("does not find again, under another name, one it already found", () => {
    render(`${main}${news('role="dialog"')}${offer()}`);
    const found = findFirstRunIssues({ nothingPressed: true }).map(({ ref }) => ref);
    expect(found).toHaveLength(2);
    host!.querySelector("[role=dialog]")!.setAttribute("aria-label", "Loaded");
    expect(findFirstRunIssues({ nothingPressed: true, found })).toEqual([]);
  });

  it("hears a person's click and key press, and not a script's click", async () => {
    let presses = 0;
    state.__ouroPress = () => presses++;
    listenForPresses();
    render(`${main}<button id="ask">What's new</button>`);
    const ask = document.getElementById("ask")!;
    ask.click();
    expect(presses).toBe(0);
    await userEvent.click(ask);
    const clicked = presses;
    expect(clicked).toBeGreaterThan(0);
    await userEvent.keyboard("{Enter}");
    expect(presses).toBeGreaterThan(clicked);
    // The listeners outlive this test, as an init script's do.
    state.__ouroPress = () => undefined;
  });
});
