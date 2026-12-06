import { useState, type JSX } from "react";
import { AgentPane } from "@/registry/ouro/components/ouro/agent-pane/agent-pane";
import { Message } from "@/registry/ouro/components/ouro/message/message";

const threads = [
  { id: "release", title: "Plan the release", preview: "I will start with the change list." },
  { id: "tests", title: "Review the tests", preview: "The browser coverage is ready." },
  { id: "accessibility", title: "Check accessibility", preview: "I found two keyboard details to verify." },
];

export default function AgentPaneDemo(): JSX.Element {
  const [selectedThreadId, setSelectedThreadId] = useState("release");
  return (
    <div className="h-[420px] w-full overflow-hidden rounded-ouro-lg border border-border bg-background">
      <h2 className="sr-only">Agent conversation</h2>
      <AgentPane
        label="Ouro assistant"
        threadsLabel="Agent threads"
        threads={threads}
        selectedThreadId={selectedThreadId}
        onThreadSelect={setSelectedThreadId}
        messagesLabel="Conversation with Ouro"
        composerLabel="Message Ouro"
        onSend={() => {}}
      >
        {selectedThreadId === "release" ? (
          <>
            <Message role="user" name="You">Can you plan the next release?</Message>
            <Message role="assistant" name="Ouro">I will start with the change list, then check every release gate.</Message>
          </>
        ) : selectedThreadId === "tests" ? (
          <>
            <Message role="user" name="You">Review the browser coverage.</Message>
            <Message role="assistant" name="Ouro">The component tests cover thread switching and the visible resize handle.</Message>
          </>
        ) : (
          <>
            <Message role="user" name="You">Check the keyboard experience.</Message>
            <Message role="assistant" name="Ouro">The thread picker and pane handle both work without a pointer.</Message>
          </>
        )}
      </AgentPane>
    </div>
  );
}
