# Changes in this release

- Fixed: An Avatar's box is not clipped by the squircle fallback where its agent mark overhangs it, so engines without corner-shape draw the mark whole ([test](registry/ouro/components/ouro/avatar/avatar.test.tsx "verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar agent mark > does not clip the avatar's box where the mark overhangs it)")).
- Fixed: A Message quote's context line leaves its link or button's focus ring room inside the clipped line, so the ring is drawn whole ([test](registry/ouro/components/ouro/message/message.quote-link.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message.quote-link.test.tsx::Message quote link > leaves the thread context's focus ring room inside its clipped line (%s))")).
