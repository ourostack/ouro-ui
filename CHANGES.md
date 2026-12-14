# Changes in this release

- Fixed: [Resizable leaves its panels alone when the group's length changes and no panel has a minPx or a yieldBelow](registry/ouro/components/ouro/resizable/resizable.test.tsx "verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable panel renders > leaves the panels alone when only what the handles read of the group changes)"), so a window resize draws fewer components in a group of plain panels.
