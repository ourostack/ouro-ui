import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { OuroScreen, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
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

const plannerCatalog = screenCatalog({
  "App.Note": { description: "A note about a meal.", namedBy: "label", props: { label: { description: "What the note is about.", required: true, type: { kind: "string" } } } },
});

/** The app's own part. What the person types is its state alone: the tree never holds it. */
function Note({ node: { props } }: OuroScreenPartProps) {
  const [text, setText] = useState("");
  return <TextField label={String(props.label)} value={text} onValueChange={setText} />;
}

const plannerParts = { "App.Note": Note };

function planner(day: "Today" | "Tomorrow") {
  return node("planner", "Stack", { gap: "large" }, [
    ...(["Today", "Tomorrow"] as const).map((name) => node(name, "Card", {}, [
      node(`${name}-title`, "Heading", { text: name, level: 2 }),
      name === day ? node("note", "App.Note", { label: "Lemon orzo note" }) : node(`${name}-empty`, "Text", { text: "Nothing planned.", tone: "muted" }),
    ])),
    node("move", "Screen.Button", { label: day === "Today" ? "Move to tomorrow" : "Move to today" }),
  ]);
}

function PlannerScreen() {
  const [day, setDay] = useState<"Today" | "Tomorrow">("Today");
  const [tree, setTree] = useState(() => planner("Today"));
  return <div style={{ maxWidth: 420 }}><OuroScreen catalog={plannerCatalog} tree={tree} components={plannerParts} onEvent={() => {
    const next = day === "Today" ? "Tomorrow" : "Today";
    const moved = planner(next);
    setDay(next);
    setTree(moved);
    return moved;
  }} onProblems={() => {}} /></div>;
}

const reactionCatalog = screenCatalog();

/** A reaction sheet of each height, which the app closes and opens as it is told. */
function ReactionScreen({ sheet }: { sheet: ComposedNode }) {
  const screen = (open: boolean) => node("page", "Stack", {}, [
    node("recipe", "Heading", { text: "Lemon orzo", level: 2 }),
    node("made", "Text", { text: "Maya made this 6 minutes ago." }),
    node("react", "Screen.Button", { label: "React" }),
    ...(open ? [sheet] : []),
  ]);
  const [tree, setTree] = useState(() => screen(true));
  return <div style={{ maxWidth: 420 }}><OuroScreen catalog={reactionCatalog} tree={tree} onEvent={({ event, id }) => {
    const next = screen(id === "react" && event === "press");
    setTree(next);
    return next;
  }} onProblems={() => {}} /></div>;
}

const quickReactions = node("reactions", "Screen.Sheet", { title: "React to Maya's orzo", description: "Everyone in your group sees it." }, [
  node("yum", "Screen.Button", { label: "Yum", variant: "outline" }),
  node("next", "Screen.Button", { label: "I'll make this next", variant: "outline" }),
]);

const steps = node("steps", "Screen.Sheet", { title: "Lemon orzo", height: "partial", footer: ["later", "start"] }, [
  ...["Toast the orzo in butter until it smells nutty.", "Add stock a ladle at a time, and stir.", "Finish with lemon, parmesan and plenty of pepper."].map((text, index) => node(`step-${index}`, "Text", { text })),
  node("later", "Screen.Button", { label: "Not now", variant: "outline" }),
  node("start", "Screen.Button", { label: "Start cooking" }),
]);

const drawing = node("draw", "Screen.Sheet", { title: "Draw a reaction", height: "full" }, [
  node("drawing-1", "Screen.DrawingPad", { label: "Draw a reaction", doneLabel: "Send" }),
]);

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

/** An app's own part keeps what a person typed when the tree moves it from one card to another. */
export const MovingPart: Story = { render: () => <PlannerScreen />, parameters: { screenshot: { name: "ouro-screen-moving-part" } } };

/** A sheet over the screen, as tall as what it holds. */
export const ContentSheet: Story = { render: () => <ReactionScreen sheet={quickReactions} />, parameters: { screenshot: { name: "ouro-screen-sheet-content", open: true } } };

/** A sheet that starts partway up, with its actions in a row at the bottom. */
export const PartialSheet: Story = { render: () => <ReactionScreen sheet={steps} />, parameters: { screenshot: { name: "ouro-screen-sheet-partial", open: true } } };

/** A full-height sheet with a drawing pad. What is drawn stays when the sheet is put away and opened again. */
export const DrawingSheet: Story = { render: () => <ReactionScreen sheet={drawing} />, parameters: { screenshot: { name: "ouro-screen-sheet-drawing", open: true } } };
