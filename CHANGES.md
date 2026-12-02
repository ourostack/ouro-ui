# Changes in this release

- Fixed: a failed browser test's screenshot is now taken by Vitest before the test file's own `afterEach` unmounts the story, so it shows the failed page instead of a blank one.
