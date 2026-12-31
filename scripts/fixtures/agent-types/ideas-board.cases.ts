import { type AgentCase, hint } from "./shared.ts";

/** The ideas-board snippets in ideas-board.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "ideasBoard01", habit: "href for the row's page", tsc: [hint("string", 'Use onOpen={() => navigate("/ideas")}')], dev: '<IdeasRow onOpen={() => navigate("/ideas")} />', names: ["tsc", "dev"] },
  { id: "ideasBoard02", habit: "open, as if the board were a dialog", tsc: [`error TS2322: Type 'boolean' is not assignable to type '{ "Show <IdeasBoard ideas={ideas} /> on a page of its own": never; }'.`], dev: "<IdeasBoard ideas={ideas} />", names: ["tsc", "dev"] },
  { id: "ideasBoard03", habit: "name for the place in the app", tsc: [hint("string", 'Use <IdeasSpot spot="recipe.timer">')], dev: '<IdeasSpot spot="recipe.timer">', names: ["tsc", "dev"] },
];

/** Valid ideas-board snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["ideasBoardOk01", "ideasBoardOk02", "ideasBoardOk03"];
