# Changes in this release

- Fixed: on an open iPhone Duo, a toast could stay too high above the bar it keeps clear of after the page grew. It now [measures again](registry/ouro/lib/ouro/keep-clear.ts "verify:testExists(registry/ouro/lib/ouro/keep-clear.test.ts::keepClear > measures again when only the visual viewport reports that the page grew (#7780))") when only the visual viewport reports the new size.
