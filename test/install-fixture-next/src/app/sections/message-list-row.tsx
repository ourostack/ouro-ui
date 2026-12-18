import { MessageList } from "@/components/ouro/message/message-list";
import { MessageListRow } from "@/components/ouro/message/message-list-row";

// A thinking step MessageList tracks for growth but never reads aloud (no author), beside a row it does: both
// are in the server HTML, with the live region empty.
// expect: data-ouro-message-list-item=""
// expect: data-role="assistant"
// expect: Ouro is thinking
// expect: data-ouro-message-author=""
// expect: Ouro row reply
// expect: aria-live="polite"
export default function MessageListRowSection() {
  return (
    <MessageList label="Ouro row conversation" className="h-64">
      <MessageListRow role="assistant">Ouro is thinking</MessageListRow>
      <MessageListRow role="assistant" author="Ouro">
        Ouro row reply
      </MessageListRow>
    </MessageList>
  );
}
