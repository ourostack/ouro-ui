import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { OuroScreen, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { RadioGroup } from "@/registry/ouro/components/ouro/radio-group/radio-group";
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

const cookbookCatalog = screenCatalog({
  "App.Cookbooks": {
    description: "Choose where to save a recipe.",
    namedBy: "label",
    props: {
      label: { description: "The choice's name.", required: true, type: { kind: "string" } },
      selected: { description: "The chosen cookbook.", required: true, type: { kind: "string" } },
    },
    events: { change: { description: "Choose a cookbook.", value: { choice: { description: "The chosen cookbook.", type: "string" } } } },
  },
});

function CookbookChoices({ node: { props }, emit }: OuroScreenPartProps) {
  return <RadioGroup legend={String(props.label)} hideLegend value={String(props.selected)} options={[
    { value: "weeknight", label: "Weeknight dinners" },
    { value: "weekend", label: "Weekend cooking" },
  ]} onValueChange={(choice) => emit("change", { choice })} />;
}

const cookbookParts = { "App.Cookbooks": CookbookChoices };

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

const people = ["Maya", "Leo", "Ana", "Sam", "Noor", "Kai", "Ines", "Theo", "Uma", "Ravi"];
const updates = ["Walked home through the park.", "Cooked dinner with a friend.", "Read a chapter before work.", "Took a quiet lunch break.", "Called someone I had missed.", "Finished a sketch on the train.", "Made time for a swim.", "Left the phone at home for a walk.", "Found a new place for coffee.", "Played a song I used to love."];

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
  const [shown, setShown] = useState(tree);
  return <AtLargestText><div data-ouro-allow="giant-text" data-ouro-allow-why="The story shows the text size a person set for themselves."><OuroScreen catalog={catalog} tree={shown} onEvent={(event) => {
    const next = event.event === "select" && typeof event.value?.tab === "string" ? { ...shown, props: { ...shown.props, current: event.value.tab } } : shown;
    setShown(next);
    return next;
  }} onProblems={() => {}} /></div></AtLargestText>;
}

function mainTabs(current: string): ComposedNode {
  return node("main", "Screen.TabView", { label: "Main", current }, [
    node("drop", "Screen.Tab", { label: "Drop", icon: "target" }, [
      node("drop-page", "Screen.Page", { title: "A moment for yourself" }, [
        node("drop-words", "Text", { text: "Take a breath. There is no hurry." }),
        node("start", "Screen.Button", { label: "Start" }),
      ]),
    ]),
    node("feed", "Screen.Tab", { label: "Feed", icon: "chat" }, [
      node("feed-page", "Screen.Page", { title: "The Toilet" }, [
        node("share", "Screen.Button", { label: "Share" }),
        ...people.map((person, index) => node(`person-${index}`, "Screen.Item", { title: person, description: updates[index]! })),
      ]),
    ]),
    node("me", "Screen.Tab", { label: "Me", icon: "person" }, [
      node("me-page", "Screen.Page", { title: "My page" }, [
        node("me-words", "Text", { text: "Maya Chen" }),
        node("edit", "Screen.Button", { label: "Edit profile", variant: "soft" }),
      ]),
    ]),
  ]);
}

function MainTabsScreen() {
  const [tree, setTree] = useState(() => mainTabs("feed"));
  return <OuroScreen catalog={catalog} tree={tree} onEvent={(event) => {
    const next = event.event === "select" ? mainTabs(event.value!.tab as string) : tree;
    setTree(next);
    return next;
  }} onProblems={() => {}} />;
}

function pairedTabs(): ComposedNode {
  return node("main", "Screen.TabView", { label: "Main", current: "drafts" }, [
    node("drafts", "Screen.Tab", { label: "Drop", icon: "book" }, [
      node("both", "Screen.TwoPages", { main: "wheel", top: "feed" }, [
        node("wheel", "Screen.Page", { title: "Drop" }, [
          node("draft-note", "App.Note", { label: "A note for yourself" }),
          node("drop", "Screen.Button", { label: "Drop it" }),
        ]),
        node("feed", "Screen.Page", { title: "The Toilet" }, [
          node("find", "App.Note", { label: "Find a friend" }),
          node("feed-share", "Screen.Button", { label: "Share" }),
          ...people.map((person, index) => node(`friend-${index}`, "Screen.Item", { title: person, description: updates[index]! })),
        ]),
      ]),
    ]),
    node("me", "Screen.Tab", { label: "Me", icon: "person" }, [settings]),
  ]);
}

