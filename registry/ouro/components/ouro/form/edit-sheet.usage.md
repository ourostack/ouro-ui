# EditSheet

Generated from the source beside it and installed with it, so the two match.

Edits something in a form inside a dialog: the whole interaction, done right. It opens from `trigger` as a centered dialog, or a bottom sheet on phones, with your fields, Cancel and a save button. Saving runs the browser's checks, then `onSubmit` with the fields as `FormData`; a promise shows `loading` on the save button and keeps the sheet open (it cannot be dismissed meanwhile). Errors it returns land on the matching fields, with focus on the first; a failed save shows `failureMessage` at the top of the form; success closes the sheet and returns focus to the trigger.

```tsx
import { EditSheet } from "@/components/ouro/form/edit-sheet";

<EditSheet
  title="Edit recipe"
  trigger={<Button variant="outline">Edit</Button>}
  onSubmit={async (data) => (await saveRecipe(data)).errors}
>
  <TextField label="Name" name="name" defaultValue={recipe.name} required />
  <Select label="Course" name="course" defaultValue={recipe.course} options={courses} />
</EditSheet>
```

- Use `Form` instead for a form on the page, `Dialog` for a dialog that is not a form, and `ConfirmDialog` to confirm one action.

Props (* is required):
- cancelLabel: string = "Cancel". The cancel button's label. Translate it with your app.
- children*: ReactNode. The fields: `TextField`, `Select` and other controls with a `name`.
- className: string. Layout only, applied to the panel: margins (`mt-4`). Your classes win over Ouro UI's. Appearance classes warn in development.
- closeLabel: string = "Close". The label of the close button in the corner. Translate it with your app.
- description: ReactNode. A short line under the title, read out when the sheet opens.
- discardLabel: string = "Discard". The button that discards the edits and closes the sheet.
- discardMessage: string = "Discard your changes?". The question the sheet asks, in place of its buttons, when the user dismisses it (Escape, a tap outside, a swipe down, Cancel or the close button) after changing a field. Translate it with your app.
- failureMessage: string = "Your changes were not saved: <the error's message>. Press <submitLabel> to try again.", or, for an error without a message, "Your changes were not saved. The save stopped without saying why. Press <submitLabel> to try again.". What the sheet shows, at the top of the form, when `onSubmit` rejects or throws. Translate it with your app. By default it shows the rejected error's own message, so reject with one a person can read.
- hideTitle: boolean. Hides the title visually. It still names the sheet for screen readers.
- keepEditingLabel: string = "Keep editing". The button that goes back to the form with the edits kept; it takes focus.
- onDiscard: (() => void). Called when the user confirms Discard, before the sheet closes. With controlled fields (`value` and `onValueChange`), reset your state here: the sheet cannot reset values it does not own, so they would come back on the next opening: `<TextField name="name" value={name} onValueChange={setName} />` with `onDiscard={() => setName(recipe.name)}`. Not called for a save, or a dismissal with nothing changed.
- onSubmit*: (data: FormData) => EditSheetResult | Promise<EditSheetResult>. Saves the form. It gets the fields as `FormData`, after the browser's own checks (`required`, `type="email"`) pass. Return nothing to close the sheet and return focus to the trigger, or errors by field name (`{ name: "That name is taken." }`) to keep it open with each message on its field and focus on the first; a `form` key, or a key no field is named, shows in an alert at the top of the form. Return a promise to show `loading` on the save button until it settles; meanwhile Cancel is disabled and the sheet cannot be dismissed. If it rejects (or throws), the sheet stays open with `failureMessage`.
- submitLabel: string = "Save". The save button's label: the action, such as `"Save recipe"`. Translate it with your app.
- title*: string. Names the sheet for screen readers and shows at its top: `title="Edit recipe"`. Hide it with `hideTitle`.

And the props of exactly one of these; mixing them is a type error.

Controlled. A controlled EditSheet: you own `open` and update it in `onOpenChange`.
- onOpenChange*: (open: boolean) => void. Called with `false` when the user cancels or dismisses the sheet (after confirming, with edits), and when a save succeeds.
- open*: boolean. Whether the sheet is open.

With trigger. An uncontrolled EditSheet: `trigger` opens it.
- trigger*: ReactElement. The element that opens the sheet, usually a Button: `trigger={<Button>Edit</Button>}`.

```ts
type EditSheetResult = void | undefined | ReadonlyFormErrors;
type ErrorMessage = string | ReactElement;
type ReadonlyErrorMessages = ErrorMessage | readonly ErrorMessage[];
type ReadonlyFormErrors = Readonly<Record<string, ReadonlyErrorMessages | null | undefined>>;
```
