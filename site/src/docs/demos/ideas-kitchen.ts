import { IdeasRefusal, type IdeasStore } from "@/registry/ouro/lib/ouro/ideas";
import type { IdeaMineInput, IdeaOtherInput, IdeasPageInput } from "@/registry/ouro/lib/ouro/ideas-page";

// A pretend cooking app's ideas, kept in memory, for the IdeasBoard demos. A real app's store calls its own server.

const svg = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${body}</svg>`)}`;

const ticks = Array.from({ length: 12 }, (_, at) => `<path d="M75 30v6" transform="rotate(${at * 30} 75 75)"/>`).join("");
const hand = '<path d="M75 75V42" transform="rotate(60 75 75)" stroke-width="4" stroke-linecap="round"/>';
const pencilDial = `<g fill="none" stroke="#3b3b40" stroke-width="1.8"><circle cx="75" cy="75" r="67"/><circle cx="76.5" cy="74" r="67"/><circle cx="75" cy="75" r="48"/><circle cx="76" cy="74" r="48"/>${ticks}${hand}</g>`;
const pencilLine = (y: number, width: number) => `<path d="M24 ${y}h${width}" stroke="#b9b9be" stroke-width="7" stroke-linecap="round"/>`;

/** The finished timer, in the app's own colours. */
export const timerPicture = svg(
  `viewBox="0 0 150 150" width="150" height="150"><circle cx="75" cy="75" r="67" fill="#cc3329"/><circle cx="75" cy="75" r="48" fill="#fffcf5"/><g stroke="#3b3b40" stroke-width="1.8">${ticks}${hand}</g>`,
);

/** The timer in pencil: on the recipe's page, and by itself. */
export const timerDrawing = {
  screen: svg(
    `viewBox="0 0 320 340" width="320" height="340"><rect width="320" height="340" fill="#fff"/><path d="M24 34h170" stroke="#3b3b40" stroke-width="11" stroke-linecap="round"/>${pencilLine(68, 150)}${pencilLine(94, 210)}${pencilLine(120, 130)}<g transform="translate(85 156)">${pencilDial}</g>`,
  ),
  alone: svg(`viewBox="0 0 150 150" width="150" height="150">${pencilDial}`),
  says: "A kitchen timer under the steps",
};

const myWords = "a timer on each step so i stop burning the garlic";

const ours = (others = 0): IdeaOtherInput[] => [
  { id: "pantry", words: "tell me what i can cook with what's already in my fridge", place: "idea", count: others, canReport: false },
  { id: "halves", words: "halve a recipe", line: "One tap, and every amount changes.", place: "idea", count: others, canReport: false },
];

const friends: IdeaOtherInput[] = [
  { id: "bright", words: "keep the screen on while i'm cooking", place: "in" },
  { id: "read", words: "read the steps out loud, my hands are always covered in flour", place: "building", count: 2 },
  { id: "grams", words: "cups to grams please", place: "idea", answer: "We like it. It's after the reading out loud.", count: 1 },
  ...ours(2),
];

const crowd: IdeaOtherInput[] = [
  ...friends.map((idea) => ({ ...idea, count: 212 })),
  ...["something for", "remember what i did with", "plan a week around", "a shopping list for", "a photo of every step for"].flatMap((start) =>
    ["leftover rice", "one pan", "no oven", "a toddler", "a slow cooker", "ten minutes", "no onions", "an air fryer"].map((end) => `${start} ${end}`),
  ).map((words, at): IdeaOtherInput => ({ id: `crowd-${at + 1}`, words, place: "idea", count: 212 })),
];

const finished: IdeaOtherInput = { id: "timer", words: "can the steps have a timer", place: "in", drawing: timerDrawing, spot: "recipe.timer" };

/** One person's view of the app: what they've sent, what others have, and whether the timer is in the app yet. */
export interface Side {
  id: string;
  who: string;
  page: IdeasPageInput;
  hasTimer?: boolean;
}

