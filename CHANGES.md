# Changes in this release

- Fix: [Tab from the last control in a modal can reach Undo immediately](registry/ouro/components/ouro/toast/toaster.modal.test.tsx "verify:testExists(registry/ouro/components/ouro/toast/toaster.modal.test.tsx::Toaster beside a modal > hands off the first Tab in the same turn as focus and stops listening on unmount)"), even on a cold load.
