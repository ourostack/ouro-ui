import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { OtpField } from "@/registry/ouro/components/ouro/otp-field/otp-field";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// A field's editor keeps its whole line, so the descenders of g, j, p, q and y are drawn, not cut flat at the baseline by a
// text trim. A button's label stays trimmed. Repository-only: it spans the theme and the components.

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

async function mount(node: React.ReactNode): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  await act(async () => createRoot(host).render(node));
  return host;
}

function trimOf(element: Element): string {
  const style = getComputedStyle(element) as CSSStyleDeclaration & { textBoxTrim?: string };
  return style.getPropertyValue("text-box-trim") || style.textBoxTrim || "none";
}

function bare(part: string): HTMLInputElement {
  const input = document.createElement("input");
  input.dataset.ouroPart = part;
  input.value = "Juniper quickly";
  document.body.append(input);
  hosts.push(input);
  return input;
}

describe("a field's descenders", () => {
  it("are not trimmed on a TextField's input", async () => {
    const host = await mount(<TextField label="Name" defaultValue="Juniper quickly" />);
    expect(trimOf(host.querySelector("input")!)).toBe("none");
  });

  it("are not trimmed on an OtpField's slot", async () => {
    const host = await mount(<OtpField label="Code" length={4} />);
    const slot = host.querySelector<HTMLInputElement>('input[data-ouro-part="slot"]')!;
    expect(trimOf(slot)).toBe("none");
  });

  it.each(["input", "control", "slot"])("are not trimmed on an input marked %s, as a search input is", (part) => {
    expect(trimOf(bare(part))).toBe("none");
  });

  it("keep a button label trimmed to its cap height", () => {
    const label = document.createElement("span");
    label.dataset.slot = "button-label";
    document.body.append(label);
    hosts.push(label);
    expect(CSS.supports("text-box", "trim-both cap alphabetic") ? trimOf(label) : "trim-both").toBe("trim-both");
  });
});
