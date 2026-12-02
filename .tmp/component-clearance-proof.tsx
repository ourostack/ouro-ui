import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Button } from "../registry/ouro/components/ouro/button/button.tsx";
import { EmojiPicker as PickerBefore } from "./picker-before.tsx";
import { EmojiPicker as PickerAfter } from "../registry/ouro/components/ouro/emoji-picker/emoji-picker.tsx";
import { ChatHeader as HeaderBefore } from "./chat-header-before.tsx";
import { ChatHeader as HeaderAfter } from "../registry/ouro/components/ouro/chat-header/chat-header.tsx";
import { Composer as ComposerBefore } from "./composer-before.tsx";
import { Composer as ComposerAfter } from "../registry/ouro/components/ouro/composer/composer.tsx";
import { TextField as FieldBefore } from "./text-field-before.tsx";
import { TextField as FieldAfter } from "../registry/ouro/components/ouro/text-field/text-field.tsx";
import { Popover as PopoverBefore } from "./popover-before.tsx";
import { Popover as PopoverAfter } from "../registry/ouro/components/ouro/popover/popover.tsx";
import "./component-clearance-proof.css";

const query = new URLSearchParams(location.search);
const before = query.has("before");
const Picker = before ? PickerBefore : PickerAfter;
const Header = before ? HeaderBefore : HeaderAfter;
const Composer = before ? ComposerBefore : ComposerAfter;
const Field = before ? FieldBefore : FieldAfter;
const Popover = before ? PopoverBefore : PopoverAfter;

document.documentElement.style.setProperty("--ouro-gap-min", query.get("component") === "popover" ? "8px" : "12px");
document.documentElement.classList.toggle("dark", query.has("dark") || matchMedia("(prefers-color-scheme: dark)").matches);

const component = query.get("component");
flushSync(() => createRoot(document.getElementById("root")!).render(
  <main style={{ padding: 16, maxWidth: 480 }}>
    <h1 className="sr-only">Component clearance proof</h1>
    {component === "picker" && (
      <Picker
        label="Add a reaction"
        presentation="popover"
        trigger={<Button>React</Button>}
        categories={[{
          label: "Reactions",
          emoji: [
            { emoji: "👍", name: "thumbs up", skinTones: true },
            { emoji: "👋", name: "wave", skinTones: true },
            { emoji: "🙂", name: "smile" },
            { emoji: "😀", name: "grin" },
            { emoji: "😊", name: "happy" },
            { emoji: "😄", name: "laugh" },
            { emoji: "🥰", name: "love" },
            { emoji: "😍", name: "heart eyes" },
            { emoji: "🤔", name: "think" },
            { emoji: "🙌", name: "celebrate", skinTones: true },
            { emoji: "👏", name: "clap", skinTones: true },
            { emoji: "🤝", name: "handshake", skinTones: true },
            { emoji: "💪", name: "strong", skinTones: true },
            { emoji: "🎉", name: "party" },
            { emoji: "✨", name: "sparkles" },
            { emoji: "❤️", name: "heart" },
            { emoji: "🔥", name: "fire" },
            { emoji: "🌟", name: "star" },
          ].slice(0, query.has("small") ? 2 : undefined),
        }]}
        onSelect={() => {}}
      />
    )}
    {component === "header" && (
      <div style={{ border: "1px solid var(--border)", padding: 12 }}>
        <Header title="Ana Lind" members={[{ name: "Ana Lind", presence: "online", presenceLabel: "Available" }]} onBack={() => {}} />
      </div>
    )}
    {component === "composer" && (
      <Composer label="Message" defaultValue="See you at ten." onSend={() => {}} />
    )}
    {component === "field" && (
      <Field label="Password" type="password" defaultValue="not-a-secret" clearable />
    )}
    {component === "popover" && (
      <Popover title="Share a link" presentation="popover" className="p-2" trigger={<Button>Share link</Button>}>
        <div style={{ display: "grid", gap: 12 }}>
          <p style={{ margin: 0 }}>Anyone with the link can view this.</p>
          <Button>Copy link</Button>
        </div>
      </Popover>
    )}
  </main>,
));
document.documentElement.setAttribute("data-app-ready", "");
