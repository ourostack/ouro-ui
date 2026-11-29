// What agents write with queue-dock: snippets whose cases are in queue-dock.cases.ts.
import { QueueDock } from "@/registry/ouro/components/ouro/queue-dock/queue-dock";

export const queueDock01 = <QueueDock items={[{ id: "q1", text: "Make it vegetarian" }]} onRemove={() => {}} onDelete={() => {}} />;
export const queueDock02 = <QueueDock items={[{ id: "q1", text: "Make it vegetarian" }]} onRemove={() => {}} onSteer={() => {}} />;
export const queueDockOk01 = <QueueDock items={[{ id: "q1", text: "Make it vegetarian" }]} onRemove={() => {}} onEdit={() => {}} onSendNow={() => {}} labels={{ remove: "Take out" }} className="mb-2" />;
