import { QueueDock } from "@/components/ouro/queue-dock/queue-dock";

async function unqueue() {
  "use server";
}

// expect: data-ouro="queue-dock"
// expect: Rendered on the server
export default function QueueDockSection() {
  return <QueueDock items={[{ id: "q1", text: "Rendered on the server" }]} onRemove={unqueue} />;
}
