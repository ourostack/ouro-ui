# Changes in this release

- Fixed: [a MessageList bar beside a bubble holds its place while it fades out](registry/ouro/components/ouro/message/message-list.bar-fade.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.bar-fade.test.tsx::MessageList bar fade > keeps a beside bar's message its size container while the bar fades out, so the bar holds its place, and releases it once the bar is gone)"), because its message stays the bar's size container until the bar is gone, instead of the bar jumping as the pointer leaves.
