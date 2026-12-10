# Changes in this release

- Install shards and the checks job build the prepared app in place when every download of it fails (#5542).
- Fixed: Message: [a message with an action bar keeps the bar's room from the first frame drawn](registry/ouro/components/ouro/message/message.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message actions > keeps the action bar's room from the first frame drawn, before the bar's code arrives)"), before the bar's code arrives, so a short reply no longer grows, and the messages under it no longer move down, when the bar comes.
- Fixed: a Toolbar row with separators that does not fit now folds into More instead of drawing its last control past its own edge; the fit counts the separators' margins.
