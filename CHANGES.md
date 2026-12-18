# Changes in this release

- Changed: [Command's list keeps its busy mark and held height for a short while after results land](registry/ouro/components/ouro/command/command.test.tsx "verify:testExists(registry/ouro/components/ouro/command/command.test.tsx::Command server search > leaves the list's busy mark and held height alone between keys that each search again)"), so typing that searches again on each key stops setting and clearing them on every key.
- Fixed: typing in a Command search leaves the style and visibility checks of the list navigation out, and the list skips its walk of scroll ancestors.
