# Changes in this release

- Fixed: `useMediaQuery` keeps its `MediaQueryList` for the whole task (dropped at the end of the task or on a window resize), not only until the next microtask, so a long task of renders asks `matchMedia` once a query.
- Changed: `Resizable` reads a saved layout from storage once for the groups that share an `autoSaveId`, and keeps them in step when one saves, so switching views reads and parses less ([test](registry/ouro/components/ouro/resizable/resizable.test.tsx "verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable autoSaveId > reads a saved layout from storage once for groups sharing an id, and keeps them in step in the same window)")).
