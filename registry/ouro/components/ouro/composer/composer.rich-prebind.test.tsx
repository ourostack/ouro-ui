import { Activity, StrictMode, createRef, useLayoutEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { clearComposerDrafts, composerDrafts, forgetRichEditor, isApple } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// A file of its own: each box first draws before Composer's cache holds the rich editor's module, and every step up to the
// conversation switch runs in one synchronous turn, so the editor is still unbound when the switch commits (ourostack/ouro-ui#6807).
const roots: Root[] = [];
const hosts: HTMLElement[] = [];
beforeEach(() => forgetRichEditor());
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
  clearComposerDrafts();
});

type Box = HTMLElement & { value: string; selectionStart: number; selectionEnd: number; setSelectionRange(start: number, end: number): void };
type Mode = "uncontrolled" | "controlled";
type Swap = "reused" | "remounted";
type Report = [conversation: string, value: string];
type Store = { drafts: Record<string, string>; set: (next: (drafts: Record<string, string>) => Record<string, string>) => void };

const C = "other";
const bound = (box: HTMLElement) => box.hasAttribute("data-lexical-editor");
const boxOf = (host: Element) => host.querySelector<Box>("[data-ouro-composer-editor]")!;
const linkForm = () => document.querySelector<HTMLFormElement>("[data-ouro-composer-link]");
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
async function settle() {
  for (let i = 0; i < 3; i++) await act(frame);
}

// The controlled app's drafts, read and set from outside it.
const store: Store = { drafts: {}, set: () => {} };

/** A controlled app that keeps a draft for each conversation, and saves each report to the conversation it rendered. */
function Controlled({ conversation, swap, start, reports }: { conversation: string; swap: Swap; start: Record<string, string>; reports: Report[] }) {
  const [drafts, setDrafts] = useState(start);
  useLayoutEffect(() => {
    store.drafts = drafts;
    store.set = setDrafts;
  }, [drafts]);
  return (
    <Composer
      key={swap === "remounted" ? conversation : undefined}
      label="Message"
      format="rich"
      name="message"
      onSend={() => {}}
      conversation={conversation}
      value={drafts[conversation]!}
      onValueChange={(next) => {
        reports.push([conversation, next]);
        setDrafts((all) => ({ ...all, [conversation]: next }));
      }}
    />
  );
}

/** An uncontrolled box on Composer's own draft memory, which logs each report against the conversation it rendered. */
function Uncontrolled({ conversation, swap, reports }: { conversation: string; swap: Swap; reports: Report[] }) {
  return <Composer key={swap === "remounted" ? conversation : undefined} label="Message" format="rich" name="message" onSend={() => {}} conversation={conversation} defaultValue="" onValueChange={(next) => void reports.push([conversation, next])} />;
}

/** Draws conversation B in one synchronous commit, before the editor's module can load. */
function setup(mode: Mode, swap: Swap, b: string) {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const reports: Report[] = [];
  store.drafts = {};
  if (mode === "uncontrolled") {
    composerDrafts.set("b", b);
    composerDrafts.set("c", C);
  }
  const show = (conversation: string) =>
    flushSync(() => root.render(mode === "controlled" ? <Controlled conversation={conversation} swap={swap} start={{ b, c: C }} reports={reports} /> : <Uncontrolled conversation={conversation} swap={swap} reports={reports} />));
  show("b");
  // The Markdown the box holds for the conversation it shows, as its form field submits it (the box's own value is its plain text).
  const shown = () => host.querySelector<HTMLInputElement>('input[name="message"]')!.value;
  // B's value as its owner holds it: the app's draft, or what the box holds once the person is back in B.
  const valueOfB = () => (mode === "controlled" ? store.drafts.b : shown());
  return { host, reports, store, show, shown, valueOfB };
}

const modKey = (key: "b" | "k") => new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, ctrlKey: !isApple(), metaKey: isApple(), bubbles: true, cancelable: true });

/** Types text over the box's selection as the browser does before the editor binds: the key, then its input. */
function typeNative(box: Box, text: string) {
  flushSync(() => {
    box.dispatchEvent(new KeyboardEvent("keydown", { key: text.slice(-1), code: `Key${text.slice(-1).toUpperCase()}`, bubbles: true, cancelable: true }));
    document.execCommand("insertText", false, text);
  });
}

type Kind = "typing (control)" | "Mod+B" | "HTML paste" | "Mod+K";

