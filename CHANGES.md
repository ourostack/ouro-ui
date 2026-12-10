# Changes in this release

- MessageList: a list whose `find` opens at its match no longer shows its scroll thumb at the end first and then jumps it to the match; the thumb [waits for the find's scroll to land](registry/ouro/components/ouro/message/message-list.find-owed.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.find-owed.test.tsx::MessageList find, and its scroll thumb > marks its scroller as owing its first scroll from its first render until the match is in view, so its thumb waits)").
