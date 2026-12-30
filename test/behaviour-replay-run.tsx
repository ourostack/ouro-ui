import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Dialog, type DialogOpenChangeReason } from "@/registry/ouro/components/ouro/dialog/dialog";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Sheet, type SheetOpenChangeReason } from "@/registry/ouro/components/ouro/sheet/sheet";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { replayLine, replayProblems, type BehaviourCase, type ReplayTarget, type StepObservation } from "./fixtures/behaviour/ouro-replay.mts";

// Replays one of core's behaviour cases against Ouro HX for web, for behaviour-replay.run.test.tsx and, with a finger, behaviour-replay.run.touch.test.tsx.

interface SpecCase {
  id: string;
  props: Record<string, unknown>;
  slots?: Record<string, string>;
  agent: { name: string };
}
export interface Spec {
  name?: string;
  cases: SpecCase[];
  behaviour: BehaviourCase[];
}
type Fire = StepObservation["fires"][number];

// Core's roles are the platform-neutral ones: web's switch is a checkbox there, its select trigger a button.
const coreRole: Record<string, string> = { switch: "checkbox", combobox: "button", button: "button", option: "option" };
const webRole: Record<string, string> = { checkbox: "switch", button: "button" };

const candidates = 'button,[role="switch"],[role="combobox"],[role="option"],[data-replay-slot]';

// Dialog's and Sheet's own reasons, in core's names; assistive technology's dismiss arrives as Escape.
const closeReason: Partial<Record<DialogOpenChangeReason | SheetOpenChangeReason, string>> = { "escape-key": "escape", "close-press": "close-button", "outside-press": "outside-press", swipe: "drag" };

function accessibleName(element: Element): string {
  const labelledby = element.getAttribute("aria-labelledby");
  const text = labelledby
    ? labelledby.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ")
    : (element.getAttribute("aria-label") ?? (element as HTMLInputElement).labels?.[0]?.textContent ?? element.textContent ?? "");
  const required = element.getAttribute("aria-required") === "true";
  return `${text.trim()}${required ? ", required" : ""}`;
}

function roleOf(element: Element): string {
  return coreRole[element.getAttribute("role") ?? element.tagName.toLowerCase()] ?? "";
}

/** Sheet's own scrolling body, which is its `content` slot. */
const sheetBody = () => document.querySelector<HTMLElement>("[data-ouro-sheet-content]");

type Target = { role?: string; slot?: string; name?: string };
const asTarget = (target: unknown) => target as Target;

function find(target: Target): HTMLElement {
  const wanted = target.slot ? "option" : target.role!;
  const matches = [...document.querySelectorAll<HTMLElement>(candidates)].filter(
    (el) => (target.slot === "content" || target.slot === "footer" ? el.dataset.replaySlot === target.slot : roleOf(el) === wanted) && (target.name === undefined || accessibleName(el) === target.name || el.textContent?.trim() === target.name),
  );
  if (matches.length !== 1) throw new Error(`${matches.length} elements match ${JSON.stringify(target)}; the replay needs exactly one (web role ${webRole[wanted] ?? wanted}).`);
  return matches[0]!;
}

function targetOf(element: Element | null): ReplayTarget | null {
  if (!element) return null;
  if (sheetBody()?.contains(element)) return { slot: "content" } as ReplayTarget;
  const slot = (element as HTMLElement).dataset.replaySlot;
  if (slot) return { slot } as ReplayTarget;
  const active = element.getAttribute("aria-activedescendant");
  const real = (active && document.getElementById(active)) || element;
  if (roleOf(real) === "option") return ({ slot: "options", name: real.textContent!.trim() } as ReplayTarget);
  const role = roleOf(real);
  return role ? { role, name: accessibleName(real) } as ReplayTarget : null;
}

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