/** Each edit's draft of B, the range it holds, and B as its owner should end it. */
const cases: Record<Kind, { b: string; range: [number, number]; edit: (box: Box) => void; expected: string }> = {
  "typing (control)": { b: "one two", range: [4, 7], edit: (box) => typeNative(box, "s"), expected: "one s" },
  "Mod+B": {
    b: "one two",
    range: [4, 7],
    edit: (box) => {
      const event = modKey("b");
      flushSync(() => box.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(true);
    },
    expected: "one **two**",
  },
  "HTML paste": {
    b: "one two",
    range: [4, 7],
    edit: (box) => {
      const data = new DataTransfer();
      data.setData("text/plain", "new");
      data.setData("text/html", "<b>new</b>");
      const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      flushSync(() => box.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(true);
    },
    expected: "one **new**",
  },
  "Mod+K": {
    // A selected address is linked to itself at once, with no popover: an edit, not a question.
    b: "see https://x.test/ now",
    range: [4, 19],
    edit: (box) => {
      const event = modKey("k");
      flushSync(() => box.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(true);
    },
    expected: "see [https://x.test/](https://x.test/) now",
  },
};

/** Draws B, focuses it on the case's range and makes the edit, all before the editor binds. */
function captureInB(mode: Mode, swap: Swap, kind: Kind) {
  const harness = setup(mode, swap, cases[kind].b);
  const box = boxOf(harness.host);
  expect(bound(box)).toBe(false);
  box.focus();
  box.setSelectionRange(...cases[kind].range);
  cases[kind].edit(box);
  expect(bound(box)).toBe(false);
  return { ...harness, box };
}

/** Switches to C before the editor binds, lets it bind and drain, and checks that C got nothing of B's edit. */
async function switchToC(harness: ReturnType<typeof captureInB>, swap: Swap) {
  harness.show("c");
  const box = boxOf(harness.host);
  if (swap === "reused") expect(box).toBe(harness.box);
  else expect(box).not.toBe(harness.box);
  expect(bound(box)).toBe(false);
  await expect.poll(() => bound(box)).toBe(true);
  await settle();
  expect.soft(harness.shown(), "C's draft after the editor binds").toBe(C);
  expect.soft(linkForm(), "a link popover over C").toBeNull();
  // A format left pending at C's caret shows only in what is typed next there.
  if (document.activeElement === box && !linkForm()) {
    await userEvent.keyboard("z");
    await settle();
    expect.soft(harness.shown(), "C's draft after typing z").toBe(`${C}z`);
  }
  expect.soft(harness.reports.filter(([conversation, value]) => conversation === "c" && value !== `${C}z`), "reports for C").toEqual([]);
  if (harness.store.drafts.c !== undefined) expect.soft(harness.store.drafts.c.replace(/z$/, ""), "the app's draft of C").toBe(C);
  return box;
}

/** Back in B (uncontrolled), or straight from the app's draft (controlled), B ends with exactly the edit. */
async function expectB(harness: ReturnType<typeof captureInB>, expected: string, mode: Mode) {
  if (mode === "uncontrolled") {
    harness.show("b");
    await settle();
  }
  await expect.poll(harness.valueOfB).toBe(expected);
}

const kinds = Object.keys(cases) as Kind[];
const modes: Mode[] = ["uncontrolled", "controlled"];
const swaps: Swap[] = ["reused", "remounted"];

describe("Composer edits made before the rich editor binds, with no switch and nothing newer (ourostack/ouro-ui#6807 harness check)", () => {
  for (const kind of kinds)
    for (const mode of modes)
      it(`${kind}, ${mode}: B gets the edit once the editor binds`, async () => {
        const harness = captureInB(mode, "reused", kind);
        await expect.poll(() => bound(harness.box)).toBe(true);
        await settle();
        expect.soft(linkForm(), "a link popover over B").toBeNull();
        await expect.poll(harness.valueOfB).toBe(cases[kind].expected);
      });
});

describe("Composer edits made before the rich editor binds, across a conversation switch (ourostack/ouro-ui#6807)", () => {
  for (const kind of kinds)
    for (const mode of modes)
      for (const swap of swaps)
        it(`${kind}, ${mode}, editor ${swap}: B keeps the edit once, and C never gets it`, async () => {
          const harness = captureInB(mode, swap, kind);
          await switchToC(harness, swap);
          await expectB(harness, cases[kind].expected, mode);
        });
});

type Stale = "newer B selection" | "newer B value";
const queued: Exclude<Kind, "typing (control)">[] = ["Mod+B", "HTML paste", "Mod+K"];

/** B as its owner should end it when the queued edit is reconciled against the newer B. */
function staleExpected(kind: (typeof queued)[number], stale: Stale, mode: Mode): string {
  const base = cases[kind].expected;
  if (stale === "newer B selection") return base;
  // The person typed over B's first word (uncontrolled), or the app sent B with more text at the end (controlled).
  return mode === "uncontrolled" ? base.replace(/^\w+/, (word) => word.toUpperCase()) : `${base} later`;
}

function makeStale(harness: ReturnType<typeof captureInB>, stale: Stale, mode: Mode) {
  if (stale === "newer B selection") harness.box.setSelectionRange(0, 3);
  else if (mode === "uncontrolled") {
    harness.box.setSelectionRange(0, 3);
    typeNative(harness.box, harness.box.value.slice(0, 3).toUpperCase());
  } else flushSync(() => harness.store.set((all) => ({ ...all, b: `${all.b} later` })));
  expect(bound(harness.box)).toBe(false);
}

describe("Composer edits queued before the rich editor binds, against a newer B (ourostack/ouro-ui#6807)", () => {
  for (const kind of queued)
    for (const stale of ["newer B selection", "newer B value"] as Stale[])
      for (const mode of modes) {
        it(`${kind}, ${mode}, ${stale}, staying on B: the edit is reconciled against the newer B`, async () => {
          const harness = captureInB(mode, "reused", kind);
          makeStale(harness, stale, mode);
          await expect.poll(() => bound(harness.box)).toBe(true);
          await settle();
          expect.soft(linkForm(), "a link popover over B's newer selection").toBeNull();
          await expect.poll(harness.valueOfB).toBe(staleExpected(kind, stale, mode));
        });
        it(`${kind}, ${mode}, ${stale}, then a switch to C: C never gets it, and B reconciles it`, async () => {
          const harness = captureInB(mode, "reused", kind);
          makeStale(harness, stale, mode);
          await switchToC(harness, "reused");
          await expectB(harness, staleExpected(kind, stale, mode), mode);
        });
      }
});

type Step = { key: string; mods?: KeyboardEventInit } | { type: string } | { select: [number, number] } | { html: string; text: string };
const mod = isApple() ? { metaKey: true } : { ctrlKey: true };
const press = (key: string, more: KeyboardEventInit = {}): Step => ({ key, mods: { ...mod, ...more } });

function run(box: Box, steps: Step[]) {
  for (const step of steps) {
    if ("select" in step) box.setSelectionRange(...step.select);
    else if ("type" in step) typeNative(box, step.type);
    else if ("html" in step) {
      const data = new DataTransfer();
      data.setData("text/plain", step.text);
      data.setData("text/html", step.html);
      flushSync(() => box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })));
    } else flushSync(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: step.key, code: `Key${step.key.toUpperCase()}`, bubbles: true, cancelable: true, ...step.mods })));
  }
}

const paste = (html: string, text = "x"): Step => ({ html, text });

