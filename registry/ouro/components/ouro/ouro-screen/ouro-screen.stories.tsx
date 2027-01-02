import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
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

const people = ["Maya", "Leo", "Ana", "Sam", "Noor", "Kai", "Ines", "Theo", "Uma", "Ravi"];

function visits(count: number, props: ComposedNode["props"]) {
  return node("visits", "Screen.Page", { title: "Market", refreshable: true, ...props }, Array.from({ length: count }, (_, index) => count - index).flatMap((number) => [
    node(`visit-${number}`, "Screen.Item", { title: people[number % people.length]!, description: `Basket ${number}` }),
    ...(number > 1 ? [node(`line-${number}`, "Separator")] : []),
  ]));
}

/** A page whose refresh brings two more rows to its top. */
function VisitsScreen({ rows = 24, ...props }: { rows?: number; fill?: string; layout?: string; refreshLabel?: string; refreshing?: boolean }) {
  const [count, setCount] = useState(rows);
  return <OuroScreen catalog={catalog} tree={visits(count, props)} onEvent={async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    setCount(count + 2);
    return visits(count + 2, props);
  }} onProblems={() => {}} />;
}

const settings = node("settings", "Screen.Page", { title: "Settings" }, [
  node("words", "Text", { text: "Dark at night" }),
  node("note", "Card", {}, [node("note-words", "Text", { text: "What you choose here follows you to every device.", tone: "muted" })]),
  node("share", "Screen.Button", { label: "Share", variant: "soft" }),
]);

const welcomeCatalog = screenCatalog({
  "App.Hand": { description: "A waving hand.", namedBy: "label", props: { label: { description: "What it shows.", required: true, type: { kind: "string" } } } },
});
const welcomeParts = { "App.Hand": ({ node: { props } }: OuroScreenPartProps) => <span role="img" aria-label={String(props.label)} style={{ fontSize: "4rem", lineHeight: 1 }}>👋</span> };

function welcome(words: { title: string; hand: string; question: string; change: string; later: string; most: string; minute: string }) {
  return node("welcome", "Screen.Page", { title: words.title }, [
    node("intro", "Screen.Centered", {}, [
      node("hand", "App.Hand", { label: words.hand }),
      node("question", "Heading", { text: words.question, level: 2 }),
      node("change", "Text", { text: words.change }),
      node("later", "Screen.Button", { label: words.later, variant: "plain" }),
    ]),
    node("card", "Card", {}, [node("most", "Text", { text: words.most })]),
    node("minute", "Text", { text: words.minute, tone: "muted" }),
  ]);
}

const welcomeEnglish = welcome({ title: "Welcome", hand: "A waving hand", question: "How would you like to be reminded to cook dinner?", change: "You can change this later in Settings.", later: "Not now", most: "Most people like the evening.", minute: "It takes a minute." });
const welcomeArabic = welcome({ title: "أهلاً بك", hand: "يد تلوّح", question: "كيف تحب أن نذكرك بتحضير العشاء كل يوم في البيت؟", change: "يمكنك تغيير هذا لاحقاً.", later: "ليس الآن", most: "معظم الناس يفضلون المساء.", minute: "يستغرق الأمر دقيقة." });

/** A welcome page at a phone's width, where its title needs two lines. */
function Welcome({ tree }: { tree: ComposedNode }) {
  return <div style={{ maxWidth: 390 }}><OuroScreen catalog={welcomeCatalog} tree={tree} components={welcomeParts} onEvent={() => tree} onProblems={() => {}} /></div>;
}

/** What it holds at twice the browser's text size, as somebody who needs it sets it. */
function AtLargestText({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const before = style.fontSize;
    style.fontSize = "200%";
    return () => { style.fontSize = before; };
  }, []);
  return children;
}

