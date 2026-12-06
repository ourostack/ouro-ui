"use client";

import type { HTMLAttributes, JSX, ReactNode, Ref } from "react";
import { Composer, type ComposerProps } from "@/registry/ouro/components/ouro/composer/composer";
import { ConversationList, type ConversationListItem } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";
import { Resizable, ResizablePanel } from "@/registry/ouro/components/ouro/resizable/resizable";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** The props AgentPane adds to the `<aside>` attributes it passes through. */
export interface AgentPaneOwnProps {
  /** Names the agent pane for screen readers. */
  label: string;
  /** Names the thread picker, and its compact heading. */
  threadsLabel: string;
  /** The agent's threads, in the order they show. */
  threads: readonly ConversationListItem[];
  /** The id of the thread whose messages and draft are open. */
  selectedThreadId: string;
  /** Called with a thread's id when the person selects it. */
  onThreadSelect: (id: string) => void;
  /** Names the active conversation for screen readers. */
  messagesLabel: string;
  /** The active thread's `Message`s, oldest first. */
  children: ReactNode;
  /** Names the message box for screen readers. */
  composerLabel: string;
  /** Called when the person sends a message. */
  onSend: ComposerProps["onSend"];
  /** Saves and restores the picker and conversation widths in local storage. */
  autoSaveId?: string | undefined;
  /** Layout only: the pane's size and margins (`w-full h-full`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;

  /** Not a prop. The selected thread is `selectedThreadId`: `<AgentPane selectedThreadId={threadId}>`. */
  threadId?: { "Use selectedThreadId={threadId}": never };
  /** Not a prop. A selection calls `onThreadSelect`: `<AgentPane onThreadSelect={selectThread}>`. */
  onSelect?: { "Use onThreadSelect={selectThread}": never };
  /** Not a prop. The messages are children: `<AgentPane>{messages}</AgentPane>`. */
  messages?: { "Pass the Message elements as children": never };
  /** Not a prop. The reply callback is `onSend`: `<AgentPane onSend={sendMessage}>`. */
  onSendMessage?: { "Use onSend={sendMessage}": never };
}

/** Props for {@link AgentPane}: its own props and the `<aside>` attributes it passes through. */
export type AgentPaneProps = Omit<HTMLAttributes<HTMLElement>, keyof AgentPaneOwnProps | "aria-label"> & AgentPaneOwnProps;

/**
 * A resizable side pane for an agent, with its thread picker beside the active conversation.
 * The header stays compact; the message list takes the space above a Composer that stays in the flow.
 * Switching threads gives the id to both the message list and Composer, restoring each thread's draft.
 *
 * Use `ThreadLayout` instead for a reply thread beside its conversation, and `Sheet` instead when the agent conversation
 * should cover the page temporarily.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/agent-pane
 *
 * @example
 * <AgentPane
 *   label="Ouro assistant"
 *   threadsLabel="Agent threads"
 *   threads={threads}
 *   selectedThreadId={threadId}
 *   onThreadSelect={setThreadId}
 *   messagesLabel="Conversation with Ouro"
 *   composerLabel="Message Ouro"
 *   onSend={send}
 * >
 *   {messages.map((message) => <Message key={message.id} role="assistant" name="Ouro">{message.text}</Message>)}
 * </AgentPane>
 * @claim "A resizable side pane for an agent, with its thread picker beside the active conversation." registry/ouro/components/ouro/agent-pane/agent-pane.test.tsx verify:testExists(registry/ouro/components/ouro/agent-pane/agent-pane.test.tsx::AgentPane layout > keeps the picker beside the active conversation at %dpx)
 * @claim "Switching threads gives the id to both the message list and Composer, restoring each thread's draft." registry/ouro/components/ouro/agent-pane/agent-pane.test.tsx verify:testExists(registry/ouro/components/ouro/agent-pane/agent-pane.test.tsx::AgentPane threads > switches the active message and restores each thread's Composer draft)
 */
export function AgentPane(props: AgentPaneProps): JSX.Element {
  const {
    label,
    threadsLabel,
    threads,
    selectedThreadId,
    onThreadSelect,
    messagesLabel,
    children,
    composerLabel,
    onSend,
    autoSaveId,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    threadId,
    onSelect,
    messages,
    onSendMessage,
    ...rest
  } = props;
  const selected = threads.find((thread) => thread.id === selectedThreadId);
  const title = selected === undefined ? label : typeof selected.title === "string" ? selected.title : selected.name;

  useAppearanceClassNameCheck(
    "AgentPane",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; AgentPane sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "AgentPane",
    process.env.NODE_ENV !== "production"
      ? () => [
          threadId !== undefined && ["threadId is not a prop; the selected thread is selectedThreadId", "<AgentPane selectedThreadId={threadId}>"],
          onSelect !== undefined && ["onSelect is not a prop; a thread selection calls onThreadSelect", "<AgentPane onThreadSelect={selectThread}>"],
          messages !== undefined && ["messages is not a prop; pass the Message elements as children", "<AgentPane>{messages}</AgentPane>"],
          onSendMessage !== undefined && ["onSendMessage is not a prop; the reply callback is onSend", "<AgentPane onSend={sendMessage}>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  return (
    <aside
      data-slot="agent-pane"
      ref={ref}
      {...rest}
      data-ouro="agent-pane"
      aria-label={label}
      className={cn("flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground", className)}
    >
      <Resizable autoSaveId={autoSaveId} className="flex-1">
        <ResizablePanel label={threadsLabel} defaultSize={30} minSize={20} maxSize={45} className="overflow-hidden">
          <div data-slot="agent-pane-threads" className="flex h-full min-h-0 min-w-0 flex-col">
            <div data-slot="agent-pane-threads-header" data-agent-pane-header="threads" className="shrink-0 border-b border-border px-3 py-2">
              <PaneHeader title={<Heading data-slot="agent-pane-threads-title" level={3} size="sm">{threadsLabel}</Heading>} />
            </div>
            <div data-slot="agent-pane-threads-scroll" className="min-h-0 flex-1 overflow-y-auto">
              <div data-slot="agent-pane-threads-content" className="pe-1">
                <ConversationList label={threadsLabel} items={threads} selectedId={selectedThreadId} onSelect={onThreadSelect} />
              </div>
            </div>
          </div>
        </ResizablePanel>
        <ResizablePanel label={messagesLabel} defaultSize={70} minSize={55} className="overflow-hidden">
          <div data-slot="agent-pane-conversation" className="flex h-full min-h-0 min-w-0 flex-col ps-1">
            <div data-slot="agent-pane-conversation-header" data-agent-pane-header="conversation" className="shrink-0 border-b border-border px-3 py-2">
              <PaneHeader title={<Heading data-slot="agent-pane-conversation-title" level={3} size="sm" truncate>{title}</Heading>} />
            </div>
            <MessageList label={messagesLabel} conversation={selectedThreadId} className="min-h-0 flex-1">
              {children}
            </MessageList>
            <div data-slot="agent-pane-composer" data-agent-pane-composer="" className="shrink-0 border-t border-border p-3">
              <Composer label={composerLabel} conversation={selectedThreadId} onSend={onSend} />
            </div>
          </div>
        </ResizablePanel>
      </Resizable>
    </aside>
  );
}
