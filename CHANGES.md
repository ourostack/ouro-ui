# Changes in this release

- Added: Combobox and Command options read `--ouro-option-highlighted-bg` and `--ouro-option-highlighted-outline` for the highlighted option, so an app can restyle it without overriding classes; unset, the fill is `--accent` and the outline is as before ([test](registry/ouro/components/ouro/combobox/combobox.test.tsx "verify:testExists(registry/ouro/components/ouro/combobox/combobox.test.tsx::Combobox > paints the highlighted option from --ouro-option-highlighted-bg and -outline, and keeps the accent fill and ring outline without them)")).
