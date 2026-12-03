# Changes in this release

- Fixed: [Command's recent chips draw a solid focus ring when the keyboard reaches them](registry/ouro/components/ouro/command/command.recents.test.tsx "verify:testExists(registry/ouro/components/ouro/command/command.recents.test.tsx::Command recents > draws a solid focus ring on a chip the keyboard reaches)"): the chip set the ring's width and color but no style, so its `outline-none` left nothing to see.