/** Everybody who sees the board in the app. */
export const sides: Side[] = [
  { id: "new", who: "Is new", page: { others: friends } },
  { id: "sent", who: "Sent an idea", page: { yours: [{ id: "mine", words: myWords, state: "sent" }], others: friends } },
  {
    id: "asked",
    who: "Got an answer",
    page: { yours: [{ id: "mine", words: myWords, state: "asked", line: "Every step with a time gets its own timer.", drawing: timerDrawing, unseen: true }], others: friends },
  },
  { id: "arrived", who: "Their idea is in", hasTimer: true, page: { yours: [{ id: "mine", words: myWords, state: "in", drawing: timerDrawing, spot: "recipe.timer", unseen: true }], others: friends } },
  { id: "wants", who: "Wants somebody else's", page: { others: friends.map((idea) => (idea.id === "pantry" ? { ...idea, wanted: true } : idea)) } },
  { id: "wanted", who: "What they wanted is in", hasTimer: true, page: { others: [{ ...finished, wanted: true, unseen: true }, ...friends] } },
  { id: "reads", who: "Only reads", page: { others: friends } },
  { id: "meets", who: "Meets something new", hasTimer: true, page: { others: [finished, ...friends], new: { id: "timer", spot: "recipe.timer", name: "the timer" } } },
  {
    id: "no",
    who: "Is told no",
    page: { yours: [{ id: "mine", words: "let me star recipes out of 5", state: "no", answer: "No. The heart already keeps the ones you like, and stars wouldn't help you pick dinner.", unseen: true }], others: friends },
  },
  {
    id: "kept",
    who: "Has theirs kept off the board",
    page: {
      yours: [
        {
          id: "mine",
          words: "share my shopping with my neighbour at number 12",
          state: "kept",
          answer: "This one isn't going on the board, because it says where somebody lives. Send it without that and we'll look again.",
          unseen: true,
          canChange: true,
        },
      ],
      others: friends,
    },
  },
  { id: "reports", who: "Reports somebody else's", page: { others: [{ id: "rude", words: "my flatmate's cooking is rubbish, ban him", place: "idea" }, ...friends] } },
  { id: "only", who: "Is the only one there", page: { yours: [{ id: "mine", words: myWords, state: "sent" }], others: ours() } },
  { id: "crowd", who: "Is one of thousands", page: { others: crowd } },
  { id: "gone", who: "Wanted one that was taken back", page: { others: [{ id: "gone", line: "The list would sort itself by aisle.", place: "building", wanted: true, count: 1 }, ...friends] } },
];

/** What the two people who never open the board get, from an app's own service. */
export const behind = [
  { id: "owns", who: "Owns the app", gets: "Let people cook along together, live. 4 people want it. Build it?" },
  {
    id: "builds",
    who: "Builds it",
    gets: "On a recipe's page, give every step that has a time its own timer. It starts on a tap and rings when it's done.\nDrawing: a kitchen timer under the steps\nWaiting for it: 3 people",
  },
];

/** Ideas kept in memory. Every call gives back a copy, as a server would. */
export function kitchen(start: IdeasPageInput): IdeasStore {
  const page = structuredClone({ ...start, yours: start.yours ?? [], others: start.others ?? [] }) as IdeasPageInput & { yours: IdeaMineInput[]; others: IdeaOtherInput[] };
  function find<T extends { id: string }>(ideas: T[], id: string): T {
    const idea = ideas.find((one) => one.id === id);
    if (!idea) throw new IdeasRefusal("That one's gone.");
    return idea;
  }
  return {
    load: async () => structuredClone(page),
    send: async ({ id, words }) => {
      const before = page.yours.find((idea) => idea.id === id);
      if (before) return structuredClone(before);
      const sent: IdeaMineInput = { id, words, state: "sent" };
      page.yours.unshift(sent);
      return { ...sent };
    },
    yes: async (id) => structuredClone(Object.assign(find(page.yours, id), { state: "yes" })),
    changeWords: async (id, words) => {
      const at = page.yours.indexOf(find(page.yours, id));
      page.yours[at] = { id, words, state: "sent" };
      return { id, words, state: "sent" };
    },
    takeDown: async (id) => {
      page.yours = page.yours.filter((idea) => idea.id !== id);
    },
    takeAllBack: async () => {
      page.yours = [];
      for (const idea of page.others) idea.wanted = false;
    },
    want: async (id, wanted) => structuredClone(Object.assign(find(page.others, id), { wanted })),
    report: async (id) => {
      page.others = page.others.filter((idea) => idea.id !== id);
    },
    saw: async (seen) => {
      for (const { id } of seen) for (const idea of [...page.yours, ...page.others]) if (idea.id === id) idea.unseen = false;
      if (seen.some(({ id }) => id === page.new?.id)) delete page.new;
    },
    // This example's drawings are whole pictures. An app gives the address its own server keeps one at.
    picture: (name) => name,
  };
}

/** What Weeknights tells its board, besides where the ideas are kept. */
export const weeknights = {
  app: "Weeknights",
  questions: ["what do you keep having to look up?", "what bugs you every single time?", "what's missing when your hands are full?"],
  readBy: ["Cloudflare"],
};
