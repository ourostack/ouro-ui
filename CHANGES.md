# Changes in this release

- Fixed: [Composer rich paste keeps multiline line breaks when pasting CSS `white-space: pre` / `pre-wrap` / `pre-line` / `break-spaces` HTML, unformatted HTML with `text/plain`, CR or Unicode line separators, and `⌘⇧V` with `pasteText`](registry/ouro/components/ouro/composer/composer.rich-paste.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.rich-paste.test.tsx::Composer rich paste > keeps multiline breaks when pasting unformatted or white-space pre HTML, CR/U+2028 text, and skips pasteText on ⌘⇧V)").
- Internal: the tooltip contexts moved out of portal-container into tooltip-context, so a screen without a Tooltip no longer loads them.
