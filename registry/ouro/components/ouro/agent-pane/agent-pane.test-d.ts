import { type ComponentProps, type ReactNode } from "react";
import { expectTypeOf } from "vitest";
import { AgentPane, type AgentPaneProps } from "@/registry/ouro/components/ouro/agent-pane/agent-pane";
import type { ConversationListItem } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";

expectTypeOf<{
  label: "Ouro assistant";
  threadsLabel: "Agent threads";
  threads: ConversationListItem[];
  selectedThreadId: "plan";
  onThreadSelect: (id: string) => void;
  messagesLabel: "Conversation with Ouro";
  children: ReactNode;
  composerLabel: "Message Ouro";
  onSend: AgentPaneProps["onSend"];
}>().toExtend<AgentPaneProps>();
expectTypeOf<{
  label: string;
  threadsLabel: string;
  threads: readonly ConversationListItem[];
  selectedThreadId: string;
  onThreadSelect: (id: string) => void;
  messagesLabel: string;
  children: ReactNode;
  composerLabel: string;
  onSend: AgentPaneProps["onSend"];
  autoSaveId: "agent-work";
  className: "h-full";
}>().toExtend<AgentPaneProps>();
expectTypeOf<ComponentProps<typeof AgentPane>>().toEqualTypeOf<AgentPaneProps>();

expectTypeOf<{ label: string }>().not.toExtend<AgentPaneProps>();
expectTypeOf<{ label: string; threadsLabel: string; threads: ConversationListItem[] }>().not.toExtend<AgentPaneProps>();
expectTypeOf<{ label: string; threadsLabel: string; threads: ConversationListItem[]; selectedThreadId: string }>().not.toExtend<AgentPaneProps>();
expectTypeOf<{ label: string; threadsLabel: string; threads: ConversationListItem[]; selectedThreadId: string; onThreadSelect: (id: string) => void }>().not.toExtend<AgentPaneProps>();

expectTypeOf<{
  label: string;
  threadsLabel: string;
  threads: ConversationListItem[];
  selectedThreadId: string;
  onThreadSelect: (id: string) => void;
  messagesLabel: string;
  children: ReactNode;
  composerLabel: string;
  onSend: AgentPaneProps["onSend"];
  threadId: string;
}>().not.toExtend<AgentPaneProps>();
expectTypeOf<{
  label: string;
  threadsLabel: string;
  threads: ConversationListItem[];
  selectedThreadId: string;
  onThreadSelect: (id: string) => void;
  messagesLabel: string;
  children: ReactNode;
  composerLabel: string;
  onSend: AgentPaneProps["onSend"];
  onSelect: (id: string) => void;
}>().not.toExtend<AgentPaneProps>();
