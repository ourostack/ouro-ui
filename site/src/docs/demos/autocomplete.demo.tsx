import { useRef, type JSX } from "react";
import { Autocomplete, type AutocompleteItem } from "@/registry/ouro/components/ouro/autocomplete/autocomplete";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";

// The live demo at the top of docs/autocomplete/: the component as an app would use it, with its props, nothing else.

const people: AutocompleteItem[] = [
  { value: "avery", label: "Avery Kim", description: "Design", avatar: {} },
  { value: "jordan", label: "Jordan Lee", description: "Engineering", avatar: {} },
  { value: "priya", label: "Priya Natarajan", description: "Research", avatar: {} },
  { value: "sasha", label: "Sasha Ortiz", description: "Product", avatar: {} },
];

const emoji: AutocompleteItem[] = [
  { value: "tada", label: "Party popper", glyph: "🎉", insert: "🎉", description: ":tada:" },
  { value: "thumbsup", label: "Thumbs up", glyph: "👍", insert: "👍", description: ":thumbsup:" },
  { value: "rocket", label: "Rocket", glyph: "🚀", insert: "🚀", description: ":rocket:" },
  { value: "sparkles", label: "Sparkles", glyph: "✨", insert: "✨", description: ":sparkles:" },
];

export default function AutocompleteDemo(): JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div className="w-full max-w-md">
      <div ref={frame} className="grid gap-2 rounded-ouro-xl border border-border p-3">
        <div className="text-sm text-muted-foreground">Sending…</div>
        <Autocomplete anchor={frame} side="top" triggers={[{ char: "@", label: "People", allowSpaces: true, items: people }, { char: ":", label: "Emoji", minQueryLength: 2, items: emoji }]}>
          <Composer label="Reply to the team" format="plain" rows={2} maxRows={6} placeholder="Write a reply or type @" onSend={() => {}} />
        </Autocomplete>
      </div>
    </div>
  );
}
