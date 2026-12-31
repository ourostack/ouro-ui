# Changes in this release

- Fixed: [Ouro Feel reports text cut off by a block whose `-webkit-line-clamp` does nothing](scripts/feel-inspection.test.mjs "verify:fileLine(scripts/feel-inspection.test.mjs, /inactive clamp on a normal block/)") in the WebKit that ships with Playwright 1.66.1, which computes `line-clamp` for that block too.
- Fixed: [a pressed or hovered Button, Badge, Toggle or ModelPicker with no border paints its wash in one piece](test/state-hovers.test.tsx "verify:testExists(test/state-hovers.test.tsx::Button's hover exit > drops the wash and the ring together, leaving no outline behind a plain button's fill)"), so the press's scale leaves no faint line just inside its edge in WebKit. Add `ouro-base` again to get it.
- `ConversationList`: a row's flag, status or unread dot now narrows as it goes, so the title beside it glides into the space. Before, in newer versions of WebKit (Safari's engine), the title jumped by the width of the mark once it had faded.
