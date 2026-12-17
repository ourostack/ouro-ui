# Changes in this release

- Fix: `Toolbar` applies overflow fits in the next animation frame rather than calling `flushSync` inside a `ResizeObserver` callback, `Composer` starts text-driven height easing before `ResizeObserver` delivery, `scripts/mcp-app.mts` inlines dynamic imports into its single HTML file, and `ouro-fixtures.ts` fails e2e specs on uncaught page errors.
