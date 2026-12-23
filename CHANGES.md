# Changes in this release

- Fixed: Ouro check's `lone-word` [reads a word held whole in its own box as part of the line around it](test/check-wrap-in-page.test.ts "verify:testExists(test/check-wrap-in-page.test.ts::findWrapIssues: lone-word in a row of boxes > reads a word held whole in its own box as a word of the line around it)"), so a paragraph is judged by its real last line, not the line above a long hyphenated word.
