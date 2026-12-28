# HoverCard

Generated from the source beside it and installed with it, so the two match.

A preview of where a link goes, shown when a mouse rests on the link or the keyboard focuses it: a cook's profile, a recipe's summary. It shows only on devices that can hover and never after a touch, so the link must work without it.

```tsx
import { HoverCard } from "@/components/ouro/hover-card/hover-card";

<HoverCard trigger={<Link href="/cooks/ari">Ari Mendelow</Link>}>
  <CookSummary cook={ari} />
</HoverCard>
```

- Use `Tooltip` instead for a short label, and `Popover` for anything the user needs or acts on, since a Popover opens on tap.

It stacks above the page at `--ouro-layer`, a z-index of 50 by default (from ouro-base.css), like Dialog and Sheet.

Props (* is required):
- align: "start" | "center" | "end" = "center". How the card lines up with the link along that side.
- children*: ReactNode. The preview: a few lines about where the link goes. Only what the user can do without; put controls elsewhere.
- className: string. Layout only, applied to the card: width (18rem, `w-ouro-72`, by default) and padding. Your classes win over Ouro UI's. Appearance classes warn in development.
- side: "top" | "bottom" | "left" | "right" = "bottom". The side of the link the card sits on; it flips when there is no room.
- trigger*: ReactElement. The link the card previews: `trigger={<Link href="/cooks/ari">Ari</Link>}`. It works on its own: touch users, and devices that cannot hover, get only the link.