/** Edits that go into the box as Markdown before the editor binds, and that Markdown; `bound` where the editor writes the same words another way. */
const captured: { name: string; start: string; steps: Step[]; expected: string; bound?: string }[] = [
  { name: "bold for the words typed next", start: "a c", steps: [{ select: [2, 2] }, press("b"), { type: "b" }], expected: "a **b**c" },
  { name: "bold off again for the words after", start: "", steps: [press("b"), { type: "ab" }, press("b"), { type: "c" }], expected: "**ab**c" },
  { name: "bold taken off words just typed in it", start: "", steps: [press("b"), { type: "ab" }, { select: [0, 2] }, press("b")], expected: "ab" },
  { name: "bold on and off with nothing typed between", start: "", steps: [press("b"), press("b"), { type: "c" }], expected: "c" },
  { name: "italic added to bold part way", start: "", steps: [press("b"), { type: "ab" }, press("i"), { type: "cd" }], expected: "**ab_cd_**" },
  { name: "a space typed last stays outside the marks", start: "", steps: [press("b"), { type: "ab " }], expected: "**ab** " },
  { name: "words typed before and after the bold ones", start: "", steps: [press("b"), { type: "mid" }, { select: [0, 0] }, press("i"), { type: "z" }], expected: "_z_**mid**" },
  { name: "bold taken off a bold selection", start: "a **b** c", steps: [{ select: [4, 5] }, press("b")], expected: "a b c" },
  { name: "italic added to a bold selection", start: "a **b** c", steps: [{ select: [4, 5] }, press("i")], expected: "a **_b_** c" },
  { name: "italic inside a word", start: "abc", steps: [{ select: [1, 2] }, press("i")], expected: "a*b*c" },
  { name: "italic inside a word with an accent", start: "éaé", steps: [{ select: [1, 2] }, press("i")], expected: "é*a*é" },
  { name: "bold taken off inside a bold word", start: "a **bcd** e", steps: [{ select: [5, 6] }, press("b")], expected: "a **b**c**d** e" },
  { name: "bold over words that are partly bold", start: "a **b** c", steps: [{ select: [0, 9] }, press("b")], expected: "**a b c**" },
  { name: "a paste inside bold words", start: "**ad**", steps: [{ select: [3, 3] }, paste("<i>b</i>")], expected: "**a**_b_**d**" },
  { name: "bold over lines and past a list's markers", start: "- one\n- two", steps: [{ select: [0, 11] }, press("b")], expected: "- **one**\n- **two**" },
  { name: "spaces round a selection", start: "a b c", steps: [{ select: [1, 4] }, press("b")], expected: "a **b** c" },
  { name: "a paste of each mark", start: "", steps: [paste("<b>b</b> <i>i</i> <u>u</u> <s>s</s> <code>c</code>")], expected: "**b** _i_ ++u++ ~~s~~ `c`" },
  { name: "a paste of nested marks", start: "", steps: [paste("<b>one <i>two</i></b> three")], expected: "**one _two_** three" },
  { name: "a pasted link among words", start: "see  now", steps: [{ select: [4, 4] }, paste('<a href="https://x.test/a">the <b>page</b></a>')], expected: "see [the **page**](https://x.test/a) now" },
  { name: "a pasted link the allowlist refuses", start: "", steps: [paste('<a href="javascript:void 0">x</a> <b>y</b>')], expected: "x **y**" },
  { name: "a pasted list after a line", start: "one", steps: [{ select: [3, 3] }, { type: "\n" }, paste("<ul><li>a</li><li><b>b</b></li></ul>")], expected: "one\n\n- a\n- **b**" },
  { name: "pasted characters that Markdown reads as marks", start: "", steps: [paste("<b>x</b> a_b *c*")], expected: "**x** a_b \\*c\\*", bound: "**x** a_b *c*" },
  { name: "a letter typed before the bold words on a line", start: "x", steps: [{ select: [1, 1] }, press("b"), { type: "aa" }, { select: [1, 1] }, { type: "a" }], expected: "xa**aa**" },
  { name: "a letter typed before the bold words that start a line", start: "", steps: [press("b"), { type: "aa" }, { select: [0, 0] }, { type: "a" }], expected: "**aaa**" },
  { name: "a letter typed among words with two formats", start: "", steps: [press("b"), { type: "ab" }, press("i"), { type: "cd" }, { select: [1, 1] }, { type: "z" }], expected: "**azb_cd_**" },
  { name: "a letter typed past where bold was turned on", start: "a", steps: [{ select: [0, 0] }, press("b"), { select: [1, 1] }, { type: "a" }], expected: "aa" },
  { name: "an address pasted over a selection", start: "see this now", steps: [{ select: [4, 8] }, paste("<b>x</b>", "https://x.test/")], expected: "see [this](https://x.test/) now" },
  { name: "words pasted at a caret whose plain text is an address", start: "", steps: [paste("<b>x</b>", "https://x.test/")], expected: "**x**" },
  { name: "italic right before words typed in bold", start: "a ", steps: [{ select: [2, 2] }, press("b"), { type: "b" }, { select: [2, 2] }, press("i"), { type: "x" }], expected: "a _x_**b**" },
  { name: "a paste between bold words and ones typed on from them", start: "**a**", steps: [{ select: [5, 5] }, press("b"), { type: " c" }, { select: [5, 5] }, paste("<b>z</b>", "z")], expected: "**az c**" },
  { name: "a space typed after a link pasted before a bold word", start: "hello **world**", steps: [{ select: [6, 6] }, paste('<a href="https://x.test/">docs</a>', "docs"), { type: " " }], expected: "hello [docs](https://x.test/) **world**" },
  { name: "a letter typed after italic pasted before a bold word", start: "hello **world**", steps: [{ select: [6, 6] }, paste("<i>x</i>"), { type: "y" }], expected: "hello *x*y**world**" },
  { name: "a letter typed after pasted italic", start: "", steps: [paste("<i>x</i>"), { type: "y" }], expected: "*x*y" },
  { name: "italic over words typed in bold", start: "", steps: [press("b"), { type: "ab" }, { select: [0, 2] }, press("i")], expected: "**_ab_**" },
];

