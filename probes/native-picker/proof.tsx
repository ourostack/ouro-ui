import { createRoot } from "react-dom/client";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";
import "../../app.css";

document.documentElement.classList.toggle("dark", new URLSearchParams(location.search).get("theme") === "dark");
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";

createRoot(document.getElementById("root")!).render(
  <main style={{ display: "grid", gap: 20, padding: 24, maxWidth: 388 }}>
    <Combobox
      label="Herbs"
      multiple
      items={["Basil", "Chives", "Dill", "Mint", "Oregano"]}
      defaultValue={["Basil", "Mint"]}
    />
  </main>,
);
