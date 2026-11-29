import { type AgentCase, hint } from "./shared.ts";

/** The queue-dock snippets in queue-dock.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "queueDock01", habit: "onDelete, as in list UIs", tsc: [hint("() => void", "Use <QueueDock onRemove={(id) => unqueue(id)}>")], dev: "<QueueDock onRemove={(id) => unqueue(id)}>", names: ["tsc", "dev"] },
  { id: "queueDock02", habit: "onSteer, for sending one at once", tsc: [hint("() => void", "Use <QueueDock onSendNow={(id) => sendNow(id)}>")], dev: "<QueueDock onSendNow={(id) => sendNow(id)}>", names: ["tsc", "dev"] },
];

/** Valid queue-dock snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["queueDockOk01"];
