import { useState, type ReactNode } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";

type Variant = { name: string; render: () => ReactNode };

/** A Storybook-only workspace for comparing working directions. */
export function Prototype({ variants }: { variants: readonly Variant[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const visible = selected === null ? variants : variants.filter((variant) => variant.name === selected);

  return (
    <div style={{ display: "grid", gap: 24, padding: 16 }}>
      <div role="group" aria-label="Prototype view" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button variant={selected === null ? "soft" : "plain"} aria-pressed={selected === null} onClick={() => setSelected(null)}>
          Compare
        </Button>
        {variants.map(({ name }) => (
          <Button key={name} variant={selected === name ? "soft" : "plain"} aria-pressed={selected === name} onClick={() => setSelected(name)}>
            {name}
          </Button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 22rem), 1fr))", gap: 24 }}>
        {visible.map(({ name, render }) => (
          <section key={`${selected ?? "compare"}-${name}`} aria-label={name} style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: "1rem", fontWeight: 600, margin: "0 0 16px" }}>{name}</h2>
            {render()}
          </section>
        ))}
      </div>
    </div>
  );
}
