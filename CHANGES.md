# Changes in this release

- Fixed: `ModelPicker` [type-checks in an app whose Base UI types a menu's radio group by its value](registry/ouro/components/ouro/model-picker/model-picker.tsx "verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker.tsx, /<BaseMenu\.RadioGroup value=\{value\} onValueChange=\{\(next: string \| null\) => onValueChange\(next as string\)\}/)"), as Base UI's newest release does; a list with nothing chosen stays controlled with nothing checked, as before.
