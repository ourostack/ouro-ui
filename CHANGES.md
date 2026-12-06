# Changes in this release

- Changed: focus rings stay hidden until the first key or press, read from `data-ouro-input-seen` on the root element, which is set once at the first input and left alone after, so the first press after a key still restyles only the focused element and its ancestors (#2524).
- Fixed: Focus a script moves before any input [wears no ring until a key moves focus](registry/ouro/lib/ouro/last-input.test.ts "verify:testExists(registry/ouro/lib/ouro/last-input.test.ts::hides the ring on script focus before any input, shows it on the first Tab, and hides it on script focus after a press)").
- Fixed: A plain Button hides its focus ring before a focus key and after a press, and shows it again for keyboard navigation.
