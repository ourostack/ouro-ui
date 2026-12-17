# Changes in this release

- Fixed: [An emoji lets go of the animation it fetched ahead](registry/ouro/components/ouro/emoji/emoji.tsx "verify:testExists(registry/ouro/components/ouro/emoji/emoji.test.tsx::Emoji's animation > lets go of the fetched animation once it has loaded, or when the emoji goes first)") once it has loaded or the emoji goes, so the browser can free the picture it decoded.
