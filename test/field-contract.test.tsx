import { useState, type FormEvent, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { DatePicker } from "@/registry/ouro/components/ouro/calendar/date-picker";
import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";
import { CheckboxGroup } from "@/registry/ouro/components/ouro/checkbox/checkbox-group";
import { ChoiceCard } from "@/registry/ouro/components/ouro/choice-card/choice-card";
import { ColorField } from "@/registry/ouro/components/ouro/color-field/color-field";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";
import { Field } from "@/registry/ouro/components/ouro/field/field";
import { FileField } from "@/registry/ouro/components/ouro/file-field/file-field";
import { Form, type FormErrors } from "@/registry/ouro/components/ouro/form/form";
import { ImageField } from "@/registry/ouro/components/ouro/image-field/image-field";
import { NumberField } from "@/registry/ouro/components/ouro/number-field/number-field";
import { OtpField } from "@/registry/ouro/components/ouro/otp-field/otp-field";
import { RadioGroup } from "@/registry/ouro/components/ouro/radio-group/radio-group";
import { NativeSelect } from "@/registry/ouro/components/ouro/select/native-select";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Slider } from "@/registry/ouro/components/ouro/slider/slider";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextArea } from "@/registry/ouro/components/ouro/text-field/text-area";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Every control on the Field contract, under the rule that errors are display-only: an error
// shows and marks the control, but never blocks a submit; the browser's constraints still do.
// Repository-only: it spans several items, so no single item ships it.

const roots: Root[] = [];
const nodes: Element[] = [];
async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return host;
}
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
});

const save = () => page.getByRole("button", { name: "Save" });

const controls: [string, (error?: string) => ReactNode, string][] = [
  ["TextField", (error) => <TextField label="X" name="x" defaultValue="a" error={error} />, "input[name=x]"],
  ["TextArea", (error) => <TextArea label="X" name="x" defaultValue="a" error={error} />, "textarea"],
  ["OtpField", (error) => <OtpField label="X" name="x" length={4} defaultValue="1234" error={error} />, '[data-ouro="otp-field"] input:not([type=hidden])'],
  ["FileField", (error) => <FileField label="X" name="x" error={error} />, "input[type=file]"],
  ["ColorField", (error) => <ColorField label="X" name="x" defaultValue="#3366ff" error={error} />, '[data-ouro="color-field"] input[type=text]'],
];

describe.each(controls)("%s with display-only errors", (_name, make, selector) => {
  it("shows a Form error, marks and focuses the control, and resubmits unchanged", async () => {
    const sent = vi.fn();
    function Page() {
      const [errors, setErrors] = useState<FormErrors | undefined>();
      return (
        <Form
          errors={errors}
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            sent();
            setErrors({ x: "Server says no." });
          }}
        >
          <TextField label="Before" name="before" defaultValue="b" />
          {make()}
          <button type="submit">Save</button>
        </Form>
      );
    }
    const host = await render(<Page />);
    await userEvent.click(save());
    await expect.poll(() => host.textContent).toContain("Server says no.");
    const control = host.querySelector<HTMLElement>(selector)!;
    const root = control.closest("[data-ouro]")!;
    expect(control.getAttribute("aria-invalid")).toBe("true");
    expect(root.hasAttribute("data-invalid")).toBe(true);
    await expect.poll(() => document.activeElement?.closest("[data-ouro]")).toBe(root);
    await userEvent.click(save());
    await act(async () => {});
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it("shows its own error prop, marks the control, and resubmits unchanged", async () => {
    const sent = vi.fn();
    const host = await render(
      <Form
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          sent();
        }}
      >
        {make("Own error.")}
        <button type="submit">Save</button>
      </Form>,
    );
    expect(host.textContent).toContain("Own error.");
    expect(host.querySelector(selector)!.getAttribute("aria-invalid")).toBe("true");
    await userEvent.click(save());
    await userEvent.click(save());
    await act(async () => {});
    expect(sent).toHaveBeenCalledTimes(2);
  });
});

