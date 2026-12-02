# Changes in this release

- Fixed: MessageList lets go of the space it keeps above the first message after a fast scroll to the top in WebKit, which can skip `scrollend` after the list's own scroll write: [a wheel scroll counts as ended once `WHEEL_GAP` passes without a scroll event](registry/ouro/components/ouro/message/message-list.tsx "verify:fileLine(registry/ouro/components/ouro/message/message-list.tsx, /wheelScrolling && performance\.now\(\) - scrollAt > WHEEL_GAP/)").