describe("Composer edits made as Markdown before the rich editor binds", () => {
  for (const { name, start, steps, expected, bound: written = expected } of captured) {
    it(`has ${name} at once, and the editor keeps it as it is`, async () => {
      const { host, reports, show, shown } = setup("uncontrolled", "reused", start);
      const box = boxOf(host);
      box.focus();
      run(box, steps);
      expect(bound(box)).toBe(false);
      expect(shown()).toBe(expected);
      const before = reports.length;
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      expect(shown()).toBe(expected);
      expect(reports.length).toBe(before);
      show("c");
      await settle();
      show("b");
      await settle();
      expect(shown()).toBe(expected);
    });

    it(`has ${name} as the editor writes it once bound`, async () => {
      const { host, shown } = setup("uncontrolled", "reused", start);
      const box = boxOf(host);
      box.focus();
      box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      // The bound box counts words without their marks.
      const plain = (offset: number) => start.slice(0, offset).replace(/\*\*|^- /gm, "").length + Math.max(0, offset - start.length);
      for (const [index, step] of steps.entries()) {
        const next = steps[index + 1];
        if ("type" in step) await userEvent.keyboard(step.type === "\n" ? "{Shift>}{Enter}{/Shift}" : step.type);
        else if ("select" in step && step.select[0] === step.select[1] && next && "type" in next) {
          // A caret the keys bring takes the formats of the words it is in, as a person's does; one a script puts there takes
          // none, and the editor gives that back to a caret that returns within 200 ms. So the script puts it one letter off.
          const at = plain(step.select[0]);
          run(box, [{ select: at === 0 ? [1, 1] : [at - 1, at - 1] }]);
          await settle();
          await userEvent.keyboard(at === 0 ? "{ArrowLeft}" : "{ArrowRight}");
        } else run(box, ["select" in step ? { select: [plain(step.select[0]), plain(step.select[1])] } : step]);
        await settle();
      }
      await expect.poll(shown).toBe(written);
    });
  }

  it("goes on typing in the formats that were on at the caret when the editor bound", async () => {
    for (const [steps, expected] of [
      [[press("b"), { type: "ab" }], "**abz**"],
      [[press("b"), { type: "ab" }, press("b")], "**ab**z"],
      [[press("b")], "**z**"],
      [[press("b"), press("i"), { type: "ab" }], "**_abz_**"],
    ] as [Step[], string][]) {
      forgetRichEditor();
      clearComposerDrafts();
      const { host, shown } = setup("uncontrolled", "reused", "");
      const box = boxOf(host);
      box.focus();
      run(box, steps);
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      await userEvent.keyboard("z");
      await expect.poll(shown).toBe(expected);
    }
  });

  it("takes each edit back with Undo, before the editor binds and after", async () => {
    for (const early of [true, false]) {
      forgetRichEditor();
      clearComposerDrafts();
      const { host, shown } = setup("uncontrolled", "reused", "one two");
      const box = boxOf(host);
      box.focus();
      run(box, [{ select: [0, 3] }, press("b"), { select: [8, 11] }, press("i")]);
      expect(shown()).toBe("**one** _two_");
      const undo = async () => {
        if (early) run(box, [press("z")]);
        else {
          await userEvent.keyboard(isApple() ? "{Meta>}z{/Meta}" : "{Control>}z{/Control}");
          await settle();
        }
      };
      if (!early) {
        await expect.poll(() => bound(box)).toBe(true);
        await settle();
      }
      await undo();
      expect(shown()).toBe("**one** two");
      await undo();
      expect(shown()).toBe("one two");
      await undo();
      expect(shown()).toBe("one two");
    }
  });

  it("leaves an edit only the editor can place to the editor, on its own words however the text moves", async () => {
    const start = "a [bc](https://x.test/) d";
    for (const [steps, before, expected] of [
      [[{ select: [3, 4] }, press("b")], start, "a [**b**c](https://x.test/) d"],
      // Words typed before and after the link leave the edit on it.
      [[{ select: [3, 4] }, press("b"), { select: [0, 0] }, { type: "z" }, { select: [26, 26] }, { type: "y" }], `z${start}y`, `z${"a [**b**c](https://x.test/) d"}y`],
      // Two edits on one range both land there.
      [[{ select: [3, 5] }, press("b"), press("i")], start, "a [**_bc_**](https://x.test/) d"],
      // One whose words are typed over has nothing left to change, and what is typed on from there is plain.
      [[{ select: [3, 4] }, press("b"), { type: "z" }, { type: "y" }], "a [zyc](https://x.test/) d", "a [zyc](https://x.test/) d"],
      // Bold over the words and then over part of them comes off that part.
      [[{ select: [3, 5] }, press("b"), { select: [4, 5] }, press("b")], start, "a [**b**c](https://x.test/) d"],
      // The same words put in after the link are not the ones the edit is on.
      [[{ select: [3, 4] }, press("b"), { select: [25, 25] }, { type: start.slice(1) }], `${start}${start.slice(1)}`, `a [**b**c](https://x.test/) d${start.slice(1)}`],
      [[{ select: [3, 4] }, press("b"), { select: [0, 0] }, { type: start }], `${start}${start}`, `${start}a [**b**c](https://x.test/) d`],
    ] as [Step[], string, string][]) {
      forgetRichEditor();
      clearComposerDrafts();
      const { host, shown } = setup("uncontrolled", "reused", start);
      const box = boxOf(host);
      box.focus();
      run(box, steps);
      expect(shown()).toBe(before);
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      await expect.poll(shown).toBe(expected);
    }
  });

  it("puts in the words of a paste only the editor can format at once, and their formats once it binds", async () => {
    for (const [html, text, query, formatted] of [
      ["<code>a`b</code>", "a`b", "code", "a`b"],
      ["<b>[x](https://x.test/)</b>", "[x](https://x.test/)", "strong", "[x](https://x.test/)"],
      ["<b>C++ and G++</b>", "C++ and G++", "strong", "C++ and G++"],
    ] as const) {
      forgetRichEditor();
      clearComposerDrafts();
      const { host, reports, shown } = setup("uncontrolled", "reused", "one ");
      const box = boxOf(host);
      box.focus();
      run(box, [{ select: [4, 4] }, paste(html, text)]);
      expect(bound(box)).toBe(false);
      expect(shown()).toBe(`one ${text}`);
      expect(reports).toEqual([["b", `one ${text}`]]);
      await expect.poll(() => bound(box)).toBe(true);
      await expect.poll(() => box.querySelector(query)?.textContent).toBe(formatted);
      expect(box.textContent).toBe(`one ${formatted}`);
    }
  });

  it("leaves alone the words typed after a paste of nothing, and the ones by a link whose words an earlier paste took", async () => {
    for (const [start, steps, expected] of [
      ["a [bc](https://x.test/) d", [{ select: [4, 4] }, paste("<b> </b>", ""), { type: "KEEP" }], "a [bKEEPc](https://x.test/) d"],
      ["", [paste("<code>a`b</code>", "a`b, and more"), { select: [9, 13] }, paste("<b>x</b>", "https://x.test/")], undefined],
    ] as [string, Step[], string | undefined][]) {
      forgetRichEditor();
      clearComposerDrafts();
      const { host, shown } = setup("uncontrolled", "reused", start);
      const box = boxOf(host);
      box.focus();
      run(box, steps);
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      if (expected !== undefined) expect(shown()).toBe(expected);
      else {
        expect(box.querySelector("code")!.textContent).toBe("a`b");
        expect(box.textContent).toBe("a`b");
      }
    }
  });

  it("puts a later edit only on the words a paste left the person, and on all of it where the paste's words stay", async () => {
    // Only the editor can write code that holds a backtick, so this paste waits. The clipboard's text goes in first, then the formatted words, which here are not the same ones.
    const other = paste("<code>a`b</code>", "XX`and more");
    for (const [start, steps, text, query, on] of [
      // A link over words the paste took has nothing left to go on.
      ["", [other, { select: [0, 2] }, paste("<b>x</b>", "https://x.test/")], "a`b", "a", ""],
      // Bold over some of them and the words beside them goes on those beside them.
      ["one two", [{ select: [4, 4] }, other, { select: [11, 18] }, press("b")], "one a`btwo", "strong", "two"],
      ["one two", [{ select: [4, 4] }, other, { select: [0, 6] }, press("b")], "one a`btwo", "strong", "one "],
      // Bold over the whole paste goes on what it became.
      ["one two", [{ select: [4, 4] }, other, { select: [4, 15] }, press("b")], "one a`btwo", "strong", "a`b"],
      // The same words with formats are still the person's.
      ["", [paste("<code>a`b</code>, c", "a`b, c"), { select: [5, 6] }, press("b")], "a`b, c", "strong", "c"],
    ] as [string, Step[], string, string, string][]) {
      forgetRichEditor();
      clearComposerDrafts();
      const { host } = setup("uncontrolled", "reused", start);
      const box = boxOf(host);
      box.focus();
      run(box, steps);
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      expect.soft(box.textContent).toBe(text);
      expect.soft([...box.querySelectorAll(query)].map((element) => element.textContent).join("")).toBe(on);
    }
  });

  it("puts a paste's formats on the words that took the place of a selection, and not on ones typed after them", async () => {
    const { host, shown } = setup("uncontrolled", "reused", "one two");
    const box = boxOf(host);
    box.focus();
    run(box, [{ select: [4, 7] }, paste("<code>a`b</code>", "a`b"), { type: "z" }]);
    expect(shown()).toBe("one a`bz");
    await expect.poll(() => bound(box)).toBe(true);
    await settle();
    expect(box.textContent).toBe("one a`bz");
    expect(box.querySelector("code")!.textContent).toBe("a`b");
  });

  for (const swap of swaps)
    it(`leaves the next conversation's draft alone when the app shows it as it hears of a paste, editor ${swap}`, async () => {
      const host = document.body.appendChild(document.createElement("div"));
      hosts.push(host);
      const root = createRoot(host);
      roots.push(root);
      const reports: Report[] = [];
      composerDrafts.set("c", C);
      const show = (conversation: string) =>
        flushSync(() =>
          root.render(
            <Composer
              key={swap === "remounted" ? conversation : undefined}
              label="Message"
              format="rich"
              name="message"
              onSend={() => {}}
              conversation={conversation}
              defaultValue=""
              onValueChange={(next) => {
                reports.push([conversation, next]);
                show("c");
              }}
            />,
          ),
        );
      show("b");
      const first = boxOf(host);
      first.focus();
      run(first, [paste("<code>a`b</code>", "a`b")]);
      expect(reports).toEqual([["b", "a`b"]]);
      const box = boxOf(host);
      expect(box === first).toBe(swap === "reused");
      expect(bound(box)).toBe(false);
      box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      expect(box.textContent).toBe(C);
      expect(host.querySelector<HTMLInputElement>('input[name="message"]')!.value).toBe(C);
      expect(reports).toEqual([["b", "a`b"]]);
    });

  it("puts nothing in a read-only box, before the editor binds or after", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() => root.render(<Composer label="Message" format="rich" onSend={() => {}} readOnly defaultValue="one two" />));
    const box = boxOf(host);
    box.focus();
    run(box, [{ select: [4, 7] }, paste("<code>a`b</code>", "a`b")]);
    expect(box.textContent).toBe("one two");
    box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await expect.poll(() => bound(box)).toBe(true);
    await settle();
    expect(box.textContent).toBe("one two");
  });

  it("keeps the words of such a paste in their own conversation when the person leaves before the editor binds", async () => {
    const harness = setup("uncontrolled", "reused", "");
    const box = boxOf(harness.host);
    box.focus();
    run(box, [paste("<code>a`b</code>", "a`b")]);
    await switchToC({ ...harness, box }, "reused");
    await expectB(harness as ReturnType<typeof captureInB>, "a`b", "uncontrolled");
  });

  it("shows the next conversation's own words when the app turned down the last change and both hold the same", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const show = (conversation: string) => flushSync(() => root.render(<Composer label="Message" format="rich" onSend={() => {}} conversation={conversation} value="same" />));
    show("a");
    const box = boxOf(host);
    box.focus();
    run(box, [{ select: [0, 4] }, press("b")]);
    show("c");
    expect(bound(box)).toBe(false);
    expect(box.value).toBe("same");
    await expect.poll(() => bound(box)).toBe(true);
    await settle();
    expect(box.value).toBe("same");
    expect(box.querySelector("strong")).toBeNull();
  });

  it("keeps the last words when the change itself makes the app replace the composer", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    function Leaves() {
      const [conversation, setConversation] = useState("b");
      return <Composer key={conversation} label="Message" format="rich" onSend={() => {}} conversation={conversation} defaultValue="" onValueChange={() => setConversation("c")} />;
    }
    flushSync(() => root.render(<Leaves />));
    const box = boxOf(host);
    box.focus();
    typeNative(box, "one");
    await expect.poll(() => composerDrafts.get("b")).toBe("one");
  });

  it("puts no list, quote or code block in, as the editor puts none", async () => {
    const editor = createRef<ComposerEditor>();
    const host = document.body.appendChild(document.createElement("div"));
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() => root.render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="one" editorRef={editor} />));
    const box = boxOf(host);
    box.focus();
    box.setSelectionRange(0, 3);
    editor.current!.format("bullets");
    expect(box.value).toBe("one");
    box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await expect.poll(() => bound(box)).toBe(true);
    editor.current!.format("bullets");
    await settle();
    expect(box.value).toBe("one");
  });

  it("keeps the words, and an edit made before the editor binds, under StrictMode", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() =>
      root.render(
        <StrictMode>
          <Composer label="Message" format="rich" name="message" onSend={() => {}} defaultValue="one two" />
        </StrictMode>,
      ),
    );
    const box = boxOf(host);
    box.focus();
    run(box, [{ select: [0, 3] }, press("b")]);
    await expect.poll(() => bound(box)).toBe(true);
    await settle();
    expect(host.querySelector<HTMLInputElement>('input[name="message"]')!.value).toBe("**one** two");
    expect(box.querySelector("strong")?.textContent).toBe("one");
    expect(box.textContent).toBe("one two");
    // The words stay selected, and the edit is still one to undo.
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 3]);
    await userEvent.keyboard(isApple() ? "{Meta>}z{/Meta}" : "{Control>}z{/Control}");
    await expect.poll(() => host.querySelector<HTMLInputElement>('input[name="message"]')!.value).toBe("one two");
  });

  it("keeps a whole paste selected, as the person had it, when the editor puts its formats on", async () => {
    // The second paste's own words are shorter than the text that stood in for it, and the third's are longer.
    for (const [pasted, text] of [
      [paste("<code>a`b</code>", "a`b"), "a`b"],
      [paste("<code>a`b</code>", "XX`and more"), "a`b"],
      [paste("<code>a`b and more</code>", "a`b"), "a`b and more"],
    ] as [Step, string][]) {
      forgetRichEditor();
      clearComposerDrafts();
      const { host } = setup("uncontrolled", "reused", "one two");
      const box = boxOf(host);
      box.focus();
      run(box, [{ select: [4, 4] }, pasted]);
      const end = box.selectionStart;
      run(box, [{ select: [4, end] }]);
      await expect.poll(() => bound(box)).toBe(true);
      await settle();
      expect.soft(box.textContent).toBe(`one ${text}two`);
      expect.soft([box.selectionStart, box.selectionEnd]).toEqual([4, 4 + text.length]);
    }
  });

  it("keeps the caret after a paste the editor puts in shorter than the words it took", async () => {
    const { host, shown } = setup("uncontrolled", "reused", "one  two");
    const box = boxOf(host);
    box.focus();
    run(box, [{ select: [4, 4] }, paste("<code>a`b</code>", "a`b, and more"), { select: [12, 12] }]);
    await expect.poll(() => bound(box)).toBe(true);
    await settle();
    expect(box.textContent).toBe("one a`b two");
    await userEvent.keyboard("z");
    await expect.poll(() => box.textContent).toBe("one a`bz two");
    expect(shown()).toContain(" two");
  });
});

