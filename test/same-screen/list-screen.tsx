import { useState, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { ItemGroup } from "@/registry/ouro/components/ouro/item/item-group";
import { PageHeader } from "@/registry/ouro/components/ouro/page-header/page-header";

const recipes = [
  { title: "Braised short ribs", description: "3 hours" },
  { title: "Lemon orzo", description: "25 minutes" },
  { title: "Miso soup", description: "15 minutes" },
];

/**
 * Core's list journey's screen (test/fixtures/same-screen/list.journey.json), built from Ouro HX for web's components: a
 * page header titled Recipes with a New recipe button, and the This week group of three pressable recipes. New recipe
 * adds Untitled recipe at the end, and focus stays on the button.
 */
export function ListScreen(): JSX.Element {
  const [rows, setRows] = useState(recipes);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, padding: 16 }}>
      <PageHeader title="Recipes" level={1} actions={<Button onClick={() => setRows((now) => [...now, { title: "Untitled recipe", description: "" }])}>New recipe</Button>} />
      <ItemGroup label="This week">
        {rows.map((row, index) => (
          <Item key={index} title={row.title} {...(row.description ? { description: row.description } : {})} onSelect={() => {}} />
        ))}
      </ItemGroup>
    </div>
  );
}
