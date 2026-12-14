# Changes in this release

- Fixed: [The Toaster's key listener checks the key before it searches the page](registry/ouro/components/ouro/toast/toaster.reach.test.tsx "verify:testExists(registry/ouro/components/ouro/toast/toaster.reach.test.tsx::keydown scan > looks for the toaster only when Tab is pressed and nothing has handled it)"), so typing does not scan the document on a key press.
