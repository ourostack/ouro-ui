import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { IdeasBoard, IdeasRow, IdeasSpot } from "@/registry/ouro/components/ouro/ideas-board/ideas-board";
import { createIdeas, IdeasRefusal, type Ideas, type IdeasOptions, type IdeasStore } from "@/registry/ouro/lib/ouro/ideas";
import type { IdeaMineInput, IdeaOtherInput, IdeasPageInput } from "@/registry/ouro/lib/ouro/ideas-page";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

const svg = (body: string, width = 150, height = 150) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`)}`;
const dial = '<g fill="none" stroke="#3b3b40" stroke-width="2"><circle cx="75" cy="75" r="67"/><circle cx="76" cy="74" r="66"/><circle cx="75" cy="75" r="48"/><path d="M75 75l17-28" stroke-width="4" stroke-linecap="round"/></g>';
const pencil = svg(dial);
// The app's own page, with the timer pencilled on it.
const recipe = svg(
  `<rect width="320" height="340" fill="#fff"/><path d="M24 34h170" stroke="#3b3b40" stroke-width="11" stroke-linecap="round"/><path d="M24 68h150M24 94h210M24 120h130" stroke="#b9b9be" stroke-width="7" stroke-linecap="round"/><g transform="translate(85 156)">${dial}</g>`,
  320,
  340,
);
const red = svg('<circle cx="75" cy="75" r="67" fill="#cc3329"/><circle cx="75" cy="75" r="48" fill="#fffcf5"/><path d="M75 75l17-28" stroke="#3b3b40" stroke-width="4" stroke-linecap="round"/>');
const drawing = { screen: recipe, alone: pencil, says: "A kitchen timer under the steps" };

/** Where the ideas are kept: here, in memory. An app points these at its own server. */
function store(start: IdeasPageInput, isDown = false): IdeasStore {
  const page = structuredClone(start) as { yours: IdeaMineInput[]; others: IdeaOtherInput[] };
  const reach = () => {
    if (isDown) throw new Error("offline");
  };
  function find<T extends { id: string }>(ideas: T[], id: string): T {
    reach();
    const idea = ideas.find((one) => one.id === id);
    if (!idea) throw new IdeasRefusal("That one's gone.");
    return idea;
  }
  return {
    load: async () => {
      reach();
      return structuredClone(page);
    },
    send: async ({ id, words }) => {
      reach();
      const sent = { id, words, state: "sent" };
      page.yours.unshift(sent);
      return { ...sent };
    },
    yes: async (id) => ({ ...Object.assign(find(page.yours, id), { state: "yes" }) }),
    changeWords: async (id, words) => ({ ...Object.assign(find(page.yours, id), { words, state: "sent", answer: undefined, line: undefined, drawing: undefined }) }),
    takeDown: async (id) => {
      page.yours.splice(page.yours.indexOf(find(page.yours, id)), 1);
    },
    takeAllBack: async () => {
      reach();
      page.yours = [];
      for (const idea of page.others) idea.wanted = false;
    },
    want: async (id, wanted) => ({ ...Object.assign(find(page.others, id), { wanted }) }),
    report: async (id) => {
      page.others.splice(page.others.indexOf(find(page.others, id)), 1);
    },
    saw: async () => {},
    // This page's drawings are whole pictures. An app gives the address its own server keeps one at.
    picture: (name) => name,
  };
}

const mine = "a timer on each step so i stop burning the garlic";
const asked: IdeaMineInput = { id: "mine", words: mine, state: "asked", line: "Every step with a time gets its own timer.", drawing, canChange: true };
const arrived: IdeaMineInput = { id: "mine", words: mine, state: "in", drawing, spot: "recipe.timer", unseen: true };
const others: IdeaOtherInput[] = [
  { id: "bright", words: "keep the screen on while i'm cooking", place: "in", canReport: true },
  { id: "read", words: "read the steps out loud, my hands are always covered in flour", place: "building", canReport: true },
  { id: "pantry", words: "tell me what i can cook with what's already in my fridge", place: "idea", count: 3 },
  { id: "grams", words: "cups to grams please", place: "idea", answer: "We like it. It's after the reading out loud.", canReport: true },
];

const options = { app: "Weeknights", questions: ["what bugs you every single time?"], readBy: ["Cloudflare"] };

function make(page: Partial<IdeasPageInput>, more: Partial<IdeasOptions> = {}): Ideas {
  return createIdeas({ ...options, store: store({ open: true, yours: [], others: [], ...page }), ...more });
}

function Surface({ children }: { children: ReactNode }) {
  return <div style={{ background: "var(--background)", color: "var(--foreground)", padding: 16, display: "grid", gap: 24, maxWidth: 480, boxSizing: "border-box" }}>{children}</div>;
}

