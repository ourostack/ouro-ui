# Changes in this release

- Fixed: Markdown: [while a reply streams, an emphasis or code mark still open in its last block shows its words alone until it closes](registry/ouro/lib/ouro/parse-markdown.test.ts "verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a mark that is still open in the last paragraph out of the words while it streams, so they don't move when it closes)"), as a link still arriving already did, so the line no longer rewraps when `**` or a backtick closes and goes.
