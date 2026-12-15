# Changes in this release

- Changed: [Command keeps its search focus from scrolling the page](registry/ouro/components/ouro/command/command.test.tsx "verify:testExists(registry/ouro/components/ouro/command/command.test.tsx::Command > focuses the search without scrolling the page to it)") and shares its recents row only when its chips changed.
- Fixed: a list row removed while hovered is no longer kept in memory by the shared row layer, which now holds the element the pointer last moved onto weakly.