const link = "a [bc](https://x.test/) d";
const undoKeys = isApple() ? "{Meta>}z{/Meta}" : "{Control>}z{/Control}";
const redoKeys = isApple() ? "{Meta>}{Shift>}z{/Shift}{/Meta}" : "{Control>}{Shift>}z{/Shift}{/Control}";
const strongs = (box: Element) => [...box.querySelectorAll("strong")].map((element) => element.textContent);

/** Has the editor bind to a box that no key has asked it for, without moving the person's focus. */
async function bind(box: HTMLElement) {
  expect(bound(box)).toBe(false);
  flushSync(() => box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  await expect.poll(() => bound(box)).toBe(true);
  await settle();
}

/** A box on this draft, focused, with these edits made before the editor binds. */
function early(start: string, steps: Step[], mode: Mode = "uncontrolled") {
  forgetRichEditor();
  clearComposerDrafts();
  const harness = setup(mode, "reused", start);
  const box = boxOf(harness.host);
  box.focus();
  run(box, steps);
  return { ...harness, box };
}

/** Draws a page of the test's own, and draws it again. */
function page(node: ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const show = (next: ReactNode) => flushSync(() => root.render(next));
  show(node);
  return { host, box: boxOf(host), show, shown: () => host.querySelector<HTMLInputElement>('input[name="message"]')!.value };
}

/** A button on the page, focused, as when the person has gone elsewhere. */
function elsewhere() {
  const button = document.body.appendChild(document.createElement("button"));
  hosts.push(button);
  button.focus();
  return button;
}

describe("Composer edits that wait for the rich editor", () => {
  const waits: { name: string; start?: string; steps: Step[]; then?: string; expected: string }[] = [
    { name: "past an escaped character", start: "a\\_b [cd](https://x.test/) e", steps: [{ select: [6, 7] }, press("b")], expected: "a_b [**c**d](https://x.test/) e" },
    { name: "past a list the editor puts a blank line before", start: "one\n- a [bc](https://x.test/) d", steps: [{ select: [9, 10] }, press("b")], expected: "one\n\n- a [**b**c](https://x.test/) d" },
    { name: "past a line break it leaves as it is", start: "one\ntwo [bc](https://x.test/) d", steps: [{ select: [9, 10] }, press("b")], expected: "one\ntwo [**b**c](https://x.test/) d" },
    { name: "with the selection gone elsewhere", steps: [{ select: [3, 4] }, press("b"), { select: [4, 5] }, press("i"), { select: [0, 0] }], expected: "a [**b**_c_](https://x.test/) d" },
    { name: "with words typed in bold before them", steps: [{ select: [3, 4] }, press("b"), { select: [0, 0] }, press("b"), { type: "z" }], expected: "**z**a [**b**c](https://x.test/) d" },
    { name: "for words typed at the caret, which go on in it", steps: [{ select: [4, 4] }, press("b"), { type: "z" }], then: "y", expected: "a [b**zy**c](https://x.test/) d" },
    { name: "for words not typed yet", steps: [{ select: [4, 4] }, press("b")], then: "z", expected: "a [b**z**c](https://x.test/) d" },
    { name: "beside words typed in another format", steps: [{ select: [4, 4] }, press("b"), { type: "z" }, { select: [3, 4] }, press("i")], expected: "a [_b_**z**c](https://x.test/) d" },
    { name: "whose words are typed over, leaving what comes next plain", steps: [{ select: [3, 4] }, press("b"), { type: "z" }], then: "y", expected: "a [zyc](https://x.test/) d" },
    { name: "as words typed on from bold ones, with the caret after them", start: "hello **world**", steps: [{ select: [15, 15] }, press("b"), { type: "s" }], then: "y", expected: "hello **worldsy**" },
    { name: "under a later format on its whole line", steps: [{ select: [3, 4] }, press("b"), { select: [0, 25] }, press("i")], expected: "_a_ [**_b_**_c_](https://x.test/) _d_" },
    { name: "as a pasted link that is then made bold with the words before it", start: "", steps: [paste('C++ guide: <a href="https://x.test/">docs</a>', "C++ guide: docs"), { select: [0, 15] }, press("b")], expected: "**C++ guide:** [**docs**](https://x.test/)" },
    { name: "with a letter typed among its words", steps: [{ select: [3, 4] }, press("b"), { select: [0, 25] }, press("i"), { select: [1, 1] }, { type: "x" }], expected: "_ax_ [**_b_**_c_](https://x.test/) _d_" },
    { name: "as a paste with a letter typed among its words, which stay as they are", start: "", steps: [paste('C++ guide: <a href="https://x.test/">docs</a>', "C++ guide: docs"), { select: [5, 5] }, { type: "x" }], expected: "C++ gxuide: docs" },
    { name: "beside pasted bold words that are typed on from later", start: "", steps: [paste("<b>x</b>")], then: "y", expected: "**x**y" },
    { name: "less a part it is taken off again", start: "see this [docs](https://x.test/) now", steps: [{ select: [0, 12] }, press("b"), { select: [4, 8] }, press("b")], expected: "**see** this [**do**cs](https://x.test/) now" },
    { name: "whose words are typed over, with a later format elsewhere", steps: [{ select: [3, 4] }, press("b"), { type: "z" }, { select: [0, 1] }, press("b")], expected: "**a** [zc](https://x.test/) d" },
    { name: "as an address pasted over a whole link", steps: [{ select: [2, 23] }, paste("<b>x</b>", "https://y.test/")], expected: "a [bc](https://y.test/) d" },
  ];
  for (const { name, start = link, steps, then, expected } of waits)
    it(`puts one ${name}`, async () => {
      const { box, shown } = early(start, steps);
      await bind(box);
      if (then) await userEvent.keyboard(then);
      await expect.poll(shown).toBe(expected);
    });

  it("drops a link asked for where the person no longer is, leaving the link they moved to", async () => {
    for (const [asked, now] of [
      [[0, 0], [3, 4]],
      [[0, 0], [0, 4]],
      [[0, 0], [4, 4]],
      [[4, 4], [3, 4]],
    ] as [number, number][][]) {
      const { box, shown } = early(link, [{ select: asked! }, press("k"), { select: now! }]);
      await bind(box);
      expect(shown()).toBe(link);
      expect(document.querySelector("[data-ouro-composer-link]")).toBeNull();
    }
  });

  it("puts a format asked for at a caret on nothing once the person has moved on, unless words were typed there", async () => {
    for (const now of [[0, 1], [3, 4], [4, 5], [0, 0]] as [number, number][]) {
      const { box, shown } = early(link, [{ select: [4, 4] }, press("b"), { select: now }]);
      await bind(box);
      expect(shown()).toBe(link);
    }
    const { box, shown } = early(link, [{ select: [4, 4] }, press("b"), { type: "z" }, { select: [0, 1] }]);
    await bind(box);
    expect(shown()).toBe("a [b**z**c](https://x.test/) d");
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 1]);
  });

  it("keeps a format on at the caret the person came back to, when another waits at a caret they left", async () => {
    const { box, shown } = early("a [bcd](https://x.test/) e", [{ select: [4, 4] }, press("b"), { select: [5, 5] }, press("i"), { select: [4, 4] }]);
    await bind(box);
    await userEvent.keyboard("z");
    await expect.poll(shown).toBe("a [b**z**cd](https://x.test/) e");
  });

  it("puts a format on all its words when some of them take another one first", async () => {
    const { box, shown } = early("a b [cd](https://x.test/) e", [{ select: [5, 6] }, press("b"), { select: [0, 27] }, press("i"), { select: [2, 3] }, press("b")]);
    await bind(box);
    await expect.poll(shown).toBe("_a **b** [**_c_**_d_](https://x.test/) _e_");
  });

  it("keeps italic it wrote when a letter is typed on from it, and leaves underscores a person typed", () => {
    for (const [start, steps, expected] of [
      ["hello", [{ select: [0, 5] }, press("i"), { select: [7, 7] }, { type: "s" }], "*hello*s"],
      ["", [paste("<i>x</i>"), { type: "y" }, press("z"), { type: "z" }], "*x*z"],
      ["", [{ type: "_x_" }, { type: "y" }], "_x_y"],
      ["", [paste("<b>x</b>"), { type: "y" }], "**x**y"],
    ] satisfies [string, Step[], string][]) {
      const { shown } = early(start, steps);
      expect(shown()).toBe(expected);
    }
  });

  it("gives way to a paste over its words", async () => {
    const { box, shown } = early(link, [{ select: [3, 4] }, press("b"), { select: [2, 23] }, paste("<i>z</i>", "z")]);
    expect(shown()).toBe("a _z_ d");
    await bind(box);
    expect(shown()).toBe("a _z_ d");
  });

  it("asks for a link on words that end in a backslash of their own", async () => {
    const { box } = early("c\\d", [{ select: [0, 2] }, press("k")]);
    await bind(box);
    await expect.poll(linkForm).not.toBeNull();
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 2]);
  });

  it("opens no link for a key sent to a box the person isn't in", async () => {
    const { box, shown } = early(link, []);
    elsewhere();
    run(box, [press("k")]);
    await bind(box);
    expect(shown()).toBe(link);
    expect(linkForm()).toBeNull();
  });

  it("keeps the words of a format selected", async () => {
    const { box } = early(link, [{ select: [3, 4] }, press("b")]);
    await bind(box);
    expect(strongs(box)).toEqual(["b"]);
    expect([box.selectionStart, box.selectionEnd]).toEqual([2, 3]);
  });

  it("keeps one on its words when the app puts more text before them", async () => {
    const { box, store, valueOfB } = early(link, [{ select: [3, 4] }, press("b")], "controlled");
    flushSync(() => store.set((all) => ({ ...all, b: `z${all.b}` })));
    await bind(box);
    await expect.poll(valueOfB).toBe("za [**b**c](https://x.test/) d");
  });

  it("keeps one on its words when something else changes the text of a box the person has left", async () => {
    const { box, shown } = early(link, [{ select: [3, 4] }, press("b")]);
    elsewhere();
    const words = document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode() as Text;
    words.insertData(0, "z");
    flushSync(() => box.dispatchEvent(new InputEvent("input", { bubbles: true })));
    expect(shown()).toBe(`z${link}`);
    await bind(box);
    await expect.poll(shown).toBe("za [**b**c](https://x.test/) d");
  });

  it("leaves the person where they went, for an edit on a selection and for a format at the caret", async () => {
    for (const [start, steps, expected] of [
      [link, [{ select: [3, 4] }, press("b")], "a [**b**c](https://x.test/) d"],
      ["", [press("b"), { type: "ab" }], "**ab**"],
      [link, [{ select: [4, 4] }, press("b"), { type: "z" }], "a [b**z**c](https://x.test/) d"],
      [link, [{ select: [4, 4] }, press("b")], link],
      ["a [bc](https://x.test/)", [{ select: [4, 5] }, press("b")], "a [b**c**](https://x.test/)"],
    ] as [string, Step[], string][]) {
      const { box, shown } = early(start, steps);
      const button = elsewhere();
      await bind(box);
      await expect.poll(shown).toBe(expected);
      expect(document.activeElement).toBe(button);
      expect(box.contains(getSelection()!.anchorNode) && !getSelection()!.isCollapsed).toBe(false);
    }
  });

  it("puts in code whose plain text is an address as code, and no link", async () => {
    const { box } = early("", [paste("<code>a`b</code>", "https://x.test/")]);
    await bind(box);
    expect(box.querySelector("code")?.textContent).toBe("a`b");
    expect(box.querySelector("a")).toBeNull();
    expect(box.textContent).toBe("a`b");
  });

  it("puts in at once the words of a paste that came with no plain text", () => {
    for (const [start, at, html, expected] of [
      ["", 0, "<p><b>a</b>c</p><p><code>b`c</code></p>", "ac\nb`c"],
      [link, 4, "<p>KEEP</p>", "a [bKEEPc](https://x.test/) d"],
    ] as const) {
      const { shown } = early(start, [{ select: [at, at] }, paste(html, "")]);
      expect(shown()).toBe(expected);
    }
  });

  it("keeps one through its page being hidden and shown again before the editor binds", async () => {
    const node = <Composer label="Message" format="rich" name="message" onSend={() => {}} conversation="b" defaultValue={link} />;
    const { box, show, shown } = page(<Activity mode="visible">{node}</Activity>);
    box.focus();
    run(box, [{ select: [3, 4] }, press("b")]);
    show(<Activity mode="hidden">{node}</Activity>);
    show(<Activity mode="visible">{node}</Activity>);
    await bind(box);
    await expect.poll(shown).toBe("a [**b**c](https://x.test/) d");
  });

  it("puts none in a box that is disabled or read-only by the time it is asked for", async () => {
    for (const locked of [{ disabled: true }, { readOnly: true }]) {
      forgetRichEditor();
      clearComposerDrafts();
      const editor = createRef<ComposerEditor>();
      const start = "https://x.test/ one";
      const node = (more: object) => <Composer label="Message" format="rich" name="message" onSend={() => {}} defaultValue={start} editorRef={editor} {...more} />;
      const { box, show } = page(node({}));
      box.focus();
      run(box, [{ select: [16, 19] }, press("b")]);
      expect(box.value).toBe("https://x.test/ **one**");
      run(box, [{ select: [0, 15] }]);
      show(node(locked));
      run(box, [press("k"), press("z")]);
      flushSync(() => editor.current!.format("bold"));
      expect(box.value).toBe("https://x.test/ **one**");
      await bind(box);
      expect(linkForm()).toBeNull();
      expect(box.querySelector("a")).toBeNull();
      expect(strongs(box)).toEqual(["one"]);
    }
  });

  it("changes nothing for a format an app asks for while the person is elsewhere", async () => {
    const editor = createRef<ComposerEditor>();
    const { box, shown } = page(<Composer label="Message" format="rich" name="message" onSend={() => {}} defaultValue="one two" editorRef={editor} />);
    flushSync(() => editor.current!.format("bold"));
    await bind(box);
    expect(shown()).toBe("one two");
    expect(strongs(box)).toEqual([]);
  });
});

