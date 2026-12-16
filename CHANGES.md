# Changes in this release

- Fixed: Toasts that keep clear of controls and the toaster's edge now measure a window resize after the page has laid out, so the resize forces no early style pass ([test](registry/ouro/lib/ouro/keep-clear.test.ts "verify:testExists(registry/ouro/lib/ouro/keep-clear.test.ts::keepClear > measures a resize after the page has laid out, not inside the listener)")).
