import { createElement } from "react";
import { expectTypeOf } from "vitest";
import { Composer, type ComposerEditor, type ComposerProps, type ComposerQuote } from "@/registry/ouro/components/ouro/composer/composer";

// Type tests: `pnpm typecheck` compiles this file, and every `@ts-expect-error`
// fails the check if the line below it stops being an error.

expectTypeOf<ComposerEditor["insert"]>().toEqualTypeOf<(text: string, options?: { format?: "text" | "markdown" }) => void>();
expectTypeOf<"link">().toExtend<Parameters<ComposerEditor["format"]>[0]>();

// Valid shapes: the least it takes, and every prop.
expectTypeOf<{ label: "Message"; onSend: (text: string) => void }>().toExtend<ComposerProps>();
expectTypeOf<{
  label: "Message";
  onSend: (text: string) => void;
  value: "Hi";
  onValueChange: (value: string) => void;
  placeholder: "Write a message";
  sendOn: "mod-enter";
  sendLabel: "Post";
  showSendLabel: true;
  sending: true;
  sendingLabel: "Posting";
  sendWhileSending: true;
  sendDisabledReason: "Sending is off";
  disabled: false;
  attachments: null;
  attachmentsLabel: "Files";
  quote: { author: "Ana"; excerpt: "Lunch?"; onRemove: () => void; onActivate: () => void; label: "Quoting Ana"; removeLabel: "Remove quote" };
  actions: null;
  toolbar: false;
  description: "Ctrl+Enter to send";
  highlights: [{ start: 0; end: 2; label: "Suggested" }];
  rows: 2;
  maxRows: 6;
  expanded: true;
  onExpandedChange: (expanded: boolean) => void;
  expandLabel: "Long message";
  expandedRows: 8;
  expandedMaxRows: 24;
  formatting: true;
  editorRef: { current: null };
  pasteText: (data: DataTransfer) => string | undefined;
  name: "message";
  maxLength: 500;
  onPaste: () => void;
  className: "mt-2";
}>().toExtend<ComposerProps>();

// The label and onSend are required.
expectTypeOf<{ onSend: (text: string) => void }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message" }>().not.toExtend<ComposerProps>();

// A quote says who wrote it and what, and how to remove it.
expectTypeOf<{ author: "Ana"; excerpt: "Lunch?"; onRemove: () => void }>().toExtend<ComposerQuote>();
expectTypeOf<{ author: "Ana"; excerpt: "Lunch?" }>().not.toExtend<ComposerQuote>();
expectTypeOf<{ excerpt: "Lunch?"; onRemove: () => void }>().not.toExtend<ComposerQuote>();
expectTypeOf<{ author: "Ana"; onRemove: () => void }>().not.toExtend<ComposerQuote>();

// sendOn is a named key.
for (const sendOn of ["enter", "mod-enter"] as const) createElement(Composer, { label: "Message", onSend: () => {}, sendOn });
expectTypeOf<{ label: "Message"; onSend: () => void; sendOn: "shift-enter" }>().not.toExtend<ComposerProps>();

// It takes an image emoji catalogue, and only a catalogue.
expectTypeOf<{ label: "Message"; onSend: () => void; catalogue: { categories: [] } }>().toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; catalogue: "emoji" }>().not.toExtend<ComposerProps>();

// The guessed names are hint types that name the real prop.
expectTypeOf<{ label: "Message"; onSend: () => void; onSubmit: () => void }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; submitOnEnter: true }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; enterToSend: true }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; loading: true }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; sendDisabled: true }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; replyTo: "message-1" }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; expandable: true }>().not.toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; defaultExpanded: false }>().toExtend<ComposerProps>();

// The same checks through JSX.
// @ts-expect-error onSend is required.
createElement(Composer, { label: "Message" });
// @ts-expect-error sending is the prop.
createElement(Composer, { label: "Message", onSend: () => {}, loading: true });

// format is plain or rich, and a guessed value is a type error that names the two.
for (const format of ["plain", "rich"] as const) createElement(Composer, { label: "Message", onSend: () => {}, format });
expectTypeOf<{ label: "Message"; onSend: () => void; format: "markdown" }>().not.toExtend<ComposerProps>();

// resizable takes a label and the height in px, or null at the smallest; resize is a type error that names the fix.
expectTypeOf<{ label: "Message"; onSend: () => void; resizable: true; resizeLabel: "Resize"; height: number | null; onHeightChange: (height: number | null) => void }>().toExtend<ComposerProps>();
expectTypeOf<{ label: "Message"; onSend: () => void; resize: true }>().not.toExtend<ComposerProps>();
