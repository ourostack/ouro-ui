# Changes in this release

- Fixed: [A press on a linked Item's `revealActions` while they fade in reaches the action instead of opening the row](registry/ouro/components/ouro/item/item.test.tsx "verify:testExists(registry/ouro/components/ouro/item/item.test.tsx::Item > keeps revealActions' actions above the row's link while they fade in, and the room between them the link's, with chevron %s)").
- New: a plain page can be laid out as a phone app. `ouro-plain.css` has cards of rows on a quieter ground (`ouro-grouped`, `ouro-list`, `ouro-list-row`, `ouro-list-words`, `ouro-list-note`), a Back button that centres the title (`ouro-back`), and views that slide in and out (`ouro-slide`).
