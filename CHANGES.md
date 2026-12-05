# Changes in this release

- Fixed: TimeGrid all-day event buttons are tall enough to press with a finger.
- Fixed: [A Resizable drag selects no text, and no longer sets `user-select` on the group](registry/ouro/components/ouro/resizable/resizable.test.tsx "verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > selects no text while a drag is in progress, without setting user-select on the group)"). The property inherits, so setting it on the group restyled the elements inside it on the press and again on the release. The drag now refuses selection starts for as long as it lasts, and clears a selection already made.
