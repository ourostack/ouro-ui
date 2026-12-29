/** The components that show an `error` of their own, which are fields: each carries `data-ouro-field` on its root (test/field-contract.test.tsx). */
export const errorFields = [
  "Checkbox",
  "CheckboxGroup",
  "ChoiceCard",
  "ColorField",
  "Combobox",
  "DatePicker",
  "Field",
  "FileField",
  "ImageField",
  "NativeSelect",
  "NumberField",
  "OtpField",
  "RadioGroup",
  "Select",
  "Slider",
  "Switch",
  "TextArea",
  "TextField",
] as const;

/** Components that take an `error` and are no field, each with why it is none. */
export const errorNotFields: Record<string, string> = {};
