import { afterEach, describe, expect, it } from "vitest";
import { markAnswers, NEVER_ANSWER, noteDialogs, readOpen } from "@/registry/ouro/check/stays-open-check";

// The closes-on-answer rule's page side, in a real browser. scripts/check/check.test.mts runs it through the whole check.

let host: HTMLDivElement;
afterEach(() => {
  host.remove();
  const page = window as unknown as { __ouroCheckRef?: number; __ouroDialogs?: Element[] };
  delete page.__ouroCheckRef;
  delete page.__ouroDialogs;
});

function draw(html: string) {
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  host.querySelector<HTMLDialogElement>("dialog")?.showModal();
}
const find = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)!;
const answer = (dialogOnly = false) => markAnswers({ dialogOnly, never: NEVER_ANSWER });

const TOPIC = '<fieldset><legend>Topic</legend><label><input type="radio" name="topic">Bug</label><label><input type="radio" name="topic">Idea</label></fieldset>';
const MESSAGE = '<label for="message">Message</label><textarea id="message"></textarea>';

describe("closes-on-answer", () => {
  it("finds an answer to pick in a dialog that asks something else too, and reads whether the dialog stayed", () => {
    draw(`<dialog>${TOPIC}${MESSAGE}</dialog>`);
    const picked = answer()!;
    expect(picked).toMatchObject({ element: '"Bug"', dialog: true, questions: [{ name: "Topic" }, { name: "Message" }] });
    expect(readOpen(picked)).toBe(true);
    find<HTMLDialogElement>("dialog").close();
    expect(readOpen(picked)).toBe(false);
  });

  it.each([
    ["a chosen radio", `<form>${TOPIC.replace('type="radio"', 'type="radio" checked')}${MESSAGE}</form>`],
    ["a chosen ARIA radio", `<form><div role="radiogroup"><span role="radio" aria-checked="true">Bug</span></div>${MESSAGE}</form>`],
    ["one question alone", `<form>${TOPIC}</form>`],
    ["a filled field", `<form>${TOPIC}<input aria-label="Name" value="Maya"></form>`],
    ["a field in a search", `<form>${TOPIC}<search><input aria-label="Name"></search></form>`],
    ["a field named for filtering the choices", `<form>${TOPIC}<input placeholder="Filter topics"></form>`],
    ["a field that controls the choices", `<form><div id="choices">${TOPIC}</div><input aria-label="Topic name" aria-controls="choices"></form>`],
    ["a disabled field", `<form>${TOPIC}<input aria-label="Name" disabled></form>`],
    ["a component's own hidden input", `<form>${TOPIC}<span aria-hidden="true"><input aria-label="Name"></span></form>`],
    ["a field nobody can see", `<form>${TOPIC}<input aria-label="Name" style="display:none"></form>`],
    ["radios in a menu", `<form><div role="menu"><span role="radio">Bug</span></div>${MESSAGE}</form>`],
    ["a destructive answer", `<form><div role="radiogroup" data-tone="destructive"><span role="radio">Delete</span></div>${MESSAGE}</form>`],
    ["an opt-out with a reason", `<form data-ouro-allow="closes-on-answer" data-ouro-allow-why="The answer is the last step">${TOPIC}${MESSAGE}</form>`],
    ["a page's questions outside any form", `${TOPIC}${MESSAGE}`],
    ["another form's field", `<form>${TOPIC}</form><form>${MESSAGE}</form>`],
  ])("leaves alone %s", (_, html) => {
    draw(html);
    expect(answer()).toBeNull();
  });

  it("still asks when an opt-out gives no reason", () => {
    draw(`<form data-ouro-allow="closes-on-answer">${TOPIC}${MESSAGE}</form>`);
    expect(answer()).not.toBeNull();
  });

  // Both halves name a question the same way, or a question that stayed would read as gone.
  it.each([
    ["a group's label and a field's own", '<div role="radiogroup" aria-label="Topic"><span role="radio">Bug</span></div><input aria-label="Name">', "Topic", "Name"],
    ["a group's heading and a placeholder", '<h2 id="heading">Topic</h2><div role="radiogroup" aria-labelledby="heading"><span role="radio">Bug</span></div><input placeholder="Name">', "Topic", "Name"],
    ["the controls' names", '<input type="radio" name="topic"><input name="who">', "topic", "who"],
    ["two groups", `${TOPIC}<fieldset><legend>Urgency</legend><input type="radio" aria-label="Today"></fieldset>`, "Topic", "Urgency"],
    ["nothing at all", '<div><input type="radio"></div><input>', "", ""],
  ])("names the questions from %s", (_, html, first, second) => {
    draw(`<form>${html}</form>`);
    const picked = answer()!;
    expect(picked).toMatchObject({ dialog: false, questions: [{ name: first }, { name: second }] });
    expect(readOpen(picked)).toBe(true);
  });

  it("asks only a dialog that opened since the last note", () => {
    draw(`<div role="dialog">${TOPIC}${MESSAGE}</div>`);
    expect(answer(true)).toMatchObject({ dialog: true });
    noteDialogs();
    expect(answer(true)).toBeNull();
  });

  it("asks the page behind a dialog that isn't modal, without the dialog's own questions", () => {
    draw(`<div role="dialog"><input type="radio" name="cookies" aria-label="Essential"></div><form>${TOPIC}${MESSAGE}</form>`);
    expect(answer()).toMatchObject({ element: '"Bug"', dialog: false });
  });

  it("presses the label that stands for a radio clipped to a dot, and the dot itself when nothing does", () => {
    const dot = 'type="radio" name="topic" style="appearance:none;margin:0;border:0;padding:0;width:1px;height:1px"';
    draw(`<form><label><input ${dot}>Bug</label>${MESSAGE}</form>`);
    const labelled = answer()!;
    expect(find("label").getAttribute("data-ouro-check-ref")).toBe(labelled.answer);
    expect(readOpen(labelled)).toBe(true);
    host.remove();
    draw(`<form><input ${dot}>${MESSAGE}</form>`);
    const bare = answer()!;
    expect(find("input").getAttribute("data-ouro-check-ref")).toBe(bare.answer);
  });

  it("keeps an earlier mark when it marks a control again", () => {
    draw(`<form>${TOPIC}${MESSAGE}</form>`);
    const earlier = answer()!;
    answer();
    expect(readOpen(earlier)).toBe(true);
  });

  it("knows a question drawn anew by its name, and the next question by its different one", () => {
    draw(`<form>${TOPIC}${MESSAGE}</form>`);
    const picked = answer()!;
    find("form").innerHTML = `${TOPIC}${MESSAGE}`;
    expect(readOpen(picked)).toBe(true);
    find("form").innerHTML = '<input aria-label="Email">';
    expect(readOpen(picked)).toBe(false);
  });

  it("reads the same controls asking something else as moved on", () => {
    draw(`<form><div role="radiogroup" aria-label="Topic"><span role="radio">Bug</span></div><input aria-label="Name"></form>`);
    const picked = answer()!;
    find("[role=radiogroup]").setAttribute("aria-label", "Urgency");
    find("input").setAttribute("aria-label", "Due");
    expect(readOpen(picked)).toBe(false);
  });

  it("reads a nameless question that lost its mark as gone", () => {
    draw('<form><div><input type="radio"></div><input></form>');
    const picked = answer()!;
    find("form").innerHTML = '<div><input type="radio"></div><input>';
    expect(readOpen(picked)).toBe(false);
  });
});
