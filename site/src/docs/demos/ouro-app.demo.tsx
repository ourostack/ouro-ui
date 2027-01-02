import { Children, useRef, useState, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ConfirmDialog } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { ItemGroup } from "@/registry/ouro/components/ouro/item/item-group";
import { OuroApp } from "@/registry/ouro/components/ouro/ouro-app/ouro-app";
import type { OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { useRefusedEvent } from "@/registry/ouro/lib/ouro/use-refused-event";

const parts = {
  "App.AddItem": {
    description: "A field for one more thing on the list.",
    namedBy: "label",
    props: { label: { description: "What to type.", required: true, type: { kind: "string" } } },
    events: { add: { description: "A person added it.", value: { words: { description: "What they typed.", type: "string" } } } },
  },
  "App.List": {
    description: "Rows of names, each with its own button.",
    namedBy: "label",
    props: {
      label: { description: "The words over the list.", required: true, type: { kind: "string" } },
      empty: { description: "What it says with no rows.", required: true, type: { kind: "string" } },
      names: { description: "A name for each row.", required: true, type: { kind: "strings" } },
      children: { description: "A button for each row, in the same order.", type: { kind: "children" } },
    },
  },
  "App.Confirm": {
    description: "A question to answer before something is deleted.",
    namedBy: "title",
    covers: true,
    props: {
      title: { description: "The question.", required: true, type: { kind: "string" } },
      confirmLabel: { description: "The words on the button that does it.", required: true, type: { kind: "string" } },
      exact: { description: "An answer counts only for the question the person saw.", type: { kind: "boolean", default: false } },
    },
    events: { confirm: { description: "A person said yes." }, cancel: { description: "A person changed their mind." } },
  },
} as const;

function AddItem({ node: { id, props }, emit }: OuroScreenPartProps) {
  const [words, setWords] = useState("");
  const sent = useRef("");
  useRefusedEvent(id, () => setWords(sent.current));
  return (
    <form className="flex items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      if (!words.trim()) return;
      sent.current = words;
      emit("add", { words });
      setWords("");
    }}>
      <TextField className="flex-1" label={props.label as string} value={words} onValueChange={setWords} />
      <Button type="submit">Add</Button>
    </form>
  );
}

function List({ node: { props, children: buttons }, children }: OuroScreenPartProps) {
  const drawn = Children.toArray(children);
  return (
    <ItemGroup label={props.label as string} empty={props.empty as string}>
      {(props.names as string[]).map((name, index) => <Item key={buttons[index]!.id} title={name} actions={drawn[index]} />)}
    </ItemGroup>
  );
}

function Confirm({ node: { props }, emit }: OuroScreenPartProps) {
  return <ConfirmDialog open onOpenChange={() => emit("cancel")} title={props.title as string} confirmLabel={props.confirmLabel as string} tone="destructive" onConfirm={() => emit("confirm")} />;
}

const makeWorker = () => new Worker(new URL("./groceries.worker.ts", import.meta.url), { type: "module" });

export default function OuroAppDemo(): JSX.Element {
  return <OuroApp name="groceries" appVersion="1" worker={makeWorker} parts={parts} components={{ "App.AddItem": AddItem, "App.List": List, "App.Confirm": Confirm }} className="w-full max-w-md" />;
}
