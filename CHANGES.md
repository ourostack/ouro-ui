# Changes in this release

- Scroll thumbs: a thumb first shows once its surface has gone a frame with no resize or new rows, so a list that lays out its rows over its first frames, as MessageList does, [no longer shows its thumb jumping as it settles](registry/ouro/lib/ouro/scroll-thumb.test.ts "verify:testExists(registry/ouro/lib/ouro/scroll-thumb.test.ts::drawScrollThumbs > never draws a thumb on the way while the surface's content settles over its first frames)").
