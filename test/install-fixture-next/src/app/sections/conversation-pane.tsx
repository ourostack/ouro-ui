import { Composer } from "@/components/ouro/composer/composer";
import { ConversationPane } from "@/components/ouro/conversation-pane/conversation-pane";
import { Message } from "@/components/ouro/message/message";
import { PaneHeader } from "@/components/ouro/pane-header/pane-header";

async function sendMessage(text: string) {
  "use server";
  void text;
}

// expect: Crew discussion
// expect: Ouro pane message
// expect: aria-label="Crew conversation"
export default function ConversationPaneSection() {
  return (
    <ConversationPane label="Crew conversation" className="h-96" header={<PaneHeader title="Crew discussion" />} composer={<Composer label="Message crew" onSend={sendMessage} />}>
      <Message role="assistant" name="Ouro">Ouro pane message</Message>
    </ConversationPane>
  );
}
