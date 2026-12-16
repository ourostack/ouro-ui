# Changes in this release

- Fixed: the page scroll hold's code [now loads after the first paint, or at the first press on a trigger, instead of with the page's first load](registry/ouro/lib/ouro/page-scroll-hold.test.ts "verify:testExists(registry/ouro/lib/ouro/page-scroll-hold.test.ts::page scroll hold loading > loads its code after the first paint without a press, then holds a portal at once)"): a portal that opens before it has loaded is held as soon as it does, and `holdPageScroll` and `holdPageAtPress` keep their names.
