import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../app.css";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { Command, type CommandEntry } from "@/registry/ouro/components/ouro/command/command";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";

const q = new URLSearchParams(location.search);
const rows = Number(q.get("rows") ?? 50);
const behind = Number(q.get("behind") ?? 120);
const has = (name: string) => q.has(name);
const FIRST = ["Mona", "Kai", "Priya", "Ana", "Ben", "Halden", "Iris", "Omar", "Lena", "Teo"];
const LAST = ["Example", "Sample", "Placeholder", "Lind", "Ito", "Marsh", "Novak", "Reyes"];
const nameOf = (i: number) => `${FIRST[i % 10]} ${LAST[(i * 3) % 8]} ${i}`;
const picture = (i: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="hsl(${i * 37},60%,60%)"/><circle cx="32" cy="26" r="12" fill="#fff"/><circle cx="32" cy="64" r="22" fill="#fff"/></svg>`)}`;
const face = (i: number, size: "xs" | "md") => (
  <Avatar name={nameOf(i)} alt="" size={size} idForColor={`p-${i}`} src={picture(i)} {...(has("nodot") ? {} : { presence: i % 2 ? ("available" as const) : ("away" as const), presenceLabel: "Presence" })} />
);
const items: CommandEntry[] = Array.from({ length: rows }, (_, i) => ({ label: nameOf(i), description: `Message ${i}`, onSelect: () => {}, ...(has("noavatar") ? {} : { avatar: face(i, "xs") }) }));

function Page() {
  return (
    <main style={{ padding: 24 }}>
      {Array.from({ length: behind }, (_, i) => (
        <div key={i} style={{ display: "flex", gap: 12, padding: 8 }}>
          {face(i, "md")}
          <div><strong>{nameOf(i)}</strong><p style={{ margin: 0 }}>A message <em>with some</em> words <a href="#x">and a link</a>, number {i}.</p></div>
        </div>
      ))}
    </main>
  );
}
function App() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F2" || (window as { __raw?: boolean }).__raw) return;
      event.preventDefault();
      setOpen(true);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <Page />
      {has("dialog") ? (
        <Dialog title="Plain" open={open} onOpenChange={setOpen}><p data-ouro-command-value="">Some words.</p></Dialog>
      ) : (
        <Command title="Jump" items={items} open={open} onOpenChange={setOpen} keepMounted={has("keep")} />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
