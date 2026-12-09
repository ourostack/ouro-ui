# Changes in this release

- Fixed: Composer eases the height it takes when it expands or collapses, so what sits around it moves with the visible edge instead of jumping at once.
- Fixed: [A scrolling ToggleGroup shown again by Activity no longer scrolls its pressed toggle into view a second time](registry/ouro/components/ouro/toggle/toggle-group.overflow.test.tsx "verify:testExists(registry/ouro/components/ouro/toggle/toggle-group.overflow.test.tsx::ToggleGroup overflow scroll > does not scroll again when Activity shows the row with the value it already scrolled to)"), which forced a layout of the whole page.
