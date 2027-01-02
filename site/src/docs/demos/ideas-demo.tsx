import { useEffect, useRef, useState, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { CodeBlock } from "@/registry/ouro/components/ouro/code-block/code-block";
import { Collapsible } from "@/registry/ouro/components/ouro/collapsible/collapsible";
import { IdeasBoard, IdeasRow, IdeasSpot } from "@/registry/ouro/components/ouro/ideas-board/ideas-board";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Separator } from "@/registry/ouro/components/ouro/separator/separator";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import { createIdeas, type Ideas } from "@/registry/ouro/lib/ouro/ideas";
import { useIdeas } from "@/registry/ouro/lib/ouro/use-ideas";
import { behind, kitchen, sides, timerPicture, weeknights, type Side } from "./ideas-kitchen";

// The live demo at the top of docs/ideas-board/: a pretend cooking app, seen by each person who meets its idea board.

/** What an agent reads of the same ideas, and what it can do now. It follows what the person does. */
function ForAgents({ ideas }: { ideas: Ideas }): JSX.Element {
  useIdeas(ideas);
  return (
    <Collapsible title="What an agent sees">
      <CodeBlock language="json" title="ideas.agent" code={JSON.stringify({ read: ideas.agent.read(), actions: ideas.agent.actions() }, null, 2)} wrap />
    </Collapsible>
  );
}

function Weeknights({ side }: { side: Side }): JSX.Element {
  const [at, setAt] = useState<"recipe" | "ideas">("recipe");
  const [went, setWent] = useState(0);
  const goToTimer = (): void => {
    setAt("recipe");
    setWent((times) => times + 1);
  };
  const [ideas] = useState(() => createIdeas({ ...weeknights, store: kitchen(side.page), show: goToTimer }));
  const back = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  // Each page takes focus when it opens, as an app's router would have it.
  const shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    (at === "ideas" ? back : title).current?.focus();
  }, [at]);

  // Going to a finished idea takes focus to it, even from further down the same page.
  const timer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (went > 0) timer.current?.focus();
  }, [went]);

  return (
    <>
      <div className="grid min-w-0 gap-5 rounded-ouro-xl border border-border bg-background p-5">
        {at === "ideas" ? (
          <>
            <Button ref={back} variant="plain" tone="secondary" size="sm" className="justify-self-start" onClick={() => setAt("recipe")}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg> Garlic noodles
            </Button>
            <IdeasBoard ideas={ideas} headingLevel={2} />
          </>
        ) : (
          <>
            <Heading ref={title} level={2} size="lg" tabIndex={-1} className="outline-none">
              Garlic noodles
            </Heading>
            <ol className="m-0 grid gap-2 ps-5">
              <li>Boil the noodles.</li>
              <li>Fry the garlic for two minutes.</li>
              <li>Toss it all together.</li>
            </ol>
            {side.hasTimer && (
              <div ref={timer} tabIndex={-1} role="group" aria-label="Timer for step 2" className="outline-none">
                <IdeasSpot ideas={ideas} spot="recipe.timer">
                  <img src={timerPicture} alt="Kitchen timer, 2 minutes" width={150} height={150} className="block" />
                </IdeasSpot>
              </div>
            )}
            <Separator />
            <IdeasRow ideas={ideas} onOpen={() => setAt("ideas")} />
          </>
        )}
      </div>
      <ForAgents ideas={ideas} />
    </>
  );
}

export function IdeasDemo(): JSX.Element {
  const [id, setId] = useState("new");
  const side = sides.find((one) => one.id === id);
  const other = behind.find((one) => one.id === id);
  return (
    <div className="mx-auto grid w-full max-w-md min-w-0 gap-5">
      <Select label="See it as somebody who" value={id} onValueChange={(next) => setId(next ?? "new")} options={[...sides, ...behind].map(({ id: value, who }) => ({ value, label: who }))} />
      {side && <Weeknights key={id} side={side} />}
      {other && <Text className="whitespace-pre-line">{other.gets}</Text>}
    </div>
  );
}
