# Changes in this release

- Changed: `audit`'s Tab walk, which runs when a modal hides the page without making it inert, ends once focus returns to an element it already visited, so a page with a large number of focusable elements is audited faster with the same verdict.
