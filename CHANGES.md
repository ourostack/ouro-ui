# Changes in this release

- Changed: [A popup's press no longer waits on the page's first touch listener](registry/ouro/lib/ouro/page-scroll-hold.test.ts "verify:testExists(registry/ouro/lib/ouro/page-scroll-hold.test.ts::holdPageScroll > stops listening once the last popup lets go)"): the page's wheel and touch listeners are added once at load rather than with the first hold, because WebKit rebuilds the page's event regions when a touch listener is added, which stalled the press that opened the popup.
