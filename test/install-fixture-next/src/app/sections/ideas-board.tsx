import { IdeasSpot } from "@/components/ouro/ideas-board/ideas-board";

// expect: data-ouro="ideas-board"
// expect: Kitchen timer, 2 minutes
export default function IdeasBoardSection() {
  return (
    <IdeasSpot ideas={undefined} spot="recipe.timer">
      <p>Kitchen timer, 2 minutes</p>
    </IdeasSpot>
  );
}
