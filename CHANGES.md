# Changes in this release

- Fixed: [A composer's frame follows its text box's focus and invalid state](registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx::Composer frame focus > marks its frame while the text box has focus, so the frame's styles need no :has() on the focused element)"), so typing no longer makes the browser re-check a `:has()` rule on the focused element.
