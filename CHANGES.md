# Changes in this release

- Fixed: a Dialog no longer [measures its text again as it closes](registry/ouro/lib/ouro/text-fill.test.ts "verify:testExists(registry/ouro/lib/ouro/text-fill.test.ts::fillWidenedText > keeps a %s dialog's marks, and measures what changed once it opens)"), which held up the frame that shows the press that closed it.
