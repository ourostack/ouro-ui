# Changes in this release

- Fixed: Ouro check ignores transparent and zero-extent shadow envelopes when comparing painted corners ([test](test/check-corners-in-page.test.ts "verify:testExists(test/check-corners-in-page.test.ts::ignores an unpainted shadow envelope around a clipped fill: %s)")) and keeps nonpainting child shadows inside their ancestor's clip ([test](test/check-corners-in-page.test.ts "verify:testExists(test/check-corners-in-page.test.ts::keeps a nonpainting child shadow inside its clipping surface)")).
