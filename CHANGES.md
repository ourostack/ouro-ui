# Changes in this release

- Fix: `MessageList` [still puts back a stray scroll after a second, smaller correction](registry/ouro/components/ouro/message/message-list.prepend.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.prepend.test.tsx::MessageList prepending older history > still puts that scroll back when a correction too small for the browser to scroll by came in between)"). In Safari, content above the reader growing by under a pixel used to switch that off.
