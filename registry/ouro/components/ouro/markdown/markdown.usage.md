# Markdown

Generated from the source beside it and installed with it, so the two match.

An agent's reply, written in Markdown, drawn with Ouro's own parts: headings, paragraphs, lists, quotes, tables and rules, with bold, italic, strikethrough, inline code and links; fenced code is a CodeBlock with Copy. It builds React elements and never HTML: raw HTML in the reply shows as text, a link opens only to an `http:`, `https:` or `mailto:` address, and an image stays its words as a link to it, so the reply never makes the page fetch or run anything.

```tsx
import { Markdown } from "@/components/ouro/markdown/markdown";

<Markdown streaming={!done}>{reply}</Markdown>
```

- Use `Text` instead for the app's own words, and `CodeBlock` alone for code that isn't part of a reply.

Props (* is required):
- children*: string. The agent's reply, as Markdown text.
- className: string. Layout only: margins, width (`mt-2`). Appearance classes warn in development.
- headingLevel: 2 | 3 | 4 | 5 | 6 = 3. The heading level of a `#` in the reply, one below the section's heading; `##` is one more.
- links: boolean = true. Whether a link opens. With `false` every link shows as its words alone, for apps whose agent text must stay data.
- onLinkClick: ((href: string) => void). Called with the link's address when it is clicked or activated by keyboard. The browser's own navigation is cancelled, so the app decides where it opens (a desktop shell opens it in the person's browser).
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- streaming: boolean. Whether the reply is still coming in. It marks the reply busy, code whose closing fence hasn't arrived yet has no Copy until it does, and a link still arriving at the end shows its words alone until it closes, so they don't move when it does. So does an emphasis or code mark still open at the end. A table's header waits for its delimiter row, and its columns are laid out once, from its header, so its rows arrive without moving it.
