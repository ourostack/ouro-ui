import { createRoot } from "react-dom/client";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";
import "../../app.css";

document.documentElement.classList.toggle("dark", new URLSearchParams(location.search).get("theme") === "dark");
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";

for (const type of ["pointerdown", "pointerup", "click", "focusin", "focusout"]) {
  document.addEventListener(type, (event) => {
    const target = event.target instanceof Element ? event.target.closest("button, input, [role=option]") : null;
    if (!target) return;
    const send = (phase: string) => navigator.sendBeacon("/proof-event", JSON.stringify({
      at: performance.now(),
      phase,
      type,
      target: target.textContent?.trim() || target.getAttribute("aria-label") || target.tagName,
      part: target.getAttribute("data-ouro-part"),
      active: document.activeElement?.getAttribute("data-ouro-part"),
      dialog: Boolean(document.querySelector('[role="dialog"]')),
      prevented: event.defaultPrevented,
    }));
    send("capture");
    queueMicrotask(() => send("after"));
  }, true);
}

createRoot(document.getElementById("root")!).render(
  <main style={{ display: "grid", gap: 20, padding: 24, maxWidth: 388 }}>
    <Combobox
      label="Herbs"
      multiple
      items={["Basil", "Chives", "Dill", "Mint", "Oregano"]}
      defaultValue={["Basil", "Mint"]}
    />
    <Combobox
      label="Tags"
      multiple
      allowCustomValue
      items={["Weeknight", "Vegan"]}
      customValueLabel={() => "Add as a new tag"}
    />
    <Combobox
      label="Long picks"
      multiple
      items={["Rosemary for slow-cooked vegetables and a very long recipe title", "Lemon thyme from the garden with another long descriptive label", "Basil", "Mint"]}
      defaultValue={["Rosemary for slow-cooked vegetables and a very long recipe title", "Lemon thyme from the garden with another long descriptive label"]}
    />
  </main>,
);
