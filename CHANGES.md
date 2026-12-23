# Changes in this release

- Fixed: Ouro check's `dark-art` [leaves out a photo of the thing the page is about](test/check-wrap-in-page.test.ts "verify:testExists(test/check-wrap-in-page.test.ts::readHeroArt > leaves out a photo of the thing the page is about, as its structured data names it)"), named as the `image` of a Recipe, Product or other thing in the page's JSON-LD, since a photograph has no night twin.
