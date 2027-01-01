# Keep a reader's place

Use `useReaderPlace` when long, continuously wrapping text followed by rows switches between one scrolling page and two independently scrolling panes. It keeps a character on the top visible text line, the rows' own position, and the last pane the reader actually scrolled.[^views] Use MessageList instead for conversations.

## Connect the app's views

Keep the hook mounted across layout changes. Pass the page and step identities, the current layout, and refs to the scrolling viewports and their content. Mark each row with a stable `data-reader-row` value.

```tsx
import { useRef } from "react";
import { useReaderPlace } from "@/lib/ouro/use-reader-place";

function Reader({ page, step, split, body, items }) {
  const singleViewport = useRef<HTMLDivElement>(null);
  const textViewport = useRef<HTMLDivElement>(null);
  const rowsViewport = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);

  useReaderPlace({
    page, step, layout: split ? "split" : "single",
    singleViewport, textViewport, rowsViewport, text, rows,
  });

  const prose = <div ref={text}>{body}</div>;
  const list = <div ref={rows}>
    {items.map(item => <div key={item.id} data-reader-row={item.id}>{item.label}</div>)}
  </div>;
  const scroll = { overflow: "auto", overflowAnchor: "none", height: "100%" } as const;

  return split
    ? <div style={{ display: "flex", height: "100%" }}>
        <div ref={textViewport} tabIndex={0} style={scroll}>{prose}</div>
        <div ref={rowsViewport} tabIndex={0} style={scroll}>{list}</div>
      </div>
    : <div ref={singleViewport} tabIndex={0} style={scroll}>{prose}{list}</div>;
}
```

Give the app's viewports definite available heights and appropriate accessible names. Leave scrolling immediate; do not add smooth scrolling or an animation to restoration. Disable browser scroll anchoring on these viewports so it does not compete with the hook.

## Reading and lifetime

The text location is a character, not a pixel offset, so different widths can wrap it differently. A pane that fits all the text leaves its saved line intact.[^views] An uninterrupted movement into the rows keeps the last line paused at, while returning to the top replaces it. Returning to one page uses the last actually scrolled pane; programmatic restoration and a pull that returns to the same resting position do not change that choice.[^views]

A new page or step identity starts at the top. Unmount the reader when leaving the page; reopening it starts at the top.[^lifetime] Keep continuous flowing text, including inline markup, within `text`. Columns, positioned text, virtualized rows, and changes to the text itself are outside the shared rule.

## Shared cases

The browser view tests run the released `reader-place.cases.json` vector from Ouro UI core v1.18.35.[^vector] Its version is 1.0.1, with 13 cases; a separate test checks its bytes against the release asset's SHA-256.[^vector] The fixture uses different wrapping widths, long text, 60 distinct rows, and scrollable or fitting text panes.[^fixture] Each expectation checks the rendered line or row rectangle, not saved state.[^views]

[^views]: registry/ouro/lib/ouro/use-reader-place.test.tsx verify:testExists(registry/ouro/lib/ouro/use-reader-place.test.tsx::reader place shared views > $id) verify:fileLine(registry/ouro/lib/ouro/use-reader-place.test.tsx, /await check\(action.expect/)
[^lifetime]: registry/ouro/lib/ouro/use-reader-place.test.tsx verify:testExists(registry/ouro/lib/ouro/use-reader-place.test.tsx::reader place shared views > $id)
[^vector]: scripts/reader-place.test.mjs; https://github.com/ourostack/ouro-ui-core/releases/tag/v1.18.35 verify:testExists(scripts/reader-place.test.mjs::reader-place vector matches core v1.18.35's released asset) verify:fileLine(scripts/reader-place.test.mjs, /core v1.18.35/) verify:equals(registry/ouro/lib/ouro/testing/reader-place.cases.json#version)=1.0.1 verify:count(registry/ouro/lib/ouro/testing/reader-place.cases.json#cases)=13
[^fixture]: registry/ouro/lib/ouro/use-reader-place.test.tsx verify:fileLine(registry/ouro/lib/ouro/use-reader-place.test.tsx, /length: 60/)