function LargestText({ tree }: { tree: ComposedNode }) {
  return <AtLargestText>
    <div data-ouro-allow="giant-text" data-ouro-allow-why="The story shows the text size a person set for themselves.">
      <OuroScreen catalog={catalog} tree={tree} onEvent={() => tree} onProblems={() => {}} />
    </div>
  </AtLargestText>;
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

/** A sheet over the screen, as tall as what it holds. */
export const ContentSheet: Story = { render: () => <ReactionScreen sheet={quickReactions} />, parameters: { screenshot: { name: "ouro-screen-sheet-content", open: true } } };

/** A sheet that starts partway up, with its actions in a row at the bottom. */
export const PartialSheet: Story = { render: () => <ReactionScreen sheet={steps} />, parameters: { screenshot: { name: "ouro-screen-sheet-partial", open: true } } };

/** A full-height sheet with a drawing pad. What is drawn stays when the sheet is put away and opened again. */
export const DrawingSheet: Story = { render: () => <ReactionScreen sheet={drawing} />, parameters: { screenshot: { name: "ouro-screen-sheet-drawing", open: true } } };

/** A field in the tree: typing shows at once, and the app has every word before the press or Return that follows it. */
export const TextFieldInTree: Story = { render: () => <SignInScreen />, parameters: { screenshot: { name: "ouro-screen-text-field" } } };

/** A one-time code in the tree: the app hears a full code with no button to press, and clears a wrong one. */
export const CodeFieldInTree: Story = { render: () => <CodeScreen />, parameters: { screenshot: { name: "ouro-screen-otp-field" } } };

/** A whole page: its title in a bar that stays at the top, over what it holds in the theme's margins. */
export const Page: Story = {
  render: () => <OuroScreen catalog={catalog} tree={settings} onEvent={() => settings} onProblems={() => {}} />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page" } },
};

/** A page in the app's own colour that can be refreshed, with rows from side to side. Pull it down, or press the button in its bar. */
export const PageOwnColor: Story = {
  render: () => <VisitsScreen fill="#6b3f1d" layout="edge" refreshLabel="Look for new ones" />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page-own-color", forcedColors: true } },
};

/** A page while what's new is on its way. */
export const PageRefreshing: Story = {
  render: () => <VisitsScreen rows={3} refreshing />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page-refreshing" } },
};

/** A page at the largest text size: a long title wraps, and the bar grows with it. */
export const PageLargestText: Story = {
  render: () => <LargestText tree={{ ...settings, props: { title: "Notifications and sounds", refreshable: true } }} />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page-largest-text" } },
};

/** A page in the app's own colour at the largest text size. */
export const PageOwnColorLargestText: Story = {
  render: () => <LargestText tree={visits(3, { title: "Notifications and sounds", fill: "#6b3f1d", layout: "edge" })} />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page-own-color-largest-text" } },
};

/** A welcome page with its picture, title and words in the middle. The card and the line under them start where they always do. */
export const Centered: Story = {
  render: () => <Welcome tree={welcomeEnglish} />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-centered" } },
};

/** The same page at the largest text size: more lines, all of them whole and in the middle. */
export const CenteredLargestText: Story = {
  render: () => <AtLargestText><Welcome tree={welcomeEnglish} /></AtLargestText>,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-centered-largest-text" } },
};

/** The same page in Arabic, which is read from the right. */
export const CenteredArabic: Story = {
  render: () => <div dir="rtl" lang="ar"><Welcome tree={welcomeArabic} /></div>,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-centered-arabic" } },
};

const scoops = ["Lemon", "Lime", "Mint", "Cherry", "Plum", "Fig", "Pear", "Hazelnut", "Honey", "Ginger", "Coffee", "Cocoa", "Almond", "Apricot"];

/** A page's main button, which stays at the bottom while the flavours scroll under it. */
function flavours(count: number, line?: string) {
  return node("flavours", "Screen.Page", { title: "Flavour of the week", layout: "edge", footer: line ? ["order", "later", "line"] : ["order"] }, [
    ...scoops.slice(0, count).map((title, index) => node(title, "Screen.Item", { title, description: `Tub ${index + 1}` })),
    node("order", "Screen.Button", { label: "Order" }),
    ...(line ? [node("later", "Screen.Button", { label: "Decide later", variant: "plain" }), node("line", "Text", { text: line, tone: "muted" })] : []),
  ]);
}

const firstRun = node("reminders", "Screen.Page", { title: "Reminders", hideTitle: true, footer: ["later", "line"] }, [
  node("heading", "Heading", { text: "One last thing", level: 1 }),
  node("words", "Text", { text: "A reminder on Friday evening, so you don't miss the market." }),
  node("set-up", "Screen.Button", { label: "Set it up" }),
  node("later", "Screen.Button", { label: "Not now", variant: "plain" }),
  node("line", "Text", { text: "You can do it later in Settings", tone: "muted" }),
]);

const shownAs = (tree: ComposedNode) => <OuroScreen catalog={catalog} tree={tree} onEvent={() => tree} onProblems={() => {}} />;

/** A page whose main button stays at the bottom while the rest scrolls under it. */
export const PageFooter: Story = {
  render: () => shownAs(flavours(14)),
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page-footer", forcedColors: true } },
};

/** A page without a bar, as in an app's first run: its title names it for a screen reader only. Its footer is at the bottom though everything fits. */
export const PageNoBar: Story = {
  render: () => shownAs(firstRun),
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page-no-bar" } },
};

/** At the largest text size a footer with two buttons and a long line would leave too little of the window, so it comes after the rest. */
export const PageFooterLargestText: Story = {
  render: () => <LargestText tree={flavours(5, "You can change what you ordered until the market opens on Saturday morning. Your tub is set aside until noon, and you pay when you pick it up.")} />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-page-footer-largest-text" } },
};
