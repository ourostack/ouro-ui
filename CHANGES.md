# Changes in this release

- Improved: [MessageList tracks mount state via ref, skips redundant layer loading when already loaded, seeds `wheelTop` from `taken`, and defers mount `endMark` and `keepWhole` writes past layout reads](registry/ouro/components/ouro/message/message-list.arrival.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.arrival.test.tsx::MessageList arrival > avoids a post-mount setMounted commit and defers open endMark and keepWhole rounding writes past mount layout reads)").