describe("Composer formats turned on at the caret before the rich editor binds", () => {
  it("are gone from words the person took back", async () => {
    const { box, shown } = early("one two", [{ select: [0, 3] }, press("b"), { select: [11, 11] }, press("b"), { type: "x" }, press("z"), { type: "y" }]);
    expect(shown()).toBe("**one** twoy");
    await bind(box);
    expect(shown()).toBe("**one** twoy");
  });

  it("stay off once the caret or the selection has moved from the words", async () => {
    const moved = early("one", [{ select: [3, 3] }, press("b"), { type: "x" }, { select: [0, 0] }]);
    await bind(moved.box);
    await userEvent.keyboard("z");
    await expect.poll(moved.shown).toBe("zone**x**");

    const selected = early("abc", [{ select: [1, 1] }, press("b"), { type: "x" }, { select: [2, 3] }]);
    await bind(selected.box);
    run(selected.box, [press("b")]);
    await expect.poll(selected.shown).toBe("a**xb**c");
  });

  it("give way to words the app puts in", async () => {
    const { box, store } = early("", [press("b"), { type: "ab" }], "controlled");
    flushSync(() => store.set((all) => ({ ...all, b: "cd" })));
    expect(box.textContent).toBe("cd");
    await bind(box);
    expect(box.textContent).toBe("cd");
  });
});

