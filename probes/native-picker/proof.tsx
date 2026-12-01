import { createRoot } from "react-dom/client";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { DatePicker } from "@/registry/ouro/components/ouro/calendar/date-picker";
import "../../app.css";

const params = new URLSearchParams(location.search);
const dark = params.get("theme") === "dark";
document.documentElement.classList.toggle("dark", dark);
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";
if (params.has("before")) {
  const style = document.createElement("style");
  style.textContent = `
    input[type=date], input[type=time] { display: block !important; color-scheme: normal !important; }
    input::-webkit-datetime-edit { display: revert !important; height: revert !important; align-items: revert !important; }
  `;
  document.head.append(style);
}
if (params.has("value-flex")) {
  const style = document.createElement("style");
  style.textContent = `
    input::-webkit-date-and-time-value { display: flex !important; height: 100% !important; align-items: center !important; }
  `;
  document.head.append(style);
}
if (params.has("input-flex")) {
  const style = document.createElement("style");
  style.textContent = `
    input::-webkit-datetime-edit { display: revert !important; height: revert !important; align-items: revert !important; }
    input[type=date], input[type=time] { display: flex !important; align-items: center !important; }
  `;
  document.head.append(style);
}
createRoot(document.getElementById("root")!).render(
  <main style={{ display: "grid", gap: 20, padding: 24, maxWidth: 360 }}>
    <TextField label="Cook on" type="date" defaultValue="2026-10-11" />
    <TextField label="Start at" type="time" defaultValue="18:30" />
    <DatePicker label="Delivery date" defaultValue="2026-03-12" />
  </main>,
);
