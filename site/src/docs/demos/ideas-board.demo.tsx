import { useState, type JSX } from "react";
import { IdeasBoard } from "@/registry/ouro/components/ouro/ideas-board/ideas-board";
import { createIdeas } from "@/registry/ouro/lib/ouro/ideas";
import { kitchen, weeknights } from "../ideas-kitchen";

// The live demo of the idea board in the component index: the component as an app would use it. Its docs page has ideas-board.page-demo.tsx.

export default function IdeasBoardDemo(): JSX.Element {
  const [ideas] = useState(() => createIdeas({ ...weeknights, store: kitchen({ others: [{ id: "grams", words: "cups to grams please", place: "idea" }] }) }));
  return <IdeasBoard ideas={ideas} headingLevel={2} className="max-w-sm" />;
}