/** A board, with the ideas it starts with made once. */
function Board({ of, from }: { of: () => Ideas; from?: (ideas: Ideas) => void }) {
  const [ideas] = useState(() => {
    const made = of();
    void made.refresh().then(() => from?.(made));
    return made;
  });
  return (
    <Surface>
      <IdeasBoard ideas={ideas} />
    </Surface>
  );
}

const Timer = () => <img src={red} alt="Kitchen timer, 2 minutes" width={150} height={150} style={{ display: "block" }} />;

/** Presses the button whose name starts with `name`, once the ideas are there. */
const press = (name: string) => async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const find = () => [...canvasElement.querySelectorAll("button")].find((button) => button.textContent.startsWith(name));
  while (!find()) await new Promise(requestAnimationFrame);
  find()!.click();
};

const meta = {
  title: "Feedback/IdeasBoard",
  component: IdeasBoard,
  parameters: { layout: "padded" },
  args: { ideas: undefined },
} satisfies Meta<typeof IdeasBoard>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Somebody new, who can read what everybody else wants. */
export const FirstTime: Story = {
  parameters: { screenshot: { name: "ideas-board-first-time", forcedColors: true } },
  render: () => <Board of={() => make({ others })} />,
};

/** The only person here: just the paper. */
export const NobodyElse: Story = { render: () => <Board of={() => make({})} /> };

/** What came back: a question, a finished idea, a no, and one kept off the board. */
export const Answers: Story = {
  parameters: { screenshot: { name: "ideas-board-answers", forcedColors: true } },
  render: () => (
    <Board
      of={() =>
        make(
          {
            yours: [
              asked,
              { ...arrived, id: "done", words: "keep the screen on" },
              { id: "no", words: "let me star recipes out of 5", state: "no", answer: "No. The heart already keeps the ones you like, and stars wouldn't help you pick dinner." },
              { id: "kept", words: "share my shopping with my neighbour at number 12", state: "kept", answer: "This one isn't going on the board, because it says where somebody lives. Send it without that and we'll look again.", canChange: true },
            ],
            others: [{ id: "timer", words: "can the steps have a timer", place: "building", wanted: true, count: 2, drawing }, ...others.slice(1)],
          },
          { show: () => {}, notify: { canAsk: () => true, ask: () => {} } },
        )
      }
    />
  ),
};

/** "Is this what you meant?" for one idea, before anything else. */
export const Question: Story = {
  parameters: { screenshot: { name: "ideas-board-question", forcedColors: true } },
  render: () => <Board of={() => make({ yours: [asked], others })} from={(ideas) => ideas.ask("mine")} />,
};

/** New words for an idea already sent. */
export const Rewording: Story = { render: () => <Board of={() => make({ yours: [asked] })} from={(ideas) => ideas.changeWords("mine")} /> };

/** What's behind somebody else's idea: why it waits, and a way to report it. */
export const ReadingMore: Story = { render: () => <Board of={() => make({ others })} />, play: press("cups to grams please") };

/** Taking everything back says what it does first. */
export const TakingBack: Story = { render: () => <Board of={() => make({ yours: [{ id: "mine", words: mine, state: "sent" }] })} />, play: press("Take back my ideas") };

/** The app takes no new ideas for now. */
export const Shut: Story = { render: () => <Board of={() => make({ open: false, others })} /> };

/** The ideas didn't load. What the person writes stays on the paper. */
export const DidNotLoad: Story = { render: () => <Board of={() => make({}, { store: store({ open: true, yours: [], others: [] }, true) })} /> };

/** The row in an app's settings. */
function Settings({ of }: { of: () => Ideas }) {
  const [ideas] = useState(of);
  return (
    <Surface>
      <IdeasRow ideas={ideas} onOpen={() => {}} />
    </Surface>
  );
}

/** The row in settings, with a question waiting. */
export const Row: Story = {
  parameters: { screenshot: { name: "ideas-board-row", forcedColors: true } },
  render: () => <Settings of={() => make({ yours: [{ ...asked, unseen: true }] })} />,
};

/** The row in settings when nothing has come back. */
export const RowWithoutNews: Story = { render: () => <Settings of={() => make({})} /> };

function Places() {
  const [ideas] = useState(() => {
    const made = make({ yours: [arrived] }, { show: () => {} });
    void made.refresh().then(() => made.show("mine"));
    return made;
  });
  const [isNew] = useState(() => make({ new: { id: "timer", spot: "recipe.timer", name: "the timer" } }));
  return (
    <Surface>
      <IdeasSpot ideas={ideas} spot="recipe.timer">
        <Timer />
      </IdeasSpot>
      <IdeasSpot ideas={isNew} spot="recipe.timer">
        <Timer />
      </IdeasSpot>
    </Surface>
  );
}

/** Where a finished idea is in the app: for the person who asked for it, and for everybody else. */
export const Spot: Story = { render: () => <Places /> };
