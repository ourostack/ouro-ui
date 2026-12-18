ceiling-raise: composed-surface CSS, gzip bytes +1 The field rules that look for a focused input as a child or grandchild leave the Composer frame out, which shortens the stylesheet but compresses a byte longer on the composed-surface page; CI measured 44,547 over a ceiling of 44,546.[^rules]

[^rules]: registry/ouro/theme/ouro-base.css verify:fileLine(registry/ouro/theme/ouro-base.css, /:root:not\(\[data-ouro-input-seen\]\) :is\(\.ouro-field-cue, \[data-ouro-input-group\], \[data-ouro-number-field-group\]\):not\(\[data-variant="plain"\]\):has\(> \* > :is\(input, textarea\):focus-visible\)/)
