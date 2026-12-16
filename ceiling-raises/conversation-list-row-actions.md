ceiling-raise: home CSS, gzip bytes +133 The bytes are ConversationList's row actions: the rules that reveal their bar, fade the time under it, and draw the hover edge under more contrast, as CI measured on the home page.[^home]
ceiling-raise: nautilus CSS, gzip bytes +133 The same row actions, as CI measured on the nautilus page.[^home]
ceiling-raise: docs-demo CSS, gzip bytes +96 The same row actions, as CI measured on the docs-demo page.[^demo]

[^home]: https://github.com/ourostack/ouro-ui/actions/runs/48919034293/job/150460141376 verify:fileLine(registry/ouro/components/ouro/conversation-list/conversation-list.tsx, /has-focus-visible:\[--ouro-row-actions:1\]/)
[^demo]: https://github.com/ourostack/ouro-ui/actions/runs/48919034293/job/150460141376 verify:fileLine(registry/ouro/components/ouro/conversation-list/conversation-list.tsx, /contrast-more:pointer-fine:group-hover\/row:shadow/)
