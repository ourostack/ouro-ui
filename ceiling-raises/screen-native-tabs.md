ceiling-raise: docs CSS, gzip bytes +1881 Native main navigation, retained-pane layout and native screen overlays add utilities to the shared docs stylesheet: CI measured 71,373 bytes, 1,873 over its base, with eight bytes of raise slack.[^size]
ceiling-raise: docs-demo CSS, gzip bytes +575 The same native screen utilities in the demo stylesheet: CI measured 72,639 bytes, 567 over its base, with eight bytes of raise slack.[^size]
ceiling-raise: docs initial JavaScript, gzip bytes +32 Linux CI measured the native screen docs build at 168,237 bytes against its base's 168,213: 24 bytes of growth and eight spare under the ordinary feature rule.[^js]

[^size]: https://github.com/ourostack/ouro-ui/actions/runs/53322841701/job/165140116816 verify:fileLine(registry/ouro/components/ouro/ouro-screen/ouro-screen.tsx, /function TabsDrawing/)
[^js]: https://github.com/ourostack/ouro-ui/actions/runs/53329217532/job/165158149586 verify:fileLine(scripts/size-gate.mjs, /function exactRaiseCap/) verify:fileLine(scripts/size-early.mjs, /initialFiles\(manifest, kind\)/)
