# Changes in this release

- Fixed: `loadFonts` loads again when the browser rebuilds its font faces after a stylesheet changes, so a replaced face settles too.
- Fixed: [Message](registry/ouro/components/ouro/message/message.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message name tag > wraps a wide tag under the name in a narrow column instead of cutting the name short)") wraps a wide `nameTag` and the time onto a second line in a narrow column, so the author's name is no longer cut short.
