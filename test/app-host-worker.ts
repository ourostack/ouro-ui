import type { NormalReply } from "@/registry/ouro/lib/ouro/app-host-core";
import { serveBrain } from "@/registry/ouro/lib/ouro/app-host-brain";

/** A list in a file, for app-host-runtime.test.ts: it reads the list when it starts, and each press adds a byte and saves, or shares it. */
let list: number[] = [];
let saves = 0;
let shares = 0;

const screen = (text: string): NonNullable<NormalReply["tree"]> => ({
  id: "root", component: "Stack", props: {}, children: [
    { id: "text", component: "Text", props: { text }, children: [] },
    { id: "add", component: "Screen.Button", props: { label: "Add" }, children: [] },
  ],
});

serveBrain((message) => {
  if (message.type === "start") return { v: 3, tree: screen("opening"), jobs: [{ id: "open", kind: "file-read", input: { path: "list" } }] };
  if (message.type === "device" && message.change === "language") {
    if (message.value === "throw") throw new Error("the brain broke");
    if (message.value === "hang") for (;;);
    if (message.value === "share") return { v: 3, jobs: [{ id: `share-${++shares}`, kind: "share", input: { text: "Join me" } }] };
    list = [...list, list.length];
    return { v: 3, jobs: [{ id: `save-${++saves}`, kind: "file-write", input: { path: "list", bytes: new Uint8Array(list) } }] };
  }
  if (message.type === "answer") {
    if (message.id === "open" && message.result.ok) list = [...message.result.value as Uint8Array];
    return { v: 3, say: `${message.id} ${message.result.ok ? "ok" : message.result.error} ${list.length}` };
  }
  return { v: 3 };
});
