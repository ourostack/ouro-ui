# Changes in this release

- Fixed: [a Markdown list item spaces its blocks by position, not by a sibling selector](registry/ouro/components/ouro/markdown/markdown.test.tsx "verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > spaces a list item's blocks by position, so its first block touches the item and a later one sits half a line below)"), so a block put into or taken from an item no longer restyles the blocks that follow it.
