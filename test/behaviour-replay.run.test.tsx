import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Dialog, type DialogOpenChangeReason } from "@/registry/ouro/components/ouro/dialog/dialog";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { replayLine, replayProblems, type BehaviourCase, type ReplayTarget, type StepObservation } from "./fixtures/behaviour/ouro-replay.mts";
import buttonSpec from "./fixtures/behaviour/button.spec.json";
import dialogSpec from "./fixtures/behaviour/dialog.spec.json";
import selectSpec from "./fixtures/behaviour/select.spec.json";
import switchSpec from "./fixtures/behaviour/switch.spec.json";

// Core's behaviour cases, replayed against Ouro HX for web.

interface SpecCase {
  id: string;
  props: Record<string, unknown>;
  slots?: Record<string, string>;
  agent: { name: string };
}
interface Spec {
  name?: string;
  cases: SpecCase[];
  behaviour: BehaviourCase[];
}
type Fire = StepObservation["fires"][number];

const specs: Array<[string, Spec]> = [
  ["button", buttonSpec as unknown as Spec],
  ["switch", switchSpec as unknown as Spec],
  ["select", selectSpec as unknown as Spec],
  ["dialog", dialogSpec as unknown as Spec],
];

// Core's roles are the platform-neutral ones: web's switch is a checkbox there, its select trigger a button.
const coreRole: Record<string, string> = { switch: "checkbox", combobox: "button", button: "button", option: "option" };
const webRole: Record<string, string> = { checkbox: "switch", button: "button" };

const candidates = 'button,[role="switch"],[role="combobox"],[role="option"],[data-replay-slot]';

// Dialog's own reasons, in core's names; assistive technology's dismiss arrives as Escape.
const closeReason: Partial<Record<DialogOpenChangeReason, string>> = { "escape-key": "escape", "close-press": "close-button", "outside-press": "outside-press" };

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

function subject(spec: string, c: SpecCase, fire: (fire: Fire) => void, opener = ""): ReactNode {
  if (spec === "dialog") return <DialogSubject c={c} opener={opener} fire={fire} />;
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
  if (spec === "dialog") {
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

describe.each(specs)("behaviour %s", (specName, spec) => {
  it.each(spec.behaviour.map((c) => [c.id, c] as const))("%s", async (_id, behaviour) => {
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
      if (behaviour.start.focus) find(asTarget(behaviour.start.focus)).focus();
      const observed: StepObservation[] = [];
      for (const step of behaviour.steps) {
        fires.length = 0;
        const before = document.activeElement;
        origin = null;
        const when = step.input as { origin: string; key?: string; press?: Target | "outside"; dismiss?: true };
        if (when.dismiss) await userEvent.keyboard("{Escape}");
        else if (when.press === "outside") await userEvent.click(document.body, { position: { x: 5, y: 5 } });
        else if (when.key) await userEvent.keyboard(when.key === "Space" ? " " : when.key.replace(/^Shift\+(.+)$/, "{Shift>}{$1}{/Shift}").replace(/^(\w+)$/, "{$1}"));
        else if (when.origin === "pointer") await userEvent.click(find(asTarget(when.press)));
        else await act(async () => find(asTarget(when.press)).click());
        await settle();
        observed.push(observe(specName, [...fires], before));
      }
      const problems = replayProblems(behaviour, observed);
      await commands.behaviourLine(replayLine(specName, behaviour.id, problems));
      expect(problems).toEqual([]);
    } finally {
      document.removeEventListener("keydown", byKey, true);
      document.removeEventListener("pointerdown", byPointer, true);
    }
  });
});
