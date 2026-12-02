import { createRoot } from "react-dom/client";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import "../../app.css";

document.documentElement.classList.toggle("dark", new URLSearchParams(location.search).get("theme") === "dark");
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";

const reactions = [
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
];

const small = new URLSearchParams(location.search).has("small");
createRoot(document.getElementById("root")!).render(
  <main style={{ padding: 16 }}>
    <EmojiPicker
      label="Add a reaction"
      presentation="popover"
      trigger={<Button>React</Button>}
      categories={[{ label: "Reactions", emoji: small ? reactions.slice(0, 2) : reactions }]}
      onSelect={() => {}}
    />
  </main>,
);
