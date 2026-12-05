import { useEffect, useState, type JSX } from "react";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { MessageListRow } from "@/registry/ouro/components/ouro/message/message-list-row";

// The live demo at the top of docs/message-list-row/: a transcript an app builds itself, mixing MessageListRow (a
// thinking step and a tool call, both untracked for announcement) with a reply that gets an author and is announced once.

export default function MessageListRowDemo(): JSX.Element {
  const [stage, setStage] = useState<"thinking" | "tool" | "replying" | "done">("thinking");
  const [replyText, setReplyText] = useState("");
  const fullReply = "The dough needs about an hour, covered, somewhere warm.";

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => setStage("tool"), 900));
    timers.push(setTimeout(() => setStage("replying"), 1800));
    let chars = 0;
    const grow = () => {
      chars += 6;
      setReplyText(fullReply.slice(0, chars));
      if (chars < fullReply.length) timers.push(setTimeout(grow, 120));
      else setStage("done");
    };
    timers.push(setTimeout(grow, 1800));
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <MessageList label="Conversation with Ouro" className="h-72">
      <MessageListRow key="q" role="user" author="Ana Lind">
        How long should the dough rest?
      </MessageListRow>
      <MessageListRow key="thinking" role="assistant" streaming={stage === "thinking"}>
        Thinking: checking the recipe's proofing time…
      </MessageListRow>
      {(stage === "tool" || stage === "replying" || stage === "done") && (
        <MessageListRow key="tool" role="assistant" streaming={stage === "tool"}>
          Tool call: lookup_recipe("sourdough proofing time")
        </MessageListRow>
      )}
      {(stage === "replying" || stage === "done") && (
        <MessageListRow key="reply" role="assistant" author="Ouro" streaming={stage === "replying"}>
          {replyText}
        </MessageListRow>
      )}
    </MessageList>
  );
}
