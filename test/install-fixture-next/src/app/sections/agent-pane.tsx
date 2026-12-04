import { AgentPane } from "@/components/ouro/agent-pane/agent-pane";
import { Message } from "@/components/ouro/message/message";

async function selectThread(_id: string) {
  "use server";
}

async function sendMessage(_text: string) {
  "use server";
}

// expect: data-ouro="agent-pane"
// expect: Ouro agent threads
// expect: Ouro release plan
// expect: Ouro agent reply
// expect: Message Ouro agent
export default function AgentPaneSection() {
  return (
    <div style={{ height: 320 }}>
      <AgentPane
        label="Ouro agent"
        threadsLabel="Ouro agent threads"
        threads={[{ id: "release", title: "Ouro release plan" }]}
        selectedThreadId="release"
        onThreadSelect={selectThread}
        messagesLabel="Ouro agent conversation"
        composerLabel="Message Ouro agent"
        onSend={sendMessage}
      >
        <Message role="assistant" name="Ouro">Ouro agent reply</Message>
      </AgentPane>
    </div>
  );
}
