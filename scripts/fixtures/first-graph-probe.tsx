import { createRoot } from "react-dom/client";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { Command } from "@/registry/ouro/components/ouro/command/command";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";

createRoot(document.body).render(
  <main>
    <Dialog title="Edit" trigger={<button>Edit</button>}>Edit an item</Dialog>
    <Sheet title="Details" trigger={<button>Details</button>}>Item details</Sheet>
    <Select label="Colour" name="colour" options={[{ value: "blue", label: "Blue" }, { value: "green", label: "Green" }]} />
    <Toaster />
    <EmojiPicker label="Reaction" trigger={<button>React</button>} categories={[{ label: "Faces", emoji: [{ emoji: "🙂", name: "Smile" }] }]} onSelect={() => {}} />
    <Command title="Find" trigger={<button>Find</button>} items={[{ label: "Open", onSelect: () => {} }]} />
    <Combobox label="Herb" name="herb" items={["Mint", "Dill"]} />
  </main>,
);
