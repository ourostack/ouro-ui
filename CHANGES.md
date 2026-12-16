# Changes in this release

- Changed: Command keeps its recents row and empty state mounted while something is typed, the row hidden and out of the tab order, so clearing the search shows the same row again instead of building it anew ([test](registry/ouro/components/ouro/command/command.recents.test.tsx "verify:testExists(registry/ouro/components/ouro/command/command.recents.test.tsx::Command recents > keeps the recents row mounted while something is typed, hidden and out of the tab order, and shows the same row again once the search is cleared)")).
