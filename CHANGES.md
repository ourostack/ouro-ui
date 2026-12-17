# Changes in this release

- MessageList: its scroller carries `data-ouro-message-list-drawing` while the rows past the view are still drawing in, after it opens or jumps far, so a test or tool can wait for the band to finish rather than for frames to pass.
- Fixed: [a code span keeps its brackets and marks to itself, apart from the links and emphasis around it](registry/ouro/lib/ouro/parse-markdown.test.ts "verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a code span's brackets and marks out of the links and emphasis around it)"), so a link-shaped run of text inside a code span stays code and is not read as a link.
