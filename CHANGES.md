# Changes in this release

- Fixed: a field's text keeps its descenders, so g, j, p, q and y are drawn whole in TextField, a Combobox's search input and OtpField, not cut flat at the baseline ([test](test/text-trim.test.tsx "verify:testExists(test/text-trim.test.tsx::a field's descenders > are drawn to their full depth in a TextField)")).
