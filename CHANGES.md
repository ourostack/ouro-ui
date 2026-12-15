# Changes in this release

- New: Ouro check's gated `theme-tree` rule [finds an element a scheme hides or reorders](test/check-theme-in-page.test.ts "verify:testExists(test/check-theme-in-page.test.ts::findThemeIssues: theme-tree > finds an element that a scheme hides or reorders with no twin, named by its words)") with `dark:`, `contrast-more:` or `forced-colors:`, so a theme can't change the accessibility tree; a twin of the same name or `aria-hidden` passes.
