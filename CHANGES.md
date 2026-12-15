# Changes in this release

- Fixed: a `Tooltip` whose popup chunk fails to load, as one can after a deploy replaces it, leaves its trigger working without a tooltip until the page reloads, rather than throwing into the app's error boundary.
