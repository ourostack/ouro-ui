# Changes in this release

- Fixed: ConfirmDialog moves focus to [a `finalFocus` target that the action first shows](registry/ouro/components/ouro/dialog/confirm-dialog.test.tsx "verify:testExists(registry/ouro/components/ouro/dialog/confirm-dialog.test.tsx::ConfirmDialog > when a new screen replaces the one the dialog is on > moves focus to a finalFocus target the action first shows %s)"), even when the action replaces the screen the dialog is on before it finishes. Focus was lost there before.
