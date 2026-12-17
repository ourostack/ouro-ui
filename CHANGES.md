# Changes in this release

- Fixed: A toast stack that keeps clear of the focused control measures a window resize after the page has laid out, so the resize forces no early style pass ([test](registry/ouro/lib/ouro/keep-focus-clear.test.ts "verify:testExists(registry/ouro/lib/ouro/keep-focus-clear.test.ts::keepFocusClear > releasing > measures a window resize after the page has laid out, not inside the listener, once for a burst)")).
