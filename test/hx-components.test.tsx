import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Sidebar, type SidebarSection } from "@/registry/ouro/components/ouro/sidebar/sidebar";
import { Tabs } from "@/registry/ouro/components/ouro/tabs/tabs";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import buttonSpec from "./fixtures/hx-components/button.spec.json";
import sidebarSpec from "./fixtures/hx-components/sidebar.spec.json";
import tabsSpec from "./fixtures/hx-components/tabs.spec.json";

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

const specs: Record<string, Spec> = { button: buttonSpec as Spec, sidebar: sidebarSpec as Spec, tabs: tabsSpec as Spec };

/** The components whose cases this file renders. Add a component here with its renderer, never skip one. */
const covered = ["button", "sidebar", "tabs"];

/** Cases web does not match yet, each with its issue. The test fails if one starts to pass, so the entry goes. */
const divergent: Record<string, string> = { "tabs/vertical-with-disabled": "ourostack/ouro-ui#6309" };

const roots: Root[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.replaceChildren();
});

function nameOf(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll("[aria-hidden='true']").forEach((hidden) => hidden.remove());
  return (element.getAttribute("aria-label") ?? clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

function describeStop(element: Element, expected: Stop): Stop {
  if (expected.slot) return { slot: element.closest('[role="tabpanel"]') ? "panel" : (element.closest("[data-slot]")?.getAttribute("data-slot") ?? "none") };
  const role = element.getAttribute("role") ?? (element.tagName === "A" ? "link" : "button");
  return { role: role === "tab" ? "button" : role, name: nameOf(element) };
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
          forward.push(describeStop(document.activeElement!, stop));
        }
        expect(JSON.stringify(forward)).toEqual(JSON.stringify(expected.map((stop) => (stop.slot ? { slot: stop.slot } : stop))));
        await pressTab();
        expect(document.activeElement).toBe(after);

        await pressTab({ shift: true });
        for (const stop of [...expected].reverse()) {
          expect(describeStop(document.activeElement!, stop)).toEqual(stop.slot ? { slot: stop.slot } : stop);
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