function TwoPagesGallery({ one = false, folded = false, largest = false }: { one?: boolean; folded?: boolean; largest?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [tree, setTree] = useState(pairedTabs);
  useLayoutEffect(() => {
    const element = frame.current!;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!largest) return;
    const before = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "200%";
    return () => { document.documentElement.style.fontSize = before; };
  }, [largest]);
  return <div ref={frame} data-ouro-allow={largest ? "giant-text" : undefined} data-ouro-allow-why={largest ? "This specimen applies the person's 200% text setting, not a viewport-dependent app font size." : undefined} style={{ width: one ? "min(100%,390px)" : "100%", height: folded ? 951 : 844 }}>
    <OuroScreen catalog={plannerCatalog} components={plannerParts} tree={tree} fold={folded ? {
      hinge: { kind: "partiallyOpen", angleDegrees: 90 },
      regions: [{ frame: { x: 0, y: 475, width, height: 1 }, isActive: true }],
    } : undefined} onEvent={(event) => {
      const next = event.event === "select" ? { ...tree, props: { ...tree.props, current: event.value!.tab as string } } : tree;
      setTree(next);
      return next;
    }} onProblems={(found) => { throw new Error(JSON.stringify(found)); }} />
  </div>;
}

function NativeToastGallery({ action = false, largest = false }: { action?: boolean; largest?: boolean }) {
  const [shown, setShown] = useState<string | undefined>(action ? "secondary" : undefined);
  const screen = (tone: string | undefined) => node("toast-page", "Screen.Page", { title: "Recipe notes" }, [
    node("toast-words", "Text", { text: largest ? "Your recipe notes." : "Choose a message to see it over the screen." }),
    ...(largest ? [] : ["secondary", "primary", "success", "warning", "destructive"].map((tone) => node(`show-${tone}`, "Screen.Button", { label: `Show ${tone}`, tone, variant: "soft" }))),
    ...(tone ? [node("message", "Screen.Toast", {
      message: action ? "Recipe deleted" : "Recipe note updated",
      description: largest ? "Your note is ready to find again when you return to this recipe." : "Find it in your cookbook.",
      tone, ...(action && { actionLabel: "Undo" }),
    })] : []),
  ]);
  useLayoutEffect(() => {
    if (!largest) return;
    const before = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "200%";
    return () => { document.documentElement.style.fontSize = before; };
  }, [largest]);
  return <OuroScreen catalog={catalog} tree={screen(shown)} onEvent={(event) => {
    const next = event.id.startsWith("show-") ? event.id.slice(5) : undefined;
    setShown(next);
    return screen(next);
  }} onProblems={() => {}} />;
}

const confirmationBase = node("recipes", "Screen.Page", { title: "Recipes" }, [
  node("delete", "Screen.Button", { label: "Delete recipe", tone: "destructive" }),
]);

function Confirmation({ busy = false, large = false }: { busy?: boolean; large?: boolean }) {
  useLayoutEffect(() => {
    if (!large) return;
    const previous = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "200%";
    return () => { document.documentElement.style.fontSize = previous; };
  }, [large]);
  const tree = useMemo(() => ({ ...confirmationBase, children: [...confirmationBase.children, node("sure", "Screen.ConfirmDialog", {
    title: "Delete recipe?", description: busy ? "Deleting the recipe." : "This cannot be undone.",
    confirmLabel: "Delete", tone: "destructive", busy,
  })] }), [busy]);
  return <OuroScreen catalog={catalog} components={{}} tree={tree} onEvent={(event) => event.id === "delete" ? tree : confirmationBase} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />;
}

