# Changes in this release

- Fixed: a `Tabs` item with nothing to show gets [its panel left out](registry/ouro/components/ouro/tabs/tabs.test.tsx "verify:testExists(registry/ouro/components/ouro/tabs/tabs.test.tsx::Tabs > draws no panel for an item with no content, so Tab never stops on an empty panel and no tab controls a missing one)"), so Tab skips past it instead of stopping on an empty panel, and its tab names no panel in `aria-controls`.