describe("constraints still block under display-only errors", () => {
  it("blocks and focuses an empty required TextField, even with a server error on another field", async () => {
    const sent = vi.fn();
    function Page() {
      const [errors, setErrors] = useState<FormErrors | undefined>({ b: "x" });
      return (
        <Form
          errors={errors}
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            sent();
            setErrors({});
          }}
        >
          <TextField label="B" name="b" defaultValue="b" />
          <TextField label="Req" name="req" required />
          <button type="submit">Save</button>
        </Form>
      );
    }
    await render(<Page />);
    await userEvent.click(save());
    await act(async () => {});
    expect(sent).toHaveBeenCalledTimes(0);
    expect(document.activeElement?.getAttribute("name")).toBe("req");
    const req = page.getByRole("textbox", { name: "Req" });
    await userEvent.fill(req, "ok");
    // The browser's message keeps its space while it fades out, and Save moves up when it goes:
    // a click that presses before the move and releases after it clicks nothing.
    await expect.poll(() => req.element().getAttribute("aria-invalid") === "false" && document.querySelector("[data-ending-style]") === null).toBe(true);
    await userEvent.click(save());
    await act(async () => {});
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["OtpField", <OtpField key="otp" label="X" name="x" length={4} required />],
    ["FileField", <FileField key="file" label="X" name="x" required />],
  ])("blocks an empty required %s", async (_name, node) => {
    const sent = vi.fn();
    await render(
      <Form
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          sent();
        }}
      >
        {node}
        <button type="submit">Save</button>
      </Form>,
    );
    await userEvent.click(save());
    await act(async () => {});
    expect(sent).toHaveBeenCalledTimes(0);
  });
});

// A floating Toolbar leaves what is in a field its own size, and it knows a field by this attribute on its root.
const choices = [{ value: "a", label: "A" }];
const fields: Record<string, ReactNode> = {
  "calendar/date-picker": <DatePicker label="X" name="x" />,
  "checkbox/checkbox": <Checkbox label="X" name="x" />,
  "checkbox/checkbox-group": <CheckboxGroup legend="X" name="x" options={choices} />,
  "choice-card/choice-card": <ChoiceCard legend="X" name="x" items={choices} />,
  "color-field/color-field": <ColorField label="X" name="x" />,
  "combobox/combobox": <Combobox label="X" name="x" items={["A"]} />,
  "field/field": <Field label="X" name="x"><input /></Field>,
  "file-field/file-field": <FileField label="X" name="x" />,
  "image-field/image-field": <ImageField label="X" name="x" />,
  "number-field/number-field": <NumberField label="X" name="x" />,
  "otp-field/otp-field": <OtpField label="X" name="x" length={4} />,
  "radio-group/radio-group": <RadioGroup legend="X" name="x" options={choices} />,
  "select/native-select": <NativeSelect label="X" name="x" options={choices} />,
  "select/select": <Select label="X" name="x" options={choices} />,
  "slider/slider": <Slider label="X" name="x" defaultValue={50} />,
  "switch/switch": <Switch label="X" name="x" />,
  "text-field/text-area": <TextArea label="X" name="x" />,
  "text-field/text-field": <TextField label="X" name="x" />,
};

describe("the mark on a field's root", () => {
  it("is checked on every component that takes an error", () => {
    const sources = import.meta.glob<string>("/registry/ouro/components/ouro/*/*.tsx", { query: "?raw", import: "default", eager: true });
    const taking = Object.keys(sources).filter((path) => /^ {2}error\?: ReadonlyErrorMessages/m.test(sources[path]!));
    expect(taking.map((path) => path.split("/").slice(-2).join("/").replace(".tsx", "")).sort()).toEqual(Object.keys(fields).sort());
  });

  it.each(Object.entries(fields))("is on %s", async (_name, node) => {
    const host = await render(node);
    expect(host.querySelector("[data-ouro]")!.hasAttribute("data-ouro-field")).toBe(true);
  });
});
