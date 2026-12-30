import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { AgentHandoff } from "@/registry/ouro/components/ouro/agent-handoff/agent-handoff";
import { Checklist } from "@/registry/ouro/components/ouro/checklist/checklist";
import { ChoiceCard } from "@/registry/ouro/components/ouro/choice-card/choice-card";
import { ConfirmDialog } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { Fieldset } from "@/registry/ouro/components/ouro/field/fieldset";
import { ImageField } from "@/registry/ouro/components/ouro/image-field/image-field";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { PageHeader } from "@/registry/ouro/components/ouro/page-header/page-header";
import { Popover } from "@/registry/ouro/components/ouro/popover/popover";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { ThemePicker } from "@/registry/ouro/components/ouro/theme-picker/theme-picker";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Every description Ouro HX draws keeps the words it was given and sets no text-wrap, so its lines fill their width (#7319).
// Repository-only: it spans many items, so no single item ships it.

const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

const words = "Braise it all for three minutes.";

const descriptions: [name: string, slot: string, node: ReactNode][] = [
  ["AgentHandoff", "agent-handoff-caption", <AgentHandoff label="Hand it over" prompt="Cook the lentils." caption={words} />],
  ["Checklist", "checklist-group-description", <Checklist label="Steps" description={words} items={[{ id: "a", label: "Chop", checked: false }]} onCheckedChange={() => {}} />],
  ["a Checklist row", "checklist-description", <Checklist label="Steps" items={[{ id: "a", label: "Chop", description: words, checked: false }]} onCheckedChange={() => {}} />],
  ["ChoiceCard", "choice-card-description", <ChoiceCard legend="Cover" name="cover" description={words} items={[{ value: "a", label: "Soup" }]} />],
  ["ConfirmDialog", "dialog-description", <ConfirmDialog title="Braise" description={words} confirmLabel="Start" onConfirm={() => {}} open onOpenChange={() => {}} />],
  ["Dialog", "dialog-description", <Dialog presentation="dialog" title="Braise" description={words} open onOpenChange={() => {}}>Body</Dialog>],
  ["a field", "field-description", <TextField label="Time" description={words} />],
  ["Fieldset", "fieldset-description", <Fieldset legend="Time" description={words}>Fields</Fieldset>],
  ["ImageField", "image-field-description", <ImageField label="Photo" description={words} />],
  ["Item", "item-description", <Item title="Braise" description={words} />],
  ["PageHeader", "page-header-description", <PageHeader title="Braise" description={words} />],
  ["Popover", "popover-description", <Popover title="Braise" description={words} anchor={{ current: document.body }} open onOpenChange={() => {}}>Body</Popover>],
  ["Sheet", "sheet-description", <Sheet title="Braise" description={words} open onOpenChange={() => {}}>Body</Sheet>],
  ["ThemePicker", "theme-picker-description", <ThemePicker presets={[{ name: "paper", label: "Paper", mood: words }]} value="paper" onValueChange={() => {}} describe />],
];

describe("a description's lines", () => {
  it.each(descriptions)("fill their width, with the words as written, in %s", async (_name, slot, node) => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(node));
    const description = () => document.querySelector(`[data-slot="${slot}"]`);
    await expect.poll(() => description()?.textContent).toContain(words);
    expect(getComputedStyle(description()!).textWrapStyle).toBe("auto");
    // A dialog's keeps its cap, so running text doesn't stretch a dialog that fits its content.
    if (!slot.startsWith("dialog")) expect(getComputedStyle(description()!).maxWidth).toBe("none");
  });
});
