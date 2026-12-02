import { useState, useSyncExternalStore, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";

// The live demo at the top of docs/message-list/: the component as an app would use it, with its props, nothing else.

const replies = ["About an hour, somewhere warm.", "Yes, overnight in the fridge works too.", "Preheat to 230°C with steam.", "When it sounds hollow underneath."];
const questions = ["How long should the dough rest?", "Can it rest in the fridge?", "What temperature?", "How do I know it's done?"];

/** When each turn was asked: the first last night, the second this morning, each new one now. */
function askedAt(turn: number): Date {
  if (turn > 1) return new Date();
  const date = new Date();
  date.setDate(date.getDate() + turn - 1);
  date.setHours(turn === 0 ? 21 : 8, turn === 0 ? 12 : 30, 0, 0);
  return date;
}

const clock = (date: Date) => date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

const subscribeNever = () => () => {};

export default function MessageListDemo(): JSX.Element {
  // The times are the reader's, from their clock and time zone, which the prerender doesn't have: it draws an empty box of
  // the demo's height, and the browser draws the conversation once it has hydrated, so the two never disagree.
  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  return hydrated ? <Conversation /> : <div style={{ height: "calc(18rem + 0.75rem + 2.75rem)" }} />;
}

function Conversation(): JSX.Element {
  const [turns, setTurns] = useState(2);
  // Each turn's time, fixed when it is asked; the dividers between them are the list's own.
  const [asked, setAsked] = useState<Date[]>(() => [askedAt(0), askedAt(1)]);
  // Press L on a focused message to like it: Tab into the list, then the arrow keys move between messages.
  const [liked, setLiked] = useState<string[]>([]);
  return (
    <div className="grid gap-3">
      <MessageList
        label="Conversation with Ouro"
        className="h-72"
        onMessageKeyDown={(message, event) => {
          if (event.key.toLowerCase() === "l") setLiked((previous) => (previous.includes(message.id) ? previous : [...previous, message.id]));
        }}
      >
        {Array.from({ length: turns }, (_, turn) => [
          <Message key={`q${turn}`} id={`demo-q${turn}`} variant="chat" role="user" name="Ana Lind" time={clock(asked[turn]!)} dateTime={asked[turn]!.toISOString()}>
            {questions[turn % questions.length]}
            {liked.includes(`demo-q${turn}`) ? " ♥" : ""}
          </Message>,
          <Message
            key={`a${turn}`}
            id={`demo-a${turn}`}
            variant="chat"
            role="assistant"
            name="Ouro"
            time={clock(new Date(asked[turn]!.getTime() + 60_000))}
            dateTime={new Date(asked[turn]!.getTime() + 60_000).toISOString()}
          >
            {replies[turn % replies.length]}
            {liked.includes(`demo-a${turn}`) ? " ♥" : ""}
          </Message>,
        ])}
      </MessageList>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Drag the conversation to the side to see each message's time.</p>
        <Button onClick={() => {
            setAsked([...asked, askedAt(turns)]);
            setTurns(turns + 1);
          }}>
          Ask another question
        </Button>
      </div>
    </div>
  );
}
