# Changes in this release

- Changed: `ConversationList` reads [no row heights in a scroll's own event](registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > reads no row heights in a scroll's own event, which only moves the window)"), so a scroll moves its window without laying the page out first; the observer still measures the rows the scroll draws.
- Changed: `Link` and a link `Button` draw an internal `href` as a plain anchor straight away under `OuroProvider`'s default link component, one component fewer per link.
