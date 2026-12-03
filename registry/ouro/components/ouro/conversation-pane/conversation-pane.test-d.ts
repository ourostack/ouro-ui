import { createElement, type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { ConversationPane, type ConversationPaneProps } from "@/registry/ouro/components/ouro/conversation-pane/conversation-pane";

expectTypeOf<ComponentProps<typeof ConversationPane>>().toEqualTypeOf<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; messageList: { conversation: "crew"; initialAnchor: "m1"; hasOlder: true } }>().toExtend<ConversationPaneProps>();
expectTypeOf<{ header: null; composer: null; children: null }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; composer: null; children: null }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; children: null }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; heading: "Crew" }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; messageList: { chrome: "floating" } }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; messageList: { label: "Other" } }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; messageList: { foot: null } }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; messageList: { style: { height: 100 } } }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; messageList: { className: "h-96" } }>().not.toExtend<ConversationPaneProps>();
expectTypeOf<{ label: "Crew"; header: null; composer: null; children: null; messageList: { children: null } }>().not.toExtend<ConversationPaneProps>();

// @ts-expect-error heading names the header fix.
createElement(ConversationPane, { label: "Crew", header: null, composer: null, children: null, heading: "Crew" });
