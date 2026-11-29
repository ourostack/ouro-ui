import { type JSX } from "react";
import { QueueDock } from "@/registry/ouro/components/ouro/queue-dock/queue-dock";

// The live demo at the top of docs/queue-dock/: the component as an app would use it, with its props, nothing else.

export default function QueueDockDemo(): JSX.Element {
  return (
    <div className="grid w-full max-w-xl gap-3">
      <QueueDock
        items={[
          { id: "q1", text: "Make one of them vegetarian, please." },
          { id: "q2", text: "And keep everything under 40 minutes." },
        ]}
        onEdit={() => {}}
        onSendNow={() => {}}
        onRemove={() => {}}
      />
    </div>
  );
}
