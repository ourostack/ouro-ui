# Changes in this release

- Fixed: [a find scrolls to its match again once another scroll that landed over its own has come to rest](registry/ouro/components/ouro/message/message-list.find-reveal.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.find-reveal.test.tsx::MessageList find in a windowed list > scrolls to the match again when another scroll lands over the find's own, once that scroll ends)"), so the match is no longer left off its place in WebKit (#4801).
