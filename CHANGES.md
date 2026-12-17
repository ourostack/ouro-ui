# Changes in this release

- Added: [`Collapsible` takes `compact`](registry/ouro/components/ouro/collapsible/collapsible.tsx "verify:testExists(registry/ouro/components/ouro/collapsible/collapsible.test.tsx::Collapsible > sets a compact row in small muted text with no padding, and no inset around the opened content)"), a quiet row for a title that wraps over several lines.
- Added: [A toast made before any Toaster connects dispatches `ouro:toast-pending` on the window](registry/ouro/components/ouro/toast/toaster.test.tsx "verify:testExists(registry/ouro/components/ouro/toast/toaster.test.tsx::toast() > tells the window when a toast waits for a Toaster, so an app can load one, and stops saying so once none waits)"), so an app can load its Toaster on demand.
