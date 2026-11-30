# Changes in this release

- Fixed: [CommandList asks the browser to fit its list when its rows change](registry/ouro/components/ouro/command/command.recents.test.tsx "verify:testExists(registry/ouro/components/ouro/command/command.recents.test.tsx::Command recents > asks the browser to fit the list once for its rows, not again each time focus walks the chips)"), not on every render, so walking focus no longer re-observes the list.
