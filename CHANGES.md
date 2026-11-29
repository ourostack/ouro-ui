# Changes in this release

- [Card's focus ring stays above the rising glass band](registry/ouro/components/ouro/card/card.test.tsx "verify:testExists(registry/ouro/components/ouro/card/card.test.tsx::Card with href > draws the focus ring above a rising glass band)").
- New: Ouro Feel's corner measure (`node feel/corners.mts`) fails when the squircle fallback for engines without `corner-shape` draws a corner differently from the engine's own `corner-shape`, and the probe takes a `call` command that runs a function the page puts in `window.ouroFeelCalls`.
