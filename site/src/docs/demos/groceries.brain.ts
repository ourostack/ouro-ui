import type { ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import type { Brain } from "@/registry/ouro/lib/ouro/app-host-brain";
import type { Job, Message, NormalReply } from "@/registry/ouro/lib/ouro/app-host-core";

interface Grocery {
  id: number;
  name: string;
}

const FILE = "groceries.json";
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });

/** The whole app: what is on the list, what each press does, and what every screen says. Nothing in it knows of a browser. */
export function groceries(): Brain {
  let list: Grocery[] = [];
  /** The one it asks about before it deletes it. */
  let asking: Grocery | undefined;
  let problem: "open" | "save" | undefined;
  // A job's id is used once.
  let opens = 0;
  let saves = 0;

  const screen = (): ComposedNode => node("screen", "Stack", {}, [
    node("title", "Heading", { text: "Groceries" }),
    ...(problem ? [
      node("problem", "Alert", { tone: "danger", title: problem === "open" ? "Your list didn't open" : "Your last change isn't saved", text: "It can be that this device is full." }),
      node("again", "Screen.Button", { label: "Try again", variant: "soft" }),
    ] : []),
    ...(problem === "open" ? [] : [
      node("add", "App.AddItem", { label: "Something to buy" }),
      node("list", "App.List", { label: "To buy", empty: "Nothing to buy.", names: list.map(({ name }) => name) }, list.map(({ id, name }) =>
        node(`delete-${id}`, "Screen.Button", { label: "Delete", "@label": `Delete ${name}`, variant: "plain", tone: "destructive", size: "sm" }))),
    ]),
    ...(asking ? [node("ask", "App.Confirm", { title: `Delete ${asking.name}?`, confirmLabel: "Delete", exact: true })] : []),
  ]);

  const open = (): NormalReply => ({ v: 3, jobs: [{ id: `open-${++opens}`, kind: "file-read", input: { path: FILE } }] });
  const save = (): Job[] => [{ id: `save-${++saves}`, kind: "file-write", input: { path: FILE, bytes: new TextEncoder().encode(JSON.stringify(list)) } }];
  const show = (more: Partial<NormalReply> = {}): NormalReply => ({ v: 3, tree: screen(), canBack: asking !== undefined, ...more });
  const stopAsking = (): NormalReply => {
    const focus = `delete-${asking!.id}`;
    asking = undefined;
    return show({ focus });
  };

  const pressed = (event: Message & { type: "event" }): NormalReply => {
    if (event.id === "again") {
      if (problem === "open") return open();
      return { v: 3, jobs: save() };
    }
    if (event.id === "add") {
      const name = (event.value as { words: string }).words.trim();
      if (!name) return { v: 3 };
      list = [...list, { id: Math.max(0, ...list.map(({ id }) => id)) + 1, name }];
      return show({ jobs: save(), say: `${name} added` });
    }
    if (event.id === "ask") {
      if (event.event === "cancel") return stopAsking();
      const gone = asking!;
      asking = undefined;
      list = list.filter(({ id }) => id !== gone.id);
      return show({ jobs: save(), focus: "title", say: `${gone.name} deleted` });
    }
    asking = list.find(({ id }) => event.id === `delete-${id}`);
    return show();
  };

  return (message) => {
    switch (message.type) {
      case "start": return open();
      case "event": return pressed(message);
      case "answer": {
        const { id, result } = message;
        if (id === `open-${opens}`) {
          problem = result.ok || result.error === "missing" ? undefined : "open";
          if (result.ok) list = JSON.parse(new TextDecoder().decode(result.value as Uint8Array)) as Grocery[];
          else if (!problem) list = ["Lemons", "Orzo", "Parsley"].map((name, index) => ({ id: index + 1, name }));
          return show();
        }
        // An older save says nothing of the newest list.
        if (id !== `save-${saves}`) return { v: 3 };
        problem = result.ok ? undefined : "save";
        return show();
      }
      case "device": return message.change === "back" && asking ? stopAsking() : { v: 3 };
      default: return { v: 3 };
    }
  };
}
