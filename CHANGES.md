# Changes in this release

- Fixed: NavigationRail fits its overflow right after its first commit before first paint on WebKit too, instead of waiting for ResizeObserver's first report.
- Changed: [a rich Composer reads its plain words as Markdown straight from its text](registry/ouro/components/ouro/composer/composer.rich-keystroke.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.rich-keystroke.test.tsx::Composer rich editor keystrokes > reads plain words as Markdown without a copy of the editor to work offsets in)"), so a key press skips the copy of the editor that Markdown offsets were worked out in, shares one Markdown read across an editor state, and leaves the box where it is when a send clears it.
