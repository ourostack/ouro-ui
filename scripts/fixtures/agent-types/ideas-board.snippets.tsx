// What agents write with ideas-board: snippets whose cases are in ideas-board.cases.ts.
import { IdeasBoard, IdeasRow, IdeasSpot } from "@/registry/ouro/components/ouro/ideas-board/ideas-board";
import { createIdeas } from "@/registry/ouro/lib/ouro/ideas";

const ideas = createIdeas({
  app: "Weeknights",
  questions: ["what bugs you every single time?"],
  readBy: [],
  store: {
    load: async () => ({ open: true, yours: [], others: [] }),
    send: async ({ id, words }) => ({ id, words, state: "sent" }),
    yes: async (id) => ({ id, words: "a timer", state: "yes" }),
    changeWords: async (id, words) => ({ id, words, state: "sent" }),
    takeDown: async () => {},
    takeAllBack: async () => {},
    want: async (id, wanted) => ({ id, words: "a timer", place: "idea", wanted }),
    report: async () => {},
    saw: async () => {},
  },
});

export const ideasBoard01 = <IdeasRow ideas={ideas} onOpen={() => {}} href="/ideas" />;
export const ideasBoard02 = <IdeasBoard ideas={ideas} open />;
export const ideasBoard03 = <IdeasSpot ideas={ideas} spot="recipe.timer" name="recipe.timer">Timer</IdeasSpot>;
export const ideasBoardOk01 = <IdeasRow ideas={ideas} onOpen={() => {}} className="mt-2" />;
export const ideasBoardOk02 = <IdeasBoard ideas={ideas} headingLevel={2} className="mt-2" />;
export const ideasBoardOk03 = <IdeasSpot ideas={ideas} spot="recipe.timer" className="mt-2">Timer</IdeasSpot>;