function NativeSheetGallery({ height, footer = false, large = false }: { height: "content" | "partial" | "full"; footer?: boolean; large?: boolean }) {
  const [selected, setSelected] = useState("weeknight");
  const [open, setOpen] = useState(true);
  useLayoutEffect(() => {
    if (!large) return;
    const root = document.documentElement;
    const previous = root.style.fontSize;
    const allowed = root.getAttribute("data-ouro-allow");
    const reason = root.getAttribute("data-ouro-allow-why");
    root.style.fontSize = "200%";
    root.setAttribute("data-ouro-allow", `${allowed ?? ""} giant-text`.trim());
    root.setAttribute("data-ouro-allow-why", "This specimen applies the person's 200% text setting, not a viewport-dependent app font size.");
    return () => {
      root.style.fontSize = previous;
      if (allowed === null) root.removeAttribute("data-ouro-allow");
      else root.setAttribute("data-ouro-allow", allowed);
      if (reason === null) root.removeAttribute("data-ouro-allow-why");
      else root.setAttribute("data-ouro-allow-why", reason);
    };
  }, [large]);
  const base = useMemo(() => node("cookbooks", "Screen.Page", { title: "Cookbooks" }, [
    node("choose", "Screen.Button", { label: "Choose a cookbook" }),
  ]), []);
  const opened = (choice: string) => ({ ...base, children: [...base.children, node("cookbook", "Screen.Sheet", {
    title: "Choose a cookbook", height,
    ...(!footer && { description: "Your recipe saves when you choose." }),
    ...(footer && { footer: ["save"] }),
  }, [
    node("choices", "App.Cookbooks", { label: "Cookbook", selected: footer ? choice : "" }),
    ...(footer ? [node("save", "Screen.Button", { label: "Save recipe" })] : []),
  ])] });
  return <OuroScreen catalog={cookbookCatalog} components={cookbookParts} tree={open ? opened(selected) : base} onEvent={(event) => {
    if (event.id === "cookbook" || event.id === "save" || !footer && event.id !== "choose") {
      setOpen(false);
      return base;
    }
    const choice = event.event === "change" ? String(event.value!.choice) : selected;
    setSelected(choice);
    setOpen(true);
    return opened(choice);
  }} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />;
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

/** Main pages with immediate navigation and a separate scroll place for each. */
export const MainTabs: Story = {
  render: () => <MainTabsScreen />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-main-tabs", forcedColors: true } },
};

export const MainTabsEnd: Story = {
  render: () => <MainTabsScreen />,
  play: async () => {
    await document.fonts.ready;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
  },
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-main-tabs-end" } },
};

/** The profile page with the browser's text size doubled. */
export const MainTabsLargestText: Story = {
  render: () => <LargestText tree={mainTabs("me")} />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-main-tabs-largest-text" } },
};

/** Paired drafts in a phone-sized frame: only the main page is available. */
export const TwoPagesOnePage: Story = {
  render: () => <TwoPagesGallery one />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-two-pages-one" } },
};

/** Paired drafts in the main tabs, side by side when the window has room. */
export const TwoPagesSideBySide: Story = {
  render: () => <TwoPagesGallery />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-two-pages-wide", forcedColors: true } },
};

/** A simulated horizontal fold: the feed is above it, while Drop remains first in reading order. */
export const TwoPagesAboveBelowFold: Story = {
  render: () => <TwoPagesGallery folded />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-two-pages-fold" } },
};

/** Paired drafts at twice the browser's text size. */
export const TwoPagesLargestText: Story = {
  render: () => <TwoPagesGallery largest />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-two-pages-largest-text" } },
};

/** Native screen messages in each tone, from the page's own controls. */
export const NativeToastTones: Story = {
  render: () => <NativeToastGallery />,
  parameters: { layout: "fullscreen" },
};

/** A native screen message with an Undo action. */
export const NativeToastAction: Story = {
  render: () => <NativeToastGallery action />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-native-toast-action" } },
};

/** A native screen message with an action at twice the browser's text size. */
export const NativeToastLargestText: Story = {
  render: () => <NativeToastGallery action largest />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-native-toast-largest-text" } },
};

export const ConfirmationRest: Story = {
  render: () => <Confirmation />,
  parameters: { layout: "fullscreen" },
};

export const ConfirmationBusy: Story = {
  render: () => <Confirmation busy />,
  parameters: { layout: "fullscreen" },
};

export const ConfirmationLargestText: Story = {
  render: () => <Confirmation large />,
  parameters: { layout: "fullscreen" },
};

export const NativeSheetContent: Story = {
  render: () => <NativeSheetGallery height="content" />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-content" } },
};

export const NativeSheetPartial: Story = {
  render: () => <NativeSheetGallery height="partial" />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-partial" } },
};

export const NativeSheetFull: Story = {
  render: () => <NativeSheetGallery height="full" />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-full" } },
};

export const NativeSheetFooter: Story = {
  render: () => <NativeSheetGallery height="content" footer />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-footer" } },
};

export const NativeSheetContentLargestText: Story = {
  render: () => <NativeSheetGallery height="content" large />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-content-largest-text" } },
};

export const NativeSheetPartialLargestText: Story = {
  render: () => <NativeSheetGallery height="partial" large />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-partial-largest-text" } },
};

export const NativeSheetFullLargestText: Story = {
  render: () => <NativeSheetGallery height="full" large />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-full-largest-text" } },
};

export const NativeSheetFooterLargestText: Story = {
  render: () => <NativeSheetGallery height="content" footer large />,
  parameters: { layout: "fullscreen", screenshot: { name: "ouro-screen-sheet-footer-largest-text" } },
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
