ceiling-raise: settings-page JavaScript +127 ConfirmDialog moves focus to its target when the action replaces the screen the dialog is on: the page's script grows by 119 bytes as CI measured this pull request's tree against its base (CI job 163164710904 measured 117,482), and 8 are spare.[^focus]

[^focus]: registry/ouro/components/ouro/dialog/confirm-dialog.tsx verify:testExists(registry/ouro/components/ouro/dialog/confirm-dialog.test.tsx::ConfirmDialog > when a new screen replaces the one the dialog is on > moves focus to a finalFocus target the action first shows %s)
