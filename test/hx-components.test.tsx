import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Sidebar, type SidebarSection } from "@/registry/ouro/components/ouro/sidebar/sidebar";
import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { Tabs } from "@/registry/ouro/components/ouro/tabs/tabs";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import buttonSpec from "./fixtures/hx-components/button.spec.json";
import checkboxSpec from "./fixtures/hx-components/checkbox.spec.json";
import sidebarSpec from "./fixtures/hx-components/sidebar.spec.json";
import switchSpec from "./fixtures/hx-components/switch.spec.json";
import tabsSpec from "./fixtures/hx-components/tabs.spec.json";
import textFieldSpec from "./fixtures/hx-components/text-field.spec.json";

interface Stop {
  role?: string;
  name?: string;
  slot?: string;
}
interface Case {
  id: string;
  props: Record<string, unknown>;
  slots?: Record<string, string>;
  agent: { name?: string };
  focusOrder?: Stop[];
}
interface Spec {
  name: string;
  cases: Case[];
}

const split = (text: string) => text.split(";").map((part) => part.trim());

const renderers: Record<string, (c: Case) => ReactNode> = {
  button: (c) => (
    <Button tone={c.props.tone as "primary"} variant={c.props.variant as "soft"} onClick={() => {}}>
      {String(c.props.label ?? c.agent.name)}
    </Button>
  ),
  tabs: (c) => {
    const items = split(c.slots!.items!).map((entry) => {
      const label = entry.replace(/\s*\(disabled\)$/, "");
      return {
        value: label === "Ingredients" ? "ingredients" : label.toLowerCase(),
        label,
        disabled: entry.endsWith("(disabled)") || undefined,
        content: c.slots!.panel ? <span data-slot="panel">{c.slots!.panel}</span> : undefined,
      };
    });
    return <Tabs label={String(c.props.label)} value={String(c.props.value)} orientation={c.props.orientation as "vertical"} items={items} />;
  },
  checkbox: (c) => (
    <Checkbox label={String(c.props.label)} required={c.props.required === true} indeterminate={c.props.indeterminate === true} checked={false} onCheckedChange={() => {}} />
  ),
  switch: (c) => (
    <Switch
      label={String(c.props.label)}
      description={c.props.description as string | undefined}
      required={c.props.required === true}
      defaultChecked={c.props.checked === true}
    />
  ),
  "text-field": (c) => (
    <TextField
      label={String(c.props.label)}
      type={c.props.type as "email" | undefined}
      required={c.props.required === true}
      description={c.props.description as string | undefined}
      error={c.props.error as string | undefined}
      defaultValue={c.props.value as string | undefined}
    />
  ),
  sidebar: (c) => {
    const button = (entry: string) => {
      const badge = /^(.*) \(badge (\d+)\)$/.exec(entry);
      return { label: badge ? badge[1]! : entry, badge: badge?.[2], onClick: () => {} };
    };
    const sections: SidebarSection[] = split(c.slots!.sections!).map((entry) => {
      const labelled = /^([^:]+): (.*)$/.exec(entry);
      return labelled ? { label: labelled[1]!, items: [button(labelled[2]!)] } : { items: [button(entry)] };
    });
    return (
      <Sidebar
        label={String(c.props.label)}
        sections={sections}
        collapsible={false}
        collapsed={c.props.collapsed === true ? true : undefined}
        header={c.slots!.header ? <a href="#top" data-slot="header">{c.slots!.header}</a> : undefined}
      />
    );
  },
};

const specs: Record<string, Spec> = { button: buttonSpec as Spec, sidebar: sidebarSpec as Spec, tabs: tabsSpec as Spec,
  checkbox: checkboxSpec as Spec,
  switch: switchSpec as Spec,
  "text-field": textFieldSpec as Spec,
};

/** The components whose cases this file renders. Add a component here with its renderer, never skip one. */
const covered = ["button", "sidebar", "tabs", "checkbox", "switch", "text-field"];

/** Cases web does not match yet, each with its issue. The test fails if one starts to pass, so the entry goes. */
const divergent: Record<string, string> = { "tabs/vertical-with-disabled": "ourostack/ouro-ui#6309" };

