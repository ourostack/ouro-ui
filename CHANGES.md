# Changes in this release

- Fixed: single-line inputs (`TextField`, `Combobox`, `DatePicker`, `NumberField`, `ColorField`, `OtpField`, `FieldControl`, `Command`, `ModelPicker`) stay untrimmed so descenders are never clipped and [centre their cap height from their computed font metrics](registry/ouro/lib/ouro/input-center.test.ts "verify:testExists(registry/ouro/lib/ouro/input-center.test.ts::centerInput > pads the bottom for low text and the top for high text, leaves centred fonts alone, and caches per font)") whenever a font sits more than half a device pixel off centre.
