# Changes in this release

- ModelPicker: a [first letter typed on a closed model or effort button just as it takes focus](registry/ouro/components/ouro/model-picker/model-picker.test.tsx "verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > picks from a first letter typed as the closed button of %s takes focus, which Base UI alone would drop)") picks its model, where Base UI dropped it until the list was ready (mui/base-ui#6479); the arrows and keys with a modifier still act at once.