describe("Composer undo around the rich editor's arrival", () => {
  it("takes the key only when there is an early edit to take back", () => {
    const keys: string[] = [];
    const outside = (event: KeyboardEvent) => void keys.push(`page ${event.key}`);
    const node = <Composer label="Message" format="rich" name="message" onSend={() => {}} defaultValue="one" onKeyDown={(event) => void keys.push(`app ${event.key}`)} />;
    const { box, shown } = page(node);
    const undo = () => {
      keys.length = 0;
      const event = new KeyboardEvent("keydown", { key: "z", code: "KeyZ", bubbles: true, cancelable: true, ...mod });
      flushSync(() => box.dispatchEvent(event));
      return event.defaultPrevented;
    };
    document.addEventListener("keydown", outside);
    try {
      box.focus();
      expect(undo()).toBe(false);
      expect(keys).toEqual(["app z", "page z"]);
      // Bold turned on with nothing typed, then a link asked for, leaves nothing to take back.
      run(box, [{ select: [3, 3] }, press("b"), press("k")]);
      expect(undo()).toBe(false);
      expect(keys).toEqual(["app z", "page z"]);
      run(box, [{ select: [0, 3] }, press("b")]);
      expect(shown()).toBe("**one**");
      expect(undo()).toBe(true);
      expect(keys).toEqual([]);
      expect(shown()).toBe("one");
    } finally {
      document.removeEventListener("keydown", outside);
    }
  });

  it("takes back an edit that waits before the ones made ahead of it", async () => {
    const { box, shown } = early(link, [{ select: [0, 1] }, press("b"), { select: [7, 8] }, press("b"), { select: [8, 9] }, press("i")]);
    const marked = "**a** [bc](https://x.test/) d";
    expect(shown()).toBe(marked);
    run(box, [press("z")]);
    expect(shown()).toBe(marked);
    await bind(box);
    await expect.poll(shown).toBe("**a** [**b**c](https://x.test/) d");

    const both = early(link, [{ select: [0, 1] }, press("b"), { select: [7, 8] }, press("b"), press("z")]);
    expect(both.shown()).toBe(marked);
    run(both.box, [press("z")]);
    expect(both.shown()).toBe(link);
    await bind(both.box);
    expect(both.shown()).toBe(link);
  });

  it("leaves an edit waiting as it takes back a later one elsewhere", async () => {
    const { box, shown } = early(link, [{ select: [3, 4] }, press("b"), { select: [0, 1] }, press("b")]);
    expect(shown()).toBe("**a** [bc](https://x.test/) d");
    run(box, [press("z")]);
    expect(shown()).toBe(link);
    await bind(box);
    await expect.poll(shown).toBe("a [**b**c](https://x.test/) d");
  });

  it("takes the key for an edit that waits, but not one whose words have changed since", async () => {
    const undo = (box: Box) => {
      const event = new KeyboardEvent("keydown", { key: "z", code: "KeyZ", bubbles: true, cancelable: true, ...mod });
      flushSync(() => box.dispatchEvent(event));
      return event.defaultPrevented;
    };
    const { box, shown } = early(link, [{ select: [3, 4] }, press("b")]);
    expect(undo(box)).toBe(true);
    expect(undo(box)).toBe(false);
    await bind(box);
    expect(shown()).toBe(link);

    // The words typed since are the last thing done, and the browser's own to take back.
    const after = early(link, [{ select: [3, 4] }, press("b"), { select: [0, 0] }, { type: "x" }]);
    expect(undo(after.box)).toBe(false);

    const over = early(link, [{ select: [3, 4] }, press("b"), { type: "x" }]);
    flushSync(() => document.execCommand("undo"));
    expect(over.shown()).toBe(link);
    expect(undo(over.box)).toBe(false);
  });

  it("goes back and forward over an early edit with its lines as they were", async () => {
    const { box, shown } = early("one\ntwo\n\nthree", [{ select: [0, 3] }, press("b")]);
    await bind(box);
    for (const [keys, expected] of [
      [undoKeys, "one\ntwo\n\nthree"],
      [redoKeys, "**one**\ntwo\n\nthree"],
    ] as const) {
      await userEvent.keyboard(keys);
      await expect.poll(shown).toBe(expected);
      expect(box.value).toBe("one\ntwo\n\nthree");
    }
  });

  it("has nothing to take back once the page has been hidden and shown", async () => {
    const node = <Composer label="Message" format="rich" name="message" onSend={() => {}} conversation="b" defaultValue="one two" />;
    const { box, show, shown } = page(<Activity mode="visible">{node}</Activity>);
    box.focus();
    run(box, [{ select: [0, 3] }, press("b")]);
    await bind(box);
    show(<Activity mode="hidden">{node}</Activity>);
    show(<Activity mode="visible">{node}</Activity>);
    await settle();
    box.focus();
    await userEvent.keyboard(undoKeys);
    await settle();
    expect(shown()).toBe("**one** two");
    expect(strongs(box)).toEqual(["one"]);
  });
});

it("leaves a box the person isn't in out of focus as the editor binds under StrictMode", async () => {
  const { box } = page(
    <StrictMode>
      <Composer label="Message" format="rich" name="message" onSend={() => {}} defaultValue="one two" />
    </StrictMode>,
  );
  const button = elsewhere();
  await bind(box);
  expect(document.activeElement).toBe(button);
  expect(box.textContent).toBe("one two");
});

it("shows the next conversation's marks as formats in a box the editor has bound to", async () => {
  const { host, show } = setup("uncontrolled", "reused", "one");
  composerDrafts.set("c", "**x**");
  const box = boxOf(host);
  await bind(box);
  show("c");
  // At once, with no frame of the marks as text.
  expect(box.textContent).not.toBe("**x**");
  await settle();
  expect(strongs(box)).toEqual(["x"]);
  expect(box.textContent).toBe("x");
});

it("takes bold off a bold line whose selection runs to the start of the next one", async () => {
  const { box, shown } = early("**one**\ntwo", []);
  await bind(box);
  run(box, [{ select: [0, 4] }, press("b")]);
  await expect.poll(shown).toBe("one\ntwo");
});
