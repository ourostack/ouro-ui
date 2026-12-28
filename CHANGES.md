# Changes in this release

- Fixed: `useFoldPosture` and `useFoldHostInput` read the fold a native host reported before the page mounted. A host sets `window.ouroFoldInput` to its report and then dispatches `ouro-fold-input`; before, a report sent while the page was loading was lost until the hinge next moved ([#3591](https://github.com/ourostack/ouro-ui/issues/3591)).
