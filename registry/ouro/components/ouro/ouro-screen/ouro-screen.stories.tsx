import { useRef, useState } from "react";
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

function signIn(text = "", edit = "0") {
  return node("sign-in", "Card", {}, [
    node("title", "Heading", { text: "Sign in", level: 2 }),
    node("address", "Screen.TextField", { label: "Email or phone number", type: "email", placeholder: "maya@example.com", description: "We'll send you a six-digit code.", text, edit }),
    node("send", "Screen.Button", { label: "Send code" }),
  ]);
}

function SignInScreen() {
  const [tree, setTree] = useState(() => signIn());
  const address = useRef("");
  return <div style={{ maxWidth: 420 }}><OuroScreen catalog={catalog} tree={tree} onEvent={({ event, value }) => {
    if (event === "change") address.current = String(value!.text);
    const next = event === "change"
      ? signIn(address.current, String(value!.edit))
      : node("sign-in", "Card", {}, [node("title", "Heading", { text: "Check your messages", level: 2 }), node("sent", "Text", { text: `We sent a code to ${address.current}.` })]);
    setTree(next);
    return next;
  }} onProblems={() => {}} /></div>;
}

function code(text = "", edit = "0", error?: string) {
  return node("check", "Card", {}, [
    node("title", "Heading", { text: "Check your messages", level: 2 }),
    node("code", "Screen.OtpField", { label: "Six-digit code", description: "We sent it to maya@example.com.", text, edit, ...(error && { error }) }),
  ]);
}

/** Takes 123456, and clears any other full code. */
function CodeScreen() {
  const [tree, setTree] = useState(() => code());
  return <div style={{ maxWidth: 420 }}><OuroScreen catalog={catalog} tree={tree} onEvent={({ value }) => {
    const [text, edit] = [String(value!.text), String(value!.edit)];
    const next = text === "123456" ? node("in", "Heading", { text: "You're in", level: 2 }) : text.length < 6 ? code(text, edit) : code("", edit, "That code didn't match.");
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

/** An app's own part keeps what a person typed when the tree moves it from one card to another. */
export const MovingPart: Story = { render: () => <PlannerScreen />, parameters: { screenshot: { name: "ouro-screen-moving-part" } } };

/** A field in the tree: typing shows at once, and the app has every word before the press or Return that follows it. */
export const TextFieldInTree: Story = { render: () => <SignInScreen />, parameters: { screenshot: { name: "ouro-screen-text-field" } } };

/** A one-time code in the tree: the app hears a full code with no button to press, and clears a wrong one. */
export const CodeFieldInTree: Story = { render: () => <CodeScreen />, parameters: { screenshot: { name: "ouro-screen-otp-field" } } };
