import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { OuroApp } from "@/registry/ouro/components/ouro/ouro-app/ouro-app";
import type { ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import type { Brain } from "@/registry/ouro/lib/ouro/app-host-brain";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });

/** An app's shared code, small enough to run in the page: one recipe, kept in the app's settings. The link "save" saves it. */
function recipe(): Brain {
  const screen = (saved: boolean) => node("recipe", "Card", {}, [
    node("title", "Heading", { text: "Lemon orzo", level: 2 }),
    node("description", "Text", { text: saved ? "Saved to your recipes." : "A bright, easy dinner for tonight." }),
    node("save", "Screen.Button", { label: saved ? "Remove" : "Save recipe", variant: saved ? "soft" : "solid" }),
  ]);
  let saved = false;
  let link: string | null = null;
  return (message) => {
    if (message.type === "start") link = message.link;
    if (message.type === "start") return { v: 3, jobs: [{ id: "read", kind: "setting-read", input: { key: "saved" } }] };
    if (message.type === "event") {
      saved = !saved;
      return { v: 3, tree: screen(saved), jobs: [{ id: `save-${message.now}`, kind: "setting-write", input: { key: "saved", value: saved } }] };
    }
    if (message.type === "errand") {
      saved = true;
      return { v: 3, tree: screen(saved), errandsDone: [message.id], jobs: [{ id: `save-${message.now}`, kind: "setting-write", input: { key: "saved", value: saved } }] };
    }
    if (message.type !== "answer" || message.id !== "read") return { v: 3 };
    saved = link === "save" || (message.result.ok && message.result.value === true);
    return { v: 3, tree: screen(saved) };
  };
}

/** Each story has storage of its own, so what one saved isn't in the next. */
const storyName = () => `story-${crypto.randomUUID()}`;

/** With a name in the address (`args=name:mine`), two real tabs have the same storage. */
function Recipe({ name: given, link }: { name: string; link?: string | null | undefined }) {
  const [name] = useState(() => given === "story" ? storyName() : given);
  const [brain] = useState(recipe);
  return <div style={{ maxWidth: 420 }}><OuroApp name={name} appVersion="1" link={link} brain={brain} /></div>;
}

/** The same app twice, as two tabs have it. The first to open has the storage. */
function TwoTabs() {
  const [name] = useState(storyName);
  const [brains] = useState(() => [recipe(), recipe()] as const);
  return (
    <div style={{ maxWidth: 420, display: "grid", gap: 24 }}>
      {brains.map((brain, index) => <section key={index} aria-label={index === 0 ? "First tab" : "Second tab"}><OuroApp name={name} appVersion="1" brain={brain} /></section>)}
    </div>
  );
}

const meta = {
  title: "Display/OuroApp",
  component: OuroApp,
  render: ({ name, link }) => <Recipe name={name} link={link} />,
  args: { name: "story", appVersion: "1", link: null, brain: recipe() },
  // Storybook drops an argument in the address whose type is a union, as `link`'s is.
  argTypes: { name: { control: "text" }, link: { control: "text", type: "string" } },
} satisfies Meta<typeof OuroApp>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The shared code draws the card, and keeps whether the recipe is saved. */
export const Running: Story = { parameters: { screenshot: { name: "ouro-app-running" } } };

/** One tab at a time has an app's storage. The other says so, and can take it over. */
export const OpenInAnotherTab: Story = { render: () => <TwoTabs />, parameters: { screenshot: { name: "ouro-app-in-use" } } };
