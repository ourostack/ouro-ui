# Changes in this release

- Fixed: [Autocomplete skips state updates on keystrokes that leave the match unchanged](registry/ouro/components/ouro/autocomplete/autocomplete.test.tsx "verify:testExists(registry/ouro/components/ouro/autocomplete/autocomplete.test.tsx::sameAutocompleteMatch > counts two absent matches as unchanged, so plain typing sets no state)"), so a keystroke leaves the match, active and dismissed state alone.