const roots: Root[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.replaceChildren();
});

function nameOf(element: Element): string {
  const labelledby = element.getAttribute("aria-labelledby");
  if (labelledby) return labelledby.split(/\s+/).map((id) => nameOf(document.getElementById(id)!)).join(" ").replace(/\s+/g, " ").trim();
  const labels = (element as HTMLInputElement).labels;
  if (labels?.length && !element.getAttribute("aria-label")) return nameOf(labels[0]!);
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll("[aria-hidden='true']").forEach((hidden) => hidden.remove());
  return (element.getAttribute("aria-label") ?? clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** core's names end ", required"; web states it with aria-required and keeps the label text alone as the name (AGENTS.md: required marker). */
function webStop(stop: Stop, element?: Element): Stop {
  if (!stop.name?.endsWith(", required")) return stop;
  if (element) {
    const required = element.getAttribute("aria-required") === "true" || (element as HTMLInputElement).required === true;
    expect(required, `${stop.name}: the control is marked required`).toBe(true);
  }
  return { ...stop, name: stop.name.slice(0, -", required".length) };
}

function describeStop(element: Element, expected: Stop): Stop {
  if (expected.slot) return { slot: element.closest('[role="tabpanel"]') ? "panel" : (element.closest("[data-slot]")?.getAttribute("data-slot") ?? "none") };
  const role = element.getAttribute("role") ?? (element.tagName === "INPUT" ? (["checkbox", "radio"].includes((element as HTMLInputElement).type) ? (element as HTMLInputElement).type : "textbox") : undefined) ?? (element.tagName === "A" ? "link" : "button");
  const mapped = role === "tab" ? "button" : role === "switch" ? "checkbox" : role;
  return { role: mapped, name: nameOf(element) };
}

describe("core's HX component cases", () => {
  it("renders every covered component and no spec outside the list", () => {
    expect(Object.keys(renderers).sort()).toEqual([...covered].sort());
    for (const name of covered) {
      expect(specs[name]!.cases.length, `${name} has cases`).toBeGreaterThan(0);
      expect(specs[name]!.cases.every((c) => c.focusOrder?.length), `${name} cases carry a focusOrder`).toBe(true);
    }
  });

  for (const name of covered) {
    for (const c of specs[name]!.cases) {
      const issue = divergent[`${name}/${c.id}`];
      it(`${name}/${c.id} takes focus in the order core declares, forwards and back`, async () => {
        await page.viewport(1024, 800);
        const host = document.createElement("div");
        const before = document.createElement("button");
        const after = document.createElement("button");
        document.body.append(before, host, after);
        const root = createRoot(host);
        roots.push(root);
        await act(async () => root.render(renderers[name]!(c)));

        const walk = async () => {
        const expected = c.focusOrder!;
        before.focus();
        const forward: Stop[] = [];
        for (const stop of expected) {
          await pressTab();
          expect(host.contains(document.activeElement), `${c.id}: a stop for ${JSON.stringify(stop)} inside the component, got ${document.activeElement?.outerHTML.slice(0, 160)}`).toBe(true);
          webStop(stop, document.activeElement!);
          forward.push(describeStop(document.activeElement!, stop));
        }
        expect(JSON.stringify(forward)).toEqual(JSON.stringify(expected.map((stop) => (stop.slot ? { slot: stop.slot } : webStop(stop)))));
        await pressTab();
        expect(document.activeElement).toBe(after);

        await pressTab({ shift: true });
        for (const stop of [...expected].reverse()) {
          expect(describeStop(document.activeElement!, stop)).toEqual(stop.slot ? { slot: stop.slot } : webStop(stop));
          await pressTab({ shift: true });
        }
        expect(document.activeElement).toBe(before);
        };
        if (issue) await expect(walk(), `${issue} is fixed: remove ${name}/${c.id} from divergent`).rejects.toThrow();
        else await walk();
      });
    }
  }

  it("button: Enter and Space press it", async () => {
    const onClick = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Button onClick={onClick}>Add to list</Button>));
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});
