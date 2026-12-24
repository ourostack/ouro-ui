# Changes in this release

- Fixed: [Message, MessageList, ConversationList and Composer forget interrupted background imports so the next request can try again](registry/ouro/lib/ouro/lazy-import.test.ts "verify:testExists(registry/ouro/lib/ouro/lazy-import.test.ts::shares a background import, skips consumers and retries after %s)"). [Errors in the loaded code still surface](registry/ouro/lib/ouro/lazy-import.test.ts "verify:testExists(registry/ouro/lib/ouro/lazy-import.test.ts::keeps errors from module evaluation, export selection and consumers visible)").
