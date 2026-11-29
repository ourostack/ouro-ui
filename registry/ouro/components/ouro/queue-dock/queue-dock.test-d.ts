import { type ComponentProps } from "react";
import { expectTypeOf } from "vitest";
import { QueueDock, type QueueDockProps, type QueuedMessage } from "@/registry/ouro/components/ouro/queue-dock/queue-dock";
import { type QueueDockLabels } from "@/registry/ouro/components/ouro/queue-dock/queue-dock-styles";

// Type tests: `pnpm typecheck` compiles this file.

expectTypeOf<{ items: QueuedMessage[]; onRemove: (id: string) => void }>().toExtend<QueueDockProps>();
expectTypeOf<{
  items: readonly QueuedMessage[];
  onRemove: (id: string) => void;
  onEdit: (id: string) => void;
  onSendNow: (id: string) => void;
  labels: QueueDockLabels;
  className: "mb-2";
}>().toExtend<QueueDockProps>();
expectTypeOf<{ heading: (count: number) => string; empty: "Nada"; edit: "Editar"; sendNow: "Enviar"; remove: "Quitar" }>().toExtend<QueueDockLabels>();
expectTypeOf<{ id: "q1"; text: "Make it vegetarian" }>().toExtend<QueuedMessage>();
expectTypeOf<ComponentProps<typeof QueueDock>>().toEqualTypeOf<QueueDockProps>();

// items and onRemove are required, and a message needs its id and its text, as a string.
expectTypeOf<{ items: QueuedMessage[] }>().not.toExtend<QueueDockProps>();
expectTypeOf<{ onRemove: (id: string) => void }>().not.toExtend<QueueDockProps>();
expectTypeOf<{ id: "q1" }>().not.toExtend<QueuedMessage>();
expectTypeOf<{ id: "q1"; text: 4 }>().not.toExtend<QueuedMessage>();

// Guessed props name the fix.
expectTypeOf<{ items: QueuedMessage[]; onRemove: () => void; messages: QueuedMessage[] }>().not.toExtend<QueueDockProps>();
expectTypeOf<{ items: QueuedMessage[]; onRemove: () => void; queue: QueuedMessage[] }>().not.toExtend<QueueDockProps>();
expectTypeOf<{ items: QueuedMessage[]; onRemove: () => void; onDelete: () => void }>().not.toExtend<QueueDockProps>();
expectTypeOf<{ items: QueuedMessage[]; onRemove: () => void; onCancel: () => void }>().not.toExtend<QueueDockProps>();
expectTypeOf<{ items: QueuedMessage[]; onRemove: () => void; onSteer: () => void }>().not.toExtend<QueueDockProps>();
