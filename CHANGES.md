# Changes in this release

- Fixed: [a scroll container becomes a Tab stop when only its content's padding grows until it scrolls, and stops being one when the padding shrinks back](registry/ouro/lib/ouro/use-keyboard-scrollable.test.tsx "verify:testExists(registry/ouro/lib/ouro/use-keyboard-scrollable.test.tsx::follows content whose padding alone grows until it scrolls, and shrinks back (#5845))"), so a keyboard can still scroll it.
