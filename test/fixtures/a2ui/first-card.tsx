"use client";

import { useState } from "react";
import { A2UISurface } from "@/registry/ouro/components/ouro/a2ui-surface/a2ui-surface";

const catalog = {
  catalogId: "https://example.com/recipes/catalog.json",
  components: { Card: {}, Heading: {}, Text: {}, ActionButton: {} },
  metadata: {
    extensions: {
      bot_ouroboros_hx: {
        actions: {
          save_recipe: {
            consent: "write",
            press: "run",
            label: "Save recipe",
            description: "Save this recipe to your cookbook.",
            input: { recipe: { label: "Recipe", kind: "string", optional: false } },
          },
        },
      },
    },
  },
};

const messages = [
  {
    version: "1.0",
    createSurface: {
      surfaceId: "recipe",
      catalogId: catalog.catalogId,
      dataModel: { id: "rcp_lemon_orzo", name: "Lemon orzo" },
      components: [
        { id: "root", component: "Card", children: ["name", "time", "save"] },
        { id: "name", component: "Heading", text: { "@path": "/name" }, level: 2 },
        { id: "time", component: "Text", text: "Ready in 25 minutes." },
        { id: "save", component: "ActionButton", action: "save_recipe", input: { recipe: { "@path": "/id" } } },
      ],
    },
  },
];

export default function FirstCard() {
  const [sent, setSent] = useState("Nothing sent yet.");
  return (
    <>
      <A2UISurface
        catalog={catalog}
        messages={messages}
        onAction={({ action }) => setSent(`${action.name}: ${JSON.stringify(action.context)}`)}
        onHandoff={({ how }) => setSent(`In the app, ${how}.`)}
      />
      <p>{sent}</p>
    </>
  );
}
