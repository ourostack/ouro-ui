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
const sheet = new URLSearchParams(location.search).has("sheet");

if (new URLSearchParams(location.search).has("diagnostics")) {
  const variants = [
    ["baseline", ""],
    ["no-touch-target", '[data-ouro-part="skin-tone"] [data-ouro-touch-target] { display: none !important; }'],
    ["clip", '[data-ouro-part="skin-tone"] { overflow: clip !important; }'],
    ["no-pseudos", '[data-ouro-part="skin-tone"]::before, [data-ouro-part="skin-tone"]::after { display: none !important; }'],
    ["square", '[data-ouro-part="skin-tone"] { clip-path: none !important; border-radius: 0 !important; }'],
    ["no-scale", '[data-ouro-part="skin-tone"] { transform: none !important; scale: none !important; }'],
    ["no-glyph", '[data-ouro-part="skin-tone"] [aria-hidden="true"]:first-child { display: none !important; }'],
  ] as const;
  const style = document.createElement("style");
  document.head.append(style);
  const next = document.createElement("button");
  next.textContent = "Next diagnostic";
  Object.assign(next.style, { position: "absolute", top: "0", right: "0", zIndex: "9999", background: "yellow", color: "black" });
  let index = 0;
  next.addEventListener("click", () => {
    index = (index + 1) % variants.length;
    style.textContent = variants[index]![1];
    next.setAttribute("data-variant", variants[index]![0]);
  });
  const mount = () => {
    const panel = document.querySelector('[data-ouro="emoji-picker"]');
    if (panel && next.parentElement !== panel) panel.append(next);
  };
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
}

const report = (record: unknown) => navigator.sendBeacon("/proof-event", JSON.stringify(record));
for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "focusin", "focusout"]) {
  document.addEventListener(type, (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-ouro-part]") : null;
    if (!target || !["skin-tone", "tone"].includes(target.getAttribute("data-ouro-part") ?? "")) return;
    queueMicrotask(() => {
      const box = target.getBoundingClientRect();
      const touchBox = target.querySelector("[data-ouro-touch-target]")?.getBoundingClientRect();
      report({
        type,
        part: target.getAttribute("data-ouro-part"),
        point: event instanceof MouseEvent ? { x: event.clientX, y: event.clientY } : undefined,
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
        touch: touchBox && { x: touchBox.x, y: touchBox.y, width: touchBox.width, height: touchBox.height },
        radios: document.querySelectorAll('[role="radio"]').length,
      });
    });
  }, true);
}
let radios = 0;
new MutationObserver(() => {
  const next = document.querySelectorAll('[role="radio"]').length;
  if (next !== radios) {
    radios = next;
    report({ type: "radios", count: radios });
  }
}).observe(document.documentElement, { childList: true, subtree: true });

createRoot(document.getElementById("root")!).render(
  <main style={{ padding: 16 }}>
    <EmojiPicker
      label="Add a reaction"
      presentation={sheet ? "auto" : "popover"}
      trigger={<Button>React</Button>}
      categories={[
        { label: "Reactions", emoji: small ? reactions.slice(0, 2) : reactions },
        ...(sheet ? [{ label: "Food", emoji: [{ emoji: "☕", name: "coffee" }, { emoji: "🍕", name: "pizza" }] }] : []),
      ]}
      onSelect={() => {}}
    />
  </main>,
);
