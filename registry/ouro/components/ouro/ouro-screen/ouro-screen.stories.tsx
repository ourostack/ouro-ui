import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";

const catalog = screenCatalog();
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });

function recipe(saved: boolean) {
  return node("recipe", "Card", {}, [
    node("title", "Heading", { text: "Lemon orzo", level: 2 }),
    node("description", "Text", { text: saved ? "Saved to your recipes." : "A bright, easy dinner for tonight." }),
    node("save", "Screen.Button", { label: saved ? "Saved" : "Save recipe", disabled: saved }),
  ]);
}

function RecipeScreen() {
  const [tree, setTree] = useState(() => recipe(false));
  return <div style={{ maxWidth: 420 }}><OuroScreen catalog={catalog} tree={tree} onEvent={() => {
    const next = recipe(true);
    setTree(next);
    return next;
  }} onProblems={() => {}} /></div>;
}

const meta = {
  title: "Display/OuroScreen",
  component: OuroScreen,
  render: () => <RecipeScreen />,
  args: { catalog, tree: node("save", "Screen.Button", { label: "Save" }), onEvent: () => node("save", "Screen.Button", { label: "Save" }), onProblems: () => {} },
} satisfies Meta<typeof OuroScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A screen whose button saves a recipe. */
export const Recipe: Story = { parameters: { screenshot: { name: "ouro-screen-recipe" } } };