function DialogSubject({ c, opener, fire }: { c: SpecCase; opener: string; fire: (fire: Fire) => void }) {
  const [open, setOpen] = useState(false);
  const props = c.props as { title: string; description?: string; hideTitle?: boolean; closeLabel?: string };
  return (
    <>
      <Button onClick={() => setOpen(true)}>{opener}</Button>
      <Dialog
        {...props}
        presentation="dialog"
        open={open}
        onOpenChange={(next, reason) => {
          setOpen(next);
          if (!next) fire({ event: "close", reason: closeReason[reason!]! } as Fire);
        }}
        footer={c.slots?.footer ? <Button data-replay-slot="footer">{c.slots.footer}</Button> : undefined}
      >
        {c.slots?.content ? <input aria-label={c.slots.content} data-replay-slot="content" /> : "Body"}
      </Dialog>
    </>
  );
}

/** Core's Sheet case: a plain 44px button for each name in the content, straight in the sheet's own scrolling body. */
function SheetSubject({ c, opener, fire }: { c: SpecCase; opener: string | undefined; fire: (fire: Fire) => void }) {
  const [open, setOpen] = useState(opener === undefined);
  return (
    <>
      {opener !== undefined && <Button onClick={() => setOpen(true)}>{opener}</Button>}
      <Sheet
        {...(c.props as { title: string; side: "bottom" })}
        open={open}
        onOpenChange={(next, reason) => {
          setOpen(next);
          if (!next) fire({ event: "close", reason: closeReason[reason!]! } as Fire);
        }}
      >
        {c.slots!.content!.split(", ").map((name) => (
          <button key={name} type="button" style={{ display: "block", boxSizing: "border-box", width: "100%", height: 44, margin: 0 }}>
            {name}
          </button>
        ))}
      </Sheet>
    </>
  );
}

const BODY_HEIGHT = 240;

/** Limits an open sheet's height until its body shows core's 240px of the list, at its top, with rows still below. */
async function fitSheet() {
  const body = sheetBody();
  if (!body) return;
  const popup = body.closest<HTMLElement>('[data-ouro="sheet"]')!;
  popup.style.maxHeight = `${popup.offsetHeight - body.clientHeight + BODY_HEIGHT}px`;
  await settle();
  expect({ shown: body.clientHeight, scrollTop: body.scrollTop, rowsBelow: body.scrollHeight > BODY_HEIGHT }).toEqual({ shown: BODY_HEIGHT, scrollTop: 0, rowsBelow: true });
}

interface Drag {
  target: Target;
  direction: "down";
  distance: number;
  durationMs: number;
  scroll: "top";
}

/** Core's drag, by a finger: down the middle of the body's visible height, in equal moves, let go at once. */
async function drag(input: Drag) {
  expect({ slot: input.target.slot, direction: input.direction, scroll: input.scroll }).toEqual({ slot: "content", direction: "down", scroll: "top" });
  const body = sheetBody()!;
  const rect = body.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const from = rect.top + (rect.height * (1 - input.distance)) / 2;
  expect(body.contains(document.elementFromPoint(x, from)), "the finger lands in the sheet's body").toBe(true);
  await commands.touchDrag({ from: [x, from], to: [x, from + rect.height * input.distance], steps: 10, durationMs: input.durationMs });
}

function subject(spec: string, c: SpecCase, fire: (fire: Fire) => void, opener?: string): ReactNode {
  if (spec === "dialog") return <DialogSubject c={c} opener={opener ?? ""} fire={fire} />;
  if (spec === "sheet") return <SheetSubject c={c} opener={opener} fire={fire} />;
  if (spec === "switch") {
    const { checked, ...rest } = c.props as { checked?: boolean };
    return <Switch {...(rest as { label: string })} defaultChecked={checked ?? false} onCheckedChange={(value) => fire({ event: "change", value })} />;
  }
  const { value, ...rest } = c.props as { value?: string };
  const options = (c.slots!.options ?? "").split(", ").map((text) => ({ value: text.toLowerCase(), label: text }));
  return <Select {...(rest as { label: string })} options={options} defaultValue={value ?? null} onValueChange={(next) => fire({ event: "change", value: next ?? "" })} />;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  // Base UI keeps a closing popup (data-ending-style) mounted until its transition ends and then unmounts it and
  // returns focus in a subsequent React commit; waiting for getAnimations() alone can read activeElement on the
  // option inside the closing popup before that commit lands (#6466).
  await expect
    .poll(() => document.getAnimations().length === 0 && document.querySelector("[data-starting-style], [data-ending-style]") === null)
    .toBe(true);
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  });
}

