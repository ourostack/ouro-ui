import { useState, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ConversationPane } from "@/registry/ouro/components/ouro/conversation-pane/conversation-pane";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";

export default function ConversationPaneDemo(): JSX.Element {
  const [sent, setSent] = useState<string[]>([]);
  const [joined, setJoined] = useState(false);
  return (
    <ConversationPane
      label="Crew conversation"
      className="h-96"
      header={<PaneHeader title="Crew" className="px-3" />}
      pinned={{ title: "Meeting in progress", children: <Button onClick={() => setJoined((value) => !value)}>{joined ? "Leave meeting" : "Join meeting"}</Button> }}
      composer={<Composer label="Message crew" placeholder="Write a message" onSend={(text) => setSent((items) => [...items, text])} />}
    >
      <Message role="user" name="Ana" variant="chat">The agenda is ready for review.</Message>
      <Message role="assistant" name="Ouro" variant="chat">Great, I'll bring the launch checklist.</Message>
      {sent.map((text, index) => <Message key={index} role="user" name="Ana" variant="chat">{text}</Message>)}
    </ConversationPane>
  );
}