function observe(spec: string, fires: Fire[], before: Element | null): StepObservation {
  const state: StepObservation["state"] = {};
  if (spec === "switch") state.checked = document.querySelector('[role="switch"]')!.getAttribute("aria-checked") === "true";
  if (spec === "select") {
    const trigger = document.querySelector('[role="combobox"]')!;
    state.expanded = trigger.getAttribute("aria-expanded") === "true";
    const placeholder = (trigger as HTMLElement).dataset.placeholder !== undefined;
    if (!placeholder) state.value = trigger.textContent!.trim();
  }
  const announce: string[] = [];
  if (spec === "dialog" || spec === "sheet") {
    const dialog = document.querySelector('[role="dialog"]');
    state.open = dialog !== null;
    if (dialog?.contains(document.activeElement) && !dialog.contains(before)) {
      for (const attribute of ["aria-labelledby", "aria-describedby"]) {
        const ids = dialog.getAttribute(attribute);
        if (ids) announce.push(ids.split(/\s+/).map((id) => document.getElementById(id)!.textContent!.trim()).join(" "));
      }
    }
  }
  return { state, fires, focus: targetOf(document.activeElement), announce };
}

/** Replays one case, prints its line for the cross-kit grid and fails on what differs. */
export async function replay(specName: string, spec: Spec, behaviour: BehaviourCase) {
  const c = spec.cases.find((entry) => entry.id === behaviour.start.case)!;
  const fires: Fire[] = [];
  const host = document.createElement("div");
  host.style.padding = "24px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  let origin: "keyboard" | "pointer" | null = null;
  const byKey = () => (origin = "keyboard");
  const byPointer = () => (origin = "pointer");
  document.addEventListener("keydown", byKey, true);
  document.addEventListener("pointerdown", byPointer, true);
  try {
    await act(async () =>
      root.render(
        specName === "button" ? (
          <Button onClick={(event) => fires.push({ event: "press", origin: origin ?? (event.detail === 0 ? "assistive-technology" : "pointer") })}>
            {c.agent.name}
          </Button>
        ) : (
          subject(specName, c, (fire) => fires.push(fire), (behaviour.start.opener as Target | undefined)?.name)
        ),
      ),
    );
    if (specName === "dialog") await page.viewport(1280, 844);
    if (specName === "sheet") {
      await settle();
      await fitSheet();
    }
    if (behaviour.start.focus) find(asTarget(behaviour.start.focus)).focus();
    const observed: StepObservation[] = [];
    for (const step of behaviour.steps) {
      fires.length = 0;
      const before = document.activeElement;
      origin = null;
      const when = step.input as { origin: string; key?: string; press?: Target | "outside"; dismiss?: true; drag?: Drag };
      if (when.drag) await drag(when.drag);
      else if (when.dismiss) await userEvent.keyboard("{Escape}");
      else if (when.press === "outside") await userEvent.click(document.body, { position: { x: 5, y: 5 } });
      else if (when.key) await userEvent.keyboard(when.key === "Space" ? " " : when.key.replace(/^Shift\+(.+)$/, "{Shift>}{$1}{/Shift}").replace(/^(\w+)$/, "{$1}"));
      else if (when.origin === "pointer") await userEvent.click(find(asTarget(when.press)));
      else await act(async () => find(asTarget(when.press)).click());
      await settle();
      if (specName === "sheet") await fitSheet();
      observed.push(observe(specName, [...fires], before));
    }
    const problems = replayProblems(behaviour, observed);
    await commands.behaviourLine(replayLine(specName, behaviour.id, problems));
    expect(problems).toEqual([]);
  } finally {
    document.removeEventListener("keydown", byKey, true);
    document.removeEventListener("pointerdown", byPointer, true);
  }
}

/** Whether a case needs a finger, which only the `ouro-touch` project has. */
export const needsFinger = (behaviour: BehaviourCase) => behaviour.steps.some((step) => "drag" in step.input);
